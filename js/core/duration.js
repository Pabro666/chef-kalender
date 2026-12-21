// Freie Zeitangaben lesen und anzeigen: „1h“, „30 min“, „0,5h“, „15 min“, „1:30“, „-45min“, „1h 15min“, „+2“
// Ergebnis immer in Stunden (Dezimalzahl). Minusstunden = negative Zahl.

/**
 * @param {string|number} input
 * @returns {number|null} Stunden (z. B. 0.25) oder null, wenn nicht lesbar
 */
export function parseDuration(input) {
  if (typeof input === 'number') return Number.isFinite(input) ? input : null;
  let s = String(input ?? '').trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/[−–—]/g, '-').replace(/\s+/g, ' ');
  let sign = 1;
  if (/^(minus|-)\s*/.test(s)) { sign = -1; s = s.replace(/^(minus|-)\s*/, ''); }
  else if (/^(plus|\+)\s*/.test(s)) s = s.replace(/^(plus|\+)\s*/, '');
  s = s.replace(/\b(überstunden?|ueberstunden?|minusstunden?|stunden?|std\.?)\b/g, 'h').replace(/\bminuten?\b/g, 'min');
  // 1:30 / 0:45 (h:mm)
  let m = s.match(/^(\d+):(\d{1,2})\s*(h)?$/);
  if (m) { const mm = Number(m[2]); if (mm >= 60) return null; return round(sign * (Number(m[1]) + mm / 60)); }
  // Kombinationen: „1h 30min“, „1 h 30“, „2h15“
  m = s.match(/^(\d+(?:[.,]\d+)?)\s*h\s*(\d+)\s*(min|m)?$/);
  if (m) { const mm = Number(m[2]); if (mm >= 60) return null; return round(sign * (num(m[1]) + mm / 60)); }
  // nur Minuten: „30 min“, „15m“, „45 minuten“
  m = s.match(/^(\d+(?:[.,]\d+)?)\s*(min|m)$/);
  if (m) return round(sign * num(m[1]) / 60);
  // nur Stunden: „1h“, „0,5h“, „1.5“, „2“
  m = s.match(/^(\d+(?:[.,]\d+)?|[.,]\d+)\s*h?$/);
  if (m) return round(sign * num(m[1]));
  return null;
}

const num = (x) => Number(String(x).replace(',', '.'));
const round = (x) => Math.round(x * 10000) / 10000;

/** Stunden → „1 h 30 min“, „−45 min“, „+2 h“ (signed: mit Vorzeichen auch bei plus) */
export function formatDuration(hours, { signed = false } = {}) {
  const v = Number(hours) || 0;
  const sign = v < 0 ? '−' : signed && v > 0 ? '+' : '';
  const total = Math.round(Math.abs(v) * 60);
  const h = Math.floor(total / 60), m = total % 60;
  if (!h && !m) return '0 h';
  return sign + [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** Stunden → „1,5 h“ / „−0,25 h“ (Dezimal, deutsch) */
export function formatHoursDec(hours, { signed = false } = {}) {
  const v = Number(hours) || 0;
  const sign = v < 0 ? '−' : signed && v > 0 ? '+' : '';
  return sign + Math.abs(v).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' h';
}
