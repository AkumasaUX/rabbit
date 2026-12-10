// V69.36 - "Minha Conta" do cliente: nome completo, e-mail e foto de perfil.
// Sem migration: nome e e-mail ficam na tabela users (que ja existe); a foto fica no R2
// (prefixo images/, servido pela rota publica que ja existe) e a referencia em settings "profile:<user_id>".
import { getSession } from "../auth/session.js";
import { verifyPassword, hashToken } from "../auth/crypto.js";
import { allowAttempt } from "../auth/limits.js";

const MAX_AVATAR = 3 * 1024 * 1024;
const KEY_RE = /^images\/[a-f0-9-]{36}\.(png|jpg|webp)$/;
const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Nome completo: pelo menos nome e sobrenome, so letras (com acento), espaco, hifen e apostrofo.
export function validFullName(raw) {
  if (typeof raw !== "string") return null;
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (name.length < 5 || name.length > 120) return null;
  if (!/^[\p{L}][\p{L}'’\- ]*[\p{L}]$/u.test(name)) return null;
  const parts = name.split(" ").filter(p => p.replace(/['’\-]/g, "").length >= 2);
  if (parts.length < 2) return null;
  return name;
}

function validEmail(raw) {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
  return email;
}

function sniff(bytes) {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return ["png", "image/png"];
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return ["jpg", "image/jpeg"];
  if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return ["webp", "image/webp"];
  return null;
}

async function readProfile(env, userId) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind("profile:" + userId).first();
  if (!row) return { avatar_key: null, avatar_url: null };
  try {
    const v = JSON.parse(row.value);
    return KEY_RE.test(v.avatar_key) ? { avatar_key: v.avatar_key, avatar_url: v.avatar_url } : { avatar_key: null, avatar_url: null };
  } catch { return { avatar_key: null, avatar_url: null }; }
}

const audit = (env, user, action, details = {}) =>
  env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,details) VALUES (?,?,?,?)")
    .bind(crypto.randomUUID(), user.id, action, JSON.stringify(details));

async function view(env, user) {
  const u = await env.DB.prepare("SELECT name, email FROM users WHERE id=?").bind(user.id).first();
  const p = await readProfile(env, user.id);
  return { name: u.name, email: u.email, avatar_url: p.avatar_url, full_name_ok: !!validFullName(u.name) };
}

export async function accountRoute(request, env, path) {
  const token = request.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  const user = await getSession(env, token);
  if (!user) return reply({ error: "Faça login novamente." }, 401);
  const method = request.method;

  if (path === "/account/profile" && method === "GET") return reply(await view(env, user));

  if (path === "/account/profile" && method === "PUT") {
    let body;
    try { const raw = await request.text(); if (raw.length > 4096) throw Error(); body = JSON.parse(raw); } catch { return reply({ error: "Dados inválidos." }, 400); }
    const name = validFullName(body?.name);
    if (!name) return reply({ error: "Informe o nome completo (nome e sobrenome), sem apelido, números ou símbolos." }, 400);
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET name=? WHERE id=?").bind(name, user.id),
      audit(env, user, "account.name")
    ]);
    return reply(await view(env, user));
  }

  if (path === "/account/email" && method === "POST") {
    let body;
    try { const raw = await request.text(); if (raw.length > 4096) throw Error(); body = JSON.parse(raw); } catch { return reply({ error: "Dados inválidos." }, 400); }
    const email = validEmail(body?.email);
    if (!email) return reply({ error: "E-mail inválido." }, 400);
    if (typeof body.password !== "string" || !body.password) return reply({ error: "Digite sua senha atual para trocar o e-mail." }, 400);
    const key = await hashToken("email-change:" + user.id, env.AUTH_SECRET);
    if (!await allowAttempt(env, key, 5)) return reply({ error: "Muitas tentativas. Aguarde 15 minutos." }, 429);
    const row = await env.DB.prepare("SELECT password_hash, email FROM users WHERE id=?").bind(user.id).first();
    if (!row || !await verifyPassword(body.password, row.password_hash)) return reply({ error: "Senha atual incorreta." }, 403);
    if (row.email.toLowerCase() === email) return reply(await view(env, user));
    try {
      const [result] = await env.DB.batch([
        env.DB.prepare("UPDATE users SET email=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM users WHERE email=? AND id<>?)").bind(email, user.id, email, user.id),
        audit(env, user, "account.email")
      ]);
      if (!Number(result?.meta?.changes)) return reply({ error: "Este e-mail já está em uso em outra conta." }, 409);
    } catch (error) {
      if (String(error.message).includes("UNIQUE")) return reply({ error: "Este e-mail já está em uso em outra conta." }, 409);
      throw error;
    }
    return reply(await view(env, user));
  }

  if (path === "/account/avatar" && method === "POST") {
    const length = Number(request.headers.get("Content-Length"));
    if (length > MAX_AVATAR + 512 * 1024) return reply({ error: "Foto acima de 3 MB." }, 413);
    let form;
    try { form = await request.formData(); } catch { return reply({ error: "Envio inválido." }, 400); }
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 12 || file.size > MAX_AVATAR) return reply({ error: "Foto inválida ou acima de 3 MB." }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniff(bytes);
    if (!type) return reply({ error: "Use uma foto PNG, JPG ou WEBP." }, 400);
    const key = `images/${crypto.randomUUID()}.${type[0]}`;
    await env.STORAGE.put(key, bytes, { httpMetadata: { contentType: type[1] } });
    const before = await readProfile(env, user.id);
    const value = JSON.stringify({ avatar_key: key, avatar_url: new URL("/" + key, request.url).href });
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind("profile:" + user.id, value),
        audit(env, user, "account.avatar")
      ]);
    } catch (error) { await env.STORAGE.delete(key); throw error; }
    if (before.avatar_key) { try { await env.STORAGE.delete(before.avatar_key); } catch { /* orfao nao impede */ } }
    return reply(await view(env, user), 201);
  }

  if (path === "/account/avatar" && method === "DELETE") {
    const before = await readProfile(env, user.id);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM settings WHERE key=?").bind("profile:" + user.id),
      audit(env, user, "account.avatar_remove")
    ]);
    if (before.avatar_key) { try { await env.STORAGE.delete(before.avatar_key); } catch { /* orfao nao impede */ } }
    return reply(await view(env, user));
  }

  return reply({ error: "Not found" }, 404);
}
