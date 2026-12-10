// RABBITAHEAD V69.48 - Central de Estoque: situação na loja (À venda / Em reposição / Oculto), capa e PRÉVIA FIEL.
// Módulo separado: não altera o stock-admin.js. Usa a mesma "Prévia fiel da loja" da edição do site e dos Index
// (live-preview.js + preview.html), agora com a página Contas e o card exatamente como a loja mostra.
// Rotas: /admin/stock/vitrine, /admin/stock/offers/:id/situacao e /admin/stock/offers/:id/cover (V69.47).
(() => {
  const css = document.createElement('style');
  css.textContent = '.rhv-sit{font-size:12px;padding:6px 8px;margin:0;width:auto;min-width:170px}'
    + '.rhv-badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700;white-space:nowrap}'
    + '.rhv-on{background:#14532d;color:#bbf7d0}.rhv-rep{background:#78350f;color:#fde68a}.rhv-off{background:#3f3f46;color:#e4e4e7}'
    + '.rhv-thumb{width:64px;aspect-ratio:1.74;object-fit:cover;border-radius:6px;display:block;margin-bottom:6px;border:1px solid var(--border)}'
    + '.rhv-nothumb{width:64px;aspect-ratio:1.74;border-radius:6px;display:grid;place-items:center;margin-bottom:6px;border:1px dashed var(--border);font-size:10px;color:var(--muted)}'
    + '.rhv-cover-btn{font-size:12px;padding:4px 9px;margin-top:6px}'
    + '.rhv-diag{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0 4px;font-size:13px;color:var(--muted)}'
    + '.rhv-sub{font-size:12px;color:var(--muted);margin-top:4px}'
    + '.rhv-box{border:1px solid var(--border);border-radius:10px;padding:12px;margin:10px 0}.rhv-box h4{margin:0 0 8px}'
    + '.rhv-warn{color:#fbbf24}';
  document.head.append(css);

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SIT = {
    ativo: { label: 'À venda', cls: 'rhv-on', help: 'Aparece na loja e pode ser comprado.' },
    reposicao: { label: 'Em reposição', cls: 'rhv-rep', help: 'Aparece na loja com o aviso "Estoque em reposição" e a compra fica bloqueada.' },
    oculto: { label: 'Oculto', cls: 'rhv-off', help: 'Não aparece na loja.' }
  };
  const PLATAFORMAS = ['TikTok', 'Instagram', 'Kwai', 'Facebook', 'YouTube', 'X (Twitter)', 'Telegram', 'Discord'];
  const MAX_IMG = 5 * 1024 * 1024;
  let lastEditId = null, pendingNotice = '', pendingSave = null;

  const situacaoDe = (offer, restocking) => !offer.active ? 'oculto' : restocking.has(offer.id) ? 'reposicao' : 'ativo';
  const refreshCentral = msg => { pendingNotice = msg || ''; const b = document.querySelector('#content [data-st="refresh"]'); if (b) b.click(); };
  const baseApi = api;

  async function loadState() {
    const [offers, restocking] = await Promise.all([
      baseApi('/admin/stock/offers', { cache: 'no-store' }).then(r => r.offers),
      baseApi('/admin/stock/vitrine', { cache: 'no-store' }).then(r => new Set(r.restocking))
    ]);
    return { offers, restocking };
  }
  // Mesmo formato e ordem que a API pública /stock/offers entrega à loja.
  function publicShape(o, sit) {
    const available = sit === 'reposicao' ? 0 : Number(o.stock?.available ?? o.available) || 0;
    return { name: String(o.name || ''), platform: String(o.platform || ''), description: String(o.description || ''),
      price_cents: Number(o.price_cents) || 0, available, image_url: String(o.image_url || ''), restocking: sit === 'reposicao',
      _sort: Number(o.sort_order) || 0 };
  }
  const byPublicOrder = (a, b) => a.platform.localeCompare(b.platform, 'pt-BR', { sensitivity: 'base' }) || a._sort - b._sort || a.price_cents - b.price_cents || a.name.localeCompare(b.name);
  let siteCache = null;
  async function siteData() {
    if (siteCache) return siteCache;
    let config = { texts: {}, images: {}, demos: {} }, products = [];
    try { config = await baseApi('/admin/site', { cache: 'no-store' }); } catch {}
    try { products = (await baseApi('/admin/products', { cache: 'no-store' })).products.filter(p => p.active); } catch {}
    return (siteCache = { config, products });
  }
  function mountPreview(host, readOffers, title) {
    if (typeof window.rabbitPreviewMount !== 'function') {
      const p = document.createElement('p'); p.className = 'rhv-sub rhv-warn';
      p.textContent = 'Prévia indisponível: o módulo de prévia (live-preview.js) não carregou. Atualize com Ctrl+F5.';
      host.append(p); return null;
    }
    // O módulo de prévia escuta alterações no host: usar #content faz a prévia acompanhar o formulário.
    const content = $('content');
    const view = window.rabbitPreviewMount(content, async () => ({ ...(await siteData()), offers: await readOffers() }));
    const box = content.lastElementChild;
    if (box && host !== content) host.append(box);
    if (box && title) { const h = box.querySelector('h3'); if (h) h.textContent = title; }
    if (view?.page) { view.page.value = 'stock'; view.refresh(); }
    return view;
  }

  // Depois que o stock-admin salva o produto (POST/PATCH), envia a capa escolhida e aplica a situação.
  api = async function (path, options = {}) {
    const result = await baseApi(path, options);
    const method = (options.method || 'GET').toUpperCase();
    let id = null;
    if (method === 'POST' && path === '/admin/stock/offers') id = result?.id || null;
    else if (method === 'PATCH' && /^\/admin\/stock\/offers\/[a-zA-Z0-9-]{1,64}$/.test(path)) id = path.split('/').pop();
    if (id && pendingSave && pendingSave.forId === (method === 'POST' ? null : id)) {
      const job = pendingSave; pendingSave = null;
      if (job.file) await uploadCover(id, job.file);
      await baseApi('/admin/stock/offers/' + encodeURIComponent(id) + '/situacao', { method: 'POST', body: JSON.stringify({ situacao: job.sit }) });
      pendingNotice = 'Produto salvo · ' + SIT[job.sit].label + (job.file ? ' · capa enviada' : '') + '.';
    }
    return result;
  };

  // ---------- Tabela "Estoque por produto" ----------
  async function enhanceTable(table) {
    table.dataset.rhv = '1';
    let state, publicCount = null;
    try { state = await loadState(); }
    catch (e) { notice('Não foi possível carregar a situação na loja: ' + e.message + ' (publique o backend da V69.48).'); return; }
    try { const r = await fetch(API + '/stock/offers', { cache: 'no-store' }); if (r.ok) publicCount = (await r.json()).offers.length; } catch {}
    if (!table.isConnected) return;
    const { offers, restocking } = state;
    const byId = new Map(offers.map(o => [o.id, o]));
    const count = { ativo: 0, reposicao: 0, oculto: 0 };

    for (const row of table.querySelectorAll('tr[data-plat]')) {
      const toggle = row.querySelector('[data-st="toggle"]');
      const id = toggle?.dataset.id || row.querySelector('[data-id]')?.dataset.id;
      const offer = byId.get(id);
      if (!offer) continue;
      const sit = situacaoDe(offer, restocking);
      count[sit]++;
      const cells = row.children;
      if (cells[6]) cells[6].innerHTML = '<span class="rhv-badge ' + SIT[sit].cls + '">' + SIT[sit].label + '</span>'
        + (Number(row.dataset.available) === 0 && sit === 'ativo' ? '<div class="rhv-sub">Sem estoque: a loja mostra "Em reposição"</div>' : '');
      const nameCell = cells[0];
      if (nameCell && !nameCell.querySelector('.rhv-thumb,.rhv-nothumb')) {
        const holder = document.createElement('div');
        holder.innerHTML = offer.image_url
          ? '<img class="rhv-thumb" alt="" referrerpolicy="no-referrer" src="' + esc(offer.image_url) + '">'
          : '<div class="rhv-nothumb">sem capa</div>';
        nameCell.prepend(holder);
        const coverBtn = document.createElement('button');
        coverBtn.type = 'button'; coverBtn.className = 'stk-ghost rhv-cover-btn'; coverBtn.textContent = '🖼 Capa e prévia';
        coverBtn.onclick = () => { row.querySelector('[data-st="edit"]')?.click(); };
        nameCell.append(document.createElement('br'), coverBtn);
      }
      if (toggle && !row.querySelector('.rhv-sit')) {
        const select = document.createElement('select');
        select.className = 'rhv-sit';
        select.setAttribute('aria-label', 'Situação na loja de ' + offer.name);
        select.innerHTML = Object.entries(SIT).map(([k, v]) => '<option value="' + k + '"' + (k === sit ? ' selected' : '') + '>' + v.label + '</option>').join('');
        select.onchange = () => changeSituacao(offer, sit, select);
        toggle.replaceWith(select);
      }
    }

    const panel = table.closest('.panel');
    if (panel && !panel.querySelector('.rhv-diag')) {
      const diag = document.createElement('div');
      diag.className = 'rhv-diag';
      diag.setAttribute('role', 'status');
      diag.innerHTML = '<b>Na loja agora:</b>'
        + '<span class="rhv-badge rhv-on">' + count.ativo + ' à venda</span>'
        + '<span class="rhv-badge rhv-rep">' + count.reposicao + ' em reposição</span>'
        + '<span class="rhv-badge rhv-off">' + count.oculto + ' ocultos</span>'
        + (publicCount === null ? '' : '<span>· a loja está recebendo ' + publicCount + ' produto(s)</span>')
        + (count.oculto && !count.ativo && !count.reposicao ? '<span class="rhv-warn">· Todos estão ocultos: mude a Situação para aparecerem na loja.</span>' : '');
      const see = document.createElement('button');
      see.type = 'button'; see.className = 'stk-ghost'; see.textContent = '👁 Ver como está na loja';
      see.onclick = () => {
        if (document.querySelector('#rhvCentralPreview')) { document.querySelector('#rhvCentralPreview').scrollIntoView({ behavior: 'smooth' }); return; }
        const host = document.createElement('div'); host.id = 'rhvCentralPreview';
        panel.after(host);
        mountPreview(host, async () => offers.filter(o => o.active).map(o => publicShape(o, situacaoDe(o, restocking))).sort(byPublicOrder), 'Prévia da loja — situação atual (publicada)');
        host.scrollIntoView({ behavior: 'smooth' });
      };
      diag.append(see);
      const h3 = panel.querySelector('h3');
      (h3 || panel.firstChild).after(diag);
    }
    if (pendingNotice) { notice(pendingNotice); pendingNotice = ''; }
  }

  function changeSituacao(offer, previous, select) {
    const next = select.value;
    if (next === previous) return;
    if (!confirm('Mudar "' + offer.name + '" para ' + SIT[next].label.toUpperCase() + '?\n\n' + SIT[next].help)) { select.value = previous; return; }
    run(async () => {
      select.disabled = true;
      try {
        await baseApi('/admin/stock/offers/' + encodeURIComponent(offer.id) + '/situacao', { method: 'POST', body: JSON.stringify({ situacao: next }) });
        refreshCentral('"' + offer.name + '" agora está: ' + SIT[next].label + '.');
      } catch (e) { select.value = previous; throw e; } finally { select.disabled = false; }
    });
  }

  async function uploadCover(id, f) {
    if (!f) throw Error('Escolha uma imagem.');
    const form = new FormData();
    form.append('file', f);
    return baseApi('/admin/stock/offers/' + encodeURIComponent(id) + '/cover', { method: 'POST', body: form });
  }

  // ---------- Formulário Novo/Editar produto: situação, capa do computador e prévia fiel ----------
  async function enhanceForm(form) {
    form.dataset.rhv = '1';
    pendingSave = null;
    const editId = lastEditId;
    const list = form.querySelector('#stkPlats');
    if (list) for (const p of PLATAFORMAS) if (![...list.options].some(o => o.value === p)) { const o = document.createElement('option'); o.value = p; list.append(o); }
    const plat = form.querySelector('#sfPlat'); if (plat && !plat.value) plat.placeholder = 'TikTok, Instagram…';

    let state = { offers: [], restocking: new Set() };
    try { state = await loadState(); } catch {}
    if (!form.isConnected) return;
    const current = editId ? state.offers.find(o => o.id === editId) : null;

    // Situação na loja (substitui o seletor Ativo/Desativado, que continua sincronizado por baixo)
    const active = form.querySelector('#sfActive');
    const sitBox = document.createElement('div');
    sitBox.innerHTML = '<label for="rhvSit">Situação na loja</label><select id="rhvSit">'
      + Object.entries(SIT).map(([k, v]) => '<option value="' + k + '">' + v.label + ' — ' + v.help + '</option>').join('') + '</select>';
    const sit = sitBox.querySelector('select');
    sit.value = current ? situacaoDe(current, state.restocking) : 'ativo';
    if (active) {
      active.hidden = true;
      const lbl = active.previousElementSibling; if (lbl && lbl.tagName === 'LABEL') lbl.hidden = true;
      active.after(sitBox);
      const sync = () => { active.value = sit.value === 'oculto' ? '0' : '1'; };
      sit.addEventListener('change', sync); sync();
    }

    // Capa: escolher do computador, ver na prévia e só enviar ao Salvar produto
    const img = form.querySelector('#sfImg');
    const coverPrev = form.querySelector('#sfCoverPreview'), coverHint = form.querySelector('#sfCoverHint');
    let draftData = '', draftFile = null;
    if (img) {
      const box = document.createElement('div');
      box.className = 'rhv-box';
      box.innerHTML = '<h4>🖼 Capa do produto</h4><label for="rhvFormFile">Escolher imagem do computador</label>'
        + '<input type="file" id="rhvFormFile" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp">'
        + '<p class="rhv-sub" id="rhvFormHint">PNG, JPG ou WEBP até 5 MB. Formato horizontal (ex.: 1200×690). A capa aparece na prévia abaixo e só é enviada quando você clicar em Salvar produto.</p>'
        + '<div class="actions"><button type="button" class="stk-ghost" id="rhvUndo" hidden>Desfazer imagem escolhida</button></div>';
      const holder = img.closest('div');
      holder.before(box);
      const input = box.querySelector('#rhvFormFile'), hint = box.querySelector('#rhvFormHint'), undo = box.querySelector('#rhvUndo');
      input.onchange = () => {
        const f = input.files[0]; draftFile = null; draftData = ''; undo.hidden = true;
        if (!f) { img.dispatchEvent(new Event('change', { bubbles: true })); return; }
        if (f.size > MAX_IMG) { hint.textContent = 'Imagem muito grande (máximo 5 MB).'; input.value = ''; return; }
        if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { hint.textContent = 'Use PNG, JPG ou WEBP.'; input.value = ''; return; }
        const reader = new FileReader();
        reader.onload = () => {
          draftFile = f; draftData = reader.result; undo.hidden = false;
          hint.textContent = 'Nova capa escolhida: ' + f.name + '. Confira na prévia e clique em Salvar produto para publicar.';
          if (coverPrev) { coverPrev.src = draftData; coverPrev.hidden = false; }
          if (coverHint) coverHint.textContent = 'Prévia da nova capa (ainda não salva)';
          form.dispatchEvent(new Event('change', { bubbles: true }));
        };
        reader.readAsDataURL(f);
      };
      undo.onclick = () => { input.value = ''; draftFile = null; draftData = ''; undo.hidden = true; hint.textContent = 'Imagem descartada.'; img.dispatchEvent(new Event('change', { bubbles: true })); };
    }

    // Aviso de estoque
    const stockNote = document.createElement('p');
    stockNote.className = 'rhv-sub';
    const avail = current ? Number(current.stock?.available) || 0 : 0;
    stockNote.innerHTML = current
      ? 'Unidades disponíveis agora: <b>' + avail + '</b>.' + (avail === 0 ? ' <span class="rhv-warn">Sem unidades, a loja mostra "Em reposição" até você colar o estoque.</span>' : '')
      : '<span class="rhv-warn">Produto novo começa sem unidades: na loja aparece "Em reposição" até você colar o estoque (📋 Colar texto).</span>';
    sitBox.after(stockNote);

    // Ao salvar: guarda a capa e a situação para aplicar logo depois do POST/PATCH do stock-admin
    form.addEventListener('submit', () => { pendingSave = { forId: editId, file: draftFile, sit: sit.value }; }, true);

    // Prévia fiel da loja, atualizada a cada alteração do formulário
    const host = document.createElement('div');
    form.after(host);
    const draft = () => {
      const price = Math.round(Number(form.querySelector('#sfPrice')?.value) * 100) || 0;
      const base = { id: editId || '__novo__', name: form.querySelector('#sfName')?.value.trim() || 'Nome do produto',
        platform: form.querySelector('#sfPlat')?.value.trim() || 'Plataforma', description: form.querySelector('#sfDesc')?.value || '',
        price_cents: price, sort_order: parseInt(form.querySelector('#sfSort')?.value, 10) || 0,
        image_url: draftData || (img?.value.trim() || ''), stock: { available: avail } };
      return base;
    };
    mountPreview(host, async () => {
      const others = state.offers.filter(o => o.active && o.id !== editId).map(o => publicShape(o, situacaoDe(o, state.restocking)));
      if (form.isConnected && sit.value !== 'oculto') others.push(publicShape(draft(), sit.value));
      return others.sort(byPublicOrder);
    }, 'Prévia fiel da loja — este produto ainda NÃO foi salvo');
    if (sit.value === 'oculto' || !current) {
      const p = document.createElement('p'); p.className = 'rhv-sub';
      p.textContent = 'Dica: com "Oculto" o produto some da prévia, igual na loja. Troque para "Em reposição" ou "À venda" para ver o card.';
      host.prepend(p);
    }
    sit.addEventListener('change', () => form.dispatchEvent(new Event('change', { bubbles: true })));
  }

  // Lembra qual produto está sendo editado (o formulário não mostra o id).
  document.addEventListener('click', e => {
    const b = e.target.closest?.('#content [data-st="edit"], #content [data-st="new"]');
    if (b) lastEditId = b.dataset.st === 'edit' ? (b.dataset.id || null) : null;
  }, true);

  const scan = () => {
    const table = document.querySelector('#stkList table.stk-tbl');
    if (table && !table.dataset.rhv) enhanceTable(table);
    const form = document.querySelector('#stkForm');
    if (form && !form.dataset.rhv) enhanceForm(form);
  };
  new MutationObserver(scan).observe($('content'), { childList: true, subtree: true });
  scan();
})();
