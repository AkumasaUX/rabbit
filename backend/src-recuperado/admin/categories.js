// V69.43 - Categorias de Index criadas pelo ADM (tabela categories, que ja existe; sem migration).
// GET  /admin/categories           -> todas (ativas e desativadas) + quantos produtos cada uma tem
// POST /admin/categories {name}    -> cria (o id/slug sai do nome)
// PATCH /admin/categories/:id {name?, active?} -> renomeia / ativa / desativa (nunca apaga)
const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export function cleanName(v) {
  if (typeof v !== "string") return null;
  const name = v.normalize("NFC").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 40) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} &+.'-]*$/u.test(name)) return null;
  return name;
}
export function slugify(name) {
  return name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

async function audit(env, user, action, details) {
  return env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,details) VALUES (?,?,?,?)")
    .bind(crypto.randomUUID(), user.id, action, JSON.stringify(details));
}

export async function categoriesAdminRoute(request, env, path, user) {
  const method = request.method;
  if (path === "/admin/categories" && method === "GET") {
    const rows = await env.DB.prepare(`
      SELECT c.id, c.name, c.slug, c.active, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS products
      FROM categories c ORDER BY c.active DESC, c.name COLLATE NOCASE
    `).all();
    return reply({ categories: rows.results });
  }
  let body;
  if (method === "POST" || method === "PATCH") {
    try { const raw = await request.text(); if (raw.length > 2048) throw Error(); body = JSON.parse(raw); } catch { return reply({ error: "Dados invalidos" }, 400); }
  }
  if (path === "/admin/categories" && method === "POST") {
    const name = cleanName(body?.name);
    if (!name) return reply({ error: "Nome invalido: 2 a 40 letras ou numeros." }, 400);
    const slug = slugify(name);
    if (!slug) return reply({ error: "Nome invalido." }, 400);
    const clash = await env.DB.prepare("SELECT id, active FROM categories WHERE slug=? OR id=? OR name=? COLLATE NOCASE").bind(slug, slug, name).first();
    if (clash) return reply({ error: clash.active ? "Essa categoria ja existe." : "Essa categoria ja existe, mas esta desativada. Ative ela na lista." }, 409);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO categories (id, name, slug, active) VALUES (?, ?, ?, 1)").bind(slug, name, slug),
      await audit(env, user, "category.create", { id: slug })
    ]);
    return reply({ category: { id: slug, name, slug, active: 1, products: 0 } }, 201);
  }
  const id = path.match(/^\/admin\/categories\/([a-z0-9-]{1,40})$/)?.[1];
  if (id && method === "PATCH") {
    const current = await env.DB.prepare("SELECT id, name, active FROM categories WHERE id=?").bind(id).first();
    if (!current) return reply({ error: "Categoria nao encontrada" }, 404);
    const sets = [], vals = [];
    if (body?.name !== undefined) {
      const name = cleanName(body.name);
      if (!name) return reply({ error: "Nome invalido: 2 a 40 letras ou numeros." }, 400);
      const clash = await env.DB.prepare("SELECT id FROM categories WHERE name=? COLLATE NOCASE AND id<>?").bind(name, id).first();
      if (clash) return reply({ error: "Ja existe outra categoria com esse nome." }, 409);
      sets.push("name=?"); vals.push(name);
    }
    if (body?.active !== undefined) {
      if (typeof body.active !== "boolean") return reply({ error: "active deve ser true ou false" }, 400);
      sets.push("active=?"); vals.push(body.active ? 1 : 0);
    }
    if (!sets.length) return reply({ error: "Nada para alterar" }, 400);
    await env.DB.batch([
      env.DB.prepare(`UPDATE categories SET ${sets.join(", ")} WHERE id=?`).bind(...vals, id),
      await audit(env, user, "category.update", { id })
    ]);
    const row = await env.DB.prepare("SELECT c.id, c.name, c.slug, c.active, (SELECT COUNT(*) FROM products p WHERE p.category_id=c.id) AS products FROM categories c WHERE c.id=?").bind(id).first();
    return reply({ category: row });
  }
  return reply({ error: "Not found" }, 404);
}
