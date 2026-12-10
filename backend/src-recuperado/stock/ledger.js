// V69.28 - Indicadores, historico de pedidos/entregas e registro de movimentacoes do estoque.
import { json, offerCounters, parseLabels, releaseExpired } from "./lib.js";

const ID = /^[a-zA-Z0-9-]{1,64}$/;
const DAY = 86400000;
const RANGES = { day: DAY, week: 7 * DAY, month: 30 * DAY };
const sqlTime = d => d.toISOString().slice(0, 19).replace("T", " ");

function period(url) {
  const range = url.searchParams.get("range") || "all";
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  let start = new Date(0), end = new Date(Date.now() + DAY);
  if (from || to) {
    if (from) { start = new Date(from); if (isNaN(start)) return { error: "Data inicial inválida" }; }
    if (to) { end = new Date(to); if (isNaN(end)) return { error: "Data final inválida" }; if (/^\d{4}-\d{2}-\d{2}$/.test(to)) end = new Date(end.getTime() + DAY); }
  } else if (range in RANGES) {
    start = new Date(Date.now() - RANGES[range]);
  } else if (range !== "all") return { error: "Período inválido" };
  return { start: sqlTime(start), end: sqlTime(end) };
}
function paging(url) {
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "50", 10) || 50, 1), 200);
  const offset = Math.max(parseInt(url.searchParams.get("offset") || "0", 10) || 0, 0);
  return { limit, offset };
}
function offerFilter(url) {
  const id = url.searchParams.get("offer_id");
  if (!id) return { id: null };
  return ID.test(id) ? { id } : { error: "Produto inválido" };
}

export async function stockOverview(env) {
  const released = await releaseExpired(env);
  const [offers, counters] = await Promise.all([
    env.DB.prepare("SELECT * FROM stock_offers ORDER BY platform COLLATE NOCASE, sort_order, created_at DESC").all(),
    offerCounters(env)
  ]);
  const totals = { total: 0, available: 0, reserved: 0, sold: 0, delivered: 0, void: 0 };
  const summary = { products: 0, active: 0, inactive: 0, without_stock: 0 };
  const products = offers.results.map(o => {
    const c = counters.get(o.id) ?? { available: 0, reserved: 0, sold: 0, void: 0, delivered: 0 };
    const total = c.available + c.reserved + c.sold + c.void;
    for (const k of ["available", "reserved", "sold", "void", "delivered"]) totals[k] += c[k];
    totals.total += total;
    summary.products++;
    if (o.active) summary.active++; else summary.inactive++;
    if (c.available === 0) summary.without_stock++;
    return {
      id: o.id, name: o.name, category: o.platform, price_cents: o.price_cents, active: Boolean(o.active),
      labels: parseLabels(o.field_labels), total, ...c,
      awaiting_delivery: Math.max(0, c.sold - c.delivered),
      situation: (o.active ? "active" : "inactive") + (c.available === 0 ? "+no_stock" : "")
    };
  });
  return { generated_at: new Date().toISOString(), released_expired: released, totals, summary, products };
}

const STATUS_SQL = {
  pending: "order_status<>'paid' AND payment_status='pending'",
  failed: "order_status<>'paid' AND payment_status IN ('expired','cancelled','failed')",
  paid: "order_status='paid'",
  awaiting_delivery: "delivery_status IN ('pending','partial')",
  delivered: "delivery_status='delivered'",
  missing: "delivery_status='missing'"
};

const HISTORY_CTE = `
WITH base AS (
  SELECT so.order_id, so.offer_id, so.offer_name, so.platform AS category, so.quantity, so.unit_price_cents,
         o.total_cents, o.status AS order_status, o.created_at, u.email AS buyer_email,
         p.id AS payment_id, p.provider_payment_id, p.status AS payment_status, p.amount_cents AS payment_amount, p.paid_at,
         (SELECT COUNT(*) FROM stock_items s WHERE s.order_id=so.order_id AND (s.status='sold' OR (s.status='reserved' AND o.status='paid'))) AS sold_units,
         (SELECT COUNT(*) FROM stock_items s WHERE s.order_id=so.order_id AND s.status='sold' AND s.delivered_at IS NOT NULL) AS delivered_units
  FROM stock_orders so
  JOIN orders o ON o.id=so.order_id
  JOIN users u ON u.id=o.user_id
  LEFT JOIN payments p ON p.id=(SELECT id FROM payments WHERE order_id=o.id ORDER BY created_at DESC, rowid DESC LIMIT 1)
), calc AS (
  SELECT *, CASE
    WHEN order_status<>'paid' THEN 'none'
    WHEN sold_units<quantity THEN 'missing'
    WHEN delivered_units=0 THEN 'pending'
    WHEN delivered_units<sold_units THEN 'partial'
    ELSE 'delivered' END AS delivery_status
  FROM base
)`;

export async function stockHistory(env, url) {
  const w = period(url); if (w.error) return json({ error: w.error }, 400);
  const o = offerFilter(url); if (o.error) return json({ error: o.error }, 400);
  const status = url.searchParams.get("status") || "";
  if (status && !Object.hasOwn(STATUS_SQL, status)) return json({ error: "Situação inválida" }, 400);
  const { limit, offset } = paging(url);

  const where = ["datetime(created_at)>=? AND datetime(created_at)<?"]; const args = [w.start, w.end];
  if (o.id) { where.push("offer_id=?"); args.push(o.id); }
  if (status) where.push("(" + STATUS_SQL[status] + ")");
  const clause = where.join(" AND ");

  const [rows, total] = await Promise.all([
    env.DB.prepare(`${HISTORY_CTE} SELECT * FROM calc WHERE ${clause} ORDER BY created_at DESC, order_id DESC LIMIT ? OFFSET ?`).bind(...args, limit, offset).all(),
    env.DB.prepare(`${HISTORY_CTE} SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN payment_status='paid' THEN payment_amount ELSE 0 END),0) AS paid_cents FROM calc WHERE ${clause}`).bind(...args).first()
  ]);

  const ids = rows.results.map(r => r.order_id);
  const unitsByOrder = new Map();
  if (ids.length) {
    const units = await env.DB.prepare(`
      SELECT s.id, s.order_id, s.status, s.delivered_at, s.download_count, f.filename, f.size_bytes
      FROM stock_items s LEFT JOIN stock_pdf_files f ON f.item_id=s.id
      WHERE s.order_id IN (SELECT value FROM json_each(?)) AND s.status IN ('sold','reserved')
      ORDER BY s.rowid
    `).bind(JSON.stringify(ids)).all();
    for (const u of units.results) {
      const list = unitsByOrder.get(u.order_id) ?? [];
      list.push({ id: u.id, status: u.status, filename: u.filename ?? null, size_bytes: u.size_bytes ?? null, delivered_at: u.delivered_at, downloads: u.download_count });
      unitsByOrder.set(u.order_id, list);
    }
  }

  return json({
    orders: rows.results.map(r => ({
      order_id: r.order_id, created_at: r.created_at, paid_at: r.paid_at ?? null, buyer_email: r.buyer_email,
      offer_id: r.offer_id, offer_name: r.offer_name, category: r.category, quantity: r.quantity,
      total_cents: r.total_cents, paid_cents: r.payment_status === "paid" ? r.payment_amount : 0,
      payment_id: r.payment_id ?? null, provider_payment_id: r.provider_payment_id ?? null,
      payment_status: r.payment_status ?? null,
      delivery_status: r.delivery_status, sold_units: r.sold_units, delivered_units: r.delivered_units,
      missing: r.order_status === "paid" ? Math.max(0, r.quantity - r.sold_units) : 0,
      units: unitsByOrder.get(r.order_id) ?? []
    })),
    total: total?.total ?? 0, paid_cents: total?.paid_cents ?? 0, limit, offset
  });
}

const MOVEMENT_TYPES = new Set(["import", "reserve", "release", "sold", "delivered", "void", "restore", "delete"]);

export async function stockMovements(env, url) {
  const w = period(url); if (w.error) return json({ error: w.error }, 400);
  const o = offerFilter(url); if (o.error) return json({ error: o.error }, 400);
  const type = url.searchParams.get("type") || "";
  if (type && !MOVEMENT_TYPES.has(type)) return json({ error: "Tipo de movimentação inválido" }, 400);
  const { limit, offset } = paging(url);

  const where = ["datetime(m.created_at)>=? AND datetime(m.created_at)<?"]; const args = [w.start, w.end];
  if (o.id) { where.push("m.offer_id=?"); args.push(o.id); }
  if (type) { where.push("m.type=?"); args.push(type); }
  const clause = where.join(" AND ");

  const [rows, total] = await Promise.all([
    env.DB.prepare(`
      SELECT m.id, m.type, m.item_id, m.offer_id, m.order_id, m.note, m.created_at,
             so.name AS offer_name, so.platform AS category, f.filename, u.email AS buyer_email
      FROM stock_movements m
      LEFT JOIN stock_offers so ON so.id=m.offer_id
      LEFT JOIN stock_pdf_files f ON f.item_id=m.item_id
      LEFT JOIN orders o ON o.id=m.order_id
      LEFT JOIN users u ON u.id=o.user_id
      WHERE ${clause} ORDER BY m.id DESC LIMIT ? OFFSET ?
    `).bind(...args, limit, offset).all(),
    env.DB.prepare(`SELECT COUNT(*) AS total FROM stock_movements m WHERE ${clause}`).bind(...args).first()
  ]);
  return json({ movements: rows.results, total: total?.total ?? 0, limit, offset });
}
