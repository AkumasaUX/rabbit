// V6.9.0 - Estoque de contas: vitrine publica, compra (PIX) e entrega ao cliente.
import { getSession } from "../auth/session.js";
import { allowAttempt } from "../auth/limits.js";
import { deriveCheckoutIds } from "../payments/checkout.js";
import { confirmPayment } from "../payments/status.js";
import {
  consultPix,
  createPix,
  describeTichuPayError,
  validatePixTransaction
} from "../payments/tichupay.js";
import {
  MAX_QTY,
  RESERVE_MS,
  allocate,
  bearer,
  countAvailable,
  effectiveStatus,
  finalizeOrder,
  json,
  nowIso,
  parseLabels,
  releaseExpired,
  releaseUserPending,
  splitFields
} from "./lib.js";

import { parseStockInput } from "./authorized-import.js";
import { authorizedPdf } from "./pdf.js";
import { validateOriginalPdf } from "./pdf-import.js";

function authorizedLine(data) {
  try {
    if (typeof data !== "string" || /[\r\n]/.test(data)) return null;
    const parsed = parseStockInput(data, "linhas");
    return parsed.records.length === 1 ? parsed.records[0] : null;
  } catch { return null; }
}

const IDEMPOTENCY_KEY =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

async function listOffers(env) {
  const now = nowIso();
  const rows = await env.DB.prepare(`
    SELECT f.id, f.platform, f.name, f.description, f.price_cents,
           f.max_per_order, f.image_url, f.field_labels,
           (SELECT COUNT(*) FROM stock_items s LEFT JOIN orders o ON o.id=s.order_id
            WHERE s.offer_id=f.id AND ${effectiveStatus(now)}='available') AS available
    FROM stock_offers f
    WHERE f.active=1
    ORDER BY f.platform COLLATE NOCASE, f.sort_order, f.price_cents, f.name
  `).all();

  return rows.results.map(row => ({
    id: row.id,
    platform: row.platform,
    name: row.name,
    description: row.description,
    price_cents: row.price_cents,
    image_url: row.image_url,
    labels: parseLabels(row.field_labels),
    available: row.available,
    max_per_order: Math.min(row.max_per_order, MAX_QTY, row.available)
  }));
}

async function loadExisting(env, userId, orderId) {
  const row = await env.DB.prepare(`
    SELECT so.offer_id, so.quantity, so.unit_price_cents, so.offer_name, so.platform,
           o.status AS order_status, o.total_cents,
           p.id AS payment_id, p.provider_payment_id, p.pix_code, p.qr_code, p.expires_at,
           p.amount_cents, p.external_id
    FROM stock_orders so
    JOIN orders o ON o.id=so.order_id
    JOIN payments p ON p.order_id=o.id AND p.provider='tichupay'
    WHERE so.order_id=? AND o.user_id=?
    LIMIT 1
  `).bind(orderId, userId).first();
  return row ?? null;
}

function hasReusablePix(p) {
  if (!p.provider_payment_id || !p.pix_code || !p.qr_code || !p.expires_at) return false;
  const expires = new Date(p.expires_at).getTime();
  return Number.isFinite(expires) && expires > Date.now() + 120000;
}

async function persistTransaction(env, paymentId, tx) {
  await env.DB.prepare(`
    UPDATE payments
    SET provider_payment_id=?,
        pix_code=COALESCE(?, pix_code),
        qr_code=COALESCE(?, qr_code),
        expires_at=COALESCE(?, expires_at),
        updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND provider='tichupay'
      AND (provider_payment_id IS NULL OR provider_payment_id=?)
  `).bind(
    tx.id, tx.pix_copia_cola ?? null, tx.qr_code_base64 ?? null,
    tx.expires_at ?? null, paymentId, tx.id
  ).run();
}

// Remove um pedido que nunca chegou a gerar PIX (ex.: estoque acabou no meio da compra).
async function discardUnpaidOrder(env, orderId) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE stock_items SET status='available', order_id=NULL, reserved_until=NULL
                    WHERE order_id=? AND status='reserved'`).bind(orderId),
    env.DB.prepare("DELETE FROM payments WHERE order_id=? AND status='pending' AND provider_payment_id IS NULL").bind(orderId),
    env.DB.prepare(`DELETE FROM stock_orders WHERE order_id=?
                    AND NOT EXISTS(SELECT 1 FROM payments WHERE order_id=?)`).bind(orderId, orderId),
    env.DB.prepare(`DELETE FROM orders WHERE id=? AND status='pending'
                    AND NOT EXISTS(SELECT 1 FROM payments WHERE order_id=?)`).bind(orderId, orderId)
  ]);
}

async function checkout(request, env, user) {
  if (env.TICHUPAY_AMOUNT_UNIT !== "BRL") return json({ error: "Payments not enabled" }, 503);

  const idempotencyKey = request.headers.get("Idempotency-Key");
  if (!IDEMPOTENCY_KEY.test(idempotencyKey || "")) {
    return json({ error: "Valid Idempotency-Key required" }, 400);
  }

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const offerId = body?.offer_id;
  const quantity = body?.quantity;
  if (typeof offerId !== "string" || offerId.length > 100 ||
      !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) {
    return json({ error: `Escolha de 1 a ${MAX_QTY} contas` }, 400);
  }

  // Prefixo proprio: a mesma Idempotency-Key nunca colide com o checkout de produtos.
  const { orderId, paymentId } = await deriveCheckoutIds(user.id, "stock:" + idempotencyKey);
  const externalId = "rabbit-" + orderId;

  let existing = await loadExisting(env, user.id, orderId);
  const isReplay = Boolean(existing);

  if (existing) {
    if (existing.offer_id !== offerId || existing.quantity !== quantity) {
      return json({ error: "Idempotency-Key already used" }, 409);
    }
  } else {
    const offer = await env.DB.prepare(
      "SELECT * FROM stock_offers WHERE id=? AND active=1"
    ).bind(offerId).first();
    if (!offer) return json({ error: "Catálogo indisponível" }, 404);
    if (quantity > offer.max_per_order) {
      return json({ error: `Máximo de ${offer.max_per_order} contas por compra` }, 400);
    }

    const total = offer.price_cents * quantity;
    if (!Number.isSafeInteger(total) || total <= 0) return json({ error: "Invalid total" }, 400);

    await releaseExpired(env);
    const available = await countAvailable(env, offerId);
    if (available < quantity) {
      return json({ error: "Estoque insuficiente", available }, 409);
    }

    await releaseUserPending(env, user.id, orderId);

    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO orders (id, user_id, total_cents, status) VALUES (?, ?, ?, 'pending')")
          .bind(orderId, user.id, total),
        env.DB.prepare(`INSERT INTO stock_orders
          (order_id, offer_id, quantity, unit_price_cents, platform, offer_name, field_labels, separator)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(orderId, offer.id, quantity, offer.price_cents, offer.platform, offer.name,
                offer.field_labels, offer.separator),
        env.DB.prepare(`INSERT INTO payments (id, order_id, provider, external_id, amount_cents, status)
          VALUES (?, ?, 'tichupay', ?, ?, 'pending')`)
          .bind(paymentId, orderId, externalId, total)
      ]);
    } catch (error) {
      existing = await loadExisting(env, user.id, orderId);
      if (!existing || existing.offer_id !== offerId || existing.quantity !== quantity) throw error;
    }
    existing = await loadExisting(env, user.id, orderId);
  }

  // Reserva as contas (ou completa a reserva em uma repeticao da mesma compra).
  if (existing.order_status !== "paid") {
    const state = await allocate(env, orderId);
    if (state.assigned < state.quantity) {
      if (!existing.provider_payment_id) {
        await discardUnpaidOrder(env, orderId);
        return json({ error: "Estoque insuficiente", available: await countAvailable(env, offerId) }, 409);
      }
      return json({ error: "Reserva expirada. Faça um novo pedido.", order_id: orderId }, 409);
    }
    await env.DB.prepare(
      "UPDATE stock_items SET reserved_until=? WHERE order_id=? AND status='reserved'"
    ).bind(new Date(Date.now() + RESERVE_MS).toISOString(), orderId).run();
  }

  const base = {
    success: true,
    order_id: orderId,
    payment_id: existing.payment_id,
    total_cents: existing.total_cents,
    quantity: existing.quantity,
    platform: existing.platform,
    offer_name: existing.offer_name
  };

  if (existing.order_status === "paid") {
    await finalizeOrder(env, orderId);
    return json({ ...base, status: "paid", paid: true, replayed: true });
  }

  if (hasReusablePix(existing)) {
    return json({
      ...base, status: "pending", paid: false,
      pix_code: existing.pix_code, qr_code: existing.qr_code,
      expires_at: existing.expires_at, replayed: true
    });
  }

  const payment = {
    id: existing.payment_id,
    order_id: orderId,
    amount_cents: existing.total_cents,
    external_id: externalId,
    provider_payment_id: existing.provider_payment_id ?? null
  };

  let tx;
  try {
    tx = await createPix(env, {
      amount_cents: existing.total_cents,
      description: "Contas RabbitAhead " + orderId.slice(0, 8),
      external_id: externalId,
      webhook_url: "https://rabbitahead-api.marcianokaue4.workers.dev/webhooks/tichupay"
    });
  } catch (createError) {
    console.error("STOCK_PIX_CREATE_ERROR", JSON.stringify(describeTichuPayError(createError)));
    try {
      tx = await consultPix(env, externalId);
      validatePixTransaction(tx, payment, { requirePix: tx?.status === "pending" });
    } catch (reconcileError) {
      console.error("STOCK_PIX_RECONCILE_ERROR", JSON.stringify(describeTichuPayError(reconcileError)));
      return json({ error: "Payment creation not confirmed", order_id: orderId }, 503);
    }
  }

  if (payment.provider_payment_id && tx.id !== payment.provider_payment_id) {
    return json({ error: "Payment reconciliation conflict", order_id: orderId }, 503);
  }

  await persistTransaction(env, existing.payment_id, tx);

  if (tx.status === "paid") {
    const confirmed = await confirmPayment(env, { ...payment, provider_payment_id: tx.id });
    if (!confirmed.paid) return json({ error: "Payment verification unavailable", order_id: orderId }, 503);
    await finalizeOrder(env, orderId);
  }

  if (tx.status !== "pending" && tx.status !== "paid") {
    return json({ error: "Payment is not payable", order_id: orderId, status: tx.status }, 409);
  }

  return json({
    ...base,
    status: tx.status,
    paid: tx.status === "paid",
    pix_code: tx.pix_copia_cola,
    qr_code: tx.qr_code_base64,
    expires_at: tx.expires_at,
    replayed: isReplay
  }, isReplay ? 200 : 201);
}

async function myOrders(env, user, cursor) {
  let anchor = null;
  if (cursor) {
    anchor = await env.DB.prepare(`SELECT o.created_at, o.id FROM orders o JOIN stock_orders so ON so.order_id=o.id WHERE o.id=? AND o.user_id=?`).bind(cursor,user.id).first();
    if (!anchor) return null;
  }
  const where = anchor ? " AND (o.created_at < ? OR (o.created_at = ? AND o.id < ?))" : "";
  const args = anchor ? [user.id,anchor.created_at,anchor.created_at,anchor.id] : [user.id];
  const orders = await env.DB.prepare(`
    SELECT so.order_id, so.quantity, so.unit_price_cents, so.platform, so.offer_name,
           so.field_labels, so.separator, o.status, o.total_cents, o.created_at
    FROM stock_orders so JOIN orders o ON o.id=so.order_id
    WHERE o.user_id=?${where}
    ORDER BY o.created_at DESC, o.id DESC
    LIMIT 31
  `).bind(...args).all();

  const result = [];
  for (const order of orders.results.slice(0,30)) {
    const labels = parseLabels(order.field_labels);
    const entry = {
      order_id: order.order_id,
      created_at: order.created_at,
      status: order.status === "paid" ? "paid" : "pending",
      platform: order.platform,
      offer_name: order.offer_name,
      quantity: order.quantity,
      unit_price_cents: order.unit_price_cents,
      total_cents: order.total_cents,
      labels,
      accounts: []
    };

    if (order.status === "paid") {
      await finalizeOrder(env, order.order_id);
      const items = await env.DB.prepare(`
        SELECT id, data, (SELECT filename FROM stock_pdf_files WHERE item_id=stock_items.id) AS pdf_name FROM stock_items
        WHERE order_id=? AND status='sold'
        ORDER BY rowid
      `).bind(order.order_id).all();
      entry.accounts = items.results.map(item => {
        if(item.pdf_name)return {id:item.id,kind:"pdf",filename:item.pdf_name,data:null,fields:[]};
        const data = authorizedLine(item.data);
        return data ? {id:item.id, data, fields:splitFields(data,labels,order.separator)} : {id:item.id, data:null, fields:[]};
      });
    }
    entry.delivered = entry.accounts.length;
    result.push(entry);
  }
  return {orders:result, next_cursor:orders.results.length > 30 ? result.at(-1).order_id : null};
}

async function download(env, user, orderId) {
  const order = await env.DB.prepare(`
    SELECT so.platform, so.offer_name FROM stock_orders so
    JOIN orders o ON o.id=so.order_id
    WHERE so.order_id=? AND o.user_id=? AND o.status='paid'
  `).bind(orderId, user.id).first();
  if (!order) return json({ error: "Pedido não encontrado" }, 404);

  await finalizeOrder(env, orderId);
  const items = await env.DB.prepare(
    "SELECT data FROM stock_items WHERE order_id=? AND status='sold' AND NOT EXISTS(SELECT 1 FROM stock_pdf_files f WHERE f.item_id=stock_items.id) ORDER BY rowid"
  ).bind(orderId).all();

  const slug = order.platform.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "contas";
  const lines = items.results.map(i => authorizedLine(i.data)).filter(Boolean);
  if (!lines.length) return json({error:"Nenhum registro autorizado disponível"}, 409);
  await env.DB.prepare(`UPDATE stock_items SET delivered_at=COALESCE(delivered_at, ?), download_count=download_count+1
    WHERE order_id=? AND status='sold' AND NOT EXISTS(SELECT 1 FROM stock_pdf_files f WHERE f.item_id=stock_items.id)`).bind(nowIso(), orderId).run();
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="contas-${slug}-${orderId.slice(0, 8)}.txt"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

const VERIFY_FULL_MAX = 8 * 1024 * 1024;
const PDF_HEADERS = id => ({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="material-${id}.pdf"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });

// Entrega efetiva: a primeira entrega de bytes ao comprador grava delivered_at (o trigger registra a movimentacao).
async function markDelivered(env, orderId, itemId) {
  await env.DB.prepare(`UPDATE stock_items SET delivered_at=COALESCE(delivered_at, ?), download_count=download_count+1
    WHERE id=? AND order_id=? AND status='sold'`).bind(nowIso(), itemId, orderId).run();
}

async function downloadPdf(env,user,orderId,itemId){
  const order=await env.DB.prepare(`SELECT so.order_id FROM stock_orders so JOIN orders o ON o.id=so.order_id WHERE so.order_id=? AND o.user_id=? AND o.status='paid'`).bind(orderId,user.id).first();
  if(!order)return json({error:'Pedido não encontrado'},404);
  await finalizeOrder(env,orderId);
  const item=await env.DB.prepare("SELECT s.data,f.filename,f.original_pdf,f.sha256,f.storage,f.r2_key,f.size_bytes FROM stock_items s LEFT JOIN stock_pdf_files f ON f.item_id=s.id WHERE s.id=? AND s.order_id=? AND s.status='sold'").bind(itemId,orderId).first();
  if(!item)return json({error:'Unidade não encontrada'},404);
  if(item.filename){
    const payment=await env.DB.prepare("SELECT 1 AS ok FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.order_id=? AND p.provider='tichupay' AND p.status='paid' AND p.amount_cents=o.total_cents LIMIT 1").bind(orderId).first();
    if(!payment)return json({error:'Pagamento não confirmado'},409);
    if(item.storage==='r2'){
      if(!env.STORAGE)return json({error:'Armazenamento indisponível'},503);
      const object=await env.STORAGE.get(item.r2_key);
      if(!object)return json({error:'Arquivo não encontrado no armazenamento'},409);
      if(object.size!==item.size_bytes||object.customMetadata?.sha256!==item.sha256)return json({error:'Integridade do PDF não confirmada'},409);
      // Ate 8 MiB: confere o SHA-256 do conteudo antes de entregar. Acima disso o arquivo e transmitido em fluxo;
      // valem o tamanho e o hash registrados na importacao.
      if(object.size<=VERIFY_FULL_MAX){
        const bytes=new Uint8Array(await new Response(object.body).arrayBuffer());
        const digest=await crypto.subtle.digest('SHA-256',bytes);
        const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
        if(hash!==item.sha256)return json({error:'Integridade do PDF não confirmada'},409);
        await markDelivered(env,orderId,itemId);
        return new Response(bytes,{headers:{...PDF_HEADERS(itemId),'Content-Length':String(bytes.length)}});
      }
      await markDelivered(env,orderId,itemId);
      return new Response(object.body,{headers:{...PDF_HEADERS(itemId),'Content-Length':String(object.size)}});
    }
    const bytes=new TextEncoder().encode(item.original_pdf);
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==item.sha256)return json({error:'Integridade do PDF não confirmada'},409);
    try{validateOriginalPdf(bytes);}catch{return json({error:'PDF não autorizado'},409);}
    await markDelivered(env,orderId,itemId);
    return new Response(bytes,{headers:PDF_HEADERS(itemId)});
  }
  const data=authorizedLine(item.data);
  if(!data)return json({error:'Registro não autorizado'},409);
  await markDelivered(env,orderId,itemId);
  return new Response(authorizedPdf(data),{headers:PDF_HEADERS(itemId)});
}

export async function stockRoute(request, env, path) {
  if (path === "/stock/offers" && request.method === "GET") {
    return json({ offers: await listOffers(env) });
  }

  const user = await getSession(env, bearer(request));
  if (!user) return json({ error: "Unauthorized" }, 401);
  if (user.role !== "customer") return json({ error: "Access denied" }, 403);

  if (path === "/stock/checkout" && request.method === "POST") {
    if (!(await allowAttempt(env, "stock-checkout:" + user.id, 10))) {
      return json({ error: "Too many requests" }, 429);
    }
    return await checkout(request, env, user);
  }

  if (path === "/stock/mine" && request.method === "GET") {
    const cursor = new URL(request.url).searchParams.get("cursor");
    if (cursor && !/^[a-f0-9-]{36}$/i.test(cursor)) return json({error:"Cursor inválido"},400);
    const page = await myOrders(env,user,cursor);
    return page ? json(page) : json({error:"Página não encontrada"},404);
  }

  const pdfIds=path.match(/^\/stock\/mine\/([a-f0-9-]{36})\/pdf\/([a-f0-9]{32}|[a-f0-9-]{36})$/i);
  if(pdfIds && request.method==='GET')return await downloadPdf(env,user,pdfIds[1],pdfIds[2]);

  const orderId = path.match(/^\/stock\/mine\/([a-f0-9-]{36})\/download$/)?.[1];
  if (orderId && request.method === "GET") return await download(env, user, orderId);

  return json({ error: "Not found" }, 404);
}
