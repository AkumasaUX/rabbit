// RABBITAHEAD V69.44 - "Ordem dos Index": voce escolhe qual Index aparece primeiro na loja.
// Index novos entram no topo marcados como NOVO, ate voce mover e salvar.
(() => {
  const style = document.createElement('style');
  style.textContent = '.rho-row{display:grid;grid-template-columns:28px 56px 1fr auto;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid var(--border)}.rho-row img{width:56px;height:42px;object-fit:cover;border-radius:6px;background:#140b24}.rho-pos{font-weight:700;color:var(--muted);text-align:center}.rho-name b{display:block}.rho-name small{color:var(--muted)}.rho-b{display:flex;gap:4px;flex-wrap:wrap}.rho-b button{padding:4px 9px;font-size:12px}.rho-tag{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:700;background:#5b21b6;color:#ede9fe}.rho-tag.off{background:#3f3f46;color:#d4d4d8}.rho-dirty{border:1px solid #f59e0b;color:#fcd34d;border-radius:10px;padding:10px 14px;margin:12px 0}.rho-bar{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}';
  document.head.append(style);

  const btn = document.createElement('button');
  btn.id = 'orderBtn';
  btn.innerHTML = '<span class="navicon" aria-hidden="true">⇅</span>Ordem dos Index';
  document.getElementById('productsBtn').after(btn);
  btn.onclick = () => run(page);

  // Para a previa da loja seguir a mesma ordem (usado pelo live-preview.js)
  let cache = null, cacheAt = 0;
  async function savedOrder() {
    if (cache && Date.now() - cacheAt < 10000) return cache;
    const { products } = await api('/admin/product-order');
    cache = products.filter(p => !p.novo).map(p => p.id);
    cacheAt = Date.now();
    return cache;
  }
  window.rabbitSortProducts = async list => {
    let order;
    try { order = await savedOrder(); } catch { return list; }
    const pos = new Map(order.map((id, i) => [id, i]));
    return list.map((p, i) => ({ p, i, k: pos.has(p.id) ? pos.get(p.id) : -1 }))
      .sort((a, b) => (a.k === -1 && b.k === -1) ? a.i - b.i : a.k === -1 ? -1 : b.k === -1 ? 1 : a.k - b.k)
      .map(x => x.p);
  };

  async function page() {
    selectNav('orderBtn');
    $('pageTitle').textContent = 'Ordem dos Index';
    const { products } = await api('/admin/product-order');
    let list = products.slice();
    let dirty = false;
    const content = $('content');

    function draw() {
      content.replaceChildren();
      const panel = document.createElement('section');
      panel.className = 'panel';
      panel.innerHTML = '<h3>Ordem na loja</h3><p class="section-note" style="margin:6px 0">O primeiro da lista aparece primeiro em "Templates em Destaque", no catálogo e nas categorias. Index novos entram no topo marcados como NOVO até você mover e salvar. Index desativados ficam na lista, mas não aparecem na loja.</p>';
      if (dirty) { const d = document.createElement('div'); d.className = 'rho-dirty'; d.textContent = '⚠ Ordem alterada e ainda não salva.'; panel.append(d); }
      list.forEach((p, i) => {
        const row = document.createElement('div'); row.className = 'rho-row';
        const pos = document.createElement('span'); pos.className = 'rho-pos'; pos.textContent = i + 1;
        const img = document.createElement('img'); img.alt = '';
        try { const u = new URL(p.image_url); if (u.protocol === 'https:') img.src = u.href; } catch { /* sem capa */ }
        const name = document.createElement('div'); name.className = 'rho-name';
        const b = document.createElement('b'); b.textContent = p.name;
        if (p.novo) { const t = document.createElement('span'); t.className = 'rho-tag'; t.textContent = 'NOVO'; b.append(t); }
        if (!p.active) { const t = document.createElement('span'); t.className = 'rho-tag off'; t.textContent = 'DESATIVADO'; b.append(t); }
        const small = document.createElement('small'); small.textContent = p.category_name || 'Sem categoria';
        name.append(b, small);
        const actions = document.createElement('div'); actions.className = 'rho-b';
        const mk = (label, title, fn, disabled) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = label; x.title = title; x.disabled = !!disabled; x.onclick = () => { fn(); dirty = true; draw(); }; return x; };
        const move = to => { const [it] = list.splice(i, 1); list.splice(to, 0, it); };
        actions.append(
          mk('Topo', 'Mover para o primeiro lugar', () => move(0), i === 0),
          mk('▲', 'Subir uma posição', () => move(i - 1), i === 0),
          mk('▼', 'Descer uma posição', () => move(i + 1), i === list.length - 1),
          mk('Fim', 'Mover para o último lugar', () => move(list.length - 1), i === list.length - 1));
        row.append(pos, img, name, actions);
        panel.append(row);
      });
      const bar = document.createElement('div'); bar.className = 'rho-bar';
      const save = document.createElement('button'); save.textContent = 'Salvar ordem na loja';
      save.onclick = () => run(async () => {
        await api('/admin/product-order', { method: 'PUT', body: JSON.stringify({ ids: list.map(p => p.id) }) });
        cache = null;
        notice('Ordem salva. Atualize a loja (Ctrl+F5) para ver.');
        await page();
      });
      const undo = document.createElement('button'); undo.textContent = 'Desfazer mudanças';
      undo.onclick = () => run(page);
      bar.append(save, undo);
      panel.append(bar);
      content.append(panel);
    }
    draw();
  }
})();
