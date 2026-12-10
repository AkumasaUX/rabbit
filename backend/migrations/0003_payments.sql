CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders(id),
    provider TEXT NOT NULL
        CHECK(provider IN ('tichupay')),
    external_id TEXT NOT NULL,
    provider_payment_id TEXT,
    amount_cents INTEGER NOT NULL
        CHECK(amount_cents > 0),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN (
            'pending',
            'paid',
            'expired',
            'cancelled',
            'failed'
        )),
    pix_code TEXT,
    qr_code TEXT,
    expires_at TEXT,
    paid_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_payments_order
ON payments(order_id, created_at);

CREATE INDEX IF NOT EXISTS idx_payments_external
ON payments(provider, external_id);

CREATE INDEX IF NOT EXISTS idx_payments_provider_id
ON payments(provider, provider_payment_id);

