const allowedOrigins = new Set([
  "https://rabbitahead-admin.pages.dev",
  "https://rabbitahead-store.pages.dev",
  "https://admin.rabbitahead.com",
  "https://rabbitahead.com",
  "https://www.rabbitahead.com"
]);

// Allow only HTTPS preview aliases of these two Pages projects (no arbitrary origins).
export function isAllowedOrigin(origin) {
  return allowedOrigins.has(origin) || (typeof origin === "string" && /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.rabbitahead-(?:admin|store)\.pages\.dev$/.test(origin));
}

export async function withCors(request, handler) {
  const origin = request.headers.get("Origin");
  const allowed = isAllowedOrigin(origin);

  const headers = new Headers({
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff"
  });

  if (allowed) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set(
      "Access-Control-Allow-Methods",
      "GET, POST, PATCH, PUT, DELETE, OPTIONS"
    );
    headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, Idempotency-Key"
    );
    headers.set("Access-Control-Max-Age", "600");
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: allowed ? 204 : 403,
      headers
    });
  }

  const response = await handler();
  const result = new Response(response.body, response);

  headers.forEach((value, key) => {
    if (key === "Vary") {
      result.headers.append(key, value);
    } else {
      result.headers.set(key, value);
    }
  });

  return result;
}
