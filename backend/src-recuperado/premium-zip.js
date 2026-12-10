// V6.5.0 - validacao ESTRUTURAL de ZIP. Nunca descomprime nem executa conteudo.
export const ZIP_LIMITS = { maxBytes: 20 * 1024 * 1024, maxEntries: 2000, maxUncompressed: 200 * 1024 * 1024, maxNameBytes: 255, maxRatio: 200 };
export class ZipRejected extends Error {}
const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);
export function inspectZip(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 22 || bytes.length > ZIP_LIMITS.maxBytes) throw new ZipRejected('Tamanho de ZIP invalido');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (u32(view, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new ZipRejected('ZIP sem diretorio central');
  const disk = u16(view, eocd + 4), cdDisk = u16(view, eocd + 6);
  const total = u16(view, eocd + 10), cdSize = u32(view, eocd + 12), cdOffset = u32(view, eocd + 16);
  if (disk !== 0 || cdDisk !== 0) throw new ZipRejected('ZIP em varias partes nao e aceito');
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new ZipRejected('ZIP64 nao e aceito');
  if (total === 0 || total > ZIP_LIMITS.maxEntries) throw new ZipRejected('Quantidade de entradas invalida');
  if (cdOffset + cdSize > eocd) throw new ZipRejected('Diretorio central invalido');
  const seen = new Set();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pos = cdOffset, uncompressed = 0, files = 0, dirs = 0;
  for (let n = 0; n < total; n++) {
    if (pos + 46 > cdOffset + cdSize || u32(view, pos) !== 0x02014b50) throw new ZipRejected('Entrada corrompida');
    const flags = u16(view, pos + 8), csize = u32(view, pos + 20), usize = u32(view, pos + 24);
    const nameLen = u16(view, pos + 28), extraLen = u16(view, pos + 30), commentLen = u16(view, pos + 32);
    const localOffset = u32(view, pos + 42);
    if (flags & 1) throw new ZipRejected('ZIP criptografado nao e aceito');
    if (nameLen === 0 || nameLen > ZIP_LIMITS.maxNameBytes) throw new ZipRejected('Nome de entrada invalido');
    if (pos + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) throw new ZipRejected('Entrada corrompida');
    let name;
    try { name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen)); } catch { throw new ZipRejected('Nome de entrada invalido'); }
    if (/[\u0000-\u001f\\]/.test(name) || name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.split('/').some(s => s === '..')) throw new ZipRejected('Caminho inseguro no ZIP');
    const key = name.toLowerCase();
    if (seen.has(key)) throw new ZipRejected('Entradas duplicadas no ZIP');
    seen.add(key);
    if (localOffset + 30 > cdOffset || u32(view, localOffset) !== 0x04034b50) throw new ZipRejected('Cabecalho local invalido');
    uncompressed += usize;
    if (uncompressed > ZIP_LIMITS.maxUncompressed) throw new ZipRejected('Tamanho descompactado excede o limite');
    if (usize > 1024 * 1024 && csize > 0 && usize / csize > ZIP_LIMITS.maxRatio) throw new ZipRejected('Taxa de compressao suspeita');
    if (name.endsWith('/')) dirs++; else files++;
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return { entries: total, files, dirs, uncompressed };
}
export async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
