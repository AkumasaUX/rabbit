CREATE TABLE IF NOT EXISTS stock (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products(id),
    lote TEXT NOT NULL,
    email TEXT NOT NULL,
    senha TEXT NOT NULL,
    onde TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'available'
        CHECK(status IN ('available', 'sold', 'reserved')),
    lots_db_id INTEGER,
    order_id TEXT REFERENCES orders(id),
    sold_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_stock_product_status
ON stock(product_id, status);

CREATE INDEX IF NOT EXISTS idx_stock_lots_db_id
ON stock(lots_db_id);

CREATE INDEX IF NOT EXISTS idx_stock_onde
ON stock(onde);
