# Production-Ready Payment Gateway (Async)

## Architecture Overview
This system uses an event-driven architecture to handle high-volume payments.
- **API (Node.js/Express):** Handles requests and enqueues jobs.
- **Worker Service:** Processes payments, refunds, and webhooks asynchronously.
- **Message Queue:** Redis + BullMQ for reliable job management.
- **Database:** PostgreSQL for persistent storage and idempotency tracking.



## Setup Instructions
1. Ensure Docker Desktop is running.
2. Run `docker-compose up -d`.
3. The API will be available at `http://localhost:8000`.

## Key Features
- **Idempotency:** 24-hour protection using `Idempotency-Key` header.
- **Webhook Security:** HMAC-SHA256 signatures included in `X-Webhook-Signature`.
- **Retry Logic:** 5 attempts with exponential backoff (1m, 5m, 30m, 2h).
- **SDK:** Embeddable modal via `checkout.js`.

## API Endpoints
- `POST /api/v1/payments`: Create payment (returns 'pending').
- `POST /api/v1/payments/:id/refunds`: Initiate async refund.
- `GET /api/v1/test/jobs/status`: Monitor queue health.