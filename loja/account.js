/* RABBITAHEAD V69.36 - "Minha Conta" do cliente: nome completo, e-mail e foto de perfil.
   Nao altera login, pedidos, downloads, entregas nem pagamentos. */
(() => {
  const FALLBACK_API = 'https://rabbitahead-api.marcianokaue4.workers.dev';
  const base = () => { try { return API; } catch { return FALLBACK_API; } };
  const tok = () => { try { return token; } catch { return ''; } };
  let profile = null, loadingProfile = null;

  const css = document.createElement('style');
  css.textContent = `
.rh-acc{max-width:560px}
.rh-acc .av{display:flex;align-items:center;gap:18px;margin-bottom:6px;flex-wrap:wrap}
.rh-acc .av .ph{width:96px;height:96px;border-radius:50%;border:2px solid var(--v,#8b5cf6);display:grid;place-items:center;overflow:hidden;background:#140b24;box-shadow:0 0 18px rgba(139,92,246,.35);flex:0 0 auto}
.rh-acc .av .ph img{width:100%;height:100%;object-fit:cover}
.rh-acc .av .ph svg{width:40px;height:40px;opacity:.7}
.rh-acc .row2{display:flex;gap:8px;flex-wrap:wrap}
.rh-acc .hint{color:var(--mut,#a89cc0);font-size:13px;margin:6px 0 0}
.rh-acc .warn{border:1px solid #f59e0b;color:#fcd34d;border-radius:10px;padding:10px 14px;margin:0 0 14px}
.rh-acc .msg{min-height:20px;margin-top:8px;font-size:14px}
.rh-acc .msg.rh-er{color:#f87171}.rh-acc .msg.rh-ok{color:#4ade80}
.rh-acc section{margin-top:14px}
.sd .u i.rh-has-photo{overflow:hidden;padding:0}
.sd .u i.rh-has-photo img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}`;
  document.head.append(css);

  async function call(path, method = 'GET', body, isForm) {
    const headers = { Authorization: 'Bearer ' + tok() };
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
    let r;
    try { r = await fetch(base() + path, { method, headers, body: body === undefined ? undefined : (isForm ? body : JSON.stringify(body)) }); }
    catch { throw Error('Sem conexão. Tente de novo.'); }
    let d = {};
    try { d = await r.json(); } catch { /* sem corpo */ }
    if (!r.ok) throw Error(d.error || 'Não foi possível salvar.');
    return d;
  }

  function loadProfile(force) {
    if (!tok()) return Promise.resolve(null);
    if (profile && !force) return Promise.resolve(profile);
    if (!loadingProfile) loadingProfile = call('/account/profile').then(p => { profile = p; paintSidebar(); return p; }).finally(() => { loadingProfile = null; });
    return loadingProfile;
  }

  function setProfile(p) {
    profile = p;
    try { if (S.u) { S.u.n = safe(p.name); S.u.e = safe(p.email); } } catch { /* sem sessao */ }
    const b = document.querySelector('#app .sd .u b');
    if (b) b.textContent = p.name;
    paintSidebar();
  }

  function paintSidebar() {
    const box = document.querySelector('#app .sd .u i');
    if (!box) return;
    const url = profile?.avatar_url;
    const has = box.classList.contains('rh-has-photo') && box.querySelector('img')?.getAttribute('src') === url;
    if (url && !has) {
      box.classList.add('rh-has-photo');
      const img = document.createElement('img');
      img.src = url; img.alt = 'Foto de perfil';
      box.replaceChildren(img);
    }
  }

  function el(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e[k] = v; else if (k in e) e[k] = v; else e.setAttribute(k, v); }
    e.append(...kids.filter(k => k !== null && k !== undefined));
    return e;
  }
  const say = (node, text, ok) => { if (!node) return; node.textContent = text; node.classList.toggle('rh-ok', !!ok); node.classList.toggle('rh-er', !ok); };
  const userIcon = () => { const t = document.createElement('template'); try { t.innerHTML = I('user'); } catch { t.innerHTML = ''; } return t.content; };

  function draw(root) {
    const p = profile;
    root.replaceChildren();
    if (!p) { root.append(el('p', { class: 'hint' }, 'Carregando seus dados…')); return; }

    if (!p.full_name_ok) root.append(el('div', { class: 'warn' }, '⚠ Complete com seu nome completo (nome e sobrenome), sem apelido.'));

    // Foto
    const ph = el('div', { class: 'ph' });
    if (p.avatar_url) ph.append(el('img', { src: p.avatar_url, alt: 'Foto de perfil' })); else ph.append(userIcon());
    const fmsg = el('div', { class: 'msg' });
    const pick = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
    pick.onchange = async () => {
      const f = pick.files[0]; pick.value = '';
      if (!f) return;
      if (f.size > 3 * 1024 * 1024) { say(fmsg, 'Foto acima de 3 MB.'); return; }
      const form = new FormData(); form.append('file', f);
      say(fmsg, 'Enviando…', true);
      try { setProfile(await call('/account/avatar', 'POST', form, true)); draw(root); say(root.querySelector('.f-msg'), 'Foto atualizada.', true); }
      catch (e) { say(fmsg, e.message); }
    };
    fmsg.classList.add('f-msg');
    root.append(el('section', { class: 'cd' },
      el('b', {}, 'Foto de perfil'),
      el('div', { class: 'av', style: 'margin-top:12px' }, ph,
        el('div', {},
          el('div', { class: 'row2' },
            el('a', { class: 'btn s', role: 'button', tabIndex: 0, onclick: () => pick.click() }, p.avatar_url ? 'Trocar foto' : 'Enviar foto'),
            p.avatar_url ? el('a', { class: 'btn o s', role: 'button', tabIndex: 0, onclick: async () => {
              if (!confirm('Remover sua foto de perfil?')) return;
              try { setProfile(await call('/account/avatar', 'DELETE')); draw(root); } catch (e) { say(fmsg, e.message); }
            } }, 'Remover') : null),
          )),
      pick, fmsg));

    // Nome
    const name = el('input', { class: 'inp', maxLength: 120, autocomplete: 'name', placeholder: 'Ex.: Maria Fernanda Souza' });
    name.value = p.name;
    const nmsg = el('div', { class: 'msg' });
    const saveName = async () => {
      const v = name.value.replace(/\s+/g, ' ').trim();
      if (v.split(' ').filter(x => x.length >= 2).length < 2) { say(nmsg, 'Digite nome e sobrenome.'); return; }
      try { setProfile(await call('/account/profile', 'PUT', { name: v })); draw(root); say(root.querySelector('.n-msg'), 'Nome salvo.', true); }
      catch (e) { say(nmsg, e.message); }
    };
    nmsg.classList.add('n-msg');
    root.append(el('section', { class: 'cd fm' },
      el('label', {}, 'Nome completo'), name,
      el('br'), el('a', { class: 'btn', role: 'button', tabIndex: 0, onclick: saveName }, 'Salvar nome'), nmsg));

    // E-mail
    const email = el('input', { class: 'inp', type: 'email', maxLength: 254, autocomplete: 'email', placeholder: 'seuemail@gmail.com' });
    email.value = p.email;
    const pass = el('input', { class: 'inp', type: 'password', maxLength: 128, autocomplete: 'current-password', placeholder: 'Senha atual' });
    const passWrap = el('div', { hidden: true }, el('label', {}, 'Senha atual (para confirmar a troca)'), pass);
    email.oninput = () => { passWrap.hidden = email.value.trim().toLowerCase() === p.email; };
    const emsg = el('div', { class: 'msg' });
    const saveEmail = async () => {
      const v = email.value.trim();
      if (v.toLowerCase() === p.email) { say(emsg, 'Esse já é o seu e-mail.', true); return; }
      if (!pass.value) { say(emsg, 'Digite sua senha atual.'); return; }
      try { setProfile(await call('/account/email', 'POST', { email: v, password: pass.value })); draw(root); say(root.querySelector('.e-msg'), 'E-mail atualizado. Use o novo e-mail no próximo login.', true); }
      catch (e) { say(emsg, e.message); }
    };
    emsg.classList.add('e-msg');
    root.append(el('section', { class: 'cd fm' },
      el('label', {}, 'E-mail (Gmail)'), email,
      el('p', { class: 'hint' }, 'É o e-mail que você usa para entrar na conta.'),
      passWrap,
      el('br'), el('a', { class: 'btn', role: 'button', tabIndex: 0, onclick: saveEmail }, 'Salvar e-mail'), emsg));
  }

  // Pagina "Minha Conta"
  R.acc = () => {
    const html = cl('acc', '<h1>Minha Conta</h1><p class=sb>Seus dados de cadastro.</p><div class="rh-acc" id="rhAcc"></div>');
    queueMicrotask(() => {
      const root = document.getElementById('rhAcc');
      if (!root) return;
      draw(root);
      loadProfile(true).then(() => { const r = document.getElementById('rhAcc'); if (r) draw(r); }).catch(e => { const r = document.getElementById('rhAcc'); if (r) { r.replaceChildren(el('p', { class: 'msg rh-er' }, e.message)); } });
    });
    return html;
  };

  // Foto no menu lateral da area do cliente
  const app = document.querySelector('#app');
  if (app) new MutationObserver(() => { if (document.querySelector('#app .sd .u i')) { if (profile) paintSidebar(); else if (tok()) loadProfile().catch(() => {}); } }).observe(app, { childList: true, subtree: true });
})();
