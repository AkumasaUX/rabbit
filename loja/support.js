/* RABBITAHEAD V69.38 - (inclui limpeza de "Meus Produtos")
   V69.37 - Pagina Suporte com o botao "Contratar suporte no WhatsApp"
   (usa o WhatsApp que ja esta cadastrado no ADM, o mesmo do botao flutuante)
   e rodape sem o link "Painel admin". Logo, menus e o resto da loja nao mudam. */
(() => {
  const FALLBACK_API = 'https://rabbitahead-api.marcianokaue4.workers.dev';
  const base = () => { try { return API; } catch { return FALLBACK_API; } };
  const WA_RE = /^https:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|chat\.whatsapp\.com|(www\.)?whatsapp\.com)\//i;
  let configLink = null, configTried = false;

  const css = document.createElement('style');
  css.textContent = `
.rh-sup{max-width:560px;margin:0 auto;text-align:center}
.rh-sup .wa{display:inline-flex;align-items:center;gap:10px;justify-content:center;background:#16a34a;border-color:#16a34a;color:#fff;font-weight:700;margin-top:18px;padding:14px 22px;cursor:pointer;box-shadow:0 0 18px rgba(34,197,94,.35)}
.rh-sup .wa:hover{background:#15803d}
.rh-sup .wa svg{width:22px;height:22px;fill:currentColor}
.rh-sup p{color:var(--mut,#a89cc0);margin-top:8px}
.rh-sup .msg{min-height:20px;margin-top:12px;color:#fcd34d;font-size:14px}`;
  document.head.append(css);

  // 1) botao de WhatsApp que ja existe na loja (configurado pelo ADM)
  function existingButton() {
    const list = document.querySelectorAll('#rhWaBtn, .rhWaBtn, [id^="rhWa"], a[href*="wa.me/"], a[href*="whatsapp.com/"]');
    for (const el of list) if (!el.closest('.rh-sup')) return el;
    return null;
  }
  // 2) link salvo nas configuracoes do site (ADM > Editar site)
  async function linkFromConfig() {
    if (configTried) return configLink;
    configTried = true;
    try {
      const r = await fetch(base() + '/site/content', { cache: 'no-store', credentials: 'omit' });
      const cfg = await r.json();
      for (const group of ['demos', 'images', 'texts']) {
        for (const [k, v] of Object.entries(cfg?.[group] || {})) {
          if (typeof v !== 'string') continue;
          if (WA_RE.test(v.trim())) { configLink = v.trim(); return configLink; }
          if (/whats|wa_|_wa|zap/i.test(k)) {
            const digits = v.replace(/\D/g, '');
            if (digits.length >= 10 && digits.length <= 15) { configLink = 'https://wa.me/' + (digits.length <= 11 ? '55' + digits : digits); return configLink; }
          }
        }
      }
    } catch { /* sem configuracao */ }
    return configLink;
  }

  async function openWhatsApp(msg) {
    const el = existingButton();
    if (el) {
      const href = el.getAttribute('href') || el.dataset.href || '';
      if (WA_RE.test(href)) { window.open(href, '_blank', 'noopener,noreferrer'); return; }
      el.click(); // usa o mesmo comportamento do botao flutuante
      return;
    }
    const link = await linkFromConfig();
    if (link) { window.open(link, '_blank', 'noopener,noreferrer'); return; }
    msg.textContent = 'O WhatsApp do suporte ainda não foi cadastrado no ADM.';
  }

  const WA_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 00-8.6 15.1L2 22l5-1.3A10 10 0 1012 2zm0 18.2a8.2 8.2 0 01-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1112 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 01-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 00-.7.3 3 3 0 00-.9 2.2 5.2 5.2 0 001.1 2.7 11.8 11.8 0 004.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.2-1.2-.2-.2-.4-.3z"/></svg>';

  R.sup = () => {
    const html = shell('<div class=ct><div class="cd rh-sup"><h1>Suporte</h1><p>Fale com a nossa equipe pelo WhatsApp.</p><a class="btn wa" role="button" tabindex="0" id="rhSupWa">' + WA_ICON + '<span>Contratar suporte no WhatsApp</span></a><div class="msg" id="rhSupMsg"></div></div></div>');
    queueMicrotask(() => {
      const b = document.getElementById('rhSupWa'), m = document.getElementById('rhSupMsg');
      if (!b) return;
      b.onclick = () => openWhatsApp(m);
      b.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openWhatsApp(m); } };
    });
    return html;
  };

  // Rodape: tira so o link "Painel admin" (e o separador); "Suporte" continua.
  function cleanFooter() {
    for (const a of document.querySelectorAll('#app a[data-go="a_dash"]')) {
      const next = a.nextSibling;
      if (next && next.nodeType === 3 && next.nodeValue.trim() === '·') next.remove();
      a.remove();
    }
  }
  // "Meus Produtos": tira o botao "Meus Index hospedados" e a frase do historico/24 horas.
  // Lista, busca, filtro e o botao Baixar continuam iguais.
  function cleanLibrary() {
    for (const b of document.querySelectorAll('#app [data-a="factoryMine"]')) b.remove();
    for (const p of document.querySelectorAll('#app p.sb')) {
      if (/24\s*horas|hist[oó]rico permanente/i.test(p.textContent)) { p.remove(); continue; }
      let pg = '';
      try { pg = S.pg[0]; } catch { /* sem estado */ }
      const prev = p.previousElementSibling;
      if (pg === 'lib' && prev && prev.tagName === 'H1') p.remove();
    }
  }
  // V69.45 - "Atualizacoes" da area do cliente: tira o aviso de "versao de homologacao".
  try {
    R.upd = () => cl('upd', '<h1>Atualizações</h1><p class=sb>Nenhuma atualização disponível no momento.</p><div class=cd>Novidades e Index novos aparecem em <a data-go=feat style="color:var(--n)">Lançamentos</a>.</div>');
  } catch { /* loja sem area do cliente */ }

  function onChange() { cleanFooter(); cleanLibrary(); }

  const app = document.querySelector('#app');
  if (app) new MutationObserver(onChange).observe(app, { childList: true, subtree: true });
  onChange();
})();
