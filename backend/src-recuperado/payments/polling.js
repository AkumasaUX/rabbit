import { confirmPayment } from "./status.js";

export async function paymentStatus(request, env, user, orderId) {
  const headers = { "Cache-Control": "no-store" };

  if (request.method !== "GET") {
    return Response.json(
      { error: "Method not allowed" },
      { status: 405, headers }
    );
  }

  if (!user?.id) {
    return Response.json(
      { error: "Unauthorized" },
      { status: 401, headers }
    );
  }

  const payment = await env.DB.prepare(`
    SELECT p.*, o.status AS order_status
    FROM payments p
    JOIN orders o ON o.id = p.order_id
    WHERE o.id = ?
    AND o.user_id = ?
    AND p.provider = 'tichupay'
    ORDER BY p.created_at DESC
    LIMIT 1
  `).bind(orderId, user.id).first();

  if (!payment) {
    return Response.json(
      { error: "Payment not found" },
      { status: 404, headers }
    );
  }

  if (payment.order_status === "paid") {
    return Response.json({
      order_id: orderId,
      status: "paid",
      paid: true
    }, { headers });
  }

  try {
    const result = await confirmPayment(env, payment);

    return Response.json({
      order_id: orderId,
      status: result.paid ? "paid" : result.status,
      paid: result.paid === true,
      reconciled_provider_id:
        !payment.provider_payment_id &&
        Boolean(result.provider_payment_id)
    }, { headers });

  } catch {
    return Response.json(
      { error: "Payment verification unavailable" },
      { status: 503, headers }
    );
  }
}
