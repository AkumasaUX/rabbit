import { randomToken, hashToken } from "./crypto.js";

export async function createSession(env, userId) {
  const token = randomToken();
  const tokenHash = await hashToken(token, env.AUTH_SECRET);

  const expires = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  await env.DB.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)"
  ).bind(tokenHash, userId, expires).run();

  return { token, expires };
}

export async function getSession(env, token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;

  const tokenHash = await hashToken(token, env.AUTH_SECRET);

  return await env.DB.prepare(`
    SELECT users.id, users.name, users.email, users.role
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ?
    AND sessions.expires_at > ?
    AND users.status = 'active'
  `).bind(tokenHash, new Date().toISOString()).first();
}

export async function revokeSession(env, token) {
  const tokenHash = await hashToken(token, env.AUTH_SECRET);

  await env.DB.prepare(
    "DELETE FROM sessions WHERE token_hash = ?"
  ).bind(tokenHash).run();
}
