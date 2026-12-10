import { approvedDeliverable, checkPremiumSchema } from "./premium-review.js";
// V6.5.0 - entrega ZIP premium privada (tipo 'premium_zip').
// O arquivo autorizado e guardado sem alteracao; nada enviado pelo administrador e executado ou modificado aqui.
import { getSession } from './auth/session.js';
import { allowAttempt } from './auth/limits.js';
import { inspectZip, sha256Hex, ZipRejected, ZIP_LIMITS } from './premium-zip.js';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const UUID = /^[a-f0-9-]{36}$/;
const PRODUCT_ID = /^[a-zA-Z0-9-]{1,100}$/;
const VERSION = /^[a-zA-Z0-9.-]{1,40}$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const PAID = `o.status='paid' AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status='paid' AND p.amount_cents=o.total_cents)`;

async function audit(env, userId, action, details) {
  await env.DB.prepare('INSERT INTO audit_logs(id,user_id,action,details) VALUES(?,?,?,?)').bind(crypto.randomUUID(), userId, action, JSON.stringify(details)).run();
}
const cleanText = (v, max, min = 1) => typeof v === 'string' && v.trim().length >= min && v.length <= max && !CONTROL.test(v) ? v.trim() : null;

// Fixa, uma unica vez por pedido, a versao vigente no momento da confirmacao do pagamento (determinista via paid_at).
async function pinEntitlements(env, rows) {
  for (const row of rows) {
    const events = (await env.DB.prepare('SELECT deliverable_id, activated_at FROM premium_activations WHERE product_id=? ORDER BY activated_at ASC, id ASC').bind(row.product_id).all()).results;
    if (!events.length) continue; // pago, mas ainda sem arquivo ativado: fica "aguardando arquivo"
    const paid = Date.parse(row.paid_at || row.ordered_at);
    const before = Number.isFinite(paid) ? events.filter(e => Date.parse(e.activated_at) <= paid) : [];
    // Pedidos antigos sem paid_at recebem a primeira versao publicada, nunca a versao mais nova por acidente.
    const pick = before.length ? before[before.length - 1] : events[0];
    if (!approvedDeliverable(pick)) continue;
    await env.DB.prepare('INSERT OR IGNORE INTO premium_entitlements(order_id,product_id,deliverable_id) VALUES(?,?,?)').bind(row.order_id, row.product_id, pick.deliverable_id).run();
  }
}

export async function ensureEntitlements(env, userId, productId = null) {
  const rows = (await env.DB.prepare(`SELECT o.id AS order_id, i.product_id, o.created_at AS ordered_at,
    (SELECT MAX(p.paid_at) FROM payments p WHERE p.order_id=o.id AND p.status='paid' AND p.amount_cents=o.total_cents) AS paid_at
    FROM orders o JOIN order_items i ON i.order_id=o.id JOIN delivery_profiles d ON d.product_id=i.product_id AND d.delivery_type='premium_zip'
    WHERE o.user_id=? AND ${PAID} ${productId ? 'AND i.product_id=?' : ''}
    AND NOT EXISTS(SELECT 1 FROM premium_entitlements e WHERE e.order_id=o.id AND e.product_id=i.product_id)`).bind(...(productId ? [userId, productId] : [userId])).all()).results;
  await pinEntitlements(env, rows);
}

// Chamada pelo fluxo de confirmacao do pagamento. As rotas do cliente continuam como retry seguro.
export async function ensureOrderEntitlements(env, orderId) {
  const rows = (await env.DB.prepare(`SELECT o.id AS order_id, i.product_id, o.created_at AS ordered_at,
    (SELECT MAX(p.paid_at) FROM payments p WHERE p.order_id=o.id AND p.status='paid' AND p.amount_cents=o.total_cents) AS paid_at
    FROM orders o JOIN order_items i ON i.order_id=o.id JOIN delivery_profiles d ON d.product_id=i.product_id AND d.delivery_type='premium_zip'
    WHERE o.id=? AND ${PAID}
    AND NOT EXISTS(SELECT 1 FROM premium_entitlements e WHERE e.order_id=o.id AND e.product_id=i.product_id)`).bind(orderId).all()).results;
  await pinEntitlements(env, rows);
}

async function tutorialsFor(env, deliverableId) {
  return (await env.DB.prepare('SELECT id,kind,title,body FROM premium_tutorials WHERE deliverable_id=? ORDER BY kind, created_at').bind(deliverableId).all()).results;
}

export async function premiumRoute(request, env, path) {
  const method = request.method;
  const schema = await checkPremiumSchema(env);
  if(schema!=="premium") return json({error:"Entrega premium indisponivel; banco ainda nao preparado"},503);
  const info = path.match(/^\/premium\/info\/([a-zA-Z0-9-]{1,100})$/)?.[1];
  if (info && method === 'GET') {
    const row = await env.DB.prepare(`SELECT d.differences, (SELECT v.version FROM premium_deliverables v WHERE v.product_id=d.product_id AND v.status='active') AS version
      FROM delivery_profiles d JOIN products p ON p.id=d.product_id JOIN categories c ON c.id=p.category_id WHERE d.product_id=? AND d.delivery_type='premium_zip' AND p.active=1 AND c.active=1`).bind(info).first();
    if (!row) return json({ delivery_type: 'standard' });
    return json({ delivery_type: 'premium_zip', differences: row.differences, version: row.version || null, available: approvedDeliverable(row) && Boolean(row.version) });
  }
  if (method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  const user = await getSession(env, request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  if (user.role !== 'customer') return json({ error: 'Access denied' }, 403);

  if (path === '/premium/mine') {
    await ensureEntitlements(env, user.id);
    const items = [];
    const owned = (await env.DB.prepare(`SELECT e.product_id, e.deliverable_id, pr.name, pr.image_url, d.version, d.status, dp.differences
      FROM premium_entitlements e JOIN orders o ON o.id=e.order_id JOIN products pr ON pr.id=e.product_id JOIN premium_deliverables d ON d.id=e.deliverable_id
      JOIN delivery_profiles dp ON dp.product_id=e.product_id WHERE o.user_id=? AND ${PAID} ORDER BY e.created_at DESC`).bind(user.id).all()).results;
    const seen = new Set();
    for (const r of owned) {
      if (seen.has(r.product_id)) continue; seen.add(r.product_id);
      const ready = approvedDeliverable(r) && (r.status === 'active' || r.status === 'retired');
      items.push({ product_id: r.product_id, name: r.name, image_url: r.image_url, version: r.version, differences: r.differences,
        status: ready ? 'ready' : 'under_review', tutorials: ready ? await tutorialsFor(env, r.deliverable_id) : [] });
    }
    const waiting = (await env.DB.prepare(`SELECT DISTINCT i.product_id, pr.name, pr.image_url, dp.differences FROM orders o JOIN order_items i ON i.order_id=o.id JOIN products pr ON pr.id=i.product_id
      JOIN delivery_profiles dp ON dp.product_id=i.product_id AND dp.delivery_type='premium_zip' WHERE o.user_id=? AND ${PAID}`).bind(user.id).all()).results;
    for (const w of waiting) if (!seen.has(w.product_id)) items.push({ product_id: w.product_id, name: w.name, image_url: w.image_url, version: null, differences: w.differences, status: 'awaiting_file', tutorials: [] });
    return json({ items });
  }

  const productId = path.match(/^\/premium\/download\/([a-zA-Z0-9-]{1,100})$/)?.[1];
  if (!productId) return json({ error: 'Not found' }, 404);
  if (!await allowAttempt(env, 'premium:' + user.id, 60)) return json({ error: 'Limite de solicitacoes' }, 429);
  await ensureEntitlements(env, user.id, productId);
  const row = await env.DB.prepare(`SELECT d.id, d.storage_key, d.sha256, d.version, d.size_bytes FROM premium_entitlements e JOIN orders o ON o.id=e.order_id JOIN premium_deliverables d ON d.id=e.deliverable_id
    WHERE o.user_id=? AND e.product_id=? AND ${PAID} AND d.status IN ('active','retired') ORDER BY e.created_at DESC, e.order_id LIMIT 1`).bind(user.id, productId).first();
  if (!row || !approvedDeliverable(row)) return json({ error: 'File not available' }, 404);
  const object = await env.STORAGE.get(row.storage_key);
  if (!object) return json({ error: 'File not available' }, 404);
  const data = await object.arrayBuffer();
  if (data.byteLength !== row.size_bytes || await sha256Hex(data) !== row.sha256) {
    await audit(env, user.id, 'premium.integrity_failure', { deliverable_id: row.id });
    return json({ error: 'Integridade do arquivo nao confirmada' }, 409);
  }
  await audit(env, user.id, 'premium.download', { deliverable_id: row.id, version: row.version });
  return new Response(data, { headers: { 'Content-Type': 'application/zip', 'Content-Length': String(data.byteLength), 'Content-Disposition': `attachment; filename="rabbitahead-premium-${productId}-v${row.version}.zip"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export async function premiumAdminRoute(request, env, path, user) {
  const method = request.method;
  if(await checkPremiumSchema(env)!=='premium') return json({error:'Banco premium indisponivel'},503);
  if (method !== 'GET' && !await allowAttempt(env, 'premium-admin:' + user.id, 120)) return json({ error: 'Limite de solicitacoes' }, 429);
  const readJson = async () => { const t = await request.text(); if (t.length > 20000) throw new Error('Limite de tamanho'); return JSON.parse(t); };
  try {
    if (path === '/admin/premium/profile' && method === 'POST') {
      const b = await readJson();
      if (typeof b.product_id !== 'string' || !PRODUCT_ID.test(b.product_id) || !['standard', 'hosted', 'premium_zip'].includes(b.delivery_type)) return json({ error: 'Dados invalidos' }, 400);
      const differences = b.differences === undefined || b.differences === '' ? '' : cleanText(b.differences, 2000);
      if (differences === null) return json({ error: 'Descricao invalida' }, 400);
      if (b.delivery_type === 'premium_zip' && differences.length < 20) return json({ error: 'Descreva as diferencas entre a amostra e o produto (minimo 20 caracteres)' }, 400);
      if (!await env.DB.prepare('SELECT id FROM products WHERE id=?').bind(b.product_id).first()) return json({ error: 'Produto nao encontrado' }, 404);
      if (b.delivery_type === 'premium_zip' && (await env.DB.prepare('SELECT 1 AS x FROM factory_active WHERE product_id=? UNION SELECT 1 FROM factory_snapshots WHERE product_id=?').bind(b.product_id, b.product_id).first())) return json({ error: 'Produto ja usa o Index Factory hospedado; use outro produto' }, 409);
      if (b.delivery_type !== 'premium_zip' && await env.DB.prepare('SELECT 1 AS x FROM premium_entitlements WHERE product_id=? LIMIT 1').bind(b.product_id).first()) return json({ error: 'Ja existem compradores deste ZIP premium; o tipo nao pode ser alterado' }, 409);
      await env.DB.prepare(`INSERT INTO delivery_profiles(product_id,delivery_type,differences) VALUES(?,?,?) ON CONFLICT(product_id) DO UPDATE SET delivery_type=excluded.delivery_type,differences=excluded.differences,updated_at=CURRENT_TIMESTAMP`).bind(b.product_id, b.delivery_type, differences).run();
      await audit(env, user.id, 'premium.profile', { product_id: b.product_id, delivery_type: b.delivery_type });
      return json({ ok: true });
    }

    if (path === '/admin/premium/overview' && method === 'GET') {
      const pid = new URL(request.url).searchParams.get('product_id') || '';
      if (!PRODUCT_ID.test(pid)) return json({ error: 'Dados invalidos' }, 400);
      const profile = await env.DB.prepare('SELECT delivery_type,differences FROM delivery_profiles WHERE product_id=?').bind(pid).first();
      const deliverables = (await env.DB.prepare('SELECT id,version,sha256,size_bytes,entry_count,notes,status,created_at FROM premium_deliverables WHERE product_id=? ORDER BY created_at DESC, id').bind(pid).all()).results;
      for (const d of deliverables) { d.tutorials = await tutorialsFor(env, d.id); d.review_status=approvedDeliverable(d)?"approved":"pending_review"; }
      const product = await env.DB.prepare('SELECT active FROM products WHERE id=?').bind(pid).first();
      const current = deliverables.find(d => d.status === 'active');
      const hasDraft = deliverables.some(d => d.status === 'draft');
      const stock_state = !product ? 'not_found' : profile?.delivery_type !== 'premium_zip' ? 'not_configured' : !product.active ? 'paused' : current && current.review_status === 'approved' ? 'available' : current || hasDraft ? 'pending_review' : 'empty';
      return json({ profile, deliverables, stock_state });
    }

    // Retirada do estoque: interrompe novas vendas, sem remover objetos ou direitos anteriores.
    if (path === '/admin/premium/stock/pause' && method === 'POST') {
      const b = await readJson();
      if (typeof b.product_id !== 'string' || !PRODUCT_ID.test(b.product_id) || b.confirm !== true) return json({error:'Dados ou confirmacao invalidos'},400);
      const product = await env.DB.prepare('SELECT p.id FROM products p JOIN delivery_profiles d ON d.product_id=p.id WHERE p.id=? AND d.delivery_type=\'premium_zip\'').bind(b.product_id).first();
      if (!product) return json({error:'Produto premium nao encontrado'},404);
      await env.DB.batch([
        env.DB.prepare("UPDATE products SET active=0 WHERE id=? AND EXISTS(SELECT 1 FROM delivery_profiles WHERE product_id=? AND delivery_type='premium_zip')").bind(b.product_id,b.product_id),
        env.DB.prepare("UPDATE premium_deliverables SET status='retired' WHERE product_id=? AND status='active' AND EXISTS(SELECT 1 FROM delivery_profiles WHERE product_id=? AND delivery_type='premium_zip')").bind(b.product_id,b.product_id),
        env.DB.prepare('INSERT INTO audit_logs(id,user_id,action,details) VALUES(?,?,?,?)').bind(crypto.randomUUID(),user.id,'premium.stock_pause',JSON.stringify({product_id:b.product_id}))
      ]);
      return json({ok:true,stock_state:'paused'});
    }

    if (path === '/admin/premium/deliverables' && method === 'POST') {
      const length = Number(request.headers.get('Content-Length'));
      if (!length || length > ZIP_LIMITS.maxBytes + 1024 * 1024) return json({ error: 'Tamanho de envio invalido' }, 413);
      let form; try { form = await request.formData(); } catch { return json({ error: 'Envio invalido' }, 400); }
      const file = form.get('file'), productId = form.get('product_id'), version = form.get('version'), notes = form.get('notes') || '';
      if (!(file instanceof File)) return json({ error: 'Arquivo obrigatorio' }, 400);
      if (typeof productId !== 'string' || !PRODUCT_ID.test(productId) || typeof version !== 'string' || !VERSION.test(version) || typeof notes !== 'string' || notes.length > 500 || CONTROL.test(notes)) return json({ error: 'Metadados invalidos' }, 400);
      if (file.size < 22 || file.size > ZIP_LIMITS.maxBytes || !file.name.toLowerCase().endsWith('.zip')) return json({ error: 'ZIP invalido' }, 400);
      const profile = await env.DB.prepare('SELECT delivery_type FROM delivery_profiles WHERE product_id=?').bind(productId).first();
      if (profile?.delivery_type !== 'premium_zip') return json({ error: 'Configure o produto como ZIP premium antes do envio' }, 409);
      if (await env.DB.prepare('SELECT 1 AS x FROM premium_deliverables WHERE product_id=? AND version=?').bind(productId, version).first()) return json({ error: 'Versao ja existe; nenhum arquivo e sobrescrito' }, 409);
      const buffer = await file.arrayBuffer();
      let summary; try { summary = inspectZip(buffer); } catch (e) { if (e instanceof ZipRejected) return json({ error: e.message }, 400); throw e; }
      const sha = await sha256Hex(buffer), id = crypto.randomUUID(), key = `premium/${productId}/${id}.zip`;
      await env.STORAGE.put(key, buffer, { httpMetadata: { contentType: 'application/zip' }, customMetadata: { sha256: sha, productId, version } });
      try {
        await env.DB.batch([
          env.DB.prepare('INSERT INTO premium_deliverables(id,product_id,version,storage_key,sha256,size_bytes,entry_count,notes,status,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id, productId, version, key, sha, buffer.byteLength, summary.entries, notes.trim(), 'draft', user.id),
          env.DB.prepare('INSERT INTO audit_logs(id,user_id,action,details) VALUES(?,?,?,?)').bind(crypto.randomUUID(), user.id, 'premium.upload', JSON.stringify({ id, productId, version, sha256: sha }))
        ]);
      } catch (e) { await env.STORAGE.delete?.(key); throw e; }
      return json({ id, version, sha256: sha, size: buffer.byteLength, entries: summary.entries, files: summary.files, dirs: summary.dirs, status: 'draft' }, 201);
    }

    if (path === '/admin/premium/tutorials' && method === 'POST') {
      const b = await readJson();
      const title = cleanText(b.title, 120), body = cleanText(b.body, 8000, 10);
      if (typeof b.deliverable_id !== 'string' || !UUID.test(b.deliverable_id) || !['install', 'payments'].includes(b.kind) || !title || !body) return json({ error: 'Dados invalidos' }, 400);
      const d = await env.DB.prepare('SELECT status FROM premium_deliverables WHERE id=?').bind(b.deliverable_id).first();
      if (!d) return json({ error: 'Entregavel nao encontrado' }, 404);
      if (d.status !== 'draft') return json({ error: 'Tutoriais so podem ser adicionados antes da ativacao; crie uma nova versao' }, 409);
      if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM premium_tutorials WHERE deliverable_id=?').bind(b.deliverable_id).first()).n >= 6) return json({ error: 'Limite de tutoriais' }, 409);
      const id = crypto.randomUUID();
      await env.DB.prepare('INSERT INTO premium_tutorials(id,deliverable_id,kind,title,body) VALUES(?,?,?,?,?)').bind(id, b.deliverable_id, b.kind, title, body).run();
      await audit(env, user.id, 'premium.tutorial', { id, deliverable_id: b.deliverable_id, kind: b.kind });
      return json({ id }, 201);
    }

    const act = path.match(/^\/admin\/premium\/deliverables\/([a-f0-9-]{36})\/(activate|withdraw)$/);
    if (act && method === 'POST') {
      const [, id, action] = act, b = await readJson();
      const d = await env.DB.prepare('SELECT id,product_id,storage_key,sha256,status,version FROM premium_deliverables WHERE id=?').bind(id).first();
      if (!d) return json({ error: 'Entregavel nao encontrado' }, 404);
      if (action === 'withdraw') {
        if (b.confirm !== true) return json({ error: 'Confirmacao obrigatoria' }, 400);
        if (d.status === 'withdrawn') return json({ ok: true });
        await env.DB.batch([env.DB.prepare("UPDATE premium_deliverables SET status='withdrawn' WHERE id=?").bind(id), env.DB.prepare('INSERT INTO audit_logs(id,user_id,action,details) VALUES(?,?,?,?)').bind(crypto.randomUUID(), user.id, 'premium.withdraw', JSON.stringify({ id }))]);
        return json({ ok: true });
      }
      if (!['draft', 'retired'].includes(d.status)) return json({ error: 'Estado nao permite ativacao' }, 409);
      if (b.confirm !== true || b.sha256 !== d.sha256) return json({ error: 'Confirme revisando o SHA-256 exibido' }, 400);
      const profile = await env.DB.prepare('SELECT delivery_type,differences FROM delivery_profiles WHERE product_id=?').bind(d.product_id).first();
      if (profile?.delivery_type !== 'premium_zip' || profile.differences.length < 20) return json({ error: 'Descreva as diferencas entre amostra e produto antes de ativar' }, 409);
      if (!await env.DB.prepare("SELECT 1 AS x FROM premium_tutorials WHERE deliverable_id=? AND kind='install'").bind(id).first()) return json({ error: 'Cadastre o tutorial de instalacao antes de ativar' }, 409);
      const object = await env.STORAGE.get(d.storage_key);
      if (!object || await sha256Hex(await object.arrayBuffer()) !== d.sha256) return json({ error: 'Arquivo ausente ou corrompido no armazenamento' }, 409);
      if (!approvedDeliverable(d)) return json({error:'Versao sem revisao de conteudo autorizada; ativacao bloqueada'},409);
      await env.DB.batch([
        env.DB.prepare("UPDATE premium_deliverables SET status='retired' WHERE product_id=? AND status='active'").bind(d.product_id),
        env.DB.prepare("UPDATE premium_deliverables SET status='active' WHERE id=? AND status IN ('draft','retired')").bind(id),
        env.DB.prepare('INSERT INTO premium_activations(id,deliverable_id,product_id,activated_at) VALUES(?,?,?,?)').bind(crypto.randomUUID(), id, d.product_id, new Date().toISOString()),
        env.DB.prepare('INSERT INTO audit_logs(id,user_id,action,details) VALUES(?,?,?,?)').bind(crypto.randomUUID(), user.id, 'premium.activate', JSON.stringify({ id, version: d.version }))
      ]);
      return json({ ok: true, active: id });
    }

    if (path === '/admin/premium/repin') return json({error:'Versao adquirida nao pode ser alterada por esta rota'},409);
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    if (e instanceof SyntaxError) return json({ error: 'JSON invalido' }, 400);
    console.error(e?.name);
    return json({ error: 'Operacao invalida ou indisponivel' }, 400);
  }
}
