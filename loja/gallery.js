/* RABBITAHEAD V69.33 - Imagens de dentro do produto (prints).
   1) Topo da pagina do produto: imagens proprias no lugar da capa (so dentro do produto; opcional).
   2) Secao de imagens antes de "O que voce recebera?".
   A capa do catalogo nao muda. Nao altera precos, checkout, login nem downloads. So le /catalog/galleries (publicado). */
(() => {
  const FALLBACK_API = 'https://rabbitahead-api.marcianokaue4.workers.dev';
  const apiBase = (() => { try { return API; } catch { return FALLBACK_API; } })();
  const isPreview = /preview\.html$/.test(location.pathname) && window.parent !== window;
  let data = {};

  const safeUrl = u => { try { const x = new URL(String(u)); return x.protocol === 'https:' && !x.username && !x.password ? x.href : null; } catch { return null; } };
  function clean(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [id, g] of Object.entries(raw)) {
      if (!g || typeof g !== 'object') continue;
      const list = v => (Array.isArray(v) ? v : []).map(safeUrl).filter(Boolean).slice(0, 30);
      out[id] = { galeria: list(g.galeria), prints: list(g.prints), prints_title: typeof g.prints_title === 'string' ? g.prints_title.slice(0, 80) : '' };
    }
    return out;
  }

  const css = document.createElement('style');
  css.id = 'rh-gallery-v6933';
  css.textContent = `
.th.rhg{overflow-x:auto;scrollbar-width:thin;padding-bottom:6px}
.th.rhg img{flex:0 0 calc((100% - 30px)/4);max-width:calc((100% - 30px)/4)}
.rh-prints .rh-pg{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px}
.rh-prints .rh-pg img{width:100%;aspect-ratio:3/4;object-fit:cover;border-radius:14px;border:1px solid var(--ln,#3b2a57);cursor:zoom-in;display:block;background:#0d0817;transition:transform .2s,box-shadow .2s}
.rh-prints .rh-pg img:hover{transform:translateY(-2px);box-shadow:0 0 18px rgba(139,92,246,.45)}
@media(max-width:640px){.rh-prints .rh-pg{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}}
#rh-lb{position:fixed;inset:0;z-index:90;background:rgba(5,3,10,.92);display:none;align-items:center;justify-content:center}
#rh-lb.on{display:flex}
#rh-lb img{max-width:92vw;max-height:86vh;border-radius:12px;box-shadow:0 0 40px rgba(139,92,246,.5)}
#rh-lb [data-lb]{position:absolute;color:#fff;font-size:34px;line-height:1;padding:12px 16px;cursor:pointer;user-select:none;border-radius:12px;background:rgba(139,92,246,.25)}
#rh-lb [data-lb=x]{top:16px;right:16px;font-size:26px}
#rh-lb [data-lb=p]{left:12px;top:50%;transform:translateY(-50%)}
#rh-lb [data-lb=n]{right:12px;top:50%;transform:translateY(-50%)}
#rh-lb .ct{position:absolute;bottom:18px;left:0;right:0;text-align:center;color:#cbb8ef;font-size:14px}`;
  document.head.append(css);

  // Visualizador em tela cheia (divs, nao botoes: a previa do admin bloqueia cliques em botoes).
  const lb = document.createElement('div');
  lb.id = 'rh-lb';
  lb.setAttribute('role', 'dialog');
  lb.setAttribute('aria-modal', 'true');
  lb.innerHTML = '<span data-lb="x" role="button" tabindex="0" aria-label="Fechar">✕</span><span data-lb="p" role="button" tabindex="0" aria-label="Anterior">‹</span><img alt=""><span data-lb="n" role="button" tabindex="0" aria-label="Próxima">›</span><div class="ct"></div>';
  document.body.append(lb);
  let lbList = [], lbAt = 0;
  const lbShow = () => { lb.querySelector('img').src = lbList[lbAt]; lb.querySelector('.ct').textContent = (lbAt + 1) + ' / ' + lbList.length; const many = lbList.length > 1; lb.querySelector('[data-lb=p]').style.display = many ? '' : 'none'; lb.querySelector('[data-lb=n]').style.display = many ? '' : 'none'; };
  const lbOpen = (list, at) => { lbList = list; lbAt = at; lbShow(); lb.classList.add('on'); };
  const lbClose = () => lb.classList.remove('on');
  const lbStep = d => { lbAt = (lbAt + d + lbList.length) % lbList.length; lbShow(); };
  lb.addEventListener('click', e => { const k = e.target.dataset?.lb; if (k === 'x' || e.target === lb) lbClose(); else if (k === 'p') lbStep(-1); else if (k === 'n') lbStep(1); });
  addEventListener('keydown', e => { if (!lb.classList.contains('on')) return; if (e.key === 'Escape') lbClose(); else if (e.key === 'ArrowLeft') lbStep(-1); else if (e.key === 'ArrowRight') lbStep(1); });

  function currentId() { try { return S.pg[0] === 'product' ? String(S.pg[1]) : null; } catch { return null; } }

  function enhance() {
    const pd = document.querySelector('#app .pd');
    if (!pd) return;
    const id = currentId();
    if (!id) return;
    const g = data[id] || { galeria: [], prints: [], prints_title: '' };
    const sig = id + '|' + JSON.stringify(g);
    if (pd.dataset.rhg === sig) return;
    pd.dataset.rhg = sig;

    // Topo da pagina do produto: se houver imagens proprias, elas substituem a capa SO aqui dentro
    // (imagem grande + miniaturas). Catalogo, carrinho e biblioteca continuam usando a capa.
    const th = pd.querySelector('.th'), mi = pd.querySelector('#mi');
    if (th && mi) {
      if (!mi.dataset.rhCover) {
        mi.dataset.rhCover = mi.getAttribute('src');
        th.dataset.rhOriginal = th.innerHTML;
      }
      if (g.galeria.length) {
        const list = g.galeria;
        th.replaceChildren();
        th.classList.toggle('rhg', list.length > 4);
        list.forEach((src, j) => {
          const im = document.createElement('img');
          im.src = src;
          im.alt = 'Imagem ' + (j + 1);
          if (j === 0) im.className = 'on';
          im.addEventListener('click', () => { mi.src = src; th.querySelectorAll('img').forEach(x => x.classList.toggle('on', x === im)); });
          th.append(im);
        });
        mi.src = list[0];
      } else if (th.dataset.rhOriginal !== undefined && mi.getAttribute('src') !== mi.dataset.rhCover) {
        th.innerHTML = th.dataset.rhOriginal;
        th.classList.remove('rhg');
        mi.src = mi.dataset.rhCover;
      }
    }

    // Imagens de dentro do produto, logo abaixo do produto e antes de "O que voce recebera?". A capa nao e tocada.
    for (const old of document.querySelectorAll('#app .rh-prints')) old.remove();
    if (g.prints.length) {
      const sec = document.createElement('section');
      sec.className = 'sec rh-prints';
      const h2 = document.createElement('h2'), span = document.createElement('span');
      const words = (g.prints_title || 'Veja o que vem dentro').trim().split(/\s+/);
      const last = words.pop();
      span.append(document.createTextNode(words.length ? words.join(' ') + ' ' : ''));
      const em = document.createElement('em');
      em.textContent = last;
      span.append(em);
      h2.append(span);
      const grid = document.createElement('div');
      grid.className = 'rh-pg';
      g.prints.forEach((src, j) => {
        const im = document.createElement('img');
        im.src = src;
        im.alt = 'Print ' + (j + 1);
        im.loading = 'lazy';
        im.addEventListener('click', () => lbOpen(g.prints, j));
        grid.append(im);
      });
      sec.append(h2, grid);
      pd.after(sec);
    }
  }

  const app = document.querySelector('#app');
  if (app) new MutationObserver(enhance).observe(app, { childList: true, subtree: true });

  if (isPreview) {
    // Previa do admin: recebe o RASCUNHO junto com a mensagem da previa.
    addEventListener('message', e => {
      if (e.source !== parent || e.data?.type !== 'rabbit-preview') return;
      if (e.data.galleries && typeof e.data.galleries === 'object') data = clean(e.data.galleries);
      const pd = document.querySelector('#app .pd');
      if (pd) delete pd.dataset.rhg;
      enhance();
    });
  } else {
    fetch(apiBase + '/catalog/galleries', { cache: 'no-store', credentials: 'omit' })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(x => { data = clean(x.galleries); const pd = document.querySelector('#app .pd'); if (pd) delete pd.dataset.rhg; enhance(); })
      .catch(() => {});
  }
  enhance();
})();
