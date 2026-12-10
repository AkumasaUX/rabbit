// V69.41 - "Esqueci a senha": codigo de 6 digitos enviado para o e-mail cadastrado.
// Com o codigo o cliente troca a senha (e entra) ou so entra na conta.
// Seguranca: resposta igual exista ou nao o e-mail, codigo guardado so como hash, vale 15 min,
// uso unico, no maximo 5 tentativas, limites por IP e por e-mail, troca de senha derruba as outras sessoes.
import { hashPassword, hashToken } from "./crypto.js";
import { createSession } from "./session.js";
import { allowAttempt } from "./limits.js";
import { sendMail, mailConfigured } from "../mail/gmail.js";

const TTL_MS = 15 * 60 * 1000;
const MAX_TRIES = 5;
const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const GENERIC = { success: true, message: "Se o e-mail estiver cadastrado, enviamos um código. Confira também o spam." };
const key = id => "pwreset:" + id;

function normEmail(v) {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(e) ? e : null;
}
function sixDigits() {
  const buf = new Uint32Array(1);
  for (;;) { crypto.getRandomValues(buf); if (buf[0] < 4294000000) return String(buf[0] % 1000000).padStart(6, "0"); }
}
function sameHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function readBody(request) {
  const raw = await request.text();
  if (raw.length > 4096) throw new Error("big");
  return JSON.parse(raw);
}

export async function recoveryRoute(request, env, path) {
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  let body;
  try { body = await readBody(request); } catch { return reply({ error: "Dados inválidos." }, 400); }
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";

  if (path === "/auth/forgot") {
    if (!mailConfigured(env)) return reply({ error: "Recuperação de senha indisponível no momento. Fale com o suporte." }, 503);
    if (!await allowAttempt(env, await hashToken("forgot-ip:" + ip, env.AUTH_SECRET), 10)) return reply({ error: "Muitas tentativas. Aguarde 15 minutos." }, 429);
    const email = normEmail(body?.email);
    if (!email) return reply({ error: "Digite um e-mail válido." }, 400);
    if (!await allowAttempt(env, await hashToken("forgot-mail:" + email, env.AUTH_SECRET), 3)) return reply(GENERIC);
    const user = await env.DB.prepare("SELECT id, email, status FROM users WHERE email=?").bind(email).first();
    if (!user || user.status !== "active") return reply(GENERIC);
    const code = sixDigits();
    const record = { h: await hashToken(code + ":" + user.id, env.AUTH_SECRET), exp: Date.now() + TTL_MS, tries: 0 };
    await env.DB.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key(user.id), JSON.stringify(record)).run();
    try {
      await sendMail(env, user.email, `Seu código RabbitAhead: ${code}`,
        `Olá!\n\nSeu código para recuperar o acesso à RabbitAhead é:\n\n${code}\n\nEle vale por 15 minutos e só pode ser usado uma vez.\nCom ele você pode criar uma nova senha ou entrar direto na sua conta.\n\nSe não foi você que pediu, ignore este e-mail. Sua senha continua a mesma.\n\nRabbitAhead`);
    } catch (error) {
      console.error("MAIL_SEND_FAILURE", String(error?.message || error).slice(0, 80));
      await env.DB.prepare("DELETE FROM settings WHERE key=?").bind(key(user.id)).run();
    }
    return reply(GENERIC);
  }

  if (path === "/auth/reset") {
    if (!await allowAttempt(env, await hashToken("reset-ip:" + ip, env.AUTH_SECRET), 20)) return reply({ error: "Muitas tentativas. Aguarde 15 minutos." }, 429);
    const email = normEmail(body?.email);
    const code = typeof body?.code === "string" ? body.code.replace(/\s+/g, "") : "";
    const fail = () => reply({ error: "Código inválido ou vencido. Peça um novo código." }, 400);
    if (!email || !/^\d{6}$/.test(code)) return fail();
    const password = body?.password;
    if (password !== undefined && password !== null && password !== "" && (typeof password !== "string" || password.length < 12 || password.length > 128)) {
      return reply({ error: "A nova senha precisa ter pelo menos 12 caracteres." }, 400);
    }
    const user = await env.DB.prepare("SELECT id, name, email, role, status FROM users WHERE email=?").bind(email).first();
    if (!user || user.status !== "active") return fail();
    const row = await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(key(user.id)).first();
    if (!row) return fail();
    let rec;
    try { rec = JSON.parse(row.value); } catch { rec = null; }
    if (!rec || Date.now() > rec.exp || rec.tries >= MAX_TRIES) {
      await env.DB.prepare("DELETE FROM settings WHERE key=?").bind(key(user.id)).run();
      return fail();
    }
    const changing = typeof password === "string" && password.length >= 12;
    if (user.role !== "customer" && !changing) return reply({ error: "Conta administrativa: crie uma nova senha e entre pelo painel." }, 400);
    const ok = sameHex(await hashToken(code + ":" + user.id, env.AUTH_SECRET), rec.h);
    if (!ok) {
      rec.tries += 1;
      if (rec.tries >= MAX_TRIES) await env.DB.prepare("DELETE FROM settings WHERE key=?").bind(key(user.id)).run();
      else await env.DB.prepare("UPDATE settings SET value=? WHERE key=? AND value=?").bind(JSON.stringify(rec), key(user.id), row.value).run();
      return fail();
    }
    // Uso unico: so segue quem conseguir apagar o codigo (evita usar o mesmo codigo duas vezes ao mesmo tempo).
    const del = await env.DB.prepare("DELETE FROM settings WHERE key=? AND value=?").bind(key(user.id), row.value).run();
    if (!Number(del?.meta?.changes)) return fail();

    const audit = env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,details) VALUES (?,?,?,?)")
      .bind(crypto.randomUUID(), user.id, changing ? "auth.password_reset" : "auth.code_login", "{}");
    if (changing) {
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET password_hash=? WHERE id=?").bind(await hashPassword(password), user.id),
        env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(user.id),
        audit
      ]);
    } else {
      await audit.run();
    }
    if (user.role !== "customer") return reply({ success: true, password_changed: true });
    const session = await createSession(env, user.id);
    return reply({
      success: true,
      password_changed: changing,
      token: session.token,
      expires: session.expires,
      user: { id: user.id, name: user.name, email: user.email, role: user.role }
    });
  }
  return reply({ error: "Not found" }, 404);
}
