// V69.39 - Modo "Atualizando Index": o admin marca um Index enquanto troca o arquivo.
// Enquanto marcado, a loja mostra "Atualizando Index" por cima da capa e o checkout recusa a compra.
// Sem migration: uma linha por produto na tabela settings, chave "updating:<product_id>".
const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const key = id => "updating:" + id;

export async function isIndexUpdating(env, productId) {
  const row = await env.DB.prepare("SELECT 1 AS on_ FROM settings WHERE key=?").bind(key(productId)).first();
  return !!row;
}

export async function updatingPublicRoute(request, env) {
  if (request.method !== "GET") return reply({ error: "Method not allowed" }, 405);
  const rows = await env.DB.prepare("SELECT key FROM settings WHERE key LIKE 'updating:%'").all();
  return reply({ updating: rows.results.map(r => r.key.slice(9)) });
}

export async function updatingAdminRoute(request, env, path, user) {
  if (path === "/admin/updating" && request.method === "GET") return updatingPublicRoute(request, env);
  const id = path.match(/^\/admin\/updating\/([a-zA-Z0-9-]{1,100})$/)?.[1];
  if (!id || request.method !== "POST") return reply({ error: "Not found" }, 404);
  let body;
  try { body = await request.json(); } catch { return reply({ error: "JSON invalido" }, 400); }
  if (typeof body?.updating !== "boolean") return reply({ error: "Informe updating true/false" }, 400);
  const product = await env.DB.prepare("SELECT id FROM products WHERE id=?").bind(id).first();
  if (!product) return reply({ error: "Produto nao encontrado" }, 404);
  const write = body.updating
    ? env.DB.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key(id), JSON.stringify({ since: new Date().toISOString(), by: user.id }))
    : env.DB.prepare("DELETE FROM settings WHERE key=?").bind(key(id));
  await env.DB.batch([
    write,
    env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,details) VALUES (?,?,?,?)")
      .bind(crypto.randomUUID(), user.id, body.updating ? "index.updating_on" : "index.updating_off", JSON.stringify({ product_id: id }))
  ]);
  return reply({ product_id: id, updating: body.updating });
}
