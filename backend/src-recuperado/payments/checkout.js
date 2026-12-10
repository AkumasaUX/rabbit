import { isIndexUpdating } from "../admin/updating.js";
import { premiumPurchaseBlocked } from "../premium-review.js";
import {snapshotFor, FactoryConfigError} from "../factory.js";
import {
  consultPix,
  createPix,
  describeTichuPayError,
  validatePixTransaction
} from "./tichupay.js";
import { confirmPayment } from "./status.js";

const IDEMPOTENCY_KEY =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function uuidFromBytes(source) {
  const bytes = Uint8Array.from(source.slice(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = [...bytes]
    .map(value => value.toString(16).padStart(2, "0"))
    .join("");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20)
  ].join("-");
}

async function stableUuid(label, userId, key) {
  const input = new TextEncoder().encode(
    `rabbitahead:${label}:${userId}:${key}`
  );
  const digest = await crypto.subtle.digest("SHA-256", input);
  return uuidFromBytes(new Uint8Array(digest));
}

export async function deriveCheckoutIds(userId, key) {
  return {
    orderId: await stableUuid("order", userId, key),
    paymentId: await stableUuid("payment", userId, key)
  };
}

function cartMatches(existing, ids, body) {
  const stored=existing.items.map(item=>item.product_id).sort();
  const requested=[...ids].sort();
  const total=existing.items.reduce((sum,item)=>sum+item.price_cents,0);
  if(stored.length!==requested.length || stored.some((id,i)=>id!==requested[i]) || total!==existing.payment.order_total_cents || total!==existing.payment.amount_cents) return false;
  for(const row of existing.snapshots){
    const version=body.customization_versions?.[row.product_id];
    if(version!==undefined && version!==row.template_id)return false;
    const input=body.customizations?.[row.product_id];
    if(!input||typeof input!=='object'||Array.isArray(input))return false;
    const saved=JSON.parse(row.config);
    for(const [key,value] of Object.entries(input))if(!Object.hasOwn(saved,key)||saved[key]!==value)return false;
  }
  // An existing checkout is immutable, even if the catalog has since changed.
  for(const id of ids)if(Object.hasOwn(body.customizations||{},id)&&!existing.snapshots.some(row=>row.product_id===id))return false;
  return true;
}

async function loadExistingCheckout(env, userId, orderId) {
  const payment = await env.DB.prepare(`
    SELECT p.*,
           o.total_cents AS order_total_cents,
           o.status AS order_status
    FROM orders o
    JOIN payments p ON p.order_id = o.id
    WHERE o.id = ?
    AND o.user_id = ?
    AND p.provider = 'tichupay'
    LIMIT 1
  `).bind(orderId, userId).first();

  if (!payment) {
    return null;
  }

  const result = await env.DB.prepare(`
    SELECT product_id, price_cents
    FROM order_items
    WHERE order_id = ?
    ORDER BY product_id
  `).bind(orderId).all();

  const snapshots = await env.DB.prepare(`SELECT product_id, template_id, config FROM factory_snapshots WHERE order_id=?`).bind(orderId).all();
  return { payment, items: result?.results ?? [], snapshots: snapshots?.results ?? [] };
}

async function persistTransaction(env, paymentId, tx) {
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
    paymentId,
    tx.id
  ).run();
}

function paymentResponse({
  orderId,
  paymentId,
  total,
  tx,
  replayed,
  reconciled
}) {
  return {
    success: true,
    order_id: orderId,
    payment_id: paymentId,
    total_cents: total,
    status: tx.status,
    paid: tx.status === "paid",
    pix_code: tx.pix_copia_cola,
    qr_code: tx.qr_code_base64,
    expires_at: tx.expires_at,
    replayed,
    reconciled
  };
}

function hasReusablePix(payment) {
  if (!payment.provider_payment_id ||
      !payment.pix_code ||
      !payment.qr_code ||
      !payment.expires_at) {
    return false;
  }

  const expiresAt = new Date(payment.expires_at).getTime();

  return Number.isFinite(expiresAt) &&
    expiresAt > Date.now() + 120000;
}

export async function checkout(request, env, user) {
  const headers = { "Cache-Control": "no-store" };

  if (env.TICHUPAY_AMOUNT_UNIT !== "BRL") {
    return Response.json(
      { error: "Payments not enabled" },
      { status: 503, headers }
    );
  }

  const idempotencyKey = request.headers.get(
    "Idempotency-Key"
  );

  if (!IDEMPOTENCY_KEY.test(idempotencyKey || "")) {
    return Response.json(
      { error: "Valid Idempotency-Key required" },
      { status: 400, headers }
    );
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON" },
      { status: 400, headers }
    );
  }

  if (!Array.isArray(body?.product_ids) ||
      body.product_ids.length === 0 ||
      body.product_ids.length > 20 ||
      body.product_ids.some(id =>
        typeof id !== "string" || id.length > 100
      )) {
    return Response.json(
      { error: "Invalid products" },
      { status: 400, headers }
    );
  }

  const ids = [...new Set(body.product_ids)];
  const quantities=body.quantities;
  if(quantities!==undefined && (!quantities || typeof quantities!=="object" || Array.isArray(quantities) || Object.keys(quantities).length!==ids.length || ids.some(id=>!Object.hasOwn(quantities,id)||!Number.isSafeInteger(quantities[id])||quantities[id]<1||quantities[id]>20))) return Response.json({error:"Invalid quantities"},{status:400,headers});
  const qty=id=>quantities?.[id]??1;
  const expanded=ids.flatMap(id=>Array(qty(id)).fill(id));
  if(expanded.length>20)return Response.json({error:"Maximo de 20 unidades por pedido"},{status:400,headers});
  const quote = body.expected_prices;
  if (quote !== undefined && (!quote || typeof quote !== "object" || Array.isArray(quote) || Object.keys(quote).length !== ids.length || ids.some(id => !Object.hasOwn(quote,id) || !Number.isSafeInteger(quote[id]) || quote[id] <= 0))) {
    return Response.json({error:"Invalid expected_prices"},{status:400,headers});
  }
  const priceChanged = () => Response.json({error:"PRICE_CHANGED: revise os valores do carrinho"},{status:409,headers});
  const matchesQuote = rows => quote === undefined || rows.every(row => quote[row.product_id ?? row.id] === row.price_cents);
  for(const field of ['customizations','customization_versions']){
    const value=body[field];
    if(value!==undefined && (!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(id=>!ids.includes(id))))return Response.json({error:'Personalização inválida'},{status:400,headers});
  }
  const {orderId,paymentId}=await deriveCheckoutIds(user.id,idempotencyKey);
  const externalId="rabbit-"+orderId;
  let existing=await loadExistingCheckout(env,user.id,orderId);
  let products=[],total;
  if(existing){
    if(!cartMatches(existing,expanded,body))return Response.json({error:'Idempotency-Key already used'},{status:409,headers});
    if(!matchesQuote(existing.items))return priceChanged();
    total=existing.payment.order_total_cents;
  }else{
    if(body.product_ids.length!==1 || expanded.length!==1) return Response.json({error:"Escolha um produto e uma unidade por compra"},{status:400,headers});
    for (const id of ids) {
      if(await premiumPurchaseBlocked(env,id)) return Response.json({error:"Entregavel em revisao; venda indisponivel"},{status:409,headers});
      if(await isIndexUpdating(env,id)) return Response.json({error:"INDEX_ATUALIZANDO: este Index esta sendo atualizado. Compra indisponivel no momento."},{status:409,headers});
      const product = await env.DB.prepare(`
        SELECT p.id, p.name, p.price_cents
        FROM products p JOIN categories c ON c.id=p.category_id
        WHERE p.id=? AND p.active=1 AND c.active=1
      `).bind(id).first();
      if (!product || !Number.isSafeInteger(product.price_cents) || product.price_cents<=0) return Response.json({error:'Product unavailable'},{status:400,headers});
      if(!matchesQuote([product]))return priceChanged();
      try {
        product.snapshot=await snapshotFor(env,id,body.customizations?.[id],{requireVersion:true,expectedVersion:body.customization_versions?.[id]});
      }catch(error){
        if(error instanceof FactoryConfigError)return Response.json({error:'Personalização inválida: '+error.message},{status:400,headers});
        console.error('FACTORY_SNAPSHOT_FAILURE',error?.name||'Error');return Response.json({error:'Modelo temporariamente indisponível'},{status:503,headers});
      }
      if(product.snapshot&&!Object.hasOwn(body.customizations||{},id))return Response.json({error:'Confirme a personalização'},{status:400,headers});
      if(!product.snapshot&&Object.hasOwn(body.customizations||{},id))return Response.json({error:'Personalização inválida: modelo indisponível'},{status:400,headers});
      if(qty(id)>1){
        if(product.snapshot)return Response.json({error:"Modelo hospedado: apenas uma unidade por pedido"},{status:400,headers});
        const file=await env.DB.prepare("SELECT 1 AS has_file FROM product_versions WHERE product_id=? LIMIT 1").bind(id).first();
        if(!file)return Response.json({error:"Arquivo ZIP indisponivel"},{status:409,headers});
      }
      products.push(product);
    }
    total=products.reduce((sum,p)=>sum+p.price_cents*qty(p.id),0);
  }
  if(!Number.isSafeInteger(total)||total<=0)return Response.json({error:'Invalid total'},{status:400,headers});

  if (!existing) {
    const statements = [
      env.DB.prepare(`
        INSERT INTO orders
        (id, user_id, total_cents, status)
        VALUES (?, ?, ?, 'pending')
      `).bind(orderId, user.id, total)
    ];

    for (const product of products) for(let unit=0;unit<qty(product.id);unit++) {
      statements.push(
        env.DB.prepare(`
          INSERT INTO order_items
          (id, order_id, product_id, price_cents)
          VALUES (?, ?, ?, ?)
        `).bind(
          crypto.randomUUID(),
          orderId,
          product.id,
          product.price_cents
        )
      );
    }

    for(const product of products) if(product.snapshot) statements.push(env.DB.prepare('INSERT INTO factory_snapshots(order_id,product_id,template_id,config) VALUES(?,?,?,?)').bind(orderId,product.id,product.snapshot.template_id,product.snapshot.config));
    statements.push(
      env.DB.prepare(`
        INSERT INTO payments
        (id, order_id, provider, external_id,
         amount_cents, status)
        VALUES (?, ?, 'tichupay', ?, ?, 'pending')
      `).bind(
        paymentId,
        orderId,
        externalId,
        total
      )
    );

    try {
      await env.DB.batch(statements);
    } catch (error) {
      existing = await loadExistingCheckout(
        env,
        user.id,
        orderId
      );

      if (!existing ||
          !cartMatches(existing, expanded, body)) {
        throw error;
      }
      if(!matchesQuote(existing.items))return priceChanged();
      total=existing.payment.order_total_cents;
    }
  }

  if (existing?.payment.order_status === "paid") {
    return Response.json({
      success: true,
      order_id: orderId,
      payment_id: existing.payment.id,
      total_cents: total,
      status: "paid",
      paid: true,
      replayed: true,
      reconciled: false
    }, { status: 200, headers });
  }

  if (existing && hasReusablePix(existing.payment)) {
    return Response.json({
      success: true,
      order_id: orderId,
      payment_id: existing.payment.id,
      total_cents: total,
      status: "pending",
      paid: false,
      pix_code: existing.payment.pix_code,
      qr_code: existing.payment.qr_code,
      expires_at: existing.payment.expires_at,
      replayed: true,
      reconciled: false
    }, { status: 200, headers });
  }

  const payment = {
    id: paymentId,
    order_id: orderId,
    amount_cents: total,
    external_id: externalId,
    provider_payment_id:
      existing?.payment.provider_payment_id ?? null
  };
  let tx;
  let reconciled = false;

  try {
    tx = await createPix(env, {
      amount_cents: total,
      description: "Pedido RabbitAhead " + orderId.slice(0, 8),
      external_id: externalId,
      webhook_url:
        "https://rabbitahead-api.marcianokaue4.workers.dev/webhooks/tichupay"
    });
  } catch (createError) {
    console.error(
      "PIX_CREATE_ERROR",
      JSON.stringify(describeTichuPayError(createError))
    );

    try {
      tx = await consultPix(env, externalId);
      validatePixTransaction(tx, payment, {
        requirePix: tx?.status === "pending"
      });
      reconciled = true;
      console.log("PIX_RECONCILED", JSON.stringify({
        orderId,
        status: tx.status,
        hasProviderId: Boolean(tx.id)
      }));
    } catch (reconcileError) {
      console.error(
        "PIX_RECONCILE_ERROR",
        JSON.stringify(describeTichuPayError(reconcileError))
      );
      return Response.json({
        error: "Payment creation not confirmed",
        order_id: orderId
      }, { status: 503, headers });
    }
  }

  if (payment.provider_payment_id &&
      tx.id !== payment.provider_payment_id) {
    console.error("PIX_PROVIDER_ID_MISMATCH", JSON.stringify({
      orderId
    }));
    return Response.json({
      error: "Payment reconciliation conflict",
      order_id: orderId
    }, { status: 503, headers });
  }

  await persistTransaction(env, paymentId, tx);

  if (tx.status === "paid") {
    const confirmed = await confirmPayment(env, {
      ...payment,
      provider_payment_id: tx.id
    });

    if (!confirmed.paid) {
      return Response.json({
        error: "Payment verification unavailable",
        order_id: orderId
      }, { status: 503, headers });
    }
  }

  if (tx.status !== "pending" && tx.status !== "paid") {
    return Response.json({
      error: "Payment is not payable",
      order_id: orderId,
      status: tx.status
    }, { status: 409, headers });
  }

  return Response.json(paymentResponse({
    orderId,
    paymentId,
    total,
    tx,
    replayed: Boolean(existing),
    reconciled
  }), {
    status: existing ? 200 : 201,
    headers
  });
}
