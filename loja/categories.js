/* RABBITAHEAD V69.43 - Categorias novas criadas no ADM aparecem na loja:
   no menu (antes de Lancamentos), no filtro do catalogo e no selo do card.
   As categorias que ja existiam continuam exatamente como estao. */
(() => {
  const FALLBACK_API = 'https://rabbitahead-api.marcianokaue4.workers.dev';
  const base = () => { try { return API; } catch { return FALLBACK_API; } };
  let byProduct = null; // id do produto -> nome da categoria (como a loja usa)
  let activeNames = [];

  // Nome que a loja ja usa para essa categoria (ex.: banco "Packs" = loja "Pack").
  function canonical(name) {
    const low = name.toLowerCase();
    try {
      for (const [key] of nav) {
        if (!key.startsWith('cat:')) continue;
        const k = key.slice(4);
        if (k.toLowerCase() === low || k.toLowerCase() + 's' === low) return k;
      }
    } catch { /* sem menu */ }
    return name;
  }

  function addMenus() {
    try {
      const have = new Set(nav.filter(n => n[0].startsWith('cat:')).map(n => n[0].slice(4).toLowerCase()));
      const used = new Set(Object.values(byProduct || {}));
      for (const name of activeNames) {
        const c = canonical(name);
        if (have.has(c.toLowerCase()) || !used.has(c)) continue; // menu so com Index ativo
        const at = nav.findIndex(n => n[0] === 'feat');
        nav.splice(at < 0 ? nav.length : at, 0, ['cat:' + c, c]);
        have.add(c.toLowerCase());
        if (typeof SC !== 'undefined' && !SC.includes(c)) SC.push(c);
      }
    } catch { /* loja sem menu */ }
  }

  function patch() {
    if (!byProduct) return false;
    let changed = false;
    try {
      for (const p of S.P) {
        const c = byProduct[p.id];
        if (c && p.c !== c && (p.c === 'Outros' || !p.c)) { p.c = c; changed = true; }
      }
    } catch { return false; }
    return changed;
  }

  function apply() {
    const before = (() => { try { return nav.length; } catch { return 0; } })();
    const changed = patch();
    addMenus();
    const after = (() => { try { return nav.length; } catch { return 0; } })();
    if (changed || after !== before) {
      // so redesenha em telas de vitrine, para nao apagar o que alguem esta digitando
      let pg = '';
      try { pg = S.pg[0]; } catch { /* sem estado */ }
      if (['home', 'cat', 'catalog', 'product', 'search', 'feat'].includes(pg)) { try { render(); } catch { /* sem render */ } }
    }
  }

  Promise.all([
    fetch(base() + '/catalog/categories', { cache: 'no-store', credentials: 'omit' }).then(r => r.ok ? r.json() : { categories: [] }),
    fetch(base() + '/catalog/products', { cache: 'no-store', credentials: 'omit' }).then(r => r.ok ? r.json() : { products: [] })
  ]).then(([c, p]) => {
    activeNames = (c.categories || []).map(x => String(x.name));
    byProduct = {};
    for (const x of p.products || []) if (x.category_name) byProduct[x.id] = canonical(String(x.category_name));
    apply();
    // a lista de produtos da loja chega por conta propria; confere de novo por alguns segundos
    let n = 0;
    const timer = setInterval(() => { apply(); if (++n >= 20) clearInterval(timer); }, 500);
  }).catch(() => {});
})();
