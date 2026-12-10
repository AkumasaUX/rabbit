import { getSession } from "../auth/session.js";
import { allowAttempt } from "../auth/limits.js";
import { checkout } from "./checkout.js";
import { paymentStatus } from "./polling.js";

export async function paymentRoute(request, env, path) {
  const headers = { "Cache-Control": "no-store" };

  const json = (data, status = 200) =>
    Response.json(data, { status, headers });

  const token = request.headers.get("Authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];

  const user = await getSession(env, token);

  if (!user) {
    return json({ error: "Unauthorized" }, 401);
  }

  if (user.role !== "customer") {
    return json({ error: "Access denied" }, 403);
  }

  if (
    path === "/payments/checkout" &&
    request.method === "POST"
  ) {
    const allowed = await allowAttempt(
      env, "checkout:" + user.id, 10
    );

    if (!allowed) {
      return json({ error: "Too many requests" }, 429);
    }

    return await checkout(request, env, user);
  }

  const match = path.match(
    /^\/payments\/status\/([a-f0-9-]{36})$/
  );

  if (match && request.method === "GET") {
    if (!await allowAttempt(env, "status:" + user.id, 600)) return json({ error: "Muitas consultas seguidas. Aguarde alguns minutos." }, 429);
    return await paymentStatus(
      request, env, user, match[1]
    );
  }

  return json({ error: "Not found" }, 404);
}

