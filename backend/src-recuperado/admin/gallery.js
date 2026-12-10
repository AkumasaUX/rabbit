// V69.33 - Galerias do produto (miniaturas abaixo da capa + secao de prints).
// A capa (products.image_url) nunca e lida nem alterada aqui.
// Sem migration: o estado fica na tabela settings, chave "gallery:<product_id>".
// Rascunho e publicado ficam separados; a loja so recebe o que foi publicado.

const BLOCKS = ["galeria", "prints"];
const MAX_ITEMS = 30;
const MAX_BYTES = 5 * 1024 * 1024;
const TITLE_MAX = 80;
const KEY_RE = /^images\/[a-f0-9-]{36}\.(png|jpg|webp)$/;
const ITEM_RE = /^g[a-f0-9]{12}$/;

const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

const settingKey = productId => "gallery:" + productId;
const emptyBlock = () => ({ galeria: [], prints: [], prints_mirror: false, prints_title: "" });
const newItemId = () => "g" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);

function cleanBlock(b) {
  const out = emptyBlock();
  if (!b || typeof b !== "object") return out;
  for (const name of BLOCKS) {
    out[name] = (Array.isArray(b[name]) ? b[name] : [])
      .filter(i => i && ITEM_RE.test(i.id) && KEY_RE.test(i.key) && typeof i.url === "string")
      .slice(0, MAX_ITEMS)
      .map(i => ({ id: i.id, key: i.key, url: i.url }));
  }
  out.prints_mirror = b.prints_mirror === true;
  out.prints_title = typeof b.prints_title === "string" ? b.prints_title.slice(0, TITLE_MAX) : "";
  return out;
}

async function load(env, productId) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(settingKey(productId)).first();
  if (!row) return { raw: null, state: { rev: 0, draft: emptyBlock(), published: null, updated_at: null, published_at: null } };
  let parsed;
  try { parsed = JSON.parse(row.value); } catch { parsed = {}; }
  return {
    raw: row.value,
    state: {
      rev: Number.isInteger(parsed.rev) ? parsed.rev : 0,
      draft: cleanBlock(parsed.draft),
      published: parsed.published ? cleanBlock(parsed.published) : null,
      updated_at: parsed.updated_at || null,
      published_at: parsed.published_at || null
    }
  };
}

// Grava somente se ninguem alterou a galeria desde a leitura (compare-and-swap).
async function save(env, productId, raw, state, user, action) {
  const value = JSON.stringify(state);
  const audit = env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,details) VALUES (?,?,?,?)")
    .bind(crypto.randomUUID(), user.id, action, JSON.stringify({ product_id: productId, rev: state.rev }));
  const write = raw === null
    ? env.DB.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO NOTHING").bind(settingKey(productId), value)
    : env.DB.prepare("UPDATE settings SET value=? WHERE key=? AND value=?").bind(value, settingKey(productId), raw);
  const [result] = await env.DB.batch([write, audit]);
  return Number(result?.meta?.changes ?? 0) === 1;
}

function keysOf(state) {
  const keys = new Set();
  for (const b of [state.draft, state.published]) {
    if (!b) continue;
    for (const name of BLOCKS) for (const i of b[name]) keys.add(i.key);
  }
  return keys;
}

// Apaga do armazenamento so as imagens que deixaram de ser usadas no rascunho E no publicado.
async function collect(env, before, after) {
  const keep = keysOf(after);
  for (const key of keysOf(before)) {
    if (!keep.has(key) && KEY_RE.test(key)) {
      try { await env.STORAGE.delete(key); } catch { /* objeto orfao nao impede a operacao */ }
    }
  }
}

function view(state) {
  return {
    rev: state.rev,
    draft: state.draft,
    published: state.published,
    updated_at: state.updated_at,
    published_at: state.published_at,
    dirty: JSON.stringify(state.draft) !== JSON.stringify(state.published || emptyBlock())
  };
}

function sniff(bytes) {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return ["png", "image/png"];
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return ["jpg", "image/jpeg"];
  if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return ["webp", "image/webp"];
  return null;
}

export function publicGallery(b) {
  if (!b) return null;
  const galeria = b.galeria.map(i => i.url);
  const prints = (b.prints_mirror ? b.galeria : b.prints).map(i => i.url);
  if (!galeria.length && !prints.length) return null;
  return { galeria, prints, prints_title: b.prints_title };
}

export async function galleriesPublicRoute(request, env) {
  const headers = { "Cache-Control": "no-store" };
  if (request.method !== "GET") return Response.json({ error: "Method not allowed" }, { status: 405, headers });
  const rows = await env.DB.prepare(`
    SELECT s.key, s.value FROM settings s
    JOIN products p ON p.id = substr(s.key, 9)
    WHERE s.key LIKE 'gallery:%' AND p.active = 1
  `).all();
  const galleries = {};
  for (const row of rows.results) {
    let parsed;
    try { parsed = JSON.parse(row.value); } catch { continue; }
    const g = publicGallery(parsed.published ? cleanBlock(parsed.published) : null);
    if (g) galleries[row.key.slice(8)] = g;
  }
  return Response.json({ galleries }, { headers });
}

export async function galleryAdminRoute(request, env, path, user) {
  const m = path.match(/^\/admin\/gallery\/([a-zA-Z0-9-]{1,100})(?:\/(upload|publish|discard))?$/);
  if (!m) return reply({ error: "Not found" }, 404);
  const [, productId, action] = m;
  const method = request.method;

  const product = await env.DB.prepare("SELECT id FROM products WHERE id=?").bind(productId).first();
  if (!product) return reply({ error: "Produto nao encontrado" }, 404);

  if (!action && method === "GET") return reply(view((await load(env, productId)).state));

  if (action === "upload" && method === "POST") {
    const url = new URL(request.url);
    const block = url.searchParams.get("block");
    const replace = url.searchParams.get("replace");
    if (!BLOCKS.includes(block)) return reply({ error: "Bloco invalido" }, 400);
    if (replace !== null && !ITEM_RE.test(replace)) return reply({ error: "Imagem invalida" }, 400);
    const length = Number(request.headers.get("Content-Length"));
    if (length > MAX_BYTES + 1024 * 1024) return reply({ error: "Imagem acima de 5 MB" }, 413);
    let form;
    try { form = await request.formData(); } catch { return reply({ error: "Envio invalido" }, 400); }
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 12 || file.size > MAX_BYTES) return reply({ error: "Imagem invalida ou acima de 5 MB" }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniff(bytes);
    if (!type) return reply({ error: "Use PNG, JPG ou WEBP" }, 400);

    const key = `images/${crypto.randomUUID()}.${type[0]}`;
    await env.STORAGE.put(key, bytes, { httpMetadata: { contentType: type[1] } });
    const item = { id: newItemId(), key, url: new URL("/" + key, request.url).href };

    for (let attempt = 0; attempt < 3; attempt++) {
      const { raw, state } = await load(env, productId);
      const before = structuredClone(state);
      const list = state.draft[block];
      if (replace) {
        const at = list.findIndex(i => i.id === replace);
        if (at < 0) { await env.STORAGE.delete(key); return reply({ error: "Imagem para trocar nao encontrada. Recarregue a galeria." }, 409); }
        list[at] = item;
      } else {
        if (list.length >= MAX_ITEMS) { await env.STORAGE.delete(key); return reply({ error: `Limite de ${MAX_ITEMS} imagens por bloco` }, 400); }
        list.push(item);
      }
      state.rev += 1;
      state.updated_at = new Date().toISOString();
      try {
        if (await save(env, productId, raw, state, user, replace ? "gallery.replace" : "gallery.upload")) {
          await collect(env, before, state);
          return reply(view(state), 201);
        }
      } catch (error) {
        await env.STORAGE.delete(key);
        throw error;
      }
    }
    await env.STORAGE.delete(key);
    return reply({ error: "Galeria ocupada, tente de novo" }, 409);
  }

  if (!action && method === "PUT") {
    let body;
    try { body = await request.json(); } catch { return reply({ error: "JSON invalido" }, 400); }
    const { raw, state } = await load(env, productId);
    if (body?.rev !== state.rev) return reply({ error: "A galeria foi alterada em outra aba. Recarregue." }, 409);
    const known = new Map();
    for (const name of BLOCKS) for (const i of state.draft[name]) known.set(i.id, i);
    const next = emptyBlock();
    for (const name of BLOCKS) {
      const ids = body[name];
      if (!Array.isArray(ids) || ids.length > MAX_ITEMS) return reply({ error: "Lista de imagens invalida" }, 400);
      const used = new Set();
      for (const id of ids) {
        const item = known.get(id);
        if (!item) return reply({ error: "Imagem desconhecida. Recarregue a galeria." }, 400);
        // A mesma imagem pode aparecer nos dois blocos; dentro do bloco, sem repeticao.
        if (used.has(item.key)) continue;
        used.add(item.key);
        const inOwnBlock = state.draft[name].some(i => i.id === id);
        next[name].push(inOwnBlock ? item : { ...item, id: newItemId() });
      }
    }
    next.prints_mirror = body.prints_mirror === true;
    if (body.prints_title !== undefined && typeof body.prints_title !== "string") return reply({ error: "Titulo invalido" }, 400);
    next.prints_title = String(body.prints_title ?? state.draft.prints_title).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, TITLE_MAX);
    const before = structuredClone(state);
    state.draft = next;
    state.rev += 1;
    state.updated_at = new Date().toISOString();
    if (!(await save(env, productId, raw, state, user, "gallery.edit"))) return reply({ error: "A galeria foi alterada em outra aba. Recarregue." }, 409);
    await collect(env, before, state);
    return reply(view(state));
  }

  if ((action === "publish" || action === "discard") && method === "POST") {
    let body;
    try { body = await request.json(); } catch { return reply({ error: "JSON invalido" }, 400); }
    const { raw, state } = await load(env, productId);
    if (body?.rev !== state.rev) return reply({ error: "A galeria foi alterada em outra aba. Recarregue." }, 409);
    const before = structuredClone(state);
    if (action === "publish") {
      state.published = structuredClone(state.draft);
      state.published_at = new Date().toISOString();
    } else {
      state.draft = structuredClone(state.published || emptyBlock());
    }
    state.rev += 1;
    state.updated_at = new Date().toISOString();
    if (!(await save(env, productId, raw, state, user, "gallery." + action))) return reply({ error: "A galeria foi alterada em outra aba. Recarregue." }, 409);
    await collect(env, before, state);
    return reply(view(state));
  }

  return reply({ error: "Not found" }, 404);
}
