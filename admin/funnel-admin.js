// RABBITAHEAD V69.47 - Funil de clientes: quem comprou o que, quem gerou PIX e nao pagou, e o WhatsApp de quem informou.
(() => {
  const style = document.createElement('style');
  style.textContent = '.fnl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:10px 0}.fnl-grid div{background:#0c0912;border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-size:13px;color:var(--muted)}.fnl-grid b{display:block;font-size:20px;color:#fff}.fnl-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0}.fnl-bar input,.fnl-bar select{width:auto;min-width:140px;margin:0}.fnl-bar label{display:flex;gap:6px;align-items:center;font-size:13px;color:var(--muted)}.fnl-bar label input{min-width:0}.fnl-wrap{overflow-x:auto}.fnl-tbl{width:100%;border-collapse:collapse;font-size:13px}.fnl-tbl th,.fnl-tbl td{border-bottom:1px solid var(--border);padding:8px;text-align:left;vertical-align:top}.fnl-tbl small{display:block;color:var(--muted)}.fnl-st{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700;white-space:nowrap}.fnl-unpaid{background:#78350f;color:#fde68a}.fnl-paid{background:#1e3a8a;color:#bfdbfe}.fnl-delivered{background:#14532d;color:#bbf7d0}.fnl-wa{display:inline-block;padding:4px 10px;border-radius:8px;background:#059669;color:#fff;text-decoration:none;font-size:12px;font-weight:700;white-space:nowrap}.fnl-none{color:var(--muted)}';
  document.head.append(style);

  const btn = document.createElement('button');
  btn.id = 'funnelBtn';
  btn.innerHTML = '<span class="navicon" aria-hidden="true">⛛</span>Funil de clientes';
  document.querySelector('nav').insertBefore(btn, document.getElementById('logoutBtn'));
  btn.onclick = () => run(page);

  const STATUS = { unpaid: 'Gerou PIX e não pagou', paid: 'Pago', delivered: 'Pago e entregue' };
  const filters = { status: '', whatsapp: false, q: '', from: '', to: '' };
  let last = [];

  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const when = s => { const d = new Date(String(s).replace(' ', 'T') + 'Z'); return isNaN(d) ? String(s) : d.toLocaleString('pt-BR'); };
  const brl = c => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const waNumber = n => (n.length <= 11 ? '55' : '') + n;
  const waPretty = n => { const m = n.match(/^(?:55)?(\d{2})(\d{4,5})(\d{4})$/); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n; };
  const waLink = o => {
    const first = String(o.name || '').split(' ')[0];
    const text = o.status === 'unpaid'
      ? `Olá ${first}! Vi que você gerou um PIX de ${o.product} na RabbitAhead e não finalizou. Posso te ajudar?`
      : `Olá ${first}! Aqui é da RabbitAhead, sobre sua compra de ${o.product}.`;
    return 'https://wa.me/' + waNumber(o.whatsapp) + '?text=' + encodeURIComponent(text);
  };

  function query() {
    const p = new URLSearchParams();
    if (filters.status) p.set('status', filters.status);
    if (filters.whatsapp) p.set('whatsapp', '1');
    if (filters.q) p.set('q', filters.q);
    if (filters.from) p.set('from', filters.from);
    if (filters.to) p.set('to', filters.to);
    const s = p.toString();
    return '/admin/funnel' + (s ? '?' + s : '');
  }

  function csv(rows) {
    const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const head = ['Data', 'Nome', 'E-mail', 'WhatsApp', 'Produto', 'Quantidade', 'Valor (R$)', 'Status', 'Pedido'];
    const lines = rows.map(o => [when(o.created_at), o.name, o.email, o.whatsapp ? waPretty(o.whatsapp) : '', o.product, o.quantity,
      (o.total_cents / 100).toFixed(2).replace('.', ','), STATUS[o.status] || o.status, o.order_id].map(cell).join(';'));
    const blob = new Blob(['﻿' + [head.map(cell).join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'funil-clientes-' + new Date().toISOString().slice(0, 10) + '.csv' });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function page() {
    selectNav('funnelBtn');
    $('pageTitle').textContent = 'Funil de clientes';
    const data = await api(query());
    last = data.orders;
    const s = data.summary;
    const content = $('content');
    content.replaceChildren();

    const panel = el('section', { className: 'panel' });
    panel.append(el('h3', { textContent: 'Funil de clientes' }),
      el('p', { className: 'section-note', style: 'margin:6px 0', textContent: 'Todas as compras (contas do estoque e Index), inclusive quem gerou o PIX e não pagou. O WhatsApp aparece quando o cliente informou no cadastro.' }));

    const grid = el('div', { className: 'fnl-grid' });
    for (const [label, value] of [['Pedidos', s.orders], ['Pagos', s.paid], ['Não pagos', s.unpaid], ['Faturado', brl(s.revenue_cents)], ['Clientes', s.customers], ['Com WhatsApp', s.with_whatsapp]]) {
      grid.append(el('div', {}, el('b', { textContent: value }), label));
    }
    panel.append(grid);

    const status = el('select');
    for (const [v, t] of [['', 'Todos os status'], ['paid', 'Só pagos'], ['unpaid', 'Só não pagos']]) status.append(el('option', { value: v, textContent: t, selected: filters.status === v }));
    const wa = el('input', { type: 'checkbox', checked: filters.whatsapp });
    const q = el('input', { type: 'search', placeholder: 'Buscar nome ou e-mail', value: filters.q, maxLength: 100 });
    const from = el('input', { type: 'date', value: filters.from, title: 'De' });
    const to = el('input', { type: 'date', value: filters.to, title: 'Até' });
    const apply = el('button', { type: 'button', textContent: 'Filtrar' });
    const clear = el('button', { type: 'button', className: 'stk-ghost', textContent: 'Limpar' });
    const exp = el('button', { type: 'button', textContent: 'Exportar CSV', disabled: !last.length });
    apply.onclick = () => run(async () => { Object.assign(filters, { status: status.value, whatsapp: wa.checked, q: q.value.trim(), from: from.value, to: to.value }); await page(); });
    q.onkeydown = e => { if (e.key === 'Enter') apply.click(); };
    clear.onclick = () => run(async () => { Object.assign(filters, { status: '', whatsapp: false, q: '', from: '', to: '' }); await page(); });
    exp.onclick = () => csv(last);
    panel.append(el('div', { className: 'fnl-bar' }, status, el('label', {}, wa, 'Só com WhatsApp'), q, from, to, apply, clear, exp));

    if (data.truncated) panel.append(el('p', { className: 'section-note', textContent: 'Mostrando os 1000 pedidos mais recentes. Use os filtros para ver pedidos mais antigos.' }));

    if (!last.length) {
      panel.append(el('p', { className: 'fnl-none', textContent: 'Nenhum pedido encontrado com esses filtros.' }));
    } else {
      const tbody = el('tbody');
      for (const o of last) {
        const contact = o.whatsapp
          ? el('td', {}, el('a', { className: 'fnl-wa', href: waLink(o), target: '_blank', rel: 'noopener noreferrer', textContent: 'WhatsApp' }), el('small', { textContent: waPretty(o.whatsapp) }))
          : el('td', { className: 'fnl-none', textContent: '—' });
        tbody.append(el('tr', {},
          el('td', { textContent: when(o.created_at) }),
          el('td', {}, el('b', { textContent: o.name }), el('small', { textContent: o.email })),
          contact,
          el('td', {}, o.product, el('small', { textContent: o.kind === 'stock' ? o.quantity + ' conta(s)' : 'Index' })),
          el('td', { textContent: brl(o.total_cents) }),
          el('td', {}, el('span', { className: 'fnl-st fnl-' + o.status, textContent: STATUS[o.status] || o.status }))));
      }
      const head = el('tr');
      for (const h of ['Data', 'Cliente', 'WhatsApp', 'Comprou', 'Valor', 'Status']) head.append(el('th', { textContent: h }));
      panel.append(el('div', { className: 'fnl-wrap' }, el('table', { className: 'fnl-tbl' }, el('thead', {}, head), tbody)));
    }
    content.append(panel);
  }
})();
