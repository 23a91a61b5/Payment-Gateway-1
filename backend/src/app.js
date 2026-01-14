const express = require('express');
const { Queue } = require('bullmq');
const { Pool } = require('pg');
const crypto = require('crypto');

const app = express();
app.use(express.json());

// 1. Database Connection with explicit logging
const pool = new Pool({ 
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5000 
});

// Database Health Check
pool.connect((err, client, release) => {
    if (err) {
        console.error('CRITICAL: Could not connect to PostgreSQL!', err.stack);
    } else {
        console.log('--- Database Connected Successfully ---');
        release();
    }
});

// 2. Redis Connection & Queues
const redisConfig = { 
    host: 'redis', 
    port: 6379,
    maxRetriesPerRequest: null 
};
const paymentQueue = new Queue('payment-queue', { connection: redisConfig });
const refundQueue = new Queue('refund-queue', { connection: redisConfig });

// --- ENDPOINTS ---

/**
 * GET Job Status
 * Required for automated evaluation
 */
app.get('/api/v1/test/jobs/status', async (req, res) => {
    try {
        const pCounts = await paymentQueue.getJobCounts();
        const rCounts = await refundQueue.getJobCounts();
        res.json({
            pending: (pCounts.waiting || 0) + (rCounts.waiting || 0),
            processing: (pCounts.active || 0) + (rCounts.active || 0),
            completed: (pCounts.completed || 0) + (rCounts.completed || 0),
            failed: (pCounts.failed || 0) + (rCounts.failed || 0),
            worker_status: "running"
        });
    } catch (err) {
        console.error('Queue Status Error:', err);
        res.status(500).json({ error: "Queue connection error" });
    }
});

/**
 * POST Create Payment
 * Implements Asynchronous processing & Idempotency
 */
app.post('/api/v1/payments', async (req, res) => {
    const { order_id, amount, method } = req.body;
    const idempotencyKey = req.headers['idempotency-key'];
    const merchantId = '550e8400-e29b-41d4-a716-446655440000'; 

    try {
        // 1. Idempotency Check
        if (idempotencyKey) {
            const cached = await pool.query(
                'SELECT response FROM idempotency_keys WHERE key = $1 AND merchant_id = $2 AND expires_at > CURRENT_TIMESTAMP', 
                [idempotencyKey, merchantId]
            );
            if (cached.rows.length > 0) {
                return res.status(200).json(cached.rows[0].response);
            }
        }

        const paymentId = 'pay_' + crypto.randomBytes(8).toString('hex');

        // 2. Insert Payment
        await pool.query(
            'INSERT INTO payments (id, merchant_id, amount, status, method, order_id) VALUES ($1, $2, $3, $4, $5, $6)',
            [paymentId, merchantId, amount, 'pending', method, order_id]
        );

        const responseData = { 
            id: paymentId, order_id, amount, currency: "INR", method, status: 'pending',
            created_at: new Date().toISOString()
        };

        // 3. Store Idempotency
        if (idempotencyKey) {
            const expiry = new Date();
            expiry.setHours(expiry.getHours() + 24);
            await pool.query(
                'INSERT INTO idempotency_keys (key, merchant_id, response, expires_at) VALUES ($1, $2, $3, $4)',
                [idempotencyKey, merchantId, responseData, expiry]
            );
        }

        // 4. Enqueue
        await paymentQueue.add('process-payment', { paymentId, merchantId });
        res.status(201).json(responseData);

    } catch (err) {
        console.error('Payment Error:', err);
        res.status(500).json({ error: "Internal Server Error" });
    }
});

/**
 * POST Create Refund
 */
app.post('/api/v1/payments/:payment_id/refunds', async (req, res) => {
    const { payment_id } = req.params;
    const { amount, reason } = req.body;
    const merchantId = '550e8400-e29b-41d4-a716-446655440000';

    try {
        const payRes = await pool.query(
            'SELECT amount, status FROM payments WHERE id = $1 AND merchant_id = $2',
            [payment_id, merchantId]
        );

        if (payRes.rows.length === 0 || payRes.rows[0].status !== 'success') {
            return res.status(400).json({ 
                error: { code: "BAD_REQUEST_ERROR", description: "Payment not in refundable state" } 
            });
        }

        const refundId = 'rfnd_' + crypto.randomBytes(8).toString('hex');
        await pool.query(
            'INSERT INTO refunds (id, payment_id, merchant_id, amount, status, reason) VALUES ($1, $2, $3, $4, $5, $6)',
            [refundId, payment_id, merchantId, amount, 'pending', reason]
        );

        await refundQueue.add('process-refund', { refundId, paymentId: payment_id });
        res.status(201).json({ id: refundId, payment_id, amount, status: 'pending' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

const PORT = 8000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`API running on port ${PORT}`);
    console.log(`Test URL: http://localhost:8000/api/v1/test/jobs/status`);
});