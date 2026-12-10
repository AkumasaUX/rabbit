import { confirmPayment } from "./status.js";

export async function webhookRoute(request, env) {
  if (request.method !== "POST") {
    return Response.json(
      { error: "Method not allowed" },
      { status: 405 }
    );
  }

  console.log("TICHUPAY_DIAG", { webhook: Boolean(env.TICHUPAY_WEBHOOK_SECRET), api: Boolean(env.TICHUPAY_API_KEY), auth: Boolean(env.AUTH_SECRET) });
  if (!env.TICHUPAY_WEBHOOK_SECRET) {
    return Response.json(
      { error: "Webhook not configured" },
      { status: 503 }
    );
  }

  const signature = request.headers.get(
    "X-Webhook-Signature"
  ) || "";

  const match = signature.match(
    /^t=(\d+),v1=([a-fA-F0-9]{64})$/
  );

  if (!match) {
    return Response.json(
      { error: "Invalid signature" },
      { status: 401 }
    );
  }

  const timestamp = match[1];

  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
    return Response.json(
      { error: "Expired signature" },
      { status: 401 }
    );
  }

  const raw = await request.text();
  const encoder = new TextEncoder();

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.TICHUPAY_WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );

  const received = Uint8Array.from(
    match[2].match(/.{2}/g),
    value => parseInt(value, 16)
  );

  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    received,
    encoder.encode(timestamp + "." + raw)
  );

  if (!valid) {
    return Response.json(
      { error: "Invalid signature" },
      { status: 401 }
    );
  }

  let event;

  try {
    event = JSON.parse(raw);
  } catch {
    return Response.json(
      { error: "Invalid JSON" },
      { status: 400 }
    );
  }

  if (
    event?.event !== "payment.confirmed" ||
    event?.status !== "paid"
  ) {
    return Response.json({ received: true });
  }

  if (
    typeof event.external_id !== "string" ||
    typeof event.transaction_id !== "string"
  ) {
    return Response.json(
      { error: "Invalid transaction" },
      { status: 400 }
    );
  }

  const payment = await env.DB.prepare(`
    SELECT *
    FROM payments
    WHERE external_id = ?
    AND provider_payment_id = ?
    AND provider = 'tichupay'
  `).bind(
    event.external_id,
    event.transaction_id
  ).first();

  if (!payment) {
    return Response.json(
      { error: "Payment not found" },
      { status: 503 }
    );
  }

  if (
    Math.round(Number(event.amount) * 100)
    !== payment.amount_cents
  ) {
    return Response.json(
      { error: "Amount mismatch" },
      { status: 409 }
    );
  }

  const result = await confirmPayment(env, payment);

  if (!result?.paid) {
    return Response.json(
      { error: "Payment not confirmed" },
      { status: 503 }
    );
  }

  return Response.json({
    success: true,
    received: true
  });
}

