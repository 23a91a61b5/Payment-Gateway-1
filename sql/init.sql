CREATE TABLE IF NOT EXISTS merchants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    api_key TEXT UNIQUE,
    api_secret TEXT,
    webhook_url TEXT,
    webhook_secret TEXT DEFAULT 'whsec_test_abc123'
);

CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    merchant_id UUID REFERENCES merchants(id),
    amount INTEGER NOT NULL,
    currency TEXT DEFAULT 'INR',
    status TEXT DEFAULT 'pending',
    method TEXT,
    captured BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS refunds (
    id TEXT PRIMARY KEY, -- rfnd_...
    payment_id TEXT REFERENCES payments(id),
    merchant_id UUID REFERENCES merchants(id),
    amount INTEGER NOT NULL,
    status TEXT DEFAULT 'pending',
    reason TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    processed_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS webhook_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id UUID REFERENCES merchants(id),
    event TEXT NOT NULL,
    payload JSONB NOT NULL,
    status TEXT DEFAULT 'pending',
    attempts INTEGER DEFAULT 0,
    response_code INTEGER,
    next_retry_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Seed test merchant
INSERT INTO merchants (id, name, api_key, api_secret, webhook_secret)
VALUES ('550e8400-e29b-41d4-a716-446655440000', 'Test Merchant', 'key_test_abc123', 'secret_test_xyz789', 'whsec_test_abc123');