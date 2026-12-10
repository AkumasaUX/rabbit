// RABBITAHEAD V69.33 - Imagens de dentro do produto (admin).
// A capa do produto NAO e alterada aqui: ela continua em "Enviar imagem" na Central de Index.
// Tudo fica em rascunho ate clicar em "Publicar na loja".
(() => {
  const CAT = { Privacy: 'privacy', OnlyFans: 'onlyfans', Fotomodel: 'fotomodel', Fatalmodel: 'fotomodel', Pack: 'pack', Packs: 'pack' };
  let current = null; // { product, state }
  const cache = new Map();

  const style = document.createElement('style');
  style.textContent = `
.rhg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin:14px 0}
.rhg-item{border:1px solid var(--border);border-radius:10px;padding:8px;display:grid;gap:6px;background:rgba(0,0,0,.18)}
.rhg-item img{width:100%;aspect-ratio:3/4;object-fit:cover;border-radius:8px;background:#0d0817}
.rhg-item .n{font-size:12px;color:var(--muted)}
.rhg-item .b{display:flex;flex-wrap:wrap;gap:4px}
.rhg-item .b button{padding:4px 8px;font-size:12px}
.rhg-empty{color:var(--muted);margin:10px 0}
.rhg-state{padding:10px 14px;border-radius:10px;margin:12px 0;border:1px solid var(--border)}
.rhg-state.dirty{border-color:#f59e0b;color:#fcd34d}
.rhg-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px}
.rhg-busy{opacity:.55;pointer-events:none}
.rhg-check{display:flex!important;gap:10px;align-items:center;cursor:pointer;margin-top:14px}
.rhg-check input{width:18px!important;height:18px;margin:0;flex:0 0 auto}`;
  document.head.append(style);

  const navBtn = document.createElement('button');
  navBtn.id = 'galleryBtn';
  navBtn.innerHTML = '<span class="navicon" aria-hidden="true">▦</span>Imagens do produto';
  const createBtn = document.getElementById('createBtn');
  createBtn.after(navBtn);
  navBtn.onclick = () => run(() => page());

  // Botao "Imagens do produto" em cada card da Central de Index.
  const oldProducts = products;
  products = async function () {
    await oldProducts();
    let list;
    try { list = (await api('/admin/products')).products; } catch { return; }
    const cards = document.querySelectorAll('#content article.product');
    cards.forEach((card, i) => {
      const p = list[i];
      const actions = card.querySelector('.actions');
      if (!p || !actions || actions.querySelector('[data-rhg]')) return;
      const b = document.createElement('button');
      b.dataset.rhg = '1';
      b.textContent = 'Imagens do produto';
      b.onclick = () => run(() => page(p.id));
      actions.append(b);
    });
  };

  // Fornece o rascunho para a "Prévia fiel da loja" (live-preview.js).
  window.rabbitGalleryFor = async id => {
    if (!id || id === 'preview-product') return {}; // Index ainda nao cadastrado: nao ha galeria
    if (current && current.product.id === id) return { [id]: draftView(current.state.draft) };
    if (!cache.has(id)) cache.set(id, api('/admin/gallery/' + encodeURIComponent(id)).then(g => g.draft).catch(() => null));
    const d = await cache.get(id);
    return d ? { [id]: draftView(d) } : {};
  };
  function draftView(d) {
    return { galeria: d.galeria.map(i => i.url), prints: d.prints.map(i => i.url), prints_title: d.prints_title };
  }

  function el(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') e.className = v; else if (k.startsWith('on')) e[k] = v; else if (k in e) e[k] = v; else e.setAttribute(k, v);
    }
    e.append(...kids.filter(k => k !== null && k !== undefined));
    return e;
  }
  const btn = (label, fn, title) => el('button', { type: 'button', title: title || label, onclick: () => run(fn) }, label);

  async function page(productId) {
    selectNav('galleryBtn');
    $('pageTitle').textContent = 'Imagens do produto';
    const all = (await api('/admin/products')).products;
    const content = $('content');
    content.replaceChildren();
    current = null;
    cache.clear();
    if (!all.length) { content.append(el('p', { class: 'section-note' }, 'Cadastre um Index primeiro.')); return; }

    const pick = el('select', { 'aria-label': 'Index' });
    for (const p of all) pick.append(el('option', { value: p.id }, p.name + (p.active ? '' : ' (desativado)')));
    pick.value = productId && all.some(p => p.id === productId) ? productId : all[0].id;
    const head = el('section', { class: 'panel', id: 'rhGalleryPage' },
      el('h3', {}, 'Escolha o Index'),
      pick,
      el('p', { class: 'section-note' }, 'A capa não muda aqui (ela continua em "Enviar imagem" na Central de Index). Aqui você coloca os prints e imagens do que vem dentro do produto. Tudo fica em rascunho e aparece na prévia abaixo; a loja só muda quando você clicar em "Publicar na loja".'));
    const body = el('div');
    content.append(head, body);

    let view = null;
    const load = async () => {
      const product = all.find(p => p.id === pick.value);
      const state = await api('/admin/gallery/' + encodeURIComponent(product.id));
      current = { product, state };
      draw(body);
      if (!view && window.rabbitPreviewMount) {
        view = window.rabbitPreviewMount(content, async () => {
          const p = current.product;
          return {
            config: await api('/admin/site'),
            id: p.id,
            hasFile: !!p.has_file,
            products: [{ ...p, category_slug: CAT[p.category_name] || p.category_id }]
          };
        });
        view.page.value = 'product';
        view.refresh();
      } else if (view) view.refresh();
    };
    pick.onchange = () => run(load);
    await load();
    page.refresh = () => view && view.refresh();
  }

  async function apply(next) {
    current.state = next;
    draw(document.querySelector('#rhGalleryPage + div'));
    page.refresh && page.refresh();
  }

  function ids(block) { return current.state.draft[block].map(i => i.id); }
  async function put(change) {
    const d = current.state.draft;
    const body = { rev: current.state.rev, galeria: ids('galeria'), prints: ids('prints'), prints_mirror: false, prints_title: d.prints_title, ...change };
    await apply(await api('/admin/gallery/' + encodeURIComponent(current.product.id), { method: 'PUT', body: JSON.stringify(body) }));
  }

  async function upload(block, files, replace) {
    const box = document.querySelector('#rhGalleryPage + div');
    box.classList.add('rhg-busy');
    let sent = 0, failed = [];
    try {
      for (const f of files) {
        if (f.size > 5 * 1024 * 1024) { failed.push(f.name + ' (acima de 5 MB)'); continue; }
        notice(`Enviando ${sent + failed.length + 1} de ${files.length}…`);
        const form = new FormData();
        form.append('file', f);
        try {
          const q = '?block=' + block + (replace ? '&replace=' + encodeURIComponent(replace) : '');
          current.state = await api('/admin/gallery/' + encodeURIComponent(current.product.id) + '/upload' + q, { method: 'POST', body: form });
          sent++;
        } catch (e) { failed.push(f.name + ' (' + e.message + ')'); }
      }
    } finally {
      box.classList.remove('rhg-busy');
      await apply(current.state);
    }
    notice(failed.length ? `${sent} enviada(s). Não enviadas: ${failed.join('; ')}` : `${sent} imagem(ns) enviada(s) para o rascunho.`);
  }

  function filePicker(multiple, onPick) {
    const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
    input.multiple = multiple;
    input.onchange = () => { const files = [...input.files]; input.value = ''; if (files.length) run(() => onPick(files)); };
    input.click();
  }

  function grid(block) {
    const list = current.state.draft[block];
    if (!list.length) return el('p', { class: 'rhg-empty' }, block === 'galeria' ? 'Nenhuma imagem: a página do produto continua mostrando a capa.' : 'Nenhuma imagem ainda. A seção só aparece na loja quando tiver pelo menos uma imagem publicada.');
    const g = el('div', { class: 'rhg-grid' });
    list.forEach((item, i) => {
      const move = d => () => { const order = ids(block); const [x] = order.splice(i, 1); order.splice(i + d, 0, x); return put({ [block]: order }); };
      const actions = el('div', { class: 'b' },
        i > 0 ? btn('◀', move(-1), 'Mover para a esquerda') : null,
        i < list.length - 1 ? btn('▶', move(1), 'Mover para a direita') : null,
        btn('Trocar', () => filePicker(false, files => upload(block, files, item.id)), 'Trocar esta imagem por outra'),
        btn('Remover', () => { if (!confirm('Remover esta imagem do rascunho?')) return; return put({ [block]: ids(block).filter(x => x !== item.id) }); }));
      g.append(el('div', { class: 'rhg-item' }, el('img', { src: item.url, alt: 'Imagem ' + (i + 1), loading: 'lazy' }), el('span', { class: 'n' }, '#' + (i + 1)), actions));
    });
    return g;
  }

  function draw(box) {
    if (!box || !current) return;
    const { state } = current;
    const d = state.draft;
    box.replaceChildren();

    const info = state.published_at ? 'Última publicação: ' + new Date(state.published_at).toLocaleString('pt-BR') : 'Ainda não publicado na loja.';
    box.append(el('div', { class: 'rhg-state' + (state.dirty ? ' dirty' : '') }, state.dirty ? '⚠ Há alterações em rascunho que ainda não estão na loja. ' + info : '✓ A loja está igual ao rascunho. ' + info));

    box.append(el('section', { class: 'panel', style: 'margin-top:14px' },
      el('h3', {}, 'Imagens do topo da página do produto'),
      el('p', { class: 'section-note', style: 'margin:6px 0' }, 'São a imagem grande e as miniaturas que aparecem quando o cliente abre o produto. A primeira vira a imagem grande. A capa do catálogo (início, categorias, carrinho) NÃO muda. Se deixar vazio, continua usando a capa como hoje.'),
      el('div', { class: 'rhg-row' }, btn('Adicionar imagens', () => filePicker(true, files => upload('galeria', files)))),
      grid('galeria')));

    const title = el('input', { value: d.prints_title, maxLength: 80, placeholder: 'Veja o que vem dentro' });
    title.onchange = () => run(() => put({ prints_title: title.value }));
    box.append(el('section', { class: 'panel', style: 'margin-top:14px' },
      el('h3', {}, 'Imagens de dentro do produto'),
      el('p', { class: 'section-note', style: 'margin:6px 0' }, 'Prints ou imagens do que o cliente vai receber. Aparecem na página do produto, antes de "O que você receberá?". A capa não muda. PNG, JPG ou WEBP, até 5 MB cada, até 30 imagens.'),
      el('label', {}, 'Título da seção'), title,
      el('div', { class: 'rhg-row' }, btn('Adicionar imagens', () => filePicker(true, files => upload('prints', files)))),
      grid('prints')));

    // Publicar / descartar
    box.append(el('section', { class: 'panel', style: 'margin-top:14px' },
      el('h3', {}, 'Publicação'),
      el('p', { class: 'section-note', style: 'margin:6px 0' }, 'Confira na prévia abaixo. A loja só muda quando você publica.'),
      el('div', { class: 'rhg-row' },
        btn('Publicar na loja', async () => {
          if (!state.dirty) { notice('Nada novo para publicar.'); return; }
          if (!confirm('Publicar as imagens deste Index na loja?')) return;
          await apply(await api('/admin/gallery/' + encodeURIComponent(current.product.id) + '/publish', { method: 'POST', body: JSON.stringify({ rev: state.rev }) }));
          notice('Publicado. Atualize a loja (Ctrl+F5) para ver.');
        }),
        btn('Descartar rascunho', async () => {
          if (!state.dirty) { notice('Não há rascunho para descartar.'); return; }
          if (!confirm('Descartar as alterações e voltar ao que está na loja?')) return;
          await apply(await api('/admin/gallery/' + encodeURIComponent(current.product.id) + '/discard', { method: 'POST', body: JSON.stringify({ rev: state.rev }) }));
          notice('Rascunho descartado.');
        }))));
  }
})();
