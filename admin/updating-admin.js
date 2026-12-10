// RABBITAHEAD V69.39 - Botao "Atualizando Index" na Central de Index.
// Marcado: a loja mostra "Atualizando Index" por cima da capa e a API recusa o pagamento desse Index.
(() => {
  const style = document.createElement('style');
  style.textContent = '.rh-upd-badge{display:inline-block;margin-left:8px;padding:2px 10px;border-radius:999px;background:#78350f;color:#fde68a;font-size:12px;font-weight:700;vertical-align:middle}button.rh-upd-on{background:#b45309!important;border-color:#b45309!important}';
  document.head.append(style);

  const previous = products;
  products = async function () {
    await previous();
    let list, set;
    try {
      list = (await api('/admin/products')).products;
      set = new Set((await api('/admin/updating')).updating);
    } catch (e) { notice('Não foi possível carregar o status "Atualizando": ' + e.message); return; }
    const cards = document.querySelectorAll('#content article.product');
    cards.forEach((card, i) => {
      const p = list[i];
      const actions = card.querySelector('.actions');
      if (!p || !actions || actions.querySelector('[data-rh-upd]')) return;
      const on = set.has(p.id);
      const title = card.querySelector('h3');
      if (on && title && !title.querySelector('.rh-upd-badge')) {
        const badge = document.createElement('span');
        badge.className = 'rh-upd-badge';
        badge.textContent = 'ATUALIZANDO';
        title.append(badge);
      }
      const b = document.createElement('button');
      b.dataset.rhUpd = '1';
      b.textContent = on ? 'Liberar venda (terminei de atualizar)' : 'Marcar como Atualizando';
      if (on) b.classList.add('rh-upd-on');
      b.onclick = () => run(async () => {
        const msg = on
          ? 'Liberar a venda deste Index? A tela "Atualizando Index" sai da loja e o pagamento volta a funcionar.'
          : 'Marcar este Index como "Atualizando"? A loja vai mostrar "Atualizando Index" por cima da capa e NINGUÉM conseguirá pagar até você liberar.';
        if (!confirm(msg)) return;
        await api('/admin/updating/' + encodeURIComponent(p.id), { method: 'POST', body: JSON.stringify({ updating: !on }) });
        await products();
        notice(on ? 'Venda liberada.' : 'Index marcado como Atualizando. Pagamento bloqueado.');
      });
      actions.prepend(b);
    });
  };
})();
