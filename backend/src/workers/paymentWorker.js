const { Worker, Queue } = require('bullmq');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const redisConfig = { host: 'redis', port: 6379 };

// We need this to put the NEXT job (Webhook) into the queue
const webhookQueue = new Queue('webhook-queue', { connection: redisConfig });

const worker = new Worker('payment-queue', async job => {
    const { paymentId, merchantId } = job.data;
    console.log(`[Worker] Processing payment: ${paymentId}`);

    // 1. Simulate Processing Delay (5-10 seconds as per requirements)
    const delay = Math.floor(Math.random() * (10000 - 5000 + 1) + 5000);
    await new Promise(res => setTimeout(res, delay));

    // 2. Determine Outcome (95% Success for Card/UPI simulation)
    const isSuccess = Math.random() < 0.95;
    const status = isSuccess ? 'success' : 'failed';

    try {
        // 3. Update Database
        await pool.query(
            'UPDATE payments SET status = $1 WHERE id = $2',
            [status, paymentId]
        );

        // 4. Fetch payment details for the webhook payload
        const payRes = await pool.query('SELECT * FROM payments WHERE id = $1', [paymentId]);
        const paymentData = payRes.rows[0];

        // 5. Enqueue Webhook Job
        await webhookQueue.add('send-webhook', {
            merchantId,
            event: isSuccess ? 'payment.success' : 'payment.failed',
            payload: {
                event: isSuccess ? 'payment.success' : 'payment.failed',
                timestamp: Math.floor(Date.now() / 1000),
                data: { payment: paymentData }
            }
        });

        console.log(`[Worker] Payment ${paymentId} completed with status: ${status}`);
    } catch (err) {
        console.error(`[Worker] Error processing ${paymentId}:`, err);
        throw err; // BullMQ will retry if it crashes
    }
}, { connection: redisConfig });