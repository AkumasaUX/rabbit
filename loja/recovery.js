/* RABBITAHEAD V69.41 - "Esqueci a senha": codigo de 6 digitos no e-mail cadastrado.
   Com o codigo o cliente cria uma nova senha e entra, ou so entra na conta. */
(() => {
  const FALLBACK_API = 'https://rabbitahead-api.marcianokaue4.workers.dev';
  const base = () => { try { return API; } catch { return FALLBACK_API; } };
  let email = '';

  const css = document.createElement('style');
  css.textContent = `
.rh-rec{max-width:440px;margin:0 auto}
.rh-rec h2{margin:6px 0 4px}
.rh-rec p.sub{color:var(--mut,#a89cc0);margin:0 0 16px}
.rh-rec input{margin-bottom:10px}
.rh-rec .code{letter-spacing:10px;text-align:center;font-size:24px;font-weight:800}
.rh-rec .row{display:grid;gap:10px;margin-top:6px}
.rh-rec .msg{min-height:20px;margin-top:10px;font-size:14px}
.rh-rec .msg.rh-er{color:#f87171}.rh-rec .msg.rh-ok{color:#4ade80}
.rh-rec .lk{display:block;margin-top:14px;color:var(--n,#c084fc);cursor:pointer}`;
  document.head.append(css);

  async function post(path, body) {
    let r;
    try { r = await fetch(base() + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
    catch { throw Error('Sem conexão. Tente de novo.'); }
    let d = {};
    try { d = await r.json(); } catch { /* sem corpo */ }
    if (!r.ok) throw Error(d.error || 'Não foi possível concluir. Tente de novo.');
    return d;
  }
  function el(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e[k] = v; else if (k in e) e[k] = v; else e.setAttribute(k, v); }
    e.append(...kids.filter(k => k !== null && k !== undefined));
    return e;
  }
  const say = (n, t, ok) => { n.textContent = t; n.classList.toggle('rh-ok', !!ok); n.classList.toggle('rh-er', !ok); };
  const busy = (b, on, label) => { b.disabled = on; if (label) b.textContent = label; };

  async function enter(d) {
    token = d.token;
    try { sessionStorage.setItem('rabbit.live.token', d.token); } catch { /* navegador sem storage */ }
    setUser(d.user);
    try { await library(); } catch { /* biblioteca carrega depois */ }
    go('dash');
    try { toast(d.password_changed ? 'Senha alterada. Você já está na sua conta.' : 'Você entrou na sua conta.'); } catch { /* sem toast */ }
  }

  function stepEmail(root) {
    const input = el('input', { class: 'inp', type: 'email', autocomplete: 'email', placeholder: 'Seu e-mail cadastrado', maxLength: 254 });
    input.value = email;
    const msg = el('div', { class: 'msg' });
    const btn = el('button', { class: 'btn w', type: 'button' }, 'Enviar código');
    const send = async () => {
      const v = input.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { say(msg, 'Digite um e-mail válido.'); return; }
      busy(btn, true, 'Enviando…');
      try { await post('/auth/forgot', { email: v }); email = v; stepCode(root, 'Se o e-mail estiver cadastrado, você vai receber um código de 6 números. Confira também o spam.'); }
      catch (e) { say(msg, e.message); busy(btn, false, 'Enviar código'); }
    };
    btn.onclick = send;
    input.onkeydown = e => { if (e.key === 'Enter') send(); };
    root.replaceChildren(
      el('h2', {}, 'Recuperar sua senha'),
      el('p', { class: 'sub' }, 'Digite o e-mail da sua conta. Vamos enviar um código.'),
      input, btn, msg,
      el('a', { class: 'lk', 'data-go': 'login' }, '← Voltar para o login'));
    input.focus();
  }

  function stepCode(root, info) {
    const code = el('input', { class: 'inp code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, placeholder: '••••••' });
    code.oninput = () => { code.value = code.value.replace(/\D/g, '').slice(0, 6); };
    const pass = el('input', { class: 'inp', type: 'password', autocomplete: 'new-password', maxLength: 128, placeholder: 'Nova senha (mínimo 12 caracteres)' });
    const msg = el('div', { class: 'msg' });
    say(msg, info, true);
    const change = el('button', { class: 'btn w', type: 'button' }, 'Trocar senha e entrar');
    const only = el('button', { class: 'btn o w', type: 'button' }, 'Só entrar com o código');
    const go_ = async (withPassword, b, label) => {
      if (!/^\d{6}$/.test(code.value)) { say(msg, 'Digite os 6 números do código.'); return; }
      if (withPassword && pass.value.length < 12) { say(msg, 'A nova senha precisa ter pelo menos 12 caracteres.'); return; }
      busy(change, true); busy(only, true); b.textContent = 'Conferindo…';
      try { await enter(await post('/auth/reset', withPassword ? { email, code: code.value, password: pass.value } : { email, code: code.value })); }
      catch (e) { say(msg, e.message); busy(change, false); busy(only, false); b.textContent = label; }
    };
    change.onclick = () => go_(true, change, 'Trocar senha e entrar');
    only.onclick = () => go_(false, only, 'Só entrar com o código');
    const again = el('a', { class: 'lk', onclick: () => stepEmail(root) }, 'Não recebeu? Enviar outro código');
    root.replaceChildren(
      el('h2', {}, 'Digite o código'),
      el('p', { class: 'sub' }, 'Enviado para ' + email + '. Vale por 15 minutos.'),
      code, pass,
      el('div', { class: 'row' }, change, only),
      msg, again);
    code.focus();
  }

  R.forgot = () => {
    const html = shell('<div class=ct><div class="cd fm rh-rec" id="rhRec"></div></div>');
    queueMicrotask(() => { const root = document.getElementById('rhRec'); if (root) stepEmail(root); });
    return html;
  };
})();
