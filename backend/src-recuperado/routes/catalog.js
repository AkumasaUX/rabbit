export async function catalogRoute(request, env, path) {
  const headers = { "Cache-Control": "no-store" };

  if (request.method !== "GET") {
    return Response.json(
      { error: "Method not allowed" },
      { status: 405, headers }
    );
  }

  if (path === "/catalog/categories") {
    const data = await env.DB.prepare(`
      SELECT id, name, slug
      FROM categories
      WHERE active=1
      ORDER BY name
    `).all();

    return Response.json({
      categories: data.results
    }, { headers });
  }

  if (path === "/catalog/products") {
    const data = await env.DB.prepare(`
      SELECT p.id, p.name, p.slug, p.description,
             p.price_cents, p.image_url, EXISTS(SELECT 1 FROM factory_active f WHERE f.product_id=p.id) AS factory_enabled,
             c.name AS category_name,
             c.slug AS category_slug
      FROM products p
      JOIN categories c ON c.id=p.category_id
      WHERE p.active=1 AND c.active=1
      ORDER BY p.created_at DESC
    `).all();

    return Response.json({
      products: data.results
    }, { headers });
  }

  const slug = path.match(
    /^\/catalog\/products\/([a-z0-9-]+)$/
  )?.[1];

  if (slug) {
    const product = await env.DB.prepare(`
      SELECT p.id, p.name, p.slug, p.description,
             p.price_cents, p.image_url, EXISTS(SELECT 1 FROM factory_active f WHERE f.product_id=p.id) AS factory_enabled,
             c.name AS category_name
      FROM products p
      JOIN categories c ON c.id=p.category_id
      WHERE p.slug=? AND p.active=1 AND c.active=1
    `).bind(slug).first();

    return product
      ? Response.json({ product }, { headers })
      : Response.json(
          { error: "Product not found" },
          { status: 404, headers }
        );
  }

  return Response.json(
    { error: "Not found" },
    { status: 404, headers }
  );
}
