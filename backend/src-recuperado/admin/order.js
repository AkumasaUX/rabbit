// V69.44 - Ordem dos Index na loja, definida pelo ADM.
// Guardada na tabela settings (chave "product_order"); sem migration.
// Index que ainda nao estao na lista (os novos) aparecem PRIMEIRO, do mais novo para o mais antigo,
// ate voce coloca-los na posicao que quiser.
import { catalogRoute } from "../routes/catalog.js";

const KEY = "product_order";
const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function readOrder(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(KEY).first();
  if (!row) return [];
  try { const v = JSON.parse(row.value); return Array.isArray(v) ? v.filter(x => typeof x === "string") : []; } catch { return []; }
}

// Ordena mantendo os que nao estao na lista no comeco, na ordem que ja vieram (mais novo primeiro).
export function applyOrder(items, order) {
  const pos = new Map(order.map((id, i) => [id, i]));
  return items
    .map((item, i) => ({ item, i, p: pos.has(item.id) ? pos.get(item.id) : -1 }))
    .sort((a, b) => (a.p === -1 && b.p === -1) ? a.i - b.i : a.p === -1 ? -1 : b.p === -1 ? 1 : a.p - b.p)
    .map(x => x.item);
}

// /catalog/products da loja, ja na ordem escolhida.
export async function orderedCatalogRoute(request, env, path) {
  const res = await catalogRoute(request, env, path);
  if (res.status !== 200) return res;
  const data = await res.json();
  data.products = applyOrder(data.products || [], await readOrder(env));
  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
}

export async function productOrderAdminRoute(request, env, path, user) {
  if (path !== "/admin/product-order") return reply({ error: "Not found" }, 404);
  if (request.method === "GET") {
    const rows = await env.DB.prepare(`
      SELECT p.id, p.name, p.active, p.image_url, p.created_at, c.name AS category_name
      FROM products p LEFT JOIN categories c ON c.id = p.category_id
      ORDER BY p.created_at DESC
    `).all();
    const order = await readOrder(env);
    const listed = new Set(order);
    const products = applyOrder(rows.results, order).map(p => ({ ...p, novo: !listed.has(p.id) }));
    return reply({ products });
  }
  if (request.method === "PUT") {
    let body;
    try { const raw = await request.text(); if (raw.length > 50000) throw Error(); body = JSON.parse(raw); } catch { return reply({ error: "Dados invalidos" }, 400); }
    const ids = body?.ids;
    if (!Array.isArray(ids) || ids.length > 1000 || ids.some(x => typeof x !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(x)) || new Set(ids).size !== ids.length) {
      return reply({ error: "Lista de Index invalida" }, 400);
    }
    const rows = await env.DB.prepare("SELECT id FROM products").all();
    const exists = new Set(rows.results.map(r => r.id));
    const clean = ids.filter(id => exists.has(id));
    await env.DB.batch([
      env.DB.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(KEY, JSON.stringify(clean)),
      env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,details) VALUES (?,?,?,?)").bind(crypto.randomUUID(), user.id, "catalog.order", JSON.stringify({ count: clean.length }))
    ]);
    return reply({ saved: clean.length });
  }
  return reply({ error: "Method not allowed" }, 405);
}
