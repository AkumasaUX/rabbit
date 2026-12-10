-- V6.8.2 - galeria de imagens por produto (o que vem dentro). ADITIVA: so cria tabela/indice novos.
-- Aplicar manualmente, uma vez, com backup do D1. Nao toca em 0001-0006 nem em products.image_url (capa).
CREATE TABLE IF NOT EXISTS product_images (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  image_url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_product_images_product ON product_images(product_id, sort_order);