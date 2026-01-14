const { Worker } = require('bullmq');
const axios = require('axios');
const crypto = require('crypto');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const worker = new Worker('webhook-queue', async job => {
    const { merchantId, event, payload } = job.data;
    const attemptNumber = job.attemptsMade + 1;

    // 1. Fetch Merchant Secret & URL
    const res = await pool.query('SELECT webhook_url, webhook_secret FROM merchants WHERE id = $1', [merchantId]);
    
    if (res.rows.length === 0 || !res.rows[0].webhook_url) {
        console.log(`[Webhook] No URL for merchant ${merchantId}. Skipping.`);
        return;
    }

    const { webhook_url, webhook_secret } = res.rows[0];

    // 2. Generate HMAC Signature (Strictly no whitespace changes)
    const jsonPayload = JSON.stringify(payload);
    const signature = crypto
        .createHmac('sha256', webhook_secret)
        .update(jsonPayload)
        .digest('hex');

    console.log(`[Webhook] Attempt ${attemptNumber} for ${event} to ${webhook_url}`);

    try {
        const response = await axios.post(webhook_url, jsonPayload, {
            headers: {
                'Content-Type': 'application/json',
                'X-Webhook-Signature': signature
            },
            timeout: 5000
        });

        // 3. Log Success to Database
        await pool.query(
            `INSERT INTO webhook_logs 
            (merchant_id, event, payload, status, response_code, attempts, last_attempt_at) 
            VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
            [merchantId, event, payload, 'success', response.status, attemptNumber]
        );

    } catch (error) {
        const responseCode = error.response ? error.response.status : 500;
        const responseBody = error.response ? JSON.stringify(error.response.data) : error.message;

        // 4. Log Failure for this specific attempt
        await pool.query(
            `INSERT INTO webhook_logs 
            (merchant_id, event, payload, status, response_code, response_body, attempts, last_attempt_at) 
            VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
            [merchantId, event, payload, 'failed', responseCode, responseBody, attemptNumber]
        );

        // 5. Trigger Retry if under 5 attempts
        if (attemptNumber < 5) {
            throw error; // Throwing tells BullMQ to use the backoff strategy defined below
        }
    }
}, { 
    connection: { host: 'redis', port: 6379 },
    settings: {
        backoff: {
            type: 'exponential',
            delay: 60000 // Start with 1 minute (60,000ms)
        }
    }
});