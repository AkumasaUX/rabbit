import { getSession } from "../auth/session.js";

export async function requireAdmin(request, env) {
  const token = request.headers.get("Authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];

  const user = await getSession(env, token);

  if (!user) {
    return {
      error: Response.json(
        { error: "Unauthorized" },
        { status: 401 }
      )
    };
  }

  if (user.role !== "admin") {
    return {
      error: Response.json(
        { error: "Access denied" },
        { status: 403 }
      )
    };
  }

  return { user };
}
