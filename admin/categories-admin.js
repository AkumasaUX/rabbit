// RABBITAHEAD V69.43 - Categorias de Index pelo ADM: criar, renomear, ativar/desativar.
// Tambem coloca "+ Nova categoria" ao lado do campo Categoria no cadastro/edicao de Index.
(() => {
  const style = document.createElement('style');
  style.textContent = '.rhc-row{display:grid;grid-template-columns:1fr auto auto;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid var(--border)}.rhc-row input{margin:0}.rhc-off{opacity:.6}.rhc-n{color:var(--muted);font-size:13px;white-space:nowrap}.rhc-add{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.rhc-add input{flex:1;min-width:200px;margin:0}.rhc-inline{margin-top:8px}';
  document.head.append(style);

  const btn = document.createElement('button');
  btn.id = 'categoriesBtn';
  btn.innerHTML = '<span class="navicon" aria-hidden="true">#</span>Categorias';
  document.getElementById('createBtn').after(btn);
  btn.onclick = () => run(page);

  async function create(name) {
    const r = await api('/admin/categories', { method: 'POST', body: JSON.stringify({ name }) });
    return r.category;
  }

  async function page() {
    selectNav('categoriesBtn');
    $('pageTitle').textContent = 'Categorias';
    const { categories } = await api('/admin/categories');
    const content = $('content');
    content.replaceChildren();

    const addPanel = document.createElement('section');
    addPanel.className = 'panel';
    addPanel.innerHTML = '<h3>Nova categoria</h3><p class="section-note" style="margin:6px 0 12px">Ela aparece na hora no cadastro de Index e, quando tiver Index ativo, no menu e no filtro da loja.</p>';
    const row = document.createElement('div'); row.className = 'rhc-add';
    const input = document.createElement('input'); input.placeholder = 'Ex.: Telegram VIP'; input.maxLength = 40;
    const add = document.createElement('button'); add.textContent = 'Criar categoria';
    add.onclick = () => run(async () => {
      const name = input.value.trim();
      if (!name) { notice('Digite o nome da categoria.'); return; }
      await create(name);
      notice('Categoria "' + name + '" criada.');
      await page();
    });
    input.onkeydown = e => { if (e.key === 'Enter') add.click(); };
    row.append(input, add);
    addPanel.append(row);

    const listPanel = document.createElement('section');
    listPanel.className = 'panel';
    listPanel.style.marginTop = '14px';
    listPanel.innerHTML = '<h3>Categorias existentes</h3><p class="section-note" style="margin:6px 0">Para renomear, mude o nome e aperte Enter. Desativar tira a categoria e os Index dela da loja (nada é apagado).</p>';
    for (const c of categories) {
      const line = document.createElement('div');
      line.className = 'rhc-row' + (c.active ? '' : ' rhc-off');
      const name = document.createElement('input'); name.value = c.name; name.maxLength = 40; name.setAttribute('aria-label', 'Nome da categoria');
      name.onkeydown = e => { if (e.key === 'Enter') name.blur(); };
      name.onchange = () => run(async () => {
        if (name.value.trim() === c.name) return;
        await api('/admin/categories/' + encodeURIComponent(c.id), { method: 'PATCH', body: JSON.stringify({ name: name.value.trim() }) });
        notice('Categoria renomeada.');
        await page();
      });
      const count = document.createElement('span'); count.className = 'rhc-n';
      count.textContent = c.products + (c.products === 1 ? ' Index' : ' Index') + (c.active ? '' : ' · desativada');
      const toggle = document.createElement('button');
      toggle.textContent = c.active ? 'Desativar' : 'Ativar';
      toggle.onclick = () => run(async () => {
        if (c.active && !confirm(c.products ? `Desativar "${c.name}"? Os ${c.products} Index dela somem da loja até você ativar de novo.` : `Desativar "${c.name}"?`)) return;
        await api('/admin/categories/' + encodeURIComponent(c.id), { method: 'PATCH', body: JSON.stringify({ active: !c.active }) });
        notice(c.active ? 'Categoria desativada.' : 'Categoria ativada.');
        await page();
      });
      line.append(name, count, toggle);
      listPanel.append(line);
    }
    content.append(addPanel, listPanel);
    input.focus();
  }

  // "+ Nova categoria" no formulario de Index
  const previousForm = productForm;
  productForm = async function (p = null) {
    await previousForm(p);
    const select = document.getElementById('pCategory');
    if (!select || document.getElementById('rhcQuick')) return;
    const quick = document.createElement('button');
    quick.type = 'button'; quick.id = 'rhcQuick'; quick.className = 'rhc-inline';
    quick.textContent = '+ Nova categoria';
    quick.onclick = () => run(async () => {
      const name = (prompt('Nome da nova categoria (ex.: Telegram VIP):') || '').trim();
      if (!name) return;
      const c = await create(name);
      const opt = document.createElement('option');
      opt.value = c.id; opt.textContent = c.name;
      select.append(opt);
      select.value = c.id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      notice('Categoria "' + c.name + '" criada e selecionada.');
    });
    select.after(quick);
  };
})();
