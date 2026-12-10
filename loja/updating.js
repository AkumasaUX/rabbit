/* RABBITAHEAD V69.39 - "Atualizando Index".
   Quando o ADM marca um Index como "Atualizando": aparece uma tela por cima da capa escrita
   "Atualizando Index" e os botoes de compra ficam bloqueados. A API tambem recusa o pagamento.
   Quando o ADM libera, tudo volta ao normal sozinho. */
(() => {
  const FALLBACK_API = 'https://rabbitahead-api.marcianokaue4.workers.dev';
  const base = () => { try { return API; } catch { return FALLBACK_API; } };
  let updating = new Set();
  const MSG = 'Este Index está sendo atualizado. A compra volta em breve.';

  const css = document.createElement('style');
  css.textContent = `
.rh-upd-host{position:relative}
.rh-upd{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:rgba(8,5,16,.55);border-radius:inherit;color:#fff;text-align:center;pointer-events:none;padding:10px}
.rh-upd b{font-size:clamp(14px,2.2vw,22px);font-weight:800;letter-spacing:.5px;text-transform:uppercase;text-shadow:0 0 14px rgba(168,85,247,.8)}
.rh-upd i{width:34px;height:34px;border-radius:50%;border:3px solid rgba(192,132,252,.25);border-top-color:#c084fc;animation:rhupd 1s linear infinite;display:block}
.rh-upd-card{border-radius:12px}.rh-upd-card b{font-size:14px}.rh-upd-card i{width:24px;height:24px;border-width:2px}
@keyframes rhupd{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.rh-upd i{animation:none}}
.rh-upd-btn{opacity:.55;cursor:not-allowed!important;filter:grayscale(.4)}`;
  document.head.append(css);

  function overlay() {
    const d = document.createElement('div');
    d.className = 'rh-upd';
    d.setAttribute('role', 'status');
    d.innerHTML = '<i aria-hidden="true"></i><b>Atualizando Index</b>';
    return d;
  }
  function cover(host, on) {
    if (!host) return;
    const has = host.querySelector(':scope > .rh-upd');
    if (on && !has) { host.classList.add('rh-upd-host'); host.append(overlay()); }
    if (!on && has) { has.remove(); host.classList.remove('rh-upd-host'); }
  }
  function place(ov, img, card) {
    const r = img.getBoundingClientRect(), c = card.getBoundingClientRect();
    const st = `top:${r.top - c.top}px;left:${r.left - c.left}px;width:${r.width}px;height:${r.height}px`;
    if (ov.dataset.st !== st) { ov.dataset.st = st; ov.style.cssText = 'inset:auto;' + st; }
  }
  addEventListener('resize', () => paint());
  addEventListener('load', () => paint(), true);
  function lockButton(btn, on) {
    if (on && !btn.classList.contains('rh-upd-btn')) {
      btn.classList.add('rh-upd-btn');
      btn.dataset.rhUpdLabel = btn.innerHTML;
      btn.setAttribute('aria-disabled', 'true');
      btn.title = MSG;
      const icon = btn.querySelector('svg');
      btn.textContent = '';
      if (icon) btn.append(icon.cloneNode(true));
      btn.append('Atualizando');
    } else if (!on && btn.classList.contains('rh-upd-btn')) {
      btn.classList.remove('rh-upd-btn');
      btn.removeAttribute('aria-disabled');
      btn.removeAttribute('title');
      if (btn.dataset.rhUpdLabel !== undefined) btn.innerHTML = btn.dataset.rhUpdLabel;
      delete btn.dataset.rhUpdLabel;
    }
  }

  function paint() {
    // Cards do catalogo/inicio: o card e a capa ficam iguais; so um aviso por cima da imagem
    // (posicionado sobre ela, sem mexer na estrutura nem no tamanho do card).
    for (const card of document.querySelectorAll('#app .pc[data-go^="product:"]')) {
      const id = card.dataset.go.slice(8);
      const on = updating.has(id);
      let ov = card.querySelector(':scope > .rh-upd');
      const img = card.querySelector(':scope > img') || card.querySelector('img:not(.rh-upd img)');
      if (on && img) {
        if (!ov) { ov = overlay(); ov.classList.add('rh-upd-card'); card.append(ov); if (getComputedStyle(card).position === 'static') card.style.position = 'relative'; }
        place(ov, img, card);
      } else if (ov) ov.remove();
    }
    // Pagina do produto: tela por cima da imagem grande.
    let pid = null;
    try { if (S.pg[0] === 'product') pid = String(S.pg[1]); } catch { /* sem estado */ }
    const main = document.querySelector('#app .pd .mn2');
    if (main) cover(main, !!pid && updating.has(pid));
    // Botoes de compra
    for (const btn of document.querySelectorAll('#app [data-a^="add:"], #app [data-a^="buy:"]')) {
      const id = btn.dataset.a.split(':')[1];
      lockButton(btn, updating.has(id));
    }
  }

  function blocked(id) { if (!updating.has(String(id))) return false; try { toast(MSG); } catch { alert(MSG); } return true; }

  // Bloqueio dos cliques (antes de qualquer outra acao da loja)
  addEventListener('click', e => {
    const btn = e.target.closest && e.target.closest('#app [data-a^="add:"], #app [data-a^="buy:"]');
    if (btn && updating.has(btn.dataset.a.split(':')[1])) { e.preventDefault(); e.stopImmediatePropagation(); blocked(btn.dataset.a.split(':')[1]); }
  }, true);
  try {
    const add = A.add, buy = A.buy, pay = A.pay;
    if (add) A.add = (id, ...r) => blocked(id) ? undefined : add(id, ...r);
    if (buy) A.buy = (id, ...r) => blocked(id) ? undefined : buy(id, ...r);
    if (pay) A.pay = (...r) => { const hit = (S.cart || []).find(c => updating.has(String(c.id))); if (hit) { blocked(hit.id); return; } return pay(...r); };
  } catch { /* loja sem acoes */ }

  function load() {
    return fetch(base() + '/catalog/updating', { cache: 'no-store', credentials: 'omit' })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(d => { updating = new Set((Array.isArray(d.updating) ? d.updating : []).map(String)); paint(); })
      .catch(() => {});
  }

  const app = document.querySelector('#app');
  if (app) new MutationObserver(paint).observe(app, { childList: true, subtree: true });
  load();
  setInterval(() => { if (!document.hidden) load(); }, 60000);
})();
