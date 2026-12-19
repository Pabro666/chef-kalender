// Mini-ZIP-Leser (für .xlsx-Dateien) – läuft im Browser und in Node 22 ohne Bibliotheken.
// Unterstützt die Methoden 0 (gespeichert) und 8 (deflate) über DecompressionStream('deflate-raw').

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Dieser Browser kann keine gepackten Dateien lesen (DecompressionStream fehlt).');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function decodeName(bytes, utf8) {
  if (utf8) return new TextDecoder('utf-8').decode(bytes);
  // CP437 ist für .xlsx praktisch nie relevant – ASCII-kompatibel lesen, sonst UTF-8 versuchen
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return String.fromCharCode(...bytes); }
}

/**
 * Liest ein ZIP-Archiv.
 * @param {ArrayBuffer|Uint8Array} input
 * @returns {Promise<Map<string, Uint8Array>>} Dateiname → Inhalt (Ordner werden ausgelassen)
 */
export async function readZip(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  // End-of-central-directory suchen (max. 64 KB Kommentar am Ende)
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Die Datei ist keine gültige Excel-Datei (.xlsx). Ältere .xls-Dateien bitte in Excel als .xlsx speichern.');
  const count = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (cdOffset === 0xffffffff || count === 0xffff) throw new Error('Diese Datei ist zu groß (ZIP64 wird nicht unterstützt).');

  const out = new Map();
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== SIG_CENTRAL) throw new Error('Beschädigtes Inhaltsverzeichnis in der Datei.');
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = decodeName(u8.subarray(p + 46, p + 46 + nameLen), (flags & 0x800) !== 0);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (flags & 0x1) throw new Error('Die Datei ist mit einem Kennwort geschützt. Bitte den Schutz in Excel entfernen.');
    if (dv.getUint32(localOffset, true) !== SIG_LOCAL) throw new Error('Beschädigter Eintrag in der Datei: ' + name);
    const lNameLen = dv.getUint16(localOffset + 26, true);
    const lExtraLen = dv.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const data = u8.subarray(start, start + compSize);
    if (method === 0) out.set(name, data.slice());
    else if (method === 8) out.set(name, await inflateRaw(data));
    else throw new Error(`Packmethode ${method} wird nicht unterstützt (${name}).`);
  }
  return out;
}

/** Inhalt einer Datei aus dem Archiv als Text (UTF-8); null, wenn nicht vorhanden. */
export async function readText(map, name) {
  let data = map.get(name);
  if (!data) {
    // Groß-/Kleinschreibung und führenden Schrägstrich tolerieren
    const want = name.replace(/^\//, '').toLowerCase();
    for (const [k, v] of map) if (k.replace(/^\//, '').toLowerCase() === want) { data = v; break; }
  }
  if (!data) return null;
  return new TextDecoder('utf-8').decode(data);
}
