import { authorizedPdf } from './pdf.js';
import { parseStockInput } from './authorized-import.js';
import { json } from './lib.js';
import { scanPdf, PdfScanError, MAX_PDF_UPLOAD_BYTES } from './pdf-scan.js';
export { MAX_PDF_UPLOAD_BYTES };

export const MAX_PDF_BYTES = 65536;
class PdfValidationError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
function fail(code, message) { throw new PdfValidationError(code, message); }
const profileError = () => fail('PDF_PROFILE', 'PDF fora do perfil descritivo autorizado V69.22. Não são aceitos documentos opacos ou com estrutura diferente do perfil.');
function refusal(code, error, status=400) { return json({error, code}, status); }
// LEGADO (V69.22): perfil estrito de 64 KiB. Desde a V69.28 so e usado para ler/entregar unidades antigas
// guardadas inline no D1. Novas importacoes passam por pdf-scan.js e ficam no R2.
// Fail closed: only the fully inspectable document profile used in V69.22.
// No attachments, images, encryption, extra objects, hidden streams or arbitrary PDFs.
// The original bytes must match the validated representation exactly. No rewriting.
export function validateOriginalPdf(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length) fail('PDF_EMPTY', 'Arquivo vazio.');
  if (bytes.length > MAX_PDF_BYTES) fail('PDF_TOO_LARGE', 'PDF excede o limite de 64 KiB.');
  if (bytes.some(b=>b>127)) profileError();
  const original = new TextDecoder().decode(bytes);
  if (!original.startsWith('%PDF-')) fail('PDF_SIGNATURE', 'O arquivo não possui assinatura PDF válida.');
  const streams = [...original.matchAll(/stream\n(BT [\s\S]*?\nET\n)endstream/g)];
  if (!streams.length || streams.length>4) profileError();
  const lines=[];
  for (const s of streams) {
    for (const m of s[1].matchAll(/^<([0-9a-f]*)> Tj T\*$/gm)) {
      if (m[1].length%2) profileError();
      lines.push(m[1].match(/../g)?.map(h=>String.fromCharCode(parseInt(h,16))).join('')??'');
    }
  }
  const groups=[];let current=[];
  for (const line of lines) {if(line){current.push(line);} else if(current.length){groups.push(current.join(' '));current=[];}}
  if(current.length)groups.push(current.join(' '));
  let parsed,expected;
  try {
    parsed=parseStockInput(groups.join(' | '),'linhas');
    if(parsed.records.length!==1) throw Error('registro');
    expected=authorizedPdf(parsed.records[0]);
  } catch {
    fail('PDF_CONTENT', 'PDF recusado: deve conter um registro descritivo autorizado, sem dados de acesso, links ou segredos.');
  }
  if(expected.length!==bytes.length||expected.some((b,i)=>b!==bytes[i]))profileError();
  return { original, record:parsed.records[0] };
}

const STATUS = { PDF_TOO_LARGE: 413 };
const ID_RE = /^[a-zA-Z0-9-]{1,64}$/;

export async function purgeOrphanPdfObjects(env, keys) {
  if (!env.STORAGE) return 0;
  let removed = 0;
  for (const key of new Set(keys.filter(Boolean))) {
    try {
      const used = await env.DB.prepare("SELECT 1 AS used FROM stock_pdf_files WHERE r2_key=? LIMIT 1").bind(key).first();
      if (!used) { await env.STORAGE.delete(key); removed++; }
    } catch { /* melhor esforco: objeto orfao nao afeta vendas */ }
  }
  return removed;
}

export async function importOriginalPdf(env, user, offerId, request) {
  if (!ID_RE.test(offerId) || !await env.DB.prepare('SELECT id FROM stock_offers WHERE id=?').bind(offerId).first()) return refusal('OFFER_NOT_FOUND', 'Produto não encontrado.', 404);
  const url = new URL(request.url);
  const filename = url.searchParams.get('filename') || '';
  if (!/^[\p{L}\p{N} _.-]{1,115}\.pdf$/iu.test(filename) || filename.includes('..')) return refusal('PDF_FILENAME', 'Nome PDF inválido. Use letras, números, espaços, pontos, hífens ou sublinhados e extensão .pdf.');
  if (url.searchParams.get('attest') !== '1') return refusal('PDF_ATTESTATION', 'Confirme que o arquivo é um documento autorizado, sem credenciais, convites ou conteúdo sem direito de distribuição.');
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/pdf') return refusal('PDF_MEDIA_TYPE', 'Envie um arquivo com tipo application/pdf.', 415);
  if (!env.STORAGE) return refusal('PDF_STORAGE', 'Armazenamento de arquivos indisponível. Nada foi importado.', 503);
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > MAX_PDF_UPLOAD_BYTES) return refusal('PDF_TOO_LARGE', 'PDF excede o limite de 20 MB.', 413);
  if (!request.body) return refusal('PDF_EMPTY', 'Arquivo vazio.');

  const reader = request.body.getReader(); let n = 0; const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > MAX_PDF_UPLOAD_BYTES) { await reader.cancel(); return refusal('PDF_TOO_LARGE', 'PDF excede o limite de 20 MB.', 413); }
      chunks.push(value);
    }
  } catch { return refusal('PDF_READ', 'Falha durante a leitura do arquivo. Selecione o arquivo novamente.'); }
  finally { reader.releaseLock(); }
  const bytes = new Uint8Array(n); let pos = 0;
  for (const chunk of chunks) { bytes.set(chunk, pos); pos += chunk.length; }
  chunks.length = 0; // libera os pedacos: o pico de memoria do Worker (128 MB) importa com 20 MB

  let report;
  try { report = await scanPdf(bytes); }
  catch (error) {
    if (error instanceof PdfScanError) return refusal(error.code, error.message, STATUS[error.code] ?? 400);
    return refusal('PDF_SCAN', 'PDF recusado: não foi possível concluir a verificação de segurança.');
  }

  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const summary = { filename, size_bytes: n, sha256: hash };
  const dup = await env.DB.prepare('SELECT 1 AS d FROM stock_pdf_files WHERE sha256=?').bind(hash).first();
  if (dup) return json({ success: true, added: 0, duplicates: 1, ...summary, scan: report });

  const key = 'stock-pdf/' + hash + '.pdf';
  try {
    await env.STORAGE.put(key, bytes, { httpMetadata: { contentType: 'application/pdf' }, customMetadata: { sha256: hash, size: String(n) } });
  } catch { return refusal('PDF_STORAGE', 'Não foi possível gravar o arquivo no armazenamento. Nada foi importado; envie novamente.', 503); }

  const id = crypto.randomUUID();
  let results;
  try {
    results = await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO stock_items(id,offer_id,data,fingerprint)
        SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM stock_offers WHERE id=?) AND NOT EXISTS(SELECT 1 FROM stock_pdf_files WHERE sha256=?)`)
        .bind(id, offerId, 'Identificador: ' + hash.slice(0, 16).toUpperCase() + ' | Descrição: ' + filename.replace(/\.pdf$/i, '').slice(0, 100), 'pdf:' + hash, offerId, hash),
      env.DB.prepare(`INSERT INTO stock_pdf_files(item_id,filename,sha256,original_pdf,storage,r2_key,size_bytes,scan_report)
        SELECT ?,?,?,'','r2',?,?,? WHERE EXISTS(SELECT 1 FROM stock_items WHERE id=?)`).bind(id, filename, hash, key, n, JSON.stringify(report), id),
      env.DB.prepare(`INSERT INTO audit_logs(id,user_id,action,details)
        SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM stock_pdf_files WHERE item_id=?)`)
        .bind(crypto.randomUUID(), user.id, 'stock.pdf.import', JSON.stringify({ offer_id: offerId, item_id: id, sha256: hash, size_bytes: n, attested: true, scan: report }), id)
    ]);
  } catch (error) {
    await purgeOrphanPdfObjects(env, [key]);
    throw error;
  }
  const added = results[0].meta?.changes ?? 0;
  return json({ success: true, added, duplicates: 1 - added, ...summary, scan: report }, added ? 201 : 200);
}
