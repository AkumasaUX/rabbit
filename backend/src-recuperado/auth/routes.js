import { z } from "zod";
import { hashPassword, verifyPassword, hashToken } from "./crypto.js";
import { createSession, getSession, revokeSession } from "./session.js";
import { allowAttempt } from "./limits.js";

const emailSchema = z.string().trim().email().max(254)
  .transform(v => v.toLowerCase());

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: z.string().min(12).max(128),
  whatsapp: z.string().max(40).optional()
    .transform(v => (v || "").replace(/\D/g, ""))
    .refine(v => v === "" || (v.length >= 10 && v.length <= 13))
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128)
});

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

function tokenFrom(request) {
  return request.headers.get("Authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
}

export async function authRoute(request, env, path) {
  const method = request.method;

  if (path === "/auth/me" && method === "GET") {
    const user = await getSession(env, tokenFrom(request));
    return user
      ? json({ user })
      : json({ error: "Unauthorized" }, 401);
  }

  if (path === "/auth/logout" && method === "POST") {
    const token = tokenFrom(request);
    if (token) await revokeSession(env, token);
    return json({ success: true });
  }

  if (method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  if (!["/auth/register", "/auth/login"].includes(path)) {
    return json({ error: "Not found" }, 404);
  }

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipKey = await hashToken(path + ":" + ip, env.AUTH_SECRET);

  if (!await allowAttempt(env, ipKey, 15)) {
    return json({ error: "Too many attempts" }, 429);
  }

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 8192) {
      return json({ error: "Request too large" }, 413);
    }
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  if (path === "/auth/register") {
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return json({ error: "Invalid registration data" }, 400);
    }

    const { name, email, password, whatsapp } = parsed.data;
    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);

    const result = await env.DB.prepare(`
      INSERT INTO users
        (id, name, email, password_hash, role, whatsapp)
      VALUES (?, ?, ?, ?, 'customer', ?)
      ON CONFLICT(email) DO NOTHING
    `).bind(id, name, email, passwordHash, whatsapp || null).run();

    if (!result.meta.changes) {
      return json({ error: "Unable to register" }, 409);
    }

    return json({ success: true }, 201);
  }

  const parsed = loginSchema.safeParse(body);

  if (!parsed.success) {
    return json({ error: "Invalid credentials" }, 401);
  }

  const { email, password } = parsed.data;
  const emailKey = await hashToken("login:" + email, env.AUTH_SECRET);

  if (!await allowAttempt(env, emailKey, 5)) {
    return json({ error: "Too many attempts" }, 429);
  }

  const user = await env.DB.prepare(`
    SELECT id, name, email, role, password_hash, status
    FROM users WHERE email = ?
  `).bind(email).first();

  if (!user) {
    await hashPassword(password);
    return json({ error: "Invalid credentials" }, 401);
  }

  const valid = await verifyPassword(password, user.password_hash);

  if (!valid || user.status !== "active") {
    return json({ error: "Invalid credentials" }, 401);
  }

  const session = await createSession(env, user.id);

  return json({
    success: true,
    token: session.token,
    expires: session.expires,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    }
  });
}
