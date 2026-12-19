// Test-Hilfe: baut kleine .xlsx-Dateien in Node (ZIP, Methode 0 „gespeichert“ oder 8 „deflate“).
// Nur erfundene Daten verwenden!

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflateRaw(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** files: {name: string|Uint8Array}; method 0 oder 8 */
export async function buildZip(files, method = 0) {
  const enc = new TextEncoder();
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = typeof content === 'string' ? enc.encode(content) : content;
    const nameB = enc.encode(name);
    const comp = method === 8 ? await deflateRaw(data) : data;
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x800, true); lh.setUint16(8, method, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, comp.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nameB.length, true);
    locals.push(new Uint8Array(lh.buffer), nameB, comp);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x800, true); ch.setUint16(10, method, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, comp.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nameB.length, true); ch.setUint32(42, offset, true);
    centrals.push(new Uint8Array(ch.buffer), nameB);
    offset += 30 + nameB.length + comp.length;
  }
  const cdSize = centrals.reduce((a, b) => a + b.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true); eocd.setUint16(8, Object.keys(files).length, true); eocd.setUint16(10, Object.keys(files).length, true);
  eocd.setUint32(12, cdSize, true); eocd.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, new Uint8Array(eocd.buffer)];
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
  let p = 0;
  for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colNum = (c) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

/**
 * cells: {ref: wert} – wert: Zahl, String (geteilt), {s:'text'} (inline), {f:'FORMEL', v?:wert}
 * Rückgabe: ArrayBuffer einer .xlsx mit einem Blatt (Name sheetName).
 */
export async function buildXlsx(cells, { sheetName = 'Vorlage', method = 0 } = {}) {
  const shared = [];
  const sIdx = (t) => { let i = shared.indexOf(t); if (i < 0) { shared.push(t); i = shared.length - 1; } return i; };
  const rows = new Map();
  for (const [ref, val] of Object.entries(cells)) {
    const m = /^([A-Z]+)(\d+)$/.exec(ref);
    const r = Number(m[2]);
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r).push([colNum(m[1]), ref, val]);
  }
  let sheetData = '';
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    sheetData += `<row r="${r}">`;
    for (const [, ref, val] of rows.get(r).sort((a, b) => a[0] - b[0])) {
      if (typeof val === 'number') sheetData += `<c r="${ref}"><v>${val}</v></c>`;
      else if (typeof val === 'string') sheetData += `<c r="${ref}" t="s"><v>${sIdx(val)}</v></c>`;
      else if (val && val.s !== undefined) sheetData += `<c r="${ref}" t="inlineStr"><is><t>${esc(val.s)}</t></is></c>`;
      else if (val && val.f !== undefined) {
        const f = val.f === '' ? '<f t="shared" si="0"/>' : `<f>${esc(val.f)}</f>`;
        if (val.v === undefined) sheetData += `<c r="${ref}">${f}</c>`;
        else if (typeof val.v === 'number') sheetData += `<c r="${ref}">${f}<v>${val.v}</v></c>`;
        else sheetData += `<c r="${ref}" t="str">${f}<v>${esc(val.v)}</v></c>`;
      }
    }
    sheetData += '</row>';
  }
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr/><sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${NS}"><sheetData>${sheetData}</sheetData></worksheet>`,
  };
  files['xl/sharedStrings.xml'] = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="${NS}" count="${shared.length}" uniqueCount="${shared.length}">${shared.map((t) => `<si><t xml:space="preserve">${esc(t)}</t></si>`).join('')}</sst>`;
  const zip = await buildZip(files, method);
  return zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength);
}

/** ISO → Excel-Datumszahl (1900-System) */
export function isoToSerial(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
}
