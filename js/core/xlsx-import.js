// Import der bisherigen Excel-Datei des Chefs (Aufbau wie „Chef_Kalender.xlsx“, Blatt „Vorlage“,
// auch ältere Jahresdateien mit echten Einträgen).
//
// Vorgehen: .xlsx (ZIP) entpacken → Blatt-XML lesen (Browser: DOMParser, Node: einfacher Regex-Parser) →
// Bereiche über ihre Überschriften finden (robust gegen kleine Verschiebungen) → neuer App-Zustand.
// Es werden nur Werte gelesen, keine Formeln berechnet. Fehlen zwischengespeicherte Formelwerte
// (Vorlage ohne Neuberechnung), werden Datumswerte selbst bestimmt (Jahr aus C1, Ostern …).
import { readZip, readText } from './zip.js';
import { emptyState, newStaff, emptyWeek, uid, DEFAULT_DUTY_TYPES, DEFAULT_TARGETS } from './model.js';
import { DEFAULT_CUSTOM_DAYS, LEGAL_HOLIDAYS, ruleDate, easterSunday, specialDays } from './holidays.js';
import { plannedCode, workDaysPerWeek, roundVacation } from './engine.js';
import * as D from './dates.js';

// ---------------------------------------------------------------------------
// Zellen-Hilfen
// ---------------------------------------------------------------------------
export function colToNum(col) {
  let n = 0;
  for (const ch of col.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
export function numToCol(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
export function splitRef(ref) {
  const m = /^([A-Z]+)(\d+)$/i.exec(ref);
  return m ? { c: colToNum(m[1]), r: Number(m[2]) } : null;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeXml(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENT[e] ?? m;
  }).replace(/_x([0-9A-F]{4})_/g, (m, hx) => String.fromCharCode(parseInt(hx, 16)));
}
function attr(attrs, name) {
  const m = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(attrs);
  return m ? decodeXml(m[1]) : null;
}

/** Text eines <si>/<is>-Elements (Regex-Variante): alle <t> außer phonetischen <rPh>-Teilen */
function richTextRegex(inner) {
  const clean = inner.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g;
  let m;
  while ((m = re.exec(clean))) out += m[1] ? decodeXml(m[1]) : '';
  return out;
}
function richTextDom(el) {
  let out = '';
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType !== 1) continue;
      const ln = c.localName || c.nodeName;
      if (ln === 'rPh') continue;
      if (ln === 't') out += c.textContent;
      else walk(c);
    }
  };
  walk(el);
  return out;
}

function useDom(opts) {
  return !opts.forceRegex && typeof DOMParser !== 'undefined';
}

function parseSharedStrings(xml, opts) {
  if (!xml) return [];
  if (useDom(opts)) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    return [...doc.getElementsByTagName('si')].map(richTextDom);
  }
  const out = [];
  const re = /<si>([\s\S]*?)<\/si>|<si\/>/g;
  let m;
  while ((m = re.exec(xml))) out.push(m[1] ? richTextRegex(m[1]) : '');
  return out;
}

/**
 * Zellen eines Blatts.
 * @returns {Map<string, {v: string|number|boolean|null, f: string, hasF: boolean, err: boolean, t: string}>}
 */
function parseSheet(xml, shared, opts) {
  const cells = new Map();
  const put = (ref, t, fEl, fText, vText, isText) => {
    let v = null, err = false;
    if (t === 's') v = vText === null ? null : (shared[Number(vText)] ?? '');
    else if (t === 'str') v = vText ?? '';
    else if (t === 'inlineStr') v = isText ?? '';
    else if (t === 'b') v = vText === '1';
    else if (t === 'e') { v = vText; err = true; }
    else if (vText !== null && vText !== '') { const n = Number(vText); v = Number.isFinite(n) ? n : vText; }
    if (v === null && !fEl) return; // nur Formatierung, kein Inhalt
    cells.set(ref, { v, f: fText || '', hasF: !!fEl, err, t: t || 'n' });
  };
  if (useDom(opts)) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    for (const c of doc.getElementsByTagName('c')) {
      const ref = c.getAttribute('r');
      if (!ref) continue;
      let fEl = null, vText = null, isEl = null;
      for (const ch of c.childNodes) {
        if (ch.nodeType !== 1) continue;
        const ln = ch.localName || ch.nodeName;
        if (ln === 'f') fEl = ch; else if (ln === 'v') vText = ch.textContent; else if (ln === 'is') isEl = ch;
      }
      put(ref, c.getAttribute('t'), fEl, fEl ? fEl.textContent : '', vText, isEl ? richTextDom(isEl) : null);
    }
    return cells;
  }
  const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = m[1], inner = m[2] || '';
    const ref = attr(attrs, 'r');
    if (!ref) continue;
    let fEl = false, fText = '', vText = null, isText = null;
    const fm = /<f\b[^>]*?(?:\/>|>([\s\S]*?)<\/f>)/.exec(inner);
    if (fm) { fEl = true; fText = fm[1] ? decodeXml(fm[1]) : ''; }
    const vm = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inner);
    if (vm) vText = decodeXml(vm[1]);
    const im = /<is>([\s\S]*?)<\/is>/.exec(inner);
    if (im) isText = richTextRegex(im[1]);
    put(ref, attr(attrs, 't'), fEl, fText, vText, isText);
  }
  return cells;
}

function relsMap(xml) {
  const out = {};
  if (!xml) return out;
  const re = /<Relationship\b([^>]*?)\/?>/g;
  let m;
  while ((m = re.exec(xml))) { const id = attr(m[1], 'Id'); const target = attr(m[1], 'Target'); if (id && target) out[id] = target; }
  return out;
}

/**
 * Liest eine .xlsx-Datei und liefert alle Blätter (Name, Zellen) + Einstellungen.
 * Exportiert für Tests/Abgleich-Skripte.
 */
export async function readWorkbook(arrayBuffer, opts = {}) {
  const zip = await readZip(arrayBuffer);
  const wbXml = await readText(zip, 'xl/workbook.xml');
  if (!wbXml) throw new Error('Die Datei enthält keine Excel-Arbeitsmappe.');
  const date1904 = /<workbookPr\b[^>]*date1904="(1|true)"/.test(wbXml);
  const rels = relsMap(await readText(zip, 'xl/_rels/workbook.xml.rels'));
  const shared = parseSharedStrings(await readText(zip, 'xl/sharedStrings.xml'), opts);
  const sheets = [];
  const re = /<sheet\b([^>]*?)\/?>/g;
  let m;
  while ((m = re.exec(wbXml))) {
    const name = attr(m[1], 'name');
    const rid = attr(m[1], 'r:id');
    let target = rels[rid] || '';
    if (!target) continue;
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    sheets.push({ name, path: target });
  }
  return {
    date1904,
    sheetNames: sheets.map((s) => s.name),
    async sheet(name) {
      const s = sheets.find((x) => x.name === name);
      if (!s) return null;
      const xml = await readText(zip, s.path);
      return xml ? parseSheet(xml, shared, opts) : null;
    },
  };
}

/** Raster-Zugriff auf Zellen (Spalten/Zeilen als Zahlen) */
export class Grid {
  constructor(cells, date1904 = false) {
    this.cells = cells;
    this.date1904 = date1904;
    this.rows = new Map();
    for (const [ref, cell] of cells) {
      const p = splitRef(ref);
      if (!p) continue;
      cell.c = p.c; cell.r = p.r;
      if (!this.rows.has(p.r)) this.rows.set(p.r, new Map());
      this.rows.get(p.r).set(p.c, cell);
    }
  }
  cell(c, r) { return this.rows.get(r)?.get(typeof c === 'string' ? colToNum(c) : c) || null; }
  val(c, r) { const x = this.cell(c, r); return x && !x.err ? x.v : null; }
  text(c, r) { const v = this.val(c, r); return v === null || v === undefined ? '' : String(v).trim(); }
  num(c, r) { const v = this.val(c, r); if (typeof v === 'number') return v; if (typeof v === 'string' && /^-?\d+([.,]\d+)?$/.test(v.trim())) return Number(v.trim().replace(',', '.')); return null; }
  row(r) { return this.rows.get(r) || new Map(); }
  /** Sucht die erste Zelle (Zeile für Zeile), deren Text zum Muster passt */
  find(re, { colMin = 1, colMax = 1e9, rowMin = 1, rowMax = 1e9 } = {}) {
    const rows = [...this.rows.keys()].filter((r) => r >= rowMin && r <= rowMax).sort((a, b) => a - b);
    for (const r of rows) {
      const cols = [...this.rows.get(r).keys()].filter((c) => c >= colMin && c <= colMax).sort((a, b) => a - b);
      for (const c of cols) { const t = this.text(c, r); if (t && re.test(t)) return { c, r }; }
    }
    return null;
  }
}

/** Excel-Datumszahl → ISO (1900-System, inkl. Excel-Schaltjahrfehler 1900) */
export function serialToISO(n, date1904 = false) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  let days = Math.floor(n);
  if (date1904) days += 1462;
  else if (days < 60) days += 1; // Excel kennt einen 29.02.1900
  const d = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Datumswert einer Zelle – auch ohne zwischengespeicherten Formelwert:
 * DATE(…;m;d) → Jahr aus C1; Excel-Osterformel (+/- Tage) → selbst berechnet.
 * Zahlen unter 3000 (z. B. „2028“ in B71) sind keine Datumswerte.
 */
function cellDate(grid, c, r, year) {
  const cell = grid.cell(c, r);
  if (!cell) return null;
  if (typeof cell.v === 'number' && !cell.err) return cell.v > 3000 ? serialToISO(cell.v, grid.date1904) : null;
  if (typeof cell.v === 'string' && !cell.hasF) {
    const g = D.parseGerman(cell.v.trim(), year);
    if (g) return g;
  }
  if (cell.hasF && cell.f) return formulaDate(cell.f, year);
  return null;
}
function formulaDate(f, year) {
  const dm = /DATE\(\s*\$?[A-Z]+\$?\d+\s*[,;]\s*(\d+)\s*[,;]\s*(\d+)\s*\)/i.exec(f);
  if (dm) return D.makeISO(year, Number(dm[1]), Number(dm[2]));
  if (/ROUND\(\(4&/i.test(f)) {
    const om = /-6\s*\)?\s*([+-]\s*\d+)?\s*$/.exec(f);
    const off = om && om[1] ? Number(om[1].replace(/\s/g, '')) : 0;
    return D.addDays(easterSunday(year), off);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Namen zuordnen
// ---------------------------------------------------------------------------
export function normName(s) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
const OWNER_WORDS = new Set(['chef', 'ich', 'chefin', 'inhaber', 'inhaberin']);

/**
 * Findet zu einem Kürzel/Namen die passende Person.
 * Regeln (generisch): exakt (Name, Kürzel, ein Namensteil) > „Chef“↔„Ich“ > Präfix in beide Richtungen
 * (case-insensitive, mind. 2 Zeichen) > Tippfehler (1 Buchstabe bei Namen ab 5 Zeichen).
 * Bei Gleichstand gewinnt die Person an derselben Position (prefIndex), sonst null.
 */
export function matchStaff(token, people, prefIndex = null) {
  const t = normName(token);
  if (!t) return null;
  const tc = t.replace(/ /g, '');
  let best = 0, cands = [];
  people.forEach((p, i) => {
    const keys = [p.name, p.short, ...(p.aliases || [])].map(normName).filter(Boolean);
    const words = new Set();
    for (const k of keys) { words.add(k.replace(/ /g, '')); for (const w of k.split(' ')) if (w) words.add(w); }
    let score = 0;
    if (words.has(tc) || words.has(t)) score = 5;
    else if (OWNER_WORDS.has(tc) && p.isOwner) score = 4;
    // Präfix: Kürzel „Schm“ ↔ „Schmitz“ (Suchwort ab 2 Zeichen) bzw. „Must“ ↔ Kürzel „Mus“ (Schlüssel ab 3 Zeichen)
    else if ([...words].some((w) => (tc.length >= 2 && w.startsWith(tc)) || (w.length >= 3 && tc.startsWith(w)))) score = 3;
    else if (tc.length >= 5 && [...words].some((w) => w.length >= 5 && lev(w, tc) <= 1)) score = 2;
    if (!score) return;
    if (score > best) { best = score; cands = [i]; } else if (score === best) cands.push(i);
  });
  if (!cands.length) return null;
  if (cands.length === 1) return people[cands[0]];
  if (prefIndex !== null && cands.includes(prefIndex)) return people[prefIndex];
  return null;
}

// ---------------------------------------------------------------------------
// Hauptfunktion
// ---------------------------------------------------------------------------
const ROLE_MAP = { apo: 'apo', apotheker: 'apo', apothekerin: 'apo', pta: 'pta', pka: 'pka', reinigung: 'reinigung', azubi: 'azubi', fahrer: 'fahrer', bote: 'fahrer' };
const METRIC_LABELS = { vormittag: 'vm', nachmittag: 'nm', 'v pta': 'vPta', 'n pta': 'nPta', 'v apo': 'vApo', 'n apo': 'nApo' };
const WD = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];
const SHIFT = new Set(['t', 'v', 'n']);
const IMPORT_COLORS = ['#fde68a', '#c7d2fe', '#fbcfe8', '#a7f3d0', '#fed7aa', '#ddd6fe'];

/** Wochenplan-Code der Excel („t“, „v“, „v/2/1“) → Regel {code, every, anchor} */
export function parseWeekCode(raw, year) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return { rule: { code: '', every: 1, anchor: null } };
  const m = /^([a-z?]+)\s*(?:\/\s*(\d+)\s*\/\s*(\d+))?$/.exec(s);
  if (!m) return { rule: { code: '', every: 1, anchor: null }, problem: 'unlesbar' };
  const code = m[1][0];
  if (!SHIFT.has(code)) return { rule: { code: '', every: 1, anchor: null }, problem: 'kein Schichtcode' };
  if (!m[2]) return { rule: { code, every: 1, anchor: null }, problem: m[1].length > 1 ? 'mehrbuchstabig' : null };
  const every = Number(m[2]);
  const start = Number(m[3]);
  if (every <= 1) return { rule: { code, every: 1, anchor: null }, problem: every === 0 ? 'intervall0' : null };
  // Excel: MOD(WEEKNUM(Datum;2) − Start; Intervall) = 0, Woche 1 = Woche mit dem 1. Januar (Montag-Beginn).
  // Woche „Start“ beginnt am Montag der Woche des 1.1. + 7·(Start−1) Tage (Start 0 = Woche davor).
  const anchor = D.addDays(D.mondayOf(`${year}-01-01`), 7 * (start - 1));
  return { rule: { code, every, anchor }, problem: every >= 10 || start >= 10 ? 'zweistellig' : null };
}

function pl(n, one, many) { return `${n} ${n === 1 ? one : many}`; }
function fmtNum(n) { return String(Math.round(n * 100) / 100).replace('.', ','); }

/**
 * Importiert die Excel-Datei.
 * @param {ArrayBuffer} arrayBuffer
 * @param {object|null} currentState – wenn angegeben, bleiben Einstellungen/Apotheken/Kürzel erhalten
 * @param {{forceRegex?: boolean, sheetName?: string}} opts
 * @returns {Promise<{state, report: string[], warnings: string[], meta: object}>}
 */
export async function importExcel(arrayBuffer, currentState = null, opts = {}) {
  const report = [];
  const warnings = [];
  const wb = await readWorkbook(arrayBuffer, opts);

  // ---- Blatt wählen ----
  let sheetName = opts.sheetName || null;
  let grid = null;
  const order = [...wb.sheetNames].sort((a, b) => (b === 'Vorlage') - (a === 'Vorlage'));
  const usable = [];
  for (const name of sheetName ? [sheetName] : order) {
    const cells = await wb.sheet(name);
    if (!cells) continue;
    const g = new Grid(cells, wb.date1904);
    const looksRight = g.find(/wochenplan/i, { rowMax: 10, colMax: 12 }) || (g.num('C', 1) >= 2000 && g.num('C', 1) <= 2100);
    if (looksRight) usable.push({ name, g });
  }
  if (!usable.length) throw new Error('In dieser Datei wurde kein Chef-Kalender-Blatt gefunden (erwartet: Wochenplan oben links und das Jahr in C1).');
  ({ name: sheetName, g: grid } = usable[0]);
  if (usable.length > 1) warnings.push(`Die Datei enthält mehrere passende Blätter (${usable.map((u) => u.name).join(', ')}). Übernommen wurde „${sheetName}“.`);
  const G = grid;

  // ---- Grundzustand ----
  const base = emptyState();
  const state = currentState ? structuredClone(currentState) : base;
  if (currentState) {
    for (const k of ['staff', 'overtimeExtra', 'duties', 'events', 'birthdays', 'schoolHolidays', 'infos']) state[k] = [];
    state.entries = {};
    state.targetOverrides = {};
    state.monthNotes = {};
    state.settings = { ...base.settings, ...currentState.settings };
  }
  const ph = state.pharmacies[0]?.id || base.pharmacies[0].id;
  const rounding = state.settings.vacationRounding || 'floor05';

  // ---- Jahr ----
  let year = G.num('C', 1);
  if (!(year >= 2000 && year <= 2100)) {
    year = state.settings.year || new Date().getFullYear();
    warnings.push(`Kein gültiges Jahr in Zelle C1 gefunden – es wird ${year} verwendet.`);
  }
  year = Math.round(year);
  state.settings.year = year;
  report.push(`Jahr ${year} (aus Zelle C1, Blatt „${sheetName}“)`);

  // ---- Wochenplan ----
  let hdr = null;
  for (let r = 1; r <= 15 && !hdr; r++) {
    for (let c = 2; c <= 8 && !hdr; c++) {
      if (WD.every((w, i) => G.text(c + i, r).toLowerCase().startsWith(w))) hdr = { r, c };
    }
  }
  if (!hdr) { hdr = { r: 3, c: 4 }; warnings.push('Kopfzeile des Wochenplans (Mo … So) nicht gefunden – Standardlage D3:J3 angenommen.'); }
  const nameCol = hdr.c - 1, groupCol = hdr.c - 2;
  const sollRow = G.find(/soll\s*besetzung/i, { colMax: 4, rowMin: hdr.r + 1, rowMax: hdr.r + 60 })?.r || hdr.r + 15;
  const people = []; // {idx, row, name, group, codes}
  const placeholders = [];
  for (let r = hdr.r + 1; r < sollRow; r++) {
    const name = G.text(nameCol, r);
    const group = G.text(groupCol, r);
    const codes = WD.map((_, i) => G.text(hdr.c + i, r));
    const idx = r - hdr.r - 1;
    if (!name && !codes.some(Boolean)) continue;
    if (!name || /^[xy]$/i.test(name) || /^(platzhalter|frei|neu)$/i.test(name)) { placeholders.push(name || `Zeile ${r}`); continue; }
    people.push({ idx, row: r, name, group, codes });
  }
  const unknownCodes = [];
  const rotations = [];
  people.forEach((p, i) => {
    const gk = normName(p.group);
    let roleId = ROLE_MAP[gk] || ROLE_MAP[gk.split(' ')[0]];
    if (!roleId) { roleId = 'pta'; warnings.push(`Gruppe „${p.group || '(leer)'}“ bei ${p.name} ist unbekannt – als PTA übernommen. Bitte unter Mitarbeiter prüfen.`); }
    const week = emptyWeek();
    p.codes.forEach((raw, d) => {
      const { rule, problem } = parseWeekCode(raw, year);
      week[d] = rule;
      if (rule.every > 1) rotations.push(`${p.name} ${D.WEEKDAYS_SHORT[d]} „${raw}“`);
      if (problem === 'kein Schichtcode' || problem === 'unlesbar') unknownCodes.push(`${p.name} ${D.WEEKDAYS_SHORT[d]}: „${raw}“`);
      if (problem === 'zweistellig') warnings.push(`Wochenplan ${p.name} ${D.WEEKDAYS_SHORT[d]}: „${raw}“ – Excel wertet zweistellige Rhythmen nicht aus (Tag blieb dort leer); die App rechnet ihn korrekt.`);
      if (problem === 'mehrbuchstabig') warnings.push(`Wochenplan ${p.name} ${D.WEEKDAYS_SHORT[d]}: „${raw}“ – nur „${rule.code}“ übernommen.`);
    });
    const isOwner = OWNER_WORDS.has(normName(p.name));
    p.staff = newStaff({
      name: p.name, short: '', roleId, isOwner, sortOrder: i,
      pharmacyIds: [ph], homePharmacyId: ph,
      schedules: [{ id: uid('sc'), validFrom: '', week, note: '' }],
    });
  });
  if (unknownCodes.length) warnings.push(`Nicht verwertbare Wochenplan-Einträge (ignoriert): ${unknownCodes.join('; ')}`);
  const staff = people.map((p) => p.staff);
  state.staff = staff;
  report.push(`${staff.length} Mitarbeiter übernommen` + (placeholders.length ? ` (${placeholders.length} leere Platzhalter-Zeilen übersprungen)` : ''));
  report.push(`Wochenplan: ${staff.length} Personen` + (rotations.length ? `, ${rotations.length} Rhythmus-Regeln (z. B. jede 2. Woche) – Startwoche wie in Excel` : ''));
  if (!staff.length) warnings.push('Im Wochenplan wurden keine Mitarbeiter gefunden.');
  // Liste für Namenssuche (Kürzel kommen später dazu)
  const P = people.map((p) => ({ name: p.name, short: '', aliases: [], isOwner: p.staff.isOwner, staff: p.staff, idx: p.idx }));
  const find = (token, prefIdx = null) => {
    const pi = prefIdx === null ? null : P.findIndex((x) => x.idx === prefIdx);
    return matchStaff(token, P, pi >= 0 ? pi : null)?.staff || null;
  };
  const byIdx = (idx) => P.find((x) => x.idx === idx)?.staff || null;

  // ---- Soll-Besetzung ----
  {
    let th = null;
    for (let r = sollRow; r <= sollRow + 3 && !th; r++) for (let c = 2; c <= 6 && !th; c++) if (WD.every((w, i) => G.text(c + i, r).toLowerCase().startsWith(w))) th = { r, c };
    if (th) {
      const t = structuredClone(DEFAULT_TARGETS);
      let found = 0;
      for (let r = th.r + 1; r <= th.r + 8; r++) {
        const key = METRIC_LABELS[normName(G.text(th.c - 1, r)).replace(/-/g, ' ')];
        if (!key) continue;
        found++;
        t[key] = WD.map((_, i) => { const v = G.num(th.c + i, r); return v === null || v < 0 ? null : v; });
      }
      state.targets = { ...(state.targets || {}), [ph]: t };
      report.push(`Soll-Besetzung: ${found} Zeilen übernommen (−1 = kein Bedarf)`);
      if (found < 6) warnings.push(`Soll-Besetzung: nur ${found} von 6 Zeilen gefunden – fehlende Zeilen haben Standardwerte.`);
    } else warnings.push('Soll-Besetzung nicht gefunden – Standardwerte bleiben.');
    if (G.find(/ferien.*unterschreitung|unterschreitung.*ferien/i, { rowMin: sollRow, rowMax: sollRow + 2 })) {
      state.settings.schoolHolidayRelaxVm = true;
      report.push('Hinweis „in Ferienzeiten Unterschreitung vormittags ok“ als Einstellung übernommen');
    }
  }

  // ---- Kalender-Raster: Datumsspalten (Zeile 27) und Personenzeilen ----
  let dateRow = null;
  for (let r = 15; r <= 45 && !dateRow; r++) {
    for (const [, cell] of G.row(r)) if (cell.hasF && /DATE\(\s*\$?C\$?1\s*[,;]\s*1\s*[,;]\s*1\s*\)/i.test(cell.f)) { dateRow = r; break; }
  }
  if (!dateRow) {
    // ältere Dateien: Zeile mit den meisten Datumswerten rechts von Spalte S
    let bestN = 0;
    for (let r = 15; r <= 45; r++) {
      let n = 0;
      for (const [c, cell] of G.row(r)) if (c > 19 && typeof cell.v === 'number' && cell.v > 30000 && cell.v < 80000) n++;
      if (n > bestN) { bestN = n; dateRow = r; }
    }
    if (bestN < 28) dateRow = null;
  }
  const dateCols = new Map(); // Spalte → ISO
  if (dateRow) {
    let cur = null;
    const cols = [...G.row(dateRow).keys()].filter((c) => c > 19).sort((a, b) => a - b);
    for (const c of cols) {
      const cell = G.cell(c, dateRow);
      const mm = cell.hasF && /DATE\(\s*\$?C\$?1\s*[,;]\s*(\d+)\s*[,;]\s*1\s*\)/i.exec(cell.f);
      let iso = null;
      if (typeof cell.v === 'number' && cell.v > 30000 && !cell.err) iso = serialToISO(cell.v, G.date1904);
      else if (mm) iso = D.makeISO(year, Number(mm[1]), 1);
      else if (cell.hasF && cell.v === null && cur) {
        // kein zwischengespeicherter Wert: Folgetag selbst berechnen (ungültige Tage wie 30.02. → leer)
        const nx = D.addDays(cur, 1);
        iso = nx.slice(0, 7) === cur.slice(0, 7) ? nx : null;
      } else if (!cell.hasF) continue; // Beschriftung o. Ä.
      if (iso) dateCols.set(c, iso);
      cur = iso;
    }
  }
  if (dateCols.size < 300) {
    // Fallback: Standardlage (Monat m beginnt in Spalte 21 + 65·(m−1), je Tag 2 Spalten)
    const had = dateCols.size;
    dateCols.clear();
    for (let m = 1; m <= 12; m++) for (let d = 1; d <= D.daysInMonth(year, m - 1); d++) dateCols.set(21 + 65 * (m - 1) + 2 * (d - 1), D.makeISO(year, m, d));
    if (!dateRow) dateRow = 27;
    if (had) warnings.push(`Datumszeile des Kalenders unvollständig (${had} Tage) – Standardlage der Monatsblöcke angenommen.`);
  }
  const days = [...dateCols.entries()].sort((a, b) => a[0] - b[0]);
  const yearDays = days.filter(([, iso]) => iso.startsWith(String(year))).length;
  if (yearDays < days.length) warnings.push(`${days.length - yearDays} Kalendertage gehören nicht zum Jahr ${year}.`);

  // Personenzeilen: Spalte T enthält =$C4 … (Verweis auf die Wochenplan-Zeile) bzw. den Namen als Wert
  const calRowOf = new Map(); // people.idx → Kalenderzeile
  const nameRefCol = 20; // T
  let offset = null;
  for (let r = dateRow + 1; r <= dateRow + 40; r++) {
    const cell = G.cell(nameRefCol, r);
    if (!cell) continue;
    const m = cell.hasF && /^\$?C\$?(\d+)$/i.exec(cell.f.trim());
    let p = m ? people.find((x) => x.row === Number(m[1])) : null;
    if (!p && typeof cell.v === 'string' && cell.v.trim()) {
      const hits = people.filter((x) => normName(x.name) === normName(cell.v) && !calRowOf.has(x.idx));
      if (hits.length) p = hits[0];
    }
    if (p && !calRowOf.has(p.idx)) { calRowOf.set(p.idx, r); if (offset === null) offset = r - p.row; }
  }
  if (calRowOf.size && calRowOf.size < people.length) {
    for (const p of people) if (!calRowOf.has(p.idx)) calRowOf.set(p.idx, p.row + offset);
  }
  if (!calRowOf.size) {
    // Fallback: Reihenfolge des Wochenplans ab der Zeile nach „Fahrer“
    const fahrer = G.find(/^fahrer$/i, { colMin: 19, colMax: 21, rowMin: dateRow, rowMax: dateRow + 4 });
    const first = (fahrer ? fahrer.r : dateRow + 2) + 1;
    for (const p of people) calRowOf.set(p.idx, first + p.idx);
    warnings.push('Zuordnung Kalenderzeile ↔ Person über die Reihenfolge des Wochenplans (keine Namensverweise gefunden).');
  }

  // ---- Kürzel (Konten-Tabelle „Person“, Zeile 52) ----
  const kRowPos = G.find(/^person$/i, { colMin: 19, colMax: 19, rowMin: dateRow + 10, rowMax: dateRow + 40 });
  if (kRowPos) {
    for (const p of people) {
      const k = G.text(kRowPos.c + 2 + 2 * p.idx, kRowPos.r);
      if (k && !/^[xy]$/i.test(k)) { p.staff.short = k; P.find((x) => x.idx === p.idx).short = k; }
    }
  }
  for (const p of people) {
    if (!p.staff.short) { p.staff.short = p.name.slice(0, 3); P.find((x) => x.idx === p.idx).short = p.staff.short; }
    if (!p.staff.isOwner && OWNER_WORDS.has(normName(p.staff.short))) { p.staff.isOwner = true; P.find((x) => x.idx === p.idx).isOwner = true; }
  }
  // Kürzel der Sondereintragungen/Urlaubsrechnung als Aliase (positionsgleich, falls eindeutig)
  const addAlias = (idx, a) => { const x = P.find((q) => q.idx === idx); if (x && a && !x.aliases.includes(a)) x.aliases.push(a); };

  // ---- Kalendereinträge ----
  const codeIds = new Set(state.codes.map((c) => c.id));
  const newCodes = new Map();
  let nEntries = 0, nCodes = 0, nHours = 0, nShiftOverride = 0, deleted = [], nPlannedCells = 0;
  const codeCount = {};
  const ensureCode = (code, where) => {
    if (codeIds.has(code)) return code;
    if (!newCodes.has(code)) {
      newCodes.set(code, { where, n: 0 });
      state.codes.push({ id: code, label: `Import: ${code}`, group: 'Sonstiges', absent: 'full', color: IMPORT_COLORS[newCodes.size % IMPORT_COLORS.length], text: '#1f2937', system: false });
      codeIds.add(code);
    }
    newCodes.get(code).n++;
    return code;
  };
  const tmpState = { ...state, staff };
  const entries = {};
  for (const p of people) {
    const r = calRowOf.get(p.idx);
    if (!r) continue;
    const st = p.staff;
    const put = (iso, patch) => { const e = ((entries[st.id] ||= {})[iso] ||= {}); Object.assign(e, patch); return e; };
    for (const [c, iso] of days) {
      const c1 = G.cell(c, r), c2 = G.cell(c + 1, r);
      let code = null, hours = 0, notes = [];
      const take = (cell, first) => {
        if (!cell) return;
        if (cell.hasF) { if (first) nPlannedCells++; return; }
        const v = cell.v;
        if (typeof v === 'number') { hours += v; return; }
        if (typeof v === 'boolean' || v === null) return;
        const s = String(v).trim();
        if (!s) return;
        const num = /^[+-]?\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : null;
        if (num !== null) { hours += num; return; }
        const lc = s.toLowerCase();
        if (!code && /^[a-zäöü?\-]{1,4}$/i.test(lc)) code = lc;
        else notes.push(s);
      };
      take(c1, true);
      take(c2, false);
      const planned = plannedCode(tmpState, st, iso);
      if (!c1?.hasF && !code && !hours && !notes.length && planned && !c2?.hasF) deleted.push(iso);
      if (code) {
        if (SHIFT.has(code) && code === planned) code = null; // von Hand eingetippt, aber gleich dem Plan
        else if (SHIFT.has(code)) nShiftOverride++;
      }
      if (code) { ensureCode(code, `${st.name} ${D.fmt(iso)}`); put(iso, { code }); nCodes++; codeCount[code] = (codeCount[code] || 0) + 1; }
      if (hours) { put(iso, { hours: Math.round(hours * 100) / 100 }); nHours++; }
      if (notes.length) put(iso, { note: notes.join(' / ') });
      if (code || hours || notes.length) nEntries++;
    }
  }
  state.entries = entries;
  if (nEntries === 0) report.push(`0 Kalendereinträge (die Vorlage ist leer – nur Schichten aus dem Wochenplan)`);
  else {
    const top = Object.entries(codeCount).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n}× ${k}`).join(', ');
    report.push(`${nEntries} Kalendereinträge übernommen: ${nCodes} Kürzel${top ? ` (${top})` : ''}, ${pl(nHours, 'Tag', 'Tage')} mit Über-/Minusstunden`);
  }
  if (nShiftOverride) report.push(`${nShiftOverride} von Hand geänderte Schichten (t/v/n abweichend vom Wochenplan) übernommen`);
  if (nHours) report.push('Hinweis: In Excel löschte eine Stundenzahl die Schicht des Tages. In der App bleibt die Schicht erhalten und die Stunden werden zusätzlich gezählt.');
  if (newCodes.size) warnings.push(`Unbekannte Kürzel als neue Kürzel angelegt (zählen als „abwesend“, bitte unter Einstellungen → Kürzel prüfen): ${[...newCodes].map(([k, x]) => `„${k}“ (${x.n}×, z. B. ${x.where})`).join(', ')}`);
  if (deleted.length) warnings.push(`An ${deleted.length} Tagen war in Excel die Wochenplan-Formel gelöscht (Zelle leer, z. B. ${deleted.slice(0, 3).map((d) => D.fmt(d)).join(', ')}). In Excel galt die Person dort als nicht da – die App zeigt wieder die Schicht laut Wochenplan. Bitte prüfen.`);

  // ---- Überstunden-Sondereintragungen ----
  {
    const head = G.find(/sondereintragung/i, { colMin: 20, colMax: 120, rowMin: dateRow + 20, rowMax: dateRow + 70 });
    let n = 0, sum = 0, moved = 0, noDate = 0;
    if (head) {
      const labelRow = head.r + 1, hRow = head.r + 2;
      const labels = [...G.row(labelRow).entries()].filter(([c, cell]) => c >= head.c - 1 && c <= head.c + 120 && typeof cell.v === 'string' && cell.v.trim()).map(([c, cell]) => ({ c, k: cell.v.trim() })).sort((a, b) => a.c - b.c);
      let endRow = hRow + 11;
      for (let r = hRow + 1; r <= hRow + 40; r++) { if (G.find(/auflistung/i, { colMin: 19, colMax: 160, rowMin: r, rowMax: r })) { endRow = r - 1; break; } endRow = r; }
      endRow = Math.min(endRow, hRow + 40);
      labels.forEach((L, li) => {
        if (/^[xy]$/i.test(L.k)) return;
        const next = labels[li + 1]?.c ?? L.c + 6;
        let zc = null;
        for (let c = L.c; c < next + 1; c++) if (/^zeit$/i.test(G.text(c, hRow))) { zc = c; break; }
        if (zc === null) zc = L.c + 3;
        const st = find(L.k, li);
        if (st) addAlias(P.find((x) => x.staff === st).idx, L.k);
        for (let r = hRow + 1; r <= endRow; r++) {
          let h = 0;
          for (let c = zc; c < Math.min(next, zc + 2); c++) { const v = G.num(c, r); if (v !== null) h += v; }
          if (!h) continue;
          if (!st) { warnings.push(`Sondereintragung „${L.k}“ (${fmtNum(h)} Std.) konnte keiner Person zugeordnet werden.`); continue; }
          let date = null;
          for (let c = L.c; c < zc && !date; c++) date = cellDate(G, c, r, year);
          if (!date) { date = `${year}-01-01`; noDate++; }
          else if (!date.startsWith(String(year))) { date = String(year) + date.slice(4); moved++; }
          state.overtimeExtra.push({ id: uid('ue'), staffId: st.id, date, hours: Math.round(h * 100) / 100, note: 'Sondereintragung aus Excel' + (date === `${year}-01-01` && noDate ? ' (ohne Datum)' : '') });
          n++; sum += h;
        }
      });
    }
    report.push(n ? `${pl(n, 'Überstunden-Sondereintragung', 'Überstunden-Sondereintragungen')} übernommen (Summe ${fmtNum(sum)} Std.)` : '0 Überstunden-Sondereintragungen');
    if (noDate) warnings.push(`${noDate} Sondereintragungen ohne Datum – als 01.01.${year} gespeichert.`);
    if (moved) warnings.push(`${moved} Sondereintragungen hatten ein Datum aus einem anderen Jahr – auf ${year} gesetzt.`);
  }

  // ---- Urlaubsanspruch-Rechnung ----
  {
    const head = G.find(/urlaubsanspruch/i, { colMin: 5, colMax: 10, rowMin: 30, rowMax: 200 });
    let n = 0, overrides = 0;
    if (head) {
      const c = head.c;
      let i = 0;
      for (let r = head.r + 2; r <= head.r + 30; r++, i++) {
        const k = G.text(c, r);
        if (!k) { if (!G.text(c, r + 1)) break; continue; }
        if (/^[xy]$/i.test(k)) continue;
        const st = find(k, i);
        if (!st) { warnings.push(`Urlaubsanspruch „${k}“ konnte keiner Person zugeordnet werden.`); continue; }
        addAlias(P.find((x) => x.staff === st).idx, k);
        const hDays = G.num(c + 1, r);
        const calc = G.text(c + 2, r);
        const m = /^\s*(\d+(?:[.,]\d+)?)\s*\*\s*(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)\s*$/.exec(calc);
        if (m) {
          const b = Number(m[1].replace(',', '.')), dpw = Number(m[2].replace(',', '.')), div = Number(m[3].replace(',', '.'));
          st.vacation.base = div === 6 ? b : Math.round((b * 6) / div * 100) / 100;
          const planDpw = workDaysPerWeek(st, `${year}-07-01`);
          if (Math.abs(planDpw - dpw) > 0.001) {
            st.vacation.daysPerWeek = dpw;
            warnings.push(`${st.name}: Urlaubsrechnung mit ${fmtNum(dpw)} Tagen/Woche, laut Wochenplan ${fmtNum(planDpw)} – ${fmtNum(dpw)} übernommen (änderbar).`);
          }
          const computed = roundVacation((b * dpw) / div, rounding);
          if (hDays !== null && Math.abs(hDays - computed) > 0.001) { st.vacation.override[year] = hDays; overrides++; }
        } else if (hDays !== null) { st.vacation.override[year] = hDays; overrides++; }
        const note = [G.text(c + 3, r), G.text(c + 4, r)].filter(Boolean).join(' ');
        if (note) st.notes = (st.notes ? st.notes + '\n' : '') + note;
        n++;
      }
    }
    report.push(n ? `Urlaubsanspruch für ${n} Personen übernommen (${overrides} mit festem Wert, weil die Excel anders gerundet hat)` : 'Urlaubsanspruch-Tabelle nicht gefunden – Standard 34 Tage Basis');
  }

  // ---- Resturlaub Vorjahr / Urlaub selbsternannt (nur Januar-Block zählt) ----
  {
    const rest = G.find(/^resturlaub vorjahr$/i, { colMin: 20, rowMin: dateRow + 15, rowMax: dateRow + 45 });
    let n = 0;
    if (rest) {
      const kr = G.find(/^person$/i, { colMin: rest.c, colMax: rest.c, rowMin: rest.r - 8, rowMax: rest.r });
      const selfRow = G.find(/urlaub selbsternannt/i, { colMin: rest.c, colMax: rest.c, rowMin: rest.r - 3, rowMax: rest.r })?.r;
      if (kr) {
        const nextPerson = [...G.row(kr.r).entries()].filter(([c, cell]) => c > kr.c && /^person$/i.test(String(cell.v ?? '').trim())).map(([c]) => c).sort((a, b) => a - b)[0] || kr.c + 40;
        let i = 0;
        for (const [c, cell] of [...G.row(kr.r).entries()].filter(([c]) => c > kr.c && c < nextPerson).sort((a, b) => a[0] - b[0])) {
          const k = String(cell.v ?? '').trim();
          if (!k) continue;
          const st = find(k, null) || null;
          const v = G.num(c, rest.r);
          const sv = selfRow ? G.num(c, selfRow) : null;
          if ((v || sv) && !st) { warnings.push(`Resturlaub „${k}“ konnte keiner Person zugeordnet werden.`); continue; }
          if (st && v) { st.vacation.carryOver[year] = v; n++; }
          if (st && sv) st.vacation.selfDeclared[year] = sv;
          i++;
        }
        // Eingaben in späteren Monatsblöcken wirken in Excel nicht
        let ignored = 0;
        for (const [c] of G.row(rest.r)) if (c >= nextPerson && G.num(c, rest.r)) ignored++;
        if (ignored) warnings.push(`In Zeile ${rest.r} stehen ${ignored} Resturlaub-Werte außerhalb des Januar-Blocks. Excel hat sie nicht berücksichtigt – bitte prüfen.`);
      }
    }
    report.push(`Resturlaub Vorjahr: ${pl(n, 'Person', 'Personen')}`);
  }

  // ---- Listen in Spalte B (über Überschriften) ----
  const HEADERS = [
    ['termine', /wichtige termine/i], ['feiertage', /^feiertage zum/i], ['brauchtum', /brauchtum/i],
    ['geburtstage', /^geburtstage/i], ['schulferien', /^schulferien/i], ['blumen', /^blumen/i],
  ];
  const sections = {};
  const headRows = [];
  for (let r = sollRow; r <= 400; r++) {
    const t = G.text('B', r);
    if (!t) continue;
    for (const [key, re] of HEADERS) if (!sections[key] && re.test(t)) { sections[key] = { start: r }; headRows.push(r); }
  }
  headRows.sort((a, b) => a - b);
  for (const s of Object.values(sections)) { const nx = headRows.find((r) => r > s.start); s.end = nx ? nx - 1 : s.start + 45; }
  const rowsOf = (key) => { const s = sections[key]; const out = []; if (s) for (let r = s.start + 1; r <= s.end; r++) out.push(r); return out; };

  // Wichtige Termine
  {
    let n = 0;
    for (const r of rowsOf('termine')) {
      const date = cellDate(G, 'B', r, year);
      const title = G.text('C', r);
      if (!date || !title) continue;
      const extra = [G.text('D', r), G.text('E', r)].filter(Boolean).join(' ');
      state.events.push({ id: uid('ev'), date, endDate: '', time: '', endTime: '', title, category: 'apotheke', staffId: '', pharmacyId: '', note: extra, repeat: 'none', repeatUntil: '', private: false });
      n++;
    }
    report.push(`${pl(n, 'wichtiger Termin', 'wichtige Termine')} übernommen`);
  }

  // Feiertage + Brauchtumstage
  {
    const legal = specialDays(year, { ...state.settings, customDays: [] });
    const isLegal = (iso) => (legal.get(iso) || []).some((h) => h.kind === 'gesetzlich');
    let ignored = 0;
    const extraDays = [];
    for (const r of rowsOf('feiertage')) {
      const date = cellDate(G, 'B', r, year); const name = G.text('C', r);
      if (!date || !name) continue;
      if (isLegal(date) || /ostersonntag|pfingstsonntag/i.test(name)) { ignored++; continue; }
      extraDays.push({ r, date, name, f: G.cell('B', r)?.f || '' });
    }
    const custom = [];
    for (const r of rowsOf('brauchtum')) {
      const date = cellDate(G, 'B', r, year); const name = G.text('C', r);
      if (!date || !name) continue;
      custom.push({ r, date, name, f: G.cell('B', r)?.f || '' });
    }
    const all = [...custom, ...extraDays];
    const defDates = new Set(DEFAULT_CUSTOM_DAYS.map((c) => ruleDate(c.rule, year)));
    const gotDates = new Set(all.map((x) => x.date));
    const same = defDates.size === gotDates.size && [...defDates].every((d) => gotDates.has(d));
    report.push(`Feiertage: ${ignored} Einträge erkannt – gesetzliche Feiertage berechnet die App selbst für jedes Jahr und Bundesland`);
    if (all.length && !same) {
      const list = [];
      for (const c of DEFAULT_CUSTOM_DAYS) if (gotDates.has(ruleDate(c.rule, year))) list.push({ ...c, rule: { ...c.rule } });
      for (const x of all) {
        if (defDates.has(x.date)) continue;
        let rule;
        if (/ROUND\(\(4&/i.test(x.f)) rule = { easter: D.diffDays(easterSunday(year), x.date) };
        else if (/DATE\(/i.test(x.f)) rule = { fixed: x.date.slice(5) };
        else rule = { date: x.date };
        list.push({ id: uid('bt'), name: x.name, rule, kind: 'brauchtum', closed: false });
      }
      state.settings.customDays = list;
      report.push(`Brauchtumstage: ${list.length} übernommen (weichen vom Standard ab)`);
    } else report.push('Brauchtumstage: Standard (Fettdonnerstag, Rosenmontag, Heiligabend, Silvester)');
  }

  // Geburtstage
  {
    let nStaff = 0, nOther = 0;
    for (const r of rowsOf('geburtstage')) {
      const cell = G.cell('B', r);
      const date = cellDate(G, 'B', r, year); const name = G.text('C', r);
      if (!date || !name) continue;
      const md = date.slice(5);
      const yr = Number(date.slice(0, 4));
      const jub = /\((\d{4})\)/.exec(name);
      const st = jub ? null : find(name);
      // Formel DATE(Jahr;…) bzw. Datum im Kalenderjahr → kein echtes Geburtsjahr
      const realYear = !cell?.hasF && yr < year - 14 ? yr : null;
      if (st) {
        if (st.birthday) warnings.push(`Doppelter Geburtstag für ${st.name} – der erste wurde behalten.`);
        else { st.birthday = realYear ? date : `--${md}`; nStaff++; }
      } else {
        state.birthdays.push({ id: uid('bd'), name, date: jub ? `${jub[1]}-${md}` : realYear ? date : `--${md}`, kind: jub ? 'jubilaeum' : 'privat', note: '' });
        nOther++;
      }
    }
    report.push(`Geburtstage: ${nStaff} bei Mitarbeitern, ${nOther} weitere (privat/Jubiläen)`);
  }

  // Schulferien
  {
    let n = 0;
    for (const r of rowsOf('schulferien')) {
      const start = cellDate(G, 'B', r, year); const end = cellDate(G, 'C', r, year);
      if (!start) continue;
      state.schoolHolidays.push({ id: uid('sf'), name: G.text('D', r) || 'Ferien', start, end: end || start });
      n++;
    }
    const outside = state.schoolHolidays.filter((f) => !(f.start <= `${year}-12-31` && (f.end || f.start) >= `${year}-01-01`)).length;
    report.push(`${n} Schulferien-Zeiträume übernommen`);
    if (outside) warnings.push(`${outside} Schulferien-Zeiträume liegen nicht im Jahr ${year} (in der Excel nicht aktualisiert) – bitte unter Termine/Ferien die Ferien für ${year} eintragen.`);
  }

  // Blumenwünsche
  {
    let n = 0;
    for (const r of rowsOf('blumen')) {
      const name = G.text('B', r); const wish = G.text('C', r);
      if (!name || /^person$/i.test(name) || !wish) continue;
      const st = find(name);
      if (st) { st.wishes = wish; n++; } else warnings.push(`Blumenwunsch für „${name}“ – keine passende Person im Wochenplan, nicht übernommen.`);
    }
    report.push(`${pl(n, 'Blumenwunsch', 'Blumenwünsche')} übernommen`);
  }

  // ---- Notdienst ----
  {
    const head = G.find(/^notdienst apotheker/i, { colMin: 5, colMax: 12, rowMin: sollRow, rowMax: 120 });
    const aliasToStaff = new Map();
    let canDo = 0;
    if (head) {
      for (let r = head.r + 1; r <= head.r + 8; r++) {
        const n = G.text(head.c, r);
        if (!n || /^notdienste$/i.test(n)) break;
        if (/^[xy]$/i.test(n)) continue;
        const st = find(n);
        if (st) { st.canDoDuty = true; aliasToStaff.set(normName(n), st); canDo++; }
        else warnings.push(`Notdienst-Apotheker „${n}“ passt zu keinem Namen im Wochenplan – bitte unter Mitarbeiter „Notdienst möglich“ setzen.`);
      }
    }
    if (!canDo) for (const st of staff) if (st.roleId === 'apo') st.canDoDuty = true;
    report.push(canDo ? `Notdienst: ${pl(canDo, 'Apotheker', 'Apotheker')} als notdienstfähig markiert` : 'Notdienst: alle Apotheker als notdienstfähig markiert');

    const listHead = G.find(/^notdienste$/i, { colMin: 5, colMax: 12, rowMin: sollRow, rowMax: 140 });
    let n = 0;
    if (listHead) {
      const c = listHead.c;
      for (let r = listHead.r + 2; r <= listHead.r + 60; r++) {
        const t = G.text(c, r);
        if (/urlaubsanspruch|kasse|sondereintrag/i.test(t)) break;
        const date = cellDate(G, c, r, year);
        if (!date) continue;
        const apoName = G.text(c + 1, r), ptaName = G.text(c + 2, r);
        const apo = apoName ? aliasToStaff.get(normName(apoName)) || find(apoName) : null;
        const pta = ptaName ? find(ptaName) : null;
        const wd = D.weekday(date);
        const typeId = wd === 6 ? 'so_komplett' : wd === 5 || wd === 2 ? 'mi_ab13' : 'wt_ab1830';
        const note = [apoName && !apo ? `Apotheker: ${apoName}` : '', ptaName && !pta ? `PTA: ${ptaName}` : ''].filter(Boolean).join(', ');
        state.duties.push({ id: uid('nd'), date, pharmacyId: ph, typeId, apoId: apo?.id || '', ptaId: pta?.id || '', driverId: '', note });
        n++;
      }
    }
    report.push(`${pl(n, 'Notdienst', 'Notdienste')} übernommen` + (n ? ' (Zeitfenster nach Wochentag vorgeschlagen, bitte prüfen)' : ''));

    // Stundenrechnung
    const sh = G.find(/^stundenrechnung$/i, { colMin: 5, colMax: 16, rowMin: sollRow, rowMax: 140 });
    if (sh) {
      const KEY = { 'mo fr|18 30 22 00': 'wt_abend', 'mo fr|22 00 8 30': 'wt_nacht', 'mi|13 00 22 00': 'mi_13_22', 'so|9 00 18 30': 'so_tag', 'so|18 30 8 30': 'so_nacht', 'so|komplett': 'so_komplett', 'mo fr|ab 18 30 uhr': 'wt_ab1830', 'sa mi|ab 13 00 uhr': 'mi_ab13' };
      const types = structuredClone(state.settings.dutyTypes || DEFAULT_DUTY_TYPES);
      let changed = 0;
      for (let r = sh.r + 2; r <= sh.r + 20; r++) {
        const tag = G.text(sh.c, r), zr = G.text(sh.c + 1, r), hours = G.num(sh.c + 2, r);
        if (!tag && !zr) break;
        if (hours === null) continue;
        const id = KEY[normName(tag) + '|' + normName(zr)];
        const t = id && types.find((x) => x.id === id);
        if (t) { if (Math.abs(t.hours - hours) > 0.001) { t.hours = hours; changed++; } }
        else {
          const dmap = { mo: 0, di: 1, mi: 2, do: 3, fr: 4, sa: 5, so: 6 };
          const ds = new Set();
          for (const part of normName(tag).split(' ')) if (part in dmap) ds.add(dmap[part]);
          if (/mo.?fr/i.test(tag)) [0, 1, 2, 3, 4].forEach((d) => ds.add(d));
          types.push({ id: uid('nt'), label: `${tag} ${zr}`.trim(), days: [...ds].sort(), hours });
          changed++;
        }
      }
      if (changed) { state.settings.dutyTypes = types; report.push(`Notdienst-Stundentabelle: ${changed} Abweichungen vom Standard übernommen`); }
      else report.push('Notdienst-Stundentabelle entspricht dem Standard');
    }
  }

  // ---- Kasse-Waage ----
  {
    const kw = G.find(/kasse\s*waage/i, { colMin: 5, colMax: 12, rowMin: sollRow, rowMax: 250 });
    if (kw) {
      const gHead = G.find(/g\s*\/\s*schein/i, { colMin: kw.c, colMax: kw.c + 6, rowMin: kw.r, rowMax: kw.r + 3 });
      const gc = gHead ? gHead.c : kw.c + 3;
      const scale = { ...(state.settings.cashScale || {}) };
      let changed = 0;
      for (let r = kw.r + 1; r <= kw.r + 12; r++) {
        const m = /^(\d+)/.exec(G.text(kw.c, r));
        const g = G.num(gc, r);
        if (!m || g === null || g <= 0) continue;
        if (Math.abs((scale[m[1]] ?? 0) - g) > 0.0001) { scale[m[1]] = g; changed++; }
      }
      if (changed) { state.settings.cashScale = scale; report.push(`Kasse-Waage: ${changed} Schein-Gewichte übernommen`); }
    }
  }

  // ---- Notizen im Kalender (Zeilen 18–23), überschriebene „Infos“ (Zeile 25), „Fahrer“ (Zeile 29) ----
  {
    const sortedDateCols = days.map(([c]) => c);
    const dateOfCol = (c) => dateCols.get(c) || (dateCols.get(c - 1) && !dateCols.has(c) ? dateCols.get(c - 1) : null);
    const monthOfLabelCol = (c) => { const nx = sortedDateCols.find((x) => x > c && x <= c + 4); return nx ? dateCols.get(nx).slice(0, 7) : null; };
    let nInfo = 0, nMonth = 0, nOverride = 0, nDriver = 0;
    const numNotes = [];
    for (let r = dateRow - 9; r <= dateRow - 4; r++) {
      for (const [c, cell] of G.row(r)) {
        if (c < 19 || cell.hasF || cell.v === null || cell.v === '') continue;
        const txt = String(cell.v).trim();
        if (/wichtige informationen/i.test(txt)) continue;
        const iso = dateOfCol(c);
        if (typeof cell.v === 'number') { numNotes.push(iso ? D.fmt(iso) : `Zelle ${numToCol(c)}${r}`); continue; }
        if (iso) {
          const st = staff.find((s) => new RegExp(`\\b${s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(txt));
          state.infos.push({ id: uid('in'), text: txt, from: iso, to: iso, pinned: false, staffId: st?.id || '', confidential: false });
          nInfo++;
        } else {
          const ym = monthOfLabelCol(c) || `${year}-01`;
          state.monthNotes[ym] = (state.monthNotes[ym] ? state.monthNotes[ym] + '\n' : '') + txt;
          nMonth++;
        }
      }
    }
    for (const [c, iso] of days) {
      const cell = G.cell(c, dateRow - 2);
      if (cell && !cell.hasF && typeof cell.v === 'string' && cell.v.trim()) {
        state.events.push({ id: uid('ev'), date: iso, endDate: '', time: '', endTime: '', title: cell.v.trim(), category: 'notiz', staffId: '', pharmacyId: '', note: 'aus Excel-Zeile „Infos“', repeat: 'none', repeatUntil: '', private: false });
        nOverride++;
      }
      const dc = G.cell(c, dateRow + 2);
      if (dc && !dc.hasF && dc.v !== null && String(dc.v).trim() && /^fahrer$/i.test(G.text(nameRefCol, dateRow + 2))) {
        state.infos.push({ id: uid('in'), text: `Fahrer: ${String(dc.v).trim()}`, from: iso, to: iso, pinned: false, staffId: '', confidential: false });
        nDriver++;
      }
    }
    report.push(`Notizen: ${pl(nInfo, 'Tagesnotiz', 'Tagesnotizen')}, ${pl(nMonth, 'Monatsnotiz', 'Monatsnotizen')}, ${pl(nOverride, 'Eintrag', 'Einträge')} aus der Zeile „Infos“` + (nDriver ? `, ${pl(nDriver, 'Fahrer-Eintrag', 'Fahrer-Einträge')}` : ''));
    if (numNotes.length) warnings.push(`${numNotes.length} Zahlen im Notizbereich ohne erkennbare Bedeutung nicht übernommen (an: ${[...new Set(numNotes)].slice(0, 6).join(', ')}).`);
    if (nInfo || nMonth) warnings.push('Notizen aus dem Kalender hängen in Excel an der Tagesspalte. Bitte prüfen, ob Datum und Vertraulichkeit stimmen (z. B. private Notizen als „vertraulich“ markieren).');
  }

  return {
    state,
    report,
    warnings,
    meta: { sheetName, year, staffCount: staff.length, entryCount: nEntries, plannedCells: nPlannedCells, dateRow, calRows: Object.fromEntries([...calRowOf].map(([idx, r]) => [byIdx(idx)?.id, r])) },
  };
}
