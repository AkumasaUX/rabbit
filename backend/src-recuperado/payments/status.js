import {fulfill} from "../factory.js";
import { consultPix } from "./tichupay.js";

import { validatePixTransaction } from "./tichupay.js";

async function persistProviderReference(env, payment, tx) {
  await env.DB.prepare(`
    UPDATE payments
    SET provider_payment_id = ?,
        pix_code = COALESCE(?, pix_code),
        qr_code = COALESCE(?, qr_code),
        expires_at = COALESCE(?, expires_at),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
    AND provider = 'tichupay'
    AND (provider_payment_id IS NULL
      OR provider_payment_id = ?)
  `).bind(
    tx.id,
    tx.pix_copia_cola ?? null,
    tx.qr_code_base64 ?? null,
    tx.expires_at ?? null,
    payment.id,
    tx.id
  ).run();
}

export async function confirmPayment(env, payment) {
  if (env.TICHUPAY_AMOUNT_UNIT !== "BRL") {
    throw new Error("Payment amount unit not confirmed");
  }

  const lookupId = payment.provider_payment_id ||
    payment.external_id;

  if (!lookupId || typeof lookupId !== "string") {
    throw new Error("Missing transaction reference");
  }

  const tx = await consultPix(
    env,
    lookupId
  );

  validatePixTransaction(tx, payment);

  if (payment.provider_payment_id &&
      tx.id !== payment.provider_payment_id) {
    throw new Error("Transaction mismatch");
  }

  await persistProviderReference(env, payment, tx);

  if (tx.status !== "paid") {
    return {
      paid: false,
      status: tx.status,
      provider_payment_id: tx.id
    };
  }

  const paidAt = new Date(tx.paid_at);

  if (!tx.paid_at || !Number.isFinite(paidAt.getTime())) {
    throw new Error("Invalid payment date");
  }

  await env.DB.batch([
    env.DB.prepare(`
      UPDATE payments
      SET status = 'paid',
          paid_at = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      AND status = 'pending'
    `).bind(paidAt.toISOString(), payment.id),

    env.DB.prepare(`
      UPDATE orders
      SET status = 'paid'
      WHERE id = ?
      AND status = 'pending'
      AND EXISTS (
        SELECT 1 FROM payments
        WHERE id = ?
        AND order_id = orders.id
        AND amount_cents = orders.total_cents
        AND status = 'paid'
      )
    `).bind(payment.order_id, payment.id)
  ]);

  const order = await env.DB.prepare(
    "SELECT status FROM orders WHERE id = ?"
  ).bind(payment.order_id).first();

  if(order?.status === "paid") { try { await fulfill(env,payment.order_id); } catch { console.error("FACTORY_DELIVERY_RETRY"); } }
  return {
    paid: order?.status === "paid",
    order_id: payment.order_id,
    status: order?.status
  };
}
