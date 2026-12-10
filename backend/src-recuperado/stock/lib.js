// V6.9.0 - Estoque de contas: utilitarios compartilhados (sem dependencias externas).

export const MAX_QTY = 100;                       // limite de contas por compra
export const RESERVE_MS = 35 * 60 * 1000;         // reserva enquanto o PIX esta aberto
export const MAX_LINES_PER_IMPORT = 2000;         // por requisicao (a tela do admin divide listas maiores)
export const MAX_LINE_LENGTH = 2000;

export function json(data, status = 200, extra = {}) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...extra }
  });
}

export function bearer(request) {
  return request.headers.get("Authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
}

export async function fingerprint(offerId, line) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(offerId + "\n" + line)
  );
  return [...new Uint8Array(digest)]
    .map(b => b.toString(16).padStart(2, "0")).join("");
}

// Cada linha do texto colado vira uma conta. Linhas vazias sao ignoradas.
export function parseLines(text) {
  const result = { lines: [], blank: 0, too_long: 0, duplicates_in_paste: 0, over_limit: 0 };
  if (typeof text !== "string") return result;
  const seen = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { result.blank++; continue; }
    if (line.length > MAX_LINE_LENGTH) { result.too_long++; continue; }
    if (seen.has(line)) { result.duplicates_in_paste++; continue; }
    if (seen.size >= MAX_LINES_PER_IMPORT) { result.over_limit++; continue; }
    seen.add(line);
    result.lines.push(line);
  }
  return result;
}

function authorizedBlockLines(data) {
  const value = String(data ?? "");
  const parts = value.split(" | ");
  if (parts.length < 2 || parts.filter(s => /^identificador\s*:/i.test(s)).length !== 1) return null;
  if (!parts.every(s => /^(?:identificador|descri[cç][aã]o|instru[cç][oõ]es|refer[eê]ncia)\s*:\s*\S/i.test(s))) return null;
  if (/(?:\b(?:login|usu[aá]rio|senha|password|email|e-mail|cookie|token|passcode|otp|c[oó]digo de verifica[cç][aã]o)\s*:)|[\r\n]/i.test(value)) return null;
  return parts;
}
function formatAuthorizedBlock(data, newline = "\n") {
  const parts = authorizedBlockLines(data);
  return parts ? parts.join(newline) : String(data ?? "");
}
export function formatAuthorizedList(records, newline = "\n") {
  return records.map((data, i) => {
    const before = i && (authorizedBlockLines(data) || authorizedBlockLines(records[i-1])) ? newline + newline : i ? newline : "";
    return before + formatAuthorizedBlock(data, newline);
  }).join("");
}

export function parseLabels(raw) {
  let list = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw); } catch { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list.map(v => String(v).trim()).filter(Boolean).slice(0, 10);
}

// Divide a linha nas colunas definidas; o excedente fica na ultima coluna.
export function splitFields(data, labels, separator) {
  if (!labels.length || labels.length === 1 || !separator) return [data];
  const parts = data.split(separator);
  if (parts.length <= labels.length) return parts;
  return [
    ...parts.slice(0, labels.length - 1),
    parts.slice(labels.length - 1).join(separator)
  ];
}

// Status "efetivo": reserva vencida de pedido nao pago volta a ser estoque; reserva de pedido pago conta como vendida.
// `now` e sempre um ISO gerado aqui (nunca vem do usuario), por isso e seguro interpolar.
export function effectiveStatus(now) {
  if (!/^[0-9TZ:.\-]+$/.test(now)) throw new Error("invalid now");
  return `(CASE
    WHEN s.status='reserved' AND o.status='paid' THEN 'sold'
    WHEN s.status='reserved' AND s.reserved_until < '${now}' THEN 'available'
    ELSE s.status END)`;
}

export const nowIso = () => new Date().toISOString();

// Libera reservas antigas e nao pagas do mesmo cliente (evita travar estoque com varios PIX abertos).
export async function releaseUserPending(env, userId, exceptOrderId) {
  await env.DB.prepare(`
    UPDATE stock_items
    SET status='available', order_id=NULL, reserved_until=NULL
    WHERE status='reserved' AND order_id IN (
      SELECT so.order_id FROM stock_orders so
      JOIN orders o ON o.id=so.order_id
      WHERE o.user_id=? AND o.status<>'paid' AND o.id<>?
    )
  `).bind(userId, exceptOrderId).run();
}

export async function countAvailable(env, offerId) {
  const row = await env.DB.prepare(`
    SELECT COUNT(*) AS total
    FROM stock_items s LEFT JOIN orders o ON o.id=s.order_id
    WHERE s.offer_id=? AND ${effectiveStatus(nowIso())}='available'
  `).bind(offerId).first();
  return row?.total ?? 0;
}

// Reserva (ou completa) as contas de um pedido. Atomico: uma unica instrucao UPDATE escolhe e marca as linhas,
// entao dois pedidos simultaneos nunca recebem a mesma conta. Idempotente: so busca o que ainda falta.
export async function allocate(env, orderId) {
  const so = await env.DB.prepare(
    "SELECT offer_id, quantity FROM stock_orders WHERE order_id=?"
  ).bind(orderId).first();
  if (!so) return { assigned: 0, quantity: 0 };

  const now = nowIso();
  const until = new Date(Date.now() + RESERVE_MS).toISOString();

  await env.DB.prepare(`
    UPDATE stock_items
    SET status='reserved', order_id=?, reserved_until=?
    WHERE id IN (
      SELECT s.id FROM stock_items s LEFT JOIN orders o ON o.id=s.order_id
      WHERE s.offer_id=?
        AND (s.status='available'
          OR (s.status='reserved' AND s.reserved_until<? AND COALESCE(o.status,'')<>'paid'))
      ORDER BY s.rowid
      LIMIT MAX(0, ? - (SELECT COUNT(*) FROM stock_items WHERE order_id=? AND status IN ('reserved','sold')))
    )
  `).bind(orderId, until, so.offer_id, now, so.quantity, orderId).run();

  const assigned = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM stock_items WHERE order_id=? AND status IN ('reserved','sold')"
  ).bind(orderId).first();

  return { assigned: assigned?.total ?? 0, quantity: so.quantity };
}

// Pedido pago: garante a quantidade comprada e marca as contas como vendidas.
export async function finalizeOrder(env, orderId) {
  const order = await env.DB.prepare(
    "SELECT status FROM orders WHERE id=?"
  ).bind(orderId).first();
  if (order?.status !== "paid") return { paid: false };

  const state = await allocate(env, orderId);
  await env.DB.prepare(`
    UPDATE stock_items
    SET status='sold', sold_at=COALESCE(sold_at, ?), reserved_until=NULL
    WHERE order_id=? AND status='reserved'
  `).bind(nowIso(), orderId).run();

  return { paid: true, ...state };
}

// V69.28 - Libera de verdade (no banco) as reservas vencidas de pedidos nao pagos.
// Reserva de pedido pago nunca e liberada aqui.
export async function releaseExpired(env, now = nowIso()) {
  if (!/^[0-9TZ:.\-]+$/.test(now)) throw new Error("invalid now");
  const result = await env.DB.prepare(`
    UPDATE stock_items SET status='available', order_id=NULL, reserved_until=NULL
    WHERE status='reserved' AND reserved_until IS NOT NULL AND reserved_until < ?
      AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=stock_items.order_id AND o.status='paid')
  `).bind(now).run();
  return result.meta?.changes ?? 0;
}

// Contadores por produto. "sold" = pagamento confirmado. "delivered" = o cliente ja baixou (delivered_at).
export async function offerCounters(env, now = nowIso()) {
  const rows = await env.DB.prepare(`
    SELECT s.offer_id, ${effectiveStatus(now)} AS status, COUNT(*) AS total,
           SUM(CASE WHEN s.delivered_at IS NOT NULL THEN 1 ELSE 0 END) AS delivered
    FROM stock_items s LEFT JOIN orders o ON o.id=s.order_id
    GROUP BY s.offer_id, 2
  `).all();
  const map = new Map();
  for (const r of rows.results) {
    const e = map.get(r.offer_id) ?? { available: 0, reserved: 0, sold: 0, void: 0, delivered: 0 };
    e[r.status] = (e[r.status] ?? 0) + r.total;
    e.delivered += Number(r.delivered) || 0;
    map.set(r.offer_id, e);
  }
  return map;
}
