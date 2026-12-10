import { z } from "zod";

const schema = z.object({
  name: z.string().trim().min(2).max(150),
  slug: z.string().regex(/^[a-z0-9-]+$/).max(150),
  category_id: z.string().min(1).max(100),
  description: z.string().max(10000).default(""),
  price_cents: z.number().int().min(0).max(100000000),
  image_url: z.string().url().max(2048).nullable().default(null),
  active: z.boolean().default(false)
});

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

export async function productRoute(request, env, path, user) {
  const method = request.method;
  const id = path.match(/^\/admin\/products\/([a-zA-Z0-9-]+)$/)?.[1];

  if (path === "/admin/products" && method === "GET") {
    const data = await env.DB.prepare(`
      SELECT products.*, categories.name AS category_name
      FROM products
      LEFT JOIN categories ON categories.id = products.category_id
      ORDER BY products.created_at DESC
    `).all();

    return json({ products: data.results });
  }

  const creating = path === "/admin/products" && method === "POST";
  const editing = id && method === "PATCH";

  if (creating || editing) {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON" }, 400);
    }

    const parsed = (editing ? schema.partial() : schema).safeParse(body);

    if (!parsed.success) {
      return json({ error: "Invalid product data" }, 400);
    }

    const p = editing ? Object.fromEntries(Object.entries(parsed.data).filter(([key]) => Object.prototype.hasOwnProperty.call(body, key))) : parsed.data;

    if (p.category_id) {
      const category = await env.DB.prepare(
        "SELECT id FROM categories WHERE id=? AND active=1"
      ).bind(p.category_id).first();

      if (!category) return json({ error: "Invalid category" }, 400);
    }

    const productId = creating ? crypto.randomUUID() : id;
    let statement;

    if (creating) {
      statement = env.DB.prepare(`
        INSERT INTO products
        (id, category_id, name, slug, description, price_cents, image_url, active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        productId, p.category_id, p.name, p.slug,
        p.description, p.price_cents, p.image_url,
        p.active ? 1 : 0
      );
    } else {
      const existing = await env.DB.prepare(
        "SELECT id FROM products WHERE id=?"
      ).bind(id).first();

      if (!existing) return json({ error: "Product not found" }, 404);

      const keys = Object.keys(p);
      if (!keys.length) return json({ error: "Empty update" }, 400);

      const values = keys.map(k => k === "active" ? Number(p[k]) : p[k]);

      statement = env.DB.prepare(
        "UPDATE products SET " +
        keys.map(k => k + "=?").join(", ") +
        " WHERE id=?"
      ).bind(...values, id);
    }

    try {
      await env.DB.batch([
        statement,
        env.DB.prepare(`
          INSERT INTO audit_logs (id, user_id, action, details)
          VALUES (?, ?, ?, ?)
        `).bind(
          crypto.randomUUID(), user.id,
          creating ? "product.create" : "product.update",
          JSON.stringify({ product_id: productId })
        )
      ]);
    } catch (error) {
      if (String(error.message).includes("UNIQUE constraint")) {
        return json({ error: "Duplicate product slug" }, 409);
      }
      throw error;
    }

    return json({ success: true, id: productId }, creating ? 201 : 200);
  }

  return json({ error: "Not found" }, 404);
}

