// V6.9.0 - Estoque de contas: rotas do admin (catalogos, importacao em massa, estoque, pedidos).
import {
  MAX_QTY,
  effectiveStatus,
  finalizeOrder,
  fingerprint,
  formatAuthorizedList,
  json,
  nowIso,
  offerCounters,
  parseLabels,
  releaseExpired
} from "./lib.js";
import { stockHistory, stockMovements, stockOverview } from "./ledger.js";
import { parseStockInput } from "./authorized-import.js";
import { importOriginalPdf, purgeOrphanPdfObjects } from "./pdf-import.js";

const STATUSES = new Set(["available", "reserved", "sold", "void"]);
const ID = /^[a-zA-Z0-9-]{1,64}$/;
const CHUNK = 100; // linhas por instrucao SQL (uma unica consulta por bloco)

async function audit(env, user, action, details) {
  await env.DB.prepare(
    "INSERT INTO audit_logs (id, user_id, action, details) VALUES (?, ?, ?, ?)"
  ).bind(crypto.randomUUID(), user.id, action, JSON.stringify(details)).run();
}

function cleanText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : null;
}

// Valida os campos de um catalogo. Em edicao (partial) so valida o que foi enviado.
function parseOffer(body, partial) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Dados inválidos" };
  const out = {};
  const has = key => Object.hasOwn(body, key);

  if (!partial || has("platform")) {
    const v = cleanText(body.platform, 40);
    if (!v) return { error: "Informe a categoria do produto" };
    out.platform = v;
  }
  if (!partial || has("name")) {
    const v = cleanText(body.name, 150);
    if (!v || v.length < 2) return { error: "Informe o nome do produto" };
    out.name = v;
  }
  if (has("description")) {
    const v = cleanText(body.description, 5000);
    if (v === null) return { error: "Descrição inválida" };
    out.description = v;
  }
  if (!partial || has("price_cents")) {
    if (!Number.isInteger(body.price_cents) || body.price_cents < 1 || body.price_cents > 100000000) {
      return { error: "Preço por unidade inválido" };
    }
    out.price_cents = body.price_cents;
  }
  if (has("max_per_order")) {
    if (!Number.isInteger(body.max_per_order) || body.max_per_order < 1 || body.max_per_order > MAX_QTY) {
      return { error: `Máximo por compra deve ficar entre 1 e ${MAX_QTY}` };
    }
    out.max_per_order = body.max_per_order;
  }
  if (has("field_labels")) {
    if (!Array.isArray(body.field_labels)) return { error: "Colunas inválidas" };
    out.field_labels = JSON.stringify(parseLabels(body.field_labels));
  }
  if (has("separator")) {
    const v = typeof body.separator === "string" ? body.separator : "";
    if (v.length < 1 || v.length > 3 || /\s/.test(v)) return { error: "Separador inválido (1 a 3 caracteres, sem espaço)" };
    out.separator = v;
  }
  if (has("image_url")) {
    if (body.image_url === null || body.image_url === "") out.image_url = null;
    else {
      let url;
      try { url = new URL(body.image_url); } catch { return { error: "Link da imagem inválido" }; }
      if (url.protocol !== "https:" || String(body.image_url).length > 2048) return { error: "A imagem precisa ser um link HTTPS" };
      out.image_url = url.href;
    }
  }
  if (has("sort_order")) {
    if (!Number.isInteger(body.sort_order) || Math.abs(body.sort_order) > 100000) return { error: "Ordem inválida" };
    out.sort_order = body.sort_order;
  }
  if (has("active")) {
    if (typeof body.active !== "boolean") return { error: "Status inválido" };
    out.active = body.active ? 1 : 0;
  }
  return { data: out };
}

function idList(value, max = 500) {
  if (!Array.isArray(value) || value.length === 0 || value.length > max) return null;
  if (value.some(v => typeof v !== "string" || !ID.test(v))) return null;
  return [...new Set(value)];
}

async function listOffers(env) {
  await releaseExpired(env);
  const offers = await env.DB.prepare(
    "SELECT * FROM stock_offers ORDER BY platform COLLATE NOCASE, sort_order, created_at DESC"
  ).all();
  const counters = await offerCounters(env);
  return offers.results.map(offer => ({
    ...offer,
    active: Boolean(offer.active),
    field_labels: parseLabels(offer.field_labels),
    stock: counters.get(offer.id) ?? { available: 0, reserved: 0, sold: 0, void: 0, delivered: 0 }
  }));
}

async function importItems(env, user, offerId, request) {
  const offer = await env.DB.prepare("SELECT id, name FROM stock_offers WHERE id=?").bind(offerId).first();
  if (!offer) return json({ error: "Catálogo não encontrado" }, 404);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (typeof body?.text !== "string" || body.text.length > 2_000_000) {
    return json({ error: "Cole registros autorizados (um por linha)" }, 400);
  }

  let parsed;
  try { parsed = parseStockInput(body.text, "linhas"); }
  catch (err) { return json({ error: "Lote inválido. Use apenas registros autorizados e identificadores únicos." }, 400); }
  if (!parsed.records.length) return json({ error: "Nenhum registro válido encontrado" }, 400);
  const rows = [];
  for (const line of parsed.records) {
    const key = line.split(" | ", 1)[0];
    rows.push({ d: line, k: key, f: await fingerprint(offerId, line) });
  }
  const statements = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    statements.push(env.DB.prepare(`
      INSERT OR IGNORE INTO stock_items (id, offer_id, data, fingerprint)
      SELECT lower(hex(randomblob(16))), ?, json_extract(j.value,'$.d'), json_extract(j.value,'$.f')
      FROM json_each(?) j
      WHERE NOT EXISTS (
        SELECT 1 FROM stock_items s WHERE s.offer_id=?
        AND upper(substr(s.data, 1, instr(s.data, ' | ') - 1))=upper(json_extract(j.value,'$.k'))
      )
    `).bind(offerId, JSON.stringify(rows.slice(i, i + CHUNK)), offerId));
  }
  const results = await env.DB.batch(statements);
  const added = results.reduce((sum, r) => sum + (r?.meta?.changes ?? 0), 0);
  const duplicates = rows.length - added;

  await audit(env, user, "stock.import", { offer_id: offerId, added, duplicates });

  return json({
    success: true,
    received: parsed.total,
    added,
    duplicates: duplicates + parsed.duplicates,
    too_long: 0,
    blank: 0
  });
}

async function listItems(env, offerId, url) {
  const status = url.searchParams.get("status") || "available";
  if (status !== "all" && !STATUSES.has(status)) return json({ error: "Status inválido" }, 400);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "100", 10) || 100, 1), 500);
  const offset = Math.max(parseInt(url.searchParams.get("offset") || "0", 10) || 0, 0);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);

  const eff = effectiveStatus(nowIso());
  const where = ["s.offer_id=?"];
  const args = [offerId];
  if (status !== "all") { where.push(`${eff}=?`); args.push(status); }
  if (q) {
    where.push("(s.data LIKE ? ESCAPE '\\' OR EXISTS(SELECT 1 FROM stock_pdf_files f WHERE f.item_id=s.id AND f.filename LIKE ? ESCAPE '\\'))");
    const pattern="%" + q.replace(/[\\%_]/g, c => "\\" + c) + "%"; args.push(pattern,pattern);
  }
  const clause = where.join(" AND ");

  const [rows, total] = await Promise.all([
    env.DB.prepare(`
      SELECT s.id, s.data, ${eff} AS status, s.order_id, s.created_at, s.sold_at, s.delivered_at, s.download_count, u.email AS buyer_email, (SELECT filename FROM stock_pdf_files WHERE item_id=s.id) AS pdf_name, (SELECT size_bytes FROM stock_pdf_files WHERE item_id=s.id) AS pdf_size
      FROM stock_items s
      LEFT JOIN orders o ON o.id=s.order_id
      LEFT JOIN users u ON u.id=o.user_id
      WHERE ${clause}
      ORDER BY s.rowid ASC
      LIMIT ? OFFSET ?
    `).bind(...args, limit, offset).all(),
    env.DB.prepare(`
      SELECT COUNT(*) AS total FROM stock_items s LEFT JOIN orders o ON o.id=s.order_id WHERE ${clause}
    `).bind(...args).first()
  ]);

  return json({ items: rows.results, total: total?.total ?? 0, limit, offset });
}

async function exportItems(env, offerId, url) {
  const status = url.searchParams.get("status") || "available";
  if (!STATUSES.has(status)) return json({ error: "Status inválido" }, 400);
  const rows = await env.DB.prepare(`
    SELECT s.data FROM stock_items s LEFT JOIN orders o ON o.id=s.order_id
    WHERE s.offer_id=? AND ${effectiveStatus(nowIso())}=? AND NOT EXISTS(SELECT 1 FROM stock_pdf_files f WHERE f.item_id=s.id)
    ORDER BY s.rowid
  `).bind(offerId, status).all();

  return new Response(formatAuthorizedList(rows.results.map(r => r.data), "\r\n") + (rows.results.length ? "\r\n" : ""), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="estoque-${status}.txt"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

// So apaga o que nunca foi para um cliente: disponivel, reserva vencida ou invalida sem pedido (historico de entregas fica).
const DELETABLE = `(status='available' OR (status='void' AND order_id IS NULL)
  OR (status='reserved' AND reserved_until<? AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=stock_items.order_id AND o.status='paid')))`;

// Chaves do R2 dos PDFs das unidades que serao apagadas (limpeza do armazenamento depois da remocao).
async function r2KeysFor(env, where, args) {
  const rows = await env.DB.prepare(
    `SELECT r2_key FROM stock_pdf_files WHERE r2_key IS NOT NULL AND item_id IN (SELECT id FROM stock_items WHERE ${where})`
  ).bind(...args).all();
  return rows.results.map(r => r.r2_key);
}

async function syncLots(env, user) {
  if (!env.LOTS_DB) return json({ error: "LOTS_DB não configurado" }, 503);

  const contas = await env.LOTS_DB.prepare(
    "SELECT id, lote, email, senha, onde, enviado_em FROM contas ORDER BY id ASC"
  ).all();

  if (!contas.results.length) {
    return json({ synced: 0, message: "Nenhuma conta no rabbit-lots" });
  }

  const offers = await env.DB.prepare(
    "SELECT id, name, platform FROM stock_offers"
  ).all();

  const offerMap = new Map();
  for (const o of offers.results) {
    offerMap.set(o.name.toLowerCase(), o);
    offerMap.set(o.platform.toLowerCase(), o);
  }

  let synced = 0, skipped = 0;
  const errors = [];

  for (const conta of contas.results) {
    const onde = (conta.onde || "").trim().toLowerCase();
    const offer = offerMap.get(onde);

    if (!offer) {
      skipped++;
      if (errors.length < 20) errors.push({ lots_id: conta.id, onde: conta.onde, error: "Produto não encontrado" });
      continue;
    }

    const data = conta.email + ":" + conta.senha;
    const fp = await fingerprint(offer.id, data);

    const existing = await env.DB.prepare(
      "SELECT 1 FROM stock_items WHERE offer_id = ? AND fingerprint = ?"
    ).bind(offer.id, fp).first();

    if (existing) continue;

    const id = [...new Uint8Array(crypto.getRandomValues(new Uint8Array(16)))]
      .map(b => b.toString(16).padStart(2, "0")).join("");

    await env.DB.prepare(
      "INSERT OR IGNORE INTO stock_items (id, offer_id, data, fingerprint) VALUES (?, ?, ?, ?)"
    ).bind(id, offer.id, data, fp).run();

    synced++;
  }

  await audit(env, user, "stock.sync_lots", { synced, skipped });

  return json({
    synced,
    skipped,
    total_lots: contas.results.length,
    errors: errors.length ? errors : undefined,
    message: synced + " conta(s) adicionada(s) ao estoque"
  });
}

export async function stockAdminRoute(request, env, path, user) {
  const method = request.method;
  const url = new URL(request.url);

  if (path === "/admin/stock/sync-lots" && method === "POST") {
    return await syncLots(env, user);
  }

  if (path === "/admin/stock/offers" && method === "GET") {
    return json({ offers: await listOffers(env) });
  }

  if (path === "/admin/stock/overview" && method === "GET") return json(await stockOverview(env));
  if (path === "/admin/stock/history" && method === "GET") return await stockHistory(env, url);
  if (path === "/admin/stock/movements" && method === "GET") return await stockMovements(env, url);

  if (path === "/admin/stock/offers" && method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
    const parsed = parseOffer(body, false);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const o = {
      description: "", max_per_order: MAX_QTY, field_labels: "[]", separator: ":",
      image_url: null, sort_order: 0, active: 0, ...parsed.data
    };
    const id = crypto.randomUUID();
    await env.DB.prepare(`
      INSERT INTO stock_offers
      (id, platform, name, description, price_cents, max_per_order, field_labels, separator, image_url, sort_order, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, o.platform, o.name, o.description, o.price_cents, o.max_per_order,
            o.field_labels, o.separator, o.image_url, o.sort_order, o.active).run();
    await audit(env, user, "stock.offer.create", { offer_id: id });
    return json({ success: true, id }, 201);
  }

  const offerMatch = path.match(/^\/admin\/stock\/offers\/([a-zA-Z0-9-]{1,64})(?:\/(import|import-pdf|items|export))?$/);
  if (offerMatch) {
    const [, offerId, action] = offerMatch;

    if (!action && method === "PATCH") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
      const parsed = parseOffer(body, true);
      if (parsed.error) return json({ error: parsed.error }, 400);
      const keys = Object.keys(parsed.data);
      if (!keys.length) return json({ error: "Nada para atualizar" }, 400);
      const result = await env.DB.prepare(
        "UPDATE stock_offers SET " + keys.map(k => k + "=?").join(", ") + ", updated_at=CURRENT_TIMESTAMP WHERE id=?"
      ).bind(...keys.map(k => parsed.data[k]), offerId).run();
      if (!result.meta?.changes) return json({ error: "Catálogo não encontrado" }, 404);
      await audit(env, user, "stock.offer.update", { offer_id: offerId, fields: keys });
      return json({ success: true });
    }

    if (!action && method === "DELETE") {
      const sold = await env.DB.prepare(
        "SELECT 1 AS used FROM stock_orders WHERE offer_id=? LIMIT 1"
      ).bind(offerId).first();
      if (sold) return json({ error: "Este catálogo já tem vendas. Desative-o em vez de excluir." }, 409);
      const keys = await r2KeysFor(env, "offer_id=?", [offerId]);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM stock_items WHERE offer_id=?").bind(offerId),
        env.DB.prepare("DELETE FROM stock_offers WHERE id=?").bind(offerId)
      ]);
      await purgeOrphanPdfObjects(env, keys);
      await audit(env, user, "stock.offer.delete", { offer_id: offerId });
      return json({ success: true });
    }

    if (action === "import-pdf" && method === "POST") return await importOriginalPdf(env,user,offerId,request);
    if (action === "import" && method === "POST") return await importItems(env, user, offerId, request);
    if (action === "items" && method === "GET") return await listItems(env, offerId, url);
    if (action === "export" && method === "GET") return await exportItems(env, offerId, url);
  }

  if (path === "/admin/stock/items/delete" && method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
    const now = nowIso();
    let result, keys = [];
    if (body?.clear_available_for) {
      if (typeof body.clear_available_for !== "string" || !ID.test(body.clear_available_for)) return json({ error: "Catálogo inválido" }, 400);
      keys = await r2KeysFor(env, `offer_id=? AND ${DELETABLE}`, [body.clear_available_for, now]);
      result = await env.DB.prepare(
        `DELETE FROM stock_items WHERE offer_id=? AND ${DELETABLE}`
      ).bind(body.clear_available_for, now).run();
    } else {
      const ids = idList(body?.ids);
      if (!ids) return json({ error: "Selecione de 1 a 500 contas" }, 400);
      keys = await r2KeysFor(env, `id IN (SELECT value FROM json_each(?)) AND ${DELETABLE}`, [JSON.stringify(ids), now]);
      result = await env.DB.prepare(
        `DELETE FROM stock_items WHERE id IN (SELECT value FROM json_each(?)) AND ${DELETABLE}`
      ).bind(JSON.stringify(ids), now).run();
    }
    const deleted = result.meta?.changes ?? 0;
    await purgeOrphanPdfObjects(env, keys);
    await audit(env, user, "stock.items.delete", { deleted, offer_id: body?.clear_available_for ?? null });
    return json({ success: true, deleted });
  }

  if (path === "/admin/stock/items/void" && method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
    const ids = idList(body?.ids);
    if (!ids) return json({ error: "Selecione de 1 a 500 contas" }, 400);
    const result = await env.DB.prepare(
      "UPDATE stock_items SET status='void' WHERE id IN (SELECT value FROM json_each(?)) AND status='available'"
    ).bind(JSON.stringify(ids)).run();
    await audit(env, user, "stock.items.void", { count: result.meta?.changes ?? 0 });
    return json({ success: true, updated: result.meta?.changes ?? 0 });
  }

  if (path === "/admin/stock/items/restore" && method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
    const ids = idList(body?.ids);
    if (!ids) return json({ error: "Selecione de 1 a 500 contas" }, 400);
    // Conta que ja foi entregue a um cliente nao volta ao estoque.
    const result = await env.DB.prepare(
      "UPDATE stock_items SET status='available' WHERE id IN (SELECT value FROM json_each(?)) AND status='void' AND order_id IS NULL"
    ).bind(JSON.stringify(ids)).run();
    await audit(env, user, "stock.items.restore", { count: result.meta?.changes ?? 0 });
    return json({ success: true, updated: result.meta?.changes ?? 0 });
  }

  // Cliente recebeu conta com problema: invalida a conta e entrega outra do mesmo catalogo.
  const replace = path.match(/^\/admin\/stock\/items\/([a-zA-Z0-9-]{1,64})\/replace$/);
  if (replace && method === "POST") {
    const item = await env.DB.prepare(
      "SELECT id, order_id, status, (SELECT filename FROM stock_pdf_files WHERE item_id=stock_items.id) AS pdf_name FROM stock_items WHERE id=?"
    ).bind(replace[1]).first();
    if (item?.pdf_name) return json({error:"PDF vendido não pode ser substituído ou revendido."},409);
    if (!item || !item.order_id || item.status !== "sold") {
      return json({ error: "Só é possível substituir contas já entregues" }, 409);
    }
    await env.DB.prepare("UPDATE stock_items SET status='void' WHERE id=? AND status='sold'").bind(item.id).run();
    const state = await finalizeOrder(env, item.order_id);
    await audit(env, user, "stock.item.replace", { item_id: item.id, order_id: item.order_id });
    return json({ success: true, replaced: state.assigned >= state.quantity, assigned: state.assigned, quantity: state.quantity });
  }

  const redeliver = path.match(/^\/admin\/stock\/orders\/([a-f0-9-]{36})\/redeliver$/);
  if (redeliver && method === "POST") {
    const state = await finalizeOrder(env, redeliver[1]);
    if (!state.paid) return json({ error: "Pedido não está pago" }, 409);
    await audit(env, user, "stock.order.redeliver", { order_id: redeliver[1] });
    return json({ success: true, assigned: state.assigned, quantity: state.quantity });
  }

  return json({ error: "Not found" }, 404);
}
