// V69.28 - Scanner de PDFs convencionais (ate 20 MiB) para o estoque.
//
// O que ESTE scanner garante (fail-closed):
//   - assinatura/estrutura minima de PDF;
//   - recusa PDF criptografado (/Encrypt), pois nao da para inspecionar;
//   - recusa conteudo ativo ou anexos: JavaScript, Launch, arquivos embutidos, RichMedia, XFA, SubmitForm,
//     ImportData, GoToR/GoToE, Movie/Sound/Rendition/3D, inclusive com nomes ofuscados (#xx) e dentro
//     de object streams comprimidos (FlateDecode);
//   - recusa object stream que nao consegue decodificar (filtro desconhecido, dado corrompido, excesso de tamanho);
//   - heuristica de texto (MELHOR ESFORCO): procura pares de credenciais, e-mail:senha e links de convite nas
//     strings literais dos fluxos de pagina e nos alvos /URI.
//
// O que NAO garante:
//   - nao substitui antivirus/sandbox para arquivos de origem hostil;
//   - nao le texto em fontes com codificacao propria, imagens (OCR) ou filtros diferentes de FlateDecode nos fluxos de pagina;
//   - nao verifica direitos de distribuicao do conteudo (por isso a importacao exige a confirmacao do admin).
// O resultado de cada varredura e gravado em stock_pdf_files.scan_report para auditoria.

export const MAX_PDF_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_OBJSTM_INFLATE_TOTAL = 64 * 1024 * 1024;
const MAX_OBJSTM_INFLATE_EACH = 32 * 1024 * 1024;
const MAX_TEXT_INFLATE_TOTAL = 16 * 1024 * 1024;
const MAX_TEXT_INFLATE_EACH = 4 * 1024 * 1024;
const MAX_TEXT_STREAMS = 2000;

export class PdfScanError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => { throw new PdfScanError(code, message); };

const END = "(?=[\\s/<>\\[\\]()%{}]|$)";
const ACTIVE_NAMES = ["JavaScript", "JS", "Launch", "EmbeddedFile", "EmbeddedFiles", "EF", "FileAttachment", "RichMedia",
  "XFA", "SubmitForm", "ImportData", "GoToE", "GoToR", "Movie", "Sound", "Rendition", "3D"];
const ACTIVE_RE = new RegExp("/(?:" + ACTIVE_NAMES.join("|") + ")" + END);
const ENCRYPT_RE = new RegExp("/Encrypt" + END);
const OBJSTM_RE = new RegExp("/ObjStm" + END);
const IMAGE_RE = new RegExp("/Subtype\\s*/Image" + END);
const SKIP_TEXT_RE = new RegExp("/(?:Length1|Length2|FontFile\\d?|XRef|EmbeddedFile|Metadata|ICCBased|N\\s+\\d)" + END);
const ESC_NAME_RE = /\/[^\s/<>[\]()%{}]*#[0-9A-Fa-f]{2}[^\s/<>[\]()%{}]*/g;
const decodeName = n => n.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const normalizeNames = s => s.replace(ESC_NAME_RE, decodeName);

const latin1 = bytes => new TextDecoder("latin1").decode(bytes);

function checkNames(text) {
  const normalized = normalizeNames(text);
  if (ENCRYPT_RE.test(normalized)) fail("PDF_ENCRYPTED", "PDF criptografado ou protegido por senha não pode ser inspecionado e foi recusado.");
  if (ACTIVE_RE.test(normalized)) fail("PDF_ACTIVE_CONTENT", "PDF recusado: contém conteúdo ativo ou arquivo embutido (JavaScript, anexos, ação de abrir programa, formulário externo ou mídia).");
}

async function inflate(bytes, cap) {
  const reader = new Response(bytes).body.pipeThrough(new DecompressionStream("deflate")).getReader();
  const chunks = []; let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > cap) { await reader.cancel().catch(() => {}); return { bytes: concat(chunks, n - value.length), truncated: true }; }
      chunks.push(value);
    }
  } catch { return { bytes: null, truncated: false }; }
  return { bytes: concat(chunks, n), truncated: false };
}
function concat(chunks, n) {
  const out = new Uint8Array(n); let pos = 0;
  for (const c of chunks) { if (pos + c.length > n) break; out.set(c, pos); pos += c.length; }
  return out;
}

function splitStreams(text) {
  const plain = []; const streams = [];
  let pos = 0, cursor = 0;
  for (;;) {
    const p = text.indexOf("stream", pos);
    if (p < 0) break;
    pos = p + 6;
    if (text.startsWith("end", p - 3)) continue;
    const eol = text.charCodeAt(p + 6) === 13 && text.charCodeAt(p + 7) === 10 ? 2 : (text.charCodeAt(p + 6) === 10 || text.charCodeAt(p + 6) === 13 ? 1 : 0);
    if (!eol) continue;
    const objStart = Math.max(text.lastIndexOf("obj", p), p - 65536);
    const dict = text.slice(objStart, p);
    if (!/>>\s*$/.test(dict)) continue;
    const start = p + 6 + eol;
    let end = -1;
    const len = /\/Length\s+(\d+)(?!\d)(?!\s+\d+\s+R)/.exec(dict);
    if (len) {
      const e = start + Number(len[1]);
      if (e <= text.length && /^\s*endstream/.test(text.slice(e, e + 24))) end = e;
    }
    if (end < 0) {
      const e = text.indexOf("endstream", start);
      if (e < 0) fail("PDF_STRUCTURE", "PDF recusado: stream sem endstream.");
      end = e;
      if (text.charCodeAt(end - 1) === 10) end--;
      if (text.charCodeAt(end - 1) === 13) end--;
    }
    plain.push(text.slice(cursor, start));
    cursor = end;
    streams.push({ dict, start, end });
    pos = Math.max(pos, end);
  }
  plain.push(text.slice(cursor));
  return { plain: plain.join(""), streams };
}

function filterOf(dictNormalized) {
  const m = /\/Filter\s*(\[[^\]]*\]|\/[^\s/<>[\]()%{}]+)/.exec(dictNormalized);
  if (!m) return { kind: "none" };
  const names = m[1].match(/\/[^\s/<>[\]()%{}]+/g) ?? [];
  if (names.length === 1 && names[0] === "/FlateDecode") return { kind: "flate" };
  return { kind: "other" };
}

function unescapeLiteral(s) {
  return s.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (_, c) => {
    if (c === "n") return "\n"; if (c === "r") return "\r"; if (c === "t") return "\t";
    if (c === "b" || c === "f") return " ";
    if (/^[0-7]+$/.test(c)) return String.fromCharCode(parseInt(c, 8) & 255);
    if (c === "(" || c === ")" || c === "\\") return c;
    return "";
  });
}
function textOfContent(content) {
  const out = [];
  for (const m of content.matchAll(/\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|")/g)) out.push(unescapeLiteral(m[1]));
  for (const m of content.matchAll(/\[((?:\\.|[^\]\\])*)\]\s*TJ/g)) {
    out.push([...m[1].matchAll(/\(((?:\\.|[^\\()])*)\)/g)].map(x => unescapeLiteral(x[1])).join(""));
  }
  return out.join("\n");
}
const strip = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const CRED_PAIR = /\b(?:senha|senhas|password|passwd|pwd|passphrase|passcode|cookie|cookies|sessionid|session[_ -]?id|token|api[_ -]?key|secret|segredo|2fa|recovery[_ -]?code|login|logins|usuario|username)\s*[:=]\s*[^\s]{3,}/;
const EMAIL_PASS = /[\w.+-]+@[\w-]+\.[\w.-]+\s*[:|;,]\s*\S{4,}/;
const INVITE = /(?:discord\.gg|discord(?:app)?\.com\/invite|t\.me\/\+|t\.me\/joinchat|chat\.whatsapp\.com)\/?\S*/;
function credentialHit(text) {
  const t = strip(text);
  if (CRED_PAIR.test(t)) return "dados de acesso (usuário/senha, token ou cookie)";
  if (EMAIL_PASS.test(t)) return "combinação e-mail:senha";
  if (INVITE.test(t)) return "link de convite";
  return null;
}

export async function scanPdf(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length) fail("PDF_EMPTY", "Arquivo vazio.");
  if (bytes.length > MAX_PDF_UPLOAD_BYTES) fail("PDF_TOO_LARGE", "PDF excede o limite de 20 MB.");
  const text = latin1(bytes);
  if (text.length !== bytes.length) fail("PDF_STRUCTURE", "PDF recusado: não foi possível ler o arquivo byte a byte.");

  const head = text.slice(0, 1024).indexOf("%PDF-");
  if (head < 0) fail("PDF_SIGNATURE", "O arquivo não possui assinatura PDF válida.");
  const version = /^%PDF-(\d\.\d)/.exec(text.slice(head))?.[1] ?? "";
  if (!/^(?:1\.[0-7]|2\.0)$/.test(version)) fail("PDF_SIGNATURE", "Versão de PDF não reconhecida.");
  if (!text.slice(-2048).includes("%%EOF")) fail("PDF_STRUCTURE", "PDF recusado: arquivo truncado (sem %%EOF).");

  const { plain, streams } = splitStreams(text);
  if (!/\d+\s+\d+\s+obj\b/.test(plain) || !/endobj/.test(plain) || !/startxref/.test(plain)) fail("PDF_STRUCTURE", "PDF recusado: estrutura de objetos ausente ou incompleta.");
  if (!/\/Root\s+\d+\s+\d+\s+R/.test(plain)) fail("PDF_STRUCTURE", "PDF recusado: documento sem catálogo raiz.");
  checkNames(plain);

  let objstm = 0, inflatedTotal = 0, uri = 0;
  const uris = [];
  for (const m of normalizeNames(plain).matchAll(/\/URI\s*\(((?:\\.|[^\\()])*)\)/g)) { uri++; uris.push(unescapeLiteral(m[1])); }

  for (const s of streams) {
    const dict = normalizeNames(s.dict);
    if (!OBJSTM_RE.test(dict)) continue;
    objstm++;
    const f = filterOf(dict);
    let body;
    if (f.kind === "none") body = latin1(bytes.subarray(s.start, s.end));
    else if (f.kind === "flate" && !/\/Predictor/.test(dict)) {
      const r = await inflate(bytes.subarray(s.start, s.end), MAX_OBJSTM_INFLATE_EACH);
      if (!r.bytes || r.truncated) fail("PDF_OBJSTM_UNREADABLE", "PDF recusado: não foi possível inspecionar os objetos comprimidos do arquivo.");
      inflatedTotal += r.bytes.length;
      if (inflatedTotal > MAX_OBJSTM_INFLATE_TOTAL) fail("PDF_OBJSTM_UNREADABLE", "PDF recusado: objetos comprimidos grandes demais para inspeção.");
      body = latin1(r.bytes);
    } else fail("PDF_OBJSTM_UNREADABLE", "PDF recusado: objetos comprimidos com filtro que não pode ser inspecionado.");
    checkNames(body);
    for (const m of normalizeNames(body).matchAll(/\/URI\s*\(((?:\\.|[^\\()])*)\)/g)) { uri++; uris.push(unescapeLiteral(m[1])); }
  }

  for (const u of uris) {
    if (INVITE.test(strip(u))) fail("PDF_CONTENT", "PDF recusado: contém link de convite. Não são aceitos dados de acesso, convites ou segredos.");
  }

  let scanned = 0, skipped = 0, textBudget = 0;
  for (const s of streams) {
    const dict = normalizeNames(s.dict);
    if (OBJSTM_RE.test(dict) || IMAGE_RE.test(dict) || SKIP_TEXT_RE.test(dict)) continue;
    const f = filterOf(dict);
    if (f.kind === "other") { skipped++; continue; }
    if (scanned >= MAX_TEXT_STREAMS || textBudget >= MAX_TEXT_INFLATE_TOTAL) { skipped++; continue; }
    let content;
    if (f.kind === "none") {
      if (s.end - s.start > MAX_TEXT_INFLATE_EACH) { skipped++; continue; }
      content = latin1(bytes.subarray(s.start, s.end));
    } else {
      const r = await inflate(bytes.subarray(s.start, s.end), MAX_TEXT_INFLATE_EACH);
      if (!r.bytes || r.truncated) { skipped++; continue; }
      textBudget += r.bytes.length;
      content = latin1(r.bytes);
    }
    scanned++;
    const hit = credentialHit(textOfContent(content));
    if (hit) fail("PDF_CONTENT", "PDF recusado: o texto contém " + hit + ". Não são aceitos dados de acesso, convites ou segredos.");
  }

  return {
    version, size_bytes: bytes.length, streams: streams.length, object_streams_inspected: objstm,
    uri_links: uri,
    text_heuristic: { streams_scanned: scanned, streams_skipped: skipped, coverage: "literal-strings-only" }
  };
}
