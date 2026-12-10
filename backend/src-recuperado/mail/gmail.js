// V69.41 - Envio de e-mail pelo Gmail da loja. Dois caminhos:
// 1) Google Apps Script (sem senha de app) - preferido quando configurado.
// 2) SMTP smtp.gmail.com:465 com "senha de app".
// Segredos no Cloudflare (nunca no codigo): GMAIL_USER e GMAIL_APP_PASSWORD.
// Nos testes, env.MAIL_SEND substitui o envio real.

const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const clean = s => String(s).replace(/[\r\n]+/g, " ").trim();

export function mailConfigured(env) {
  return typeof env.MAIL_SEND === "function" || scriptConfigured(env) || (!!env.GMAIL_USER && !!env.GMAIL_APP_PASSWORD);
}

// Caminho sem senha de app: Google Apps Script publicado como app da Web na conta Gmail do site.
// Segredos: GMAIL_SCRIPT_URL (https://script.google.com/macros/s/.../exec) e GMAIL_SCRIPT_KEY.
function scriptConfigured(env) {
  return typeof env.GMAIL_SCRIPT_URL === "string" && /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(env.GMAIL_SCRIPT_URL.trim()) && typeof env.GMAIL_SCRIPT_KEY === "string" && env.GMAIL_SCRIPT_KEY.trim().length >= 24;
}

async function scriptSend(env, to, subject, text) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(env.GMAIL_SCRIPT_URL.trim(), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ key: env.GMAIL_SCRIPT_KEY.trim(), to, subject, text }),
      redirect: "follow",
      signal: ctrl.signal
    });
    const raw = await r.text();
    let d = null;
    try { d = JSON.parse(raw); } catch { /* resposta nao JSON */ }
    if (!r.ok || !d || d.ok !== true) throw new Error("APPS_SCRIPT " + r.status + " " + String(d?.error || raw).slice(0, 60));
  } finally { clearTimeout(timer); }
}

function buildMessage(from, to, subject, text) {
  const body = b64(text).replace(/.{1,76}/g, "$&\r\n");
  return [
    `From: "RabbitAhead" <${from}>`,
    `To: <${to}>`,
    `Subject: =?UTF-8?B?${b64(subject)}?=`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@rabbitahead.com>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    body
  ].join("\r\n");
}

async function smtpSend(env, to, subject, text) {
  const connect = typeof env.SOCKET_CONNECT === "function" ? env.SOCKET_CONNECT : (await import("cloudflare:sockets")).connect;
  const user = clean(env.GMAIL_USER);
  const socket = connect({ hostname: "smtp.gmail.com", port: 465 }, { secureTransport: "on", allowHalfOpen: false });
  const writer = socket.writable.getWriter();
  const reader = socket.readable.getReader();
  const dec = new TextDecoder();
  let buffer = "";

  async function reply(expect) {
    for (;;) {
      const lines = buffer.split("\r\n");
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i])) {
          const code = Number(lines[i].slice(0, 3));
          buffer = lines.slice(i + 1).join("\r\n");
          if (code !== expect) throw new Error(`SMTP ${code}`);
          return;
        }
      }
      const { value, done } = await reader.read();
      if (done) throw new Error("SMTP closed");
      buffer += dec.decode(value, { stream: true });
    }
  }
  const send = line => writer.write(new TextEncoder().encode(line + "\r\n"));

  try {
    await reply(220);
    await send("EHLO rabbitahead.com"); await reply(250);
    await send("AUTH LOGIN"); await reply(334);
    await send(b64(user)); await reply(334);
    await send(b64(clean(env.GMAIL_APP_PASSWORD).replace(/\s+/g, ""))); await reply(235);
    await send(`MAIL FROM:<${user}>`); await reply(250);
    await send(`RCPT TO:<${to}>`); await reply(250);
    await send("DATA"); await reply(354);
    await send(buildMessage(user, to, subject, text) + "\r\n."); await reply(250);
    await send("QUIT");
  } finally {
    try { await socket.close(); } catch { /* ja fechado */ }
  }
}

export { smtpSend as _smtpSendForTests };

export async function sendMail(env, to, subject, text) {
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(to)) throw new Error("Destinatario invalido");
  if (typeof env.MAIL_SEND === "function") return env.MAIL_SEND({ to, subject: clean(subject), text });
  if (!mailConfigured(env)) throw new Error("E-mail nao configurado");
  if (scriptConfigured(env)) return scriptSend(env, to, clean(subject), text);
  let timer;
  try {
    await Promise.race([
      smtpSend(env, to, clean(subject), text),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("SMTP timeout")), 15000); })
    ]);
  } finally { clearTimeout(timer); }
}
