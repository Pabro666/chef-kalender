// Verschlüsselung des Chef-Kalenders (Passwortschutz) – nur WebCrypto, keine fremden Bibliotheken.
// Läuft im Browser und in Node 22 (globalThis.crypto.subtle) – daher hier KEIN DOM und KEIN localStorage.
//
// Aufbau („Tresor“):
//   - Ein zufälliger Datenschlüssel (DEK, AES-GCM 256 Bit) verschlüsselt den gesamten Zustand.
//   - Der DEK liegt mehrfach „eingepackt“ im Tresor (Schlüssel-Hüllen, engl. key wrapping):
//       role 'admin'    – Admin-Passwort (voller Zugriff)
//       role 'viewer'   – optionales Ansichts-Passwort (nur lesen)
//       role 'recovery' – Wiederherstellungscode (wirkt wie Admin), damit ein vergessenes Passwort
//                         nicht alle Daten vernichtet.
//     Jede Hülle: PBKDF2-SHA-256 (eigenes 16-Byte-Salz) → Schlüssel-Verschlüsselungs-Schlüssel (KEK,
//     AES-GCM 256) → verschlüsselt den rohen DEK. Die Rolle ist als „Zusatzdaten“ (AAD) fest an die
//     Hülle gebunden – eine Nur-Lesen-Hülle lässt sich nicht einfach in „admin“ umbenennen.
//   - Daten: vor dem Verschlüsseln mit gzip gepackt (spart Speicher), dann AES-GCM mit 12-Byte-IV.
//
// Tresor-Format (JSON, Binärwerte base64):
//   {app:'chef-kalender', vault:1, kdf:'PBKDF2-SHA-256', iterations, wraps:[{role, salt, iv, key}], iv, data, z:'gzip'|null}
//
// Passwörter und der rohe DEK werden hier nie gespeichert oder ausgegeben.

const subtle = globalThis.crypto?.subtle;
const te = new TextEncoder();
const td = new TextDecoder();

export const VAULT_VERSION = 1;
/** PBKDF2-Wiederholungen. OWASP empfiehlt (2023) 600 000 für PBKDF2-SHA-256. */
export const DEFAULT_ITERATIONS = 600000;
export const MIN_ITERATIONS = 310000;
const AAD_DATA = te.encode('chef-kalender|data|v1');
const aadWrap = (role) => te.encode('chef-kalender|wrap|' + role);

/** Alphabet des Wiederherstellungscodes: ohne verwechselbare Zeichen (0/O, 1/I/L, 5/S, 8/B, 2/Z, U/V) */
export const RECOVERY_ALPHABET = 'ACDEFGHJKMNPQRTWXY34679';

export class WrongPasswordError extends Error {
  constructor(msg = 'Das Passwort ist falsch.') { super(msg); this.name = 'WrongPasswordError'; }
}

export function isSupported() { return !!(subtle && globalThis.crypto?.getRandomValues); }

// ---------- base64 ----------
export function toB64(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s) {
  const bin = atob(String(s));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

export function randomBytes(n) {
  const u = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) globalThis.crypto.getRandomValues(u.subarray(i, Math.min(n, i + 65536)));
  return u;
}

// ---------- Kompression (gzip, falls verfügbar) ----------
const canGzip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function' && typeof Response === 'function' && typeof Blob === 'function';
async function gzip(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
async function gunzip(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

// ---------- Passwörter / Wiederherstellungscode ----------
/** Passwort vereinheitlichen (Unicode NFC, damit „ä“ auf jedem Gerät gleich ist). Leerzeichen bleiben erhalten. */
export function normalizePassword(pw) { return String(pw ?? '').normalize('NFC'); }

/** Wiederherstellungscode: 4 Blöcke à 5 Zeichen, z. B. „H7KQW-3MXTA-…“ (≈ 90 Bit Zufall) */
export function generateRecoveryCode() {
  const A = RECOVERY_ALPHABET;
  const out = [];
  // Ablehnungs-Stichprobe gegen Verzerrung (Modulo-Bias)
  const limit = 256 - (256 % A.length);
  while (out.length < 20) {
    for (const b of randomBytes(32)) { if (b < limit && out.length < 20) out.push(A[b % A.length]); }
  }
  return [0, 5, 10, 15].map((i) => out.slice(i, i + 5).join('')).join('-');
}

/** Eingabe des Codes tolerant machen: Klein-/Großschreibung, Leerzeichen, Bindestriche egal; O→0 usw. gibt es im Alphabet nicht. */
export function normalizeRecoveryCode(s) {
  return String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function looksLikeRecoveryCode(s) {
  const n = normalizeRecoveryCode(s);
  return n.length === 20 && [...n].every((c) => RECOVERY_ALPHABET.includes(c));
}

/** Geheimnis je Rolle vorbereiten: Codes werden normalisiert, Passwörter NFC. */
function secretBytes(role, secret) {
  return te.encode(role === 'recovery' ? normalizeRecoveryCode(secret) : normalizePassword(secret));
}

// ---------- Schlüssel ----------
async function deriveKek(secret, role, salt, iterations) {
  const base = await subtle.importKey('raw', secretBytes(role, secret), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Neuer Datenschlüssel (rohe 32 Byte – nur kurz im Speicher halten, danach mit wipeBytes löschen) */
export function newDekBytes() { return randomBytes(32); }

/** Rohe DEK-Bytes in einen nicht exportierbaren Sitzungsschlüssel umwandeln. */
export function importDek(raw, { readOnly = false } = {}) {
  return subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, readOnly ? ['decrypt'] : ['encrypt', 'decrypt']);
}

export function wipeBytes(u) { try { u?.fill?.(0); } catch { /* egal */ } }

/** Schlüssel-Hülle erzeugen: rohen DEK mit KEK aus Passwort/Code verschlüsseln */
export async function makeWrap(role, secret, dekRaw, iterations = DEFAULT_ITERATIONS) {
  if (!['admin', 'viewer', 'recovery'].includes(role)) throw new Error('Unbekannte Rolle: ' + role);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const kek = await deriveKek(secret, role, salt, iterations);
  const key = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aadWrap(role) }, kek, dekRaw);
  return { role, salt: toB64(salt), iv: toB64(iv), key: toB64(key) };
}

/** Eine Hülle öffnen → rohe DEK-Bytes, oder null bei falschem Geheimnis */
async function openWrap(wrap, secret, iterations) {
  try {
    const kek = await deriveKek(secret, wrap.role, fromB64(wrap.salt), iterations);
    const raw = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(wrap.iv), additionalData: aadWrap(wrap.role) }, kek, fromB64(wrap.key));
    return new Uint8Array(raw);
  } catch {
    return null;
  }
}

// ---------- Tresor ----------
export function isVault(obj) {
  return !!(obj && typeof obj === 'object' && obj.app === 'chef-kalender' && obj.vault === VAULT_VERSION && Array.isArray(obj.wraps) && obj.iv && typeof obj.data === 'string');
}

/** Text prüfen, ob es ein Tresor ist (ohne Fehler bei kaputtem JSON) */
export function parseVaultText(text) {
  try { const o = typeof text === 'string' ? JSON.parse(text) : text; return isVault(o) ? o : null; } catch { return null; }
}

/** Klartext (String) mit dem Sitzungsschlüssel verschlüsseln → {iv, data, z} */
export async function encryptText(dek, text) {
  let bytes = te.encode(text);
  let z = null;
  if (canGzip()) { bytes = await gzip(bytes); z = 'gzip'; }
  const iv = randomBytes(12);
  const data = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD_DATA }, dek, bytes);
  return { iv: toB64(iv), data: toB64(data), z };
}

/** Gegenstück zu encryptText; wirft bei falschem Schlüssel/manipulierten Daten */
export async function decryptText(dek, { iv, data, z }) {
  const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv), additionalData: AAD_DATA }, dek, fromB64(data)));
  if (z === 'gzip') return td.decode(await gunzip(plain));
  if (z) throw new Error('Unbekannte Kompression: ' + z);
  return td.decode(plain);
}

/**
 * Neuen Tresor anlegen.
 * @returns {Promise<{vault, dekRaw, recoveryCode}>} dekRaw bitte nach Gebrauch mit wipeBytes löschen.
 */
export async function createVault(text, { adminPw, viewerPw = null, iterations = DEFAULT_ITERATIONS, recoveryCode = null } = {}) {
  if (!isSupported()) throw new Error('Dieser Browser unterstützt keine Verschlüsselung (WebCrypto fehlt).');
  if (!adminPw) throw new Error('Admin-Passwort fehlt.');
  iterations = Math.max(1000, Math.floor(iterations));
  const dekRaw = newDekBytes();
  const code = recoveryCode || generateRecoveryCode();
  const wraps = await Promise.all([
    makeWrap('admin', adminPw, dekRaw, iterations),
    viewerPw ? makeWrap('viewer', viewerPw, dekRaw, iterations) : null,
    makeWrap('recovery', code, dekRaw, iterations),
  ]);
  const dek = await importDek(dekRaw);
  const enc = await encryptText(dek, text);
  const vault = { app: 'chef-kalender', vault: VAULT_VERSION, kdf: 'PBKDF2-SHA-256', iterations, wraps: wraps.filter(Boolean), ...enc };
  return { vault, dekRaw, recoveryCode: code };
}

/**
 * Tresor mit Passwort oder Wiederherstellungscode öffnen.
 * Probiert alle passenden Hüllen parallel (Admin vor Nur-Lesen, falls dasselbe Passwort für beides gesetzt wäre).
 * @returns {Promise<{role:'admin'|'viewer', via:'password'|'recovery', dekRaw:Uint8Array}|null>}
 */
export async function unlockVault(vault, secret, { roles = null } = {}) {
  if (!isVault(vault)) throw new Error('Kein gültiger Chef-Kalender-Tresor.');
  if (!secret) return null;
  const code = looksLikeRecoveryCode(secret);
  const candidates = vault.wraps.filter((w) => (roles ? roles.includes(w.role) : true) && (w.role !== 'recovery' || code));
  const order = { admin: 0, recovery: 1, viewer: 2 };
  candidates.sort((a, b) => order[a.role] - order[b.role]);
  const results = await Promise.all(candidates.map((w) => openWrap(w, secret, vault.iterations)));
  let hit = null;
  results.forEach((raw, i) => {
    if (raw && !hit) hit = { wrap: candidates[i], raw };
    else wipeBytes(raw);
  });
  if (!hit) return null;
  const role = hit.wrap.role === 'viewer' ? 'viewer' : 'admin';
  return { role, via: hit.wrap.role === 'recovery' ? 'recovery' : 'password', dekRaw: hit.raw };
}

/** Daten im Tresor ersetzen (Hüllen bleiben) */
export async function sealVault(vault, dek, text) {
  return { ...vault, ...(await encryptText(dek, text)) };
}

export function openVault(vault, dek) { return decryptText(dek, vault); }

/** Hülle(n) einer Rolle ersetzen bzw. entfernen (secret = null) */
export async function replaceWrap(vault, role, secret, dekRaw) {
  const wraps = vault.wraps.filter((w) => w.role !== role);
  if (secret) wraps.push(await makeWrap(role, secret, dekRaw, vault.iterations));
  return { ...vault, wraps };
}

/** Bequem: kompletten Tresor mit Passwort öffnen → {text, role} oder null (für Import verschlüsselter Sicherungen) */
export async function decryptVaultWithSecret(vault, secret) {
  const r = await unlockVault(vault, secret);
  if (!r) return null;
  try {
    const dek = await importDek(r.dekRaw, { readOnly: true });
    return { text: await openVault(vault, dek), role: r.role, via: r.via };
  } finally { wipeBytes(r.dekRaw); }
}
