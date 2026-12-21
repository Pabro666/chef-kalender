// Zustandsverwaltung: Laden/Speichern (nur lokal im Browser), Rückgängig/Wiederholen,
// automatische Sicherungen, optionale Sicherungsdatei auf der Festplatte (Edge/Chrome),
// optionaler Passwortschutz mit Verschlüsselung (siehe security unten und js/core/crypto.js).
//
// WICHTIG – Trennung von anderen Apps unter pabro666.github.io:
// Alle Schlüssel beginnen mit "chefkalender_". Andere Apps (Kalender, QM) nutzen andere Namen,
// daher kann es keine Überschneidung geben, obwohl der Browser-Speicher pro Domain geteilt wird.
import { migrate, emptyState } from './model.js';
import * as C from './crypto.js';

export const STORAGE_PREFIX = 'chefkalender_';
const KEY_STATE = STORAGE_PREFIX + 'state_v1';
const KEY_BACKUPS = STORAGE_PREFIX + 'backups_v1';
const KEY_VAULT = STORAGE_PREFIX + 'vault_v1';
const IDB_NAME = STORAGE_PREFIX + 'db';
const MAX_BACKUPS = 14;
const MAX_UNDO = 100;
const MIN_PASSWORD_LENGTH = 6;
const READONLY_MSG = 'Nur-Lesen-Modus: Änderungen nicht möglich';

let state = null;
const listeners = new Set();
const undoStack = [];
const redoStack = [];
let saveTimer = null;
let fileHandle = null;
let lastSaveInfo = { at: null, ok: true, error: null, file: false };

// ---------- Passwortschutz: nur im Arbeitsspeicher ----------
// sec.vault  – zuletzt geschriebener Tresor (verschlüsselt, ohne Geheimnisse)
// sec.dek    – Sitzungsschlüssel (CryptoKey, nicht exportierbar); null = gesperrt
// sec.role   – 'admin' | 'viewer' | null
let sec = { vault: null, dek: null, role: null, via: null, failures: 0 };
// Schreib-Warteschlange (letzter Stand gewinnt)
let pendingText = null;
let writing = null;

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { localStorage.setItem(k, v); },
  del(k) { try { localStorage.removeItem(k); } catch { /* egal */ } },
};

export function get() { return state; }

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function emit(meta) { for (const fn of listeners) { try { fn(state, meta); } catch (e) { console.error(e); } } }

function readVault() { return C.parseVaultText(ls.get(KEY_VAULT)); }
function hasVaultKey() { return ls.get(KEY_VAULT) !== null; }

/** Lädt den Zustand aus dem Browser-Speicher (bei Passwortschutz bleibt er bis unlock() gesperrt) */
export async function load() {
  sec.vault = readVault();
  if (sec.vault) {
    state = null; // gesperrt – erst security.unlock()
  } else {
    let raw = null;
    try { raw = localStorage.getItem(KEY_STATE); } catch (e) { console.warn(e); }
    state = raw ? migrate(JSON.parse(raw)) : null;
  }
  try { fileHandle = await idbGet('fileHandle'); } catch { fileHandle = null; }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  return state;
}

/** true nur, wenn wirklich noch NICHTS gespeichert ist (auch kein verschlüsselter Tresor) → Ersteinrichtung */
export function isEmpty() { return !state && !sec.vault && !hasVaultKey(); }

/** true, wenn Daten verschlüsselt vorliegen und erst ein Passwort eingegeben werden muss */
export function needsUnlock() { return !!(sec.vault || hasVaultKey()) && !sec.dek; }

function isReadOnly() { return !!sec.dek && sec.role === 'viewer'; }

function blocked() {
  if (needsUnlock()) throw new Error('Der Chef-Kalender ist gesperrt.');
  if (isReadOnly()) { emit({ label: READONLY_MSG, blocked: true }); return true; }
  return false;
}

/** Setzt einen kompletten Zustand (Import, Ersteinrichtung) */
export function replace(next, label = 'Daten ersetzt') {
  if (blocked()) return;
  if (state) pushUndo(label);
  state = migrate(structuredClone(next));
  persist();
  emit({ label, replace: true });
}

export function init(next) { replace(next || emptyState(), 'Ersteinrichtung'); }

function pushUndo(label) {
  undoStack.push({ label, json: JSON.stringify(state) });
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  redoStack.length = 0;
}

/**
 * Ändert den Zustand. fn bekommt eine Kopie (draft) und darf sie direkt verändern.
 * Danach wird ein neues Objekt gespeichert (für Caches im Rechenkern).
 * Im Nur-Lesen-Modus passiert nichts (Meldung über emit({blocked:true})).
 */
export function update(fn, label = 'Änderung') {
  if (blocked()) return;
  pushUndo(label);
  const draft = structuredClone(state);
  const r = fn(draft);
  state = r && typeof r === 'object' && r.settings ? r : draft;
  persist();
  emit({ label });
}

export function canUndo() { return !isReadOnly() && undoStack.length > 0; }
export function canRedo() { return !isReadOnly() && redoStack.length > 0; }
export function undoLabel() { return undoStack.at(-1)?.label || ''; }
export function redoLabel() { return redoStack.at(-1)?.label || ''; }

export function undo() {
  if (needsUnlock()) return;
  if (isReadOnly()) { emit({ label: READONLY_MSG, blocked: true }); return; }
  const u = undoStack.pop();
  if (!u) return;
  redoStack.push({ label: u.label, json: JSON.stringify(state) });
  state = migrate(JSON.parse(u.json));
  persist();
  emit({ label: 'Rückgängig: ' + u.label, undo: true });
}

export function redo() {
  if (needsUnlock()) return;
  if (isReadOnly()) { emit({ label: READONLY_MSG, blocked: true }); return; }
  const r = redoStack.pop();
  if (!r) return;
  undoStack.push({ label: r.label, json: JSON.stringify(state) });
  state = migrate(JSON.parse(r.json));
  persist();
  emit({ label: 'Wiederholt: ' + r.label, redo: true });
}

/** Speichert den aktuellen Stand. Bleibt synchron; bei Passwortschutz wird asynchron verschlüsselt geschrieben. */
function persist() {
  if (!state) return;
  if (sec.vault || hasVaultKey()) {
    if (!sec.dek) return; // gesperrt (z. B. in einem anderen Tab eingeschaltet) → NIE Klartext schreiben
    if (sec.role !== 'admin') return; // Nur-Lesen: Schlüssel kann gar nicht verschlüsseln
    pendingText = JSON.stringify(state);
    flush();
    return;
  }
  try {
    localStorage.setItem(KEY_STATE, JSON.stringify(state));
    lastSaveInfo = { ...lastSaveInfo, at: new Date().toISOString(), ok: true, error: null };
  } catch (e) {
    lastSaveInfo = { ...lastSaveInfo, ok: false, error: String(e) };
    console.error('Speichern fehlgeschlagen', e);
  }
  dailyBackup();
  scheduleFileWrite();
}

function scheduleFileWrite() {
  if (!fileHandle) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeFile, 800);
}

/** Verschlüsselte Schreib-Warteschlange: immer nur ein Schreibvorgang; danach ggf. der neueste Stand. */
function flush() {
  if (writing || pendingText === null) return writing || Promise.resolve();
  const text = pendingText;
  pendingText = null;
  const dek = sec.dek;
  const base = sec.vault;
  writing = (async () => {
    try {
      const sealed = await C.encryptText(dek, text);
      // Hüllen können sich inzwischen geändert haben (Passwortwechsel) → immer aktuelle Hüllen nehmen
      const current = sec.vault || base;
      if (!current) return; // Schutz wurde inzwischen ausgeschaltet
      const next = { ...current, iv: sealed.iv, data: sealed.data, z: sealed.z };
      ls.set(KEY_VAULT, JSON.stringify(next));
      sec.vault = next;
      dailyBackupEncrypted(sealed);
      const wasError = !lastSaveInfo.ok;
      lastSaveInfo = { ...lastSaveInfo, at: new Date().toISOString(), ok: true, error: null };
      if (wasError) emit({ label: 'Gespeichert', silent: true });
      scheduleFileWrite();
    } catch (e) {
      lastSaveInfo = { ...lastSaveInfo, ok: false, error: String(e) };
      console.error('Verschlüsseltes Speichern fehlgeschlagen', e?.name || e);
      emit({ label: 'Speichern fehlgeschlagen', silent: true });
    }
  })().finally(() => {
    writing = null;
    if (pendingText !== null) flush();
  });
  return writing;
}

/** Wartet, bis alle ausstehenden verschlüsselten Schreibvorgänge erledigt sind */
export async function flushPending() {
  while (writing || pendingText !== null) { await (writing || flush()); }
}

export function hasPendingWrites() { return !!writing || pendingText !== null; }

if (typeof window !== 'undefined') {
  // Beim Verlassen sofort schreiben (Verschlüsselung dauert nur Millisekunden)
  window.addEventListener('pagehide', () => { flush(); });
  document.addEventListener?.('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('beforeunload', (e) => { if (hasPendingWrites()) { flush(); e.preventDefault(); e.returnValue = ''; } });
  // Mehrere Tabs: Schutz in einem anderen Tab ein-/ausgeschaltet
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY_VAULT && e.key !== null) return;
    const v = readVault();
    if (v && !sec.vault) {
      // anderswo eingeschaltet → hier sperren, damit dieser Tab nie Klartext zurückschreibt
      sec = { ...sec, vault: v, dek: null, role: null, via: null };
      state = null; undoStack.length = 0; redoStack.length = 0;
      emit({ label: 'Gesperrt', locked: true, silent: true });
    } else if (!v && sec.vault) {
      // anderswo ausgeschaltet → Klartext neu laden
      sec = { vault: null, dek: null, role: null, via: null, failures: 0 };
      pendingText = null;
      const raw = ls.get(KEY_STATE);
      state = raw ? migrate(JSON.parse(raw)) : null;
      emit({ label: 'Passwortschutz wurde ausgeschaltet', replace: true, silent: true });
    } else if (v && sec.vault) {
      sec.vault = { ...sec.vault, wraps: v.wraps };
    }
  });
}

export function saveInfo() { return { ...lastSaveInfo, file: !!fileHandle, fileName: fileHandle?.name || null, encrypted: !!sec.vault }; }

// ---------- automatische Sicherungen (eine pro Tag, die letzten 14) ----------
function readBackups() { try { return JSON.parse(ls.get(KEY_BACKUPS) || '[]'); } catch { return []; } }

function putBackup(entry) {
  try {
    const list = readBackups();
    const idx = list.findIndex((b) => b.day === entry.day);
    if (idx >= 0) list[idx] = entry; else list.push(entry);
    while (list.length > MAX_BACKUPS) list.shift();
    let txt = JSON.stringify(list);
    // Speicher voll → älteste Sicherungen verwerfen, bis es passt
    for (;;) {
      try { ls.set(KEY_BACKUPS, txt); return; } catch (e) {
        if (list.length <= 1) throw e;
        list.shift(); txt = JSON.stringify(list);
      }
    }
  } catch {
    ls.del(KEY_BACKUPS);
  }
}

function dailyBackup() {
  const now = new Date().toISOString();
  putBackup({ day: now.slice(0, 10), at: now, json: JSON.stringify(state) });
}

function dailyBackupEncrypted(sealed) {
  // Der frisch verschlüsselte Stand ist zugleich die Tagessicherung (kein zweites Verschlüsseln nötig)
  const now = new Date().toISOString();
  putBackup({ day: now.slice(0, 10), at: now, enc: 1, iv: sealed.iv, data: sealed.data, z: sealed.z });
}

/** [{day, at, size, encrypted}] – neueste zuerst */
export function listBackups() {
  return readBackups().map((b) => ({ day: b.day, at: b.at, size: (b.enc ? b.data : b.json)?.length || 0, encrypted: !!b.enc })).reverse();
}

/** Stand einer Tagessicherung wiederherstellen (async, da ggf. entschlüsselt werden muss) */
export async function restoreBackup(day) {
  if (blocked()) return false;
  const b = readBackups().find((x) => x.day === day);
  if (!b) throw new Error('Sicherung nicht gefunden');
  let json = b.json;
  if (b.enc) {
    if (!sec.dek) throw new Error('Der Chef-Kalender ist gesperrt.');
    json = await C.decryptText(sec.dek, b);
  }
  replace(JSON.parse(json), 'Sicherung vom ' + day + ' wiederhergestellt');
  return true;
}

// ---------- Export / Import ----------
/**
 * Sicherung als Text.
 * Ohne Passwortschutz: Klartext-JSON.
 * Mit Passwortschutz: standardmäßig verschlüsselt (Tresor-Format, letzter gespeicherter Stand) –
 * mit {encrypted:false} unverschlüsselt. Für den garantiert neuesten verschlüsselten Stand exportJSONAsync() nutzen.
 */
export function exportJSON({ encrypted } = {}) {
  const enc = encrypted ?? !!sec.vault;
  if (enc) {
    if (!sec.vault) throw new Error('Verschlüsselter Export geht nur bei eingeschaltetem Passwortschutz.');
    return JSON.stringify({ ...sec.vault, exportedAt: new Date().toISOString() });
  }
  if (!state) throw new Error('Der Chef-Kalender ist gesperrt.');
  return JSON.stringify({ app: 'chef-kalender', exportedAt: new Date().toISOString(), state }, null, 1);
}

/** Wie exportJSON, wartet aber vorher auf ausstehende Schreibvorgänge (empfohlen bei verschlüsseltem Export) */
export async function exportJSONAsync(opts = {}) {
  await flushPending();
  return exportJSON(opts);
}

export function isEncryptedBackup(text) { return !!C.parseVaultText(text); }

export function parseImport(text) {
  const obj = JSON.parse(text);
  if (C.isVault(obj)) {
    const e = new Error('Diese Sicherung ist mit einem Passwort verschlüsselt.');
    e.code = 'ENCRYPTED';
    throw e;
  }
  if (obj && obj.app === 'chef-kalender' && obj.state) return migrate(obj.state);
  if (obj && obj.settings && obj.staff) return migrate(obj);
  throw new Error('Diese Datei ist keine Chef-Kalender-Sicherung.');
}

/**
 * Wie parseImport, kann aber auch verschlüsselte Sicherungen öffnen.
 * askPassword(versuch:number, fehler:boolean) → Promise<string|null> (null = Abbruch → Fehler mit name 'AbortError').
 */
export async function parseImportAsync(text, askPassword = defaultAskPassword) {
  const vault = C.parseVaultText(text);
  if (!vault) return parseImport(text);
  for (let attempt = 1; attempt <= 5; attempt++) {
    const pw = await askPassword(attempt, attempt > 1);
    if (pw === null || pw === undefined || pw === '') {
      const e = new Error('Abgebrochen'); e.name = 'AbortError'; throw e;
    }
    const r = await C.decryptVaultWithSecret(vault, pw);
    if (r) return parseImport(r.text);
  }
  throw new Error('Das Passwort für diese Sicherung ist falsch.');
}

function defaultAskPassword(attempt) {
  if (typeof window === 'undefined' || typeof window.prompt !== 'function') return Promise.resolve(null);
  return Promise.resolve(window.prompt((attempt > 1 ? 'Falsches Passwort. ' : '') + 'Diese Sicherung ist verschlüsselt. Bitte Passwort oder Wiederherstellungscode eingeben:'));
}

export function markBackupDone() {
  if (!state) return;
  state.settings.lastBackupAt = new Date().toISOString();
  if (isReadOnly()) return;
  if (sec.vault) { persist(); return; }
  try { localStorage.setItem(KEY_STATE, JSON.stringify(state)); } catch {}
}

// ---------- Sicherungsdatei auf der Festplatte (File System Access API, Edge/Chrome) ----------
export const fileSyncSupported = () => 'showSaveFilePicker' in window;

export async function chooseFile() {
  const handle = await window.showSaveFilePicker({
    suggestedName: 'chef-kalender-daten.json',
    types: [{ description: 'Chef-Kalender Daten', accept: { 'application/json': ['.json'] } }],
  });
  fileHandle = handle;
  await idbSet('fileHandle', handle);
  writeSyncInfo({ folderName: null, lastModified: 0 });
  forceNextWrite = true;
  await writeFile();
  emit({ label: 'Sicherungsdatei verbunden', silent: true });
}

export async function openFile({ askPassword } = {}) {
  const [handle] = await window.showOpenFilePicker({ types: [{ description: 'Chef-Kalender Daten', accept: { 'application/json': ['.json'] } }] });
  const file = await handle.getFile();
  const next = await parseImportAsync(await file.text(), askPassword);
  fileHandle = handle;
  await idbSet('fileHandle', handle);
  writeSyncInfo({ folderName: null });
  replace(next, 'Daten aus Datei geladen');
  await rememberFileVersion();
}

export async function disconnectFile() {
  fileHandle = null;
  await idbSet('fileHandle', null);
  ls.del(KEY_FILESYNC);
  emit({ label: 'Sicherungsdatei getrennt', silent: true });
}

async function writeFile() {
  if (!fileHandle) return;
  if (sec.vault && sec.role !== 'admin') return; // gesperrt oder Nur-Lesen: nichts schreiben
  if (!sec.vault && !state) return;
  try {
    if ((await fileHandle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
      lastSaveInfo = { ...lastSaveInfo, fileNeedsPermission: true };
      emit({ label: 'Dateizugriff bestätigen', silent: true });
      return;
    }
    // Wurde die Datei inzwischen woanders geändert (z. B. an einem anderen PC)? Dann NICHT still überschreiben.
    if (!forceNextWrite && await fileChangedElsewhere()) {
      lastSaveInfo = { ...lastSaveInfo, fileConflict: true };
      emit({ label: 'Datei wurde woanders geändert', fileConflict: true, silent: true });
      return;
    }
    forceNextWrite = false;
    // Bei Passwortschutz IMMER verschlüsselt in die Datei
    const text = sec.vault ? await exportJSONAsync({ encrypted: true }) : exportJSON({ encrypted: false });
    const w = await fileHandle.createWritable();
    await w.write(text);
    await w.close();
    await rememberFileVersion();
    lastSaveInfo = { ...lastSaveInfo, fileAt: new Date().toISOString(), fileNeedsPermission: false, fileConflict: false, fileError: null };
  } catch (e) {
    lastSaveInfo = { ...lastSaveInfo, fileError: String(e) };
    emit({ label: 'Speichern in Datei fehlgeschlagen', silent: true });
  }
}

export async function grantFilePermission() {
  if (!fileHandle) return false;
  const p = await fileHandle.requestPermission({ mode: 'readwrite' });
  if (p === 'granted') {
    lastSaveInfo = { ...lastSaveInfo, fileNeedsPermission: false };
    await syncFromFile();
    await writeFile();
    emit({ label: 'Dateizugriff erteilt', silent: true });
    return true;
  }
  return false;
}

// ---------- Datenordner (Ordner wählen → Datei chef-kalender-daten.json darin) ----------
// Die Datei auf dem Laufwerk ist die maßgebliche Ablage. Der Browser hält nur eine Arbeitskopie.
export const DATA_FILE_NAME = 'chef-kalender-daten.json';
const KEY_FILESYNC = STORAGE_PREFIX + 'filesync_v1';
let forceNextWrite = false;
let pendingFileText = null; // Datei-Inhalt, der erst nach dem Entsperren übernommen werden kann

export const folderPickerSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

function readSyncInfo() { try { return JSON.parse(ls.get(KEY_FILESYNC) || 'null') || {}; } catch { return {}; } }
function writeSyncInfo(o) { try { ls.set(KEY_FILESYNC, JSON.stringify({ ...readSyncInfo(), ...o })); } catch { /* egal */ } }

async function rememberFileVersion() {
  try { const f = await fileHandle.getFile(); writeSyncInfo({ lastModified: f.lastModified, size: f.size }); } catch { /* egal */ }
}
async function fileChangedElsewhere() {
  try {
    const f = await fileHandle.getFile();
    const info = readSyncInfo();
    if (!info.lastModified) return false; // noch nie geschrieben → nichts zu vergleichen
    return f.size > 0 && f.lastModified > info.lastModified + 1000;
  } catch { return false; }
}

/** Status für die Oberfläche: 'unsupported' | 'none' | 'prompt' | 'granted' | 'denied' */
export async function fileAccessState() {
  if (!folderPickerSupported() && !fileSyncSupported()) return 'unsupported';
  if (!fileHandle) return 'none';
  try { return (await fileHandle.queryPermission({ mode: 'readwrite' })) || 'prompt'; } catch { return 'prompt'; }
}

export function dataLocation() {
  const i = readSyncInfo();
  return fileHandle ? { fileName: fileHandle.name, folderName: i.folderName || null } : null;
}

/** Schritt 1: Ordner wählen lassen. Liefert, ob dort schon eine Chef-Kalender-Datei liegt. */
export async function pickDataFolder() {
  const dir = await window.showDirectoryPicker({ id: 'chefkalender-daten', mode: 'readwrite', startIn: 'documents' });
  if ((await dir.requestPermission?.({ mode: 'readwrite' })) === 'denied') throw new Error('Ohne Schreibzugriff kann der Chef-Kalender dort nicht speichern.');
  let handle = null, existing = null;
  try {
    handle = await dir.getFileHandle(DATA_FILE_NAME);
    const f = await handle.getFile();
    if (f.size > 0) existing = { lastModified: f.lastModified, size: f.size, encrypted: isEncryptedBackup(await f.text()) };
  } catch { handle = null; }
  return { dir, handle, existing, folderName: dir.name };
}

/**
 * Schritt 2: Ordner übernehmen.
 * mode 'load' = vorhandene Datei laden (sie ersetzt die Daten im Browser),
 * mode 'save' = Daten aus dem Browser in die Datei schreiben (eine vorhandene Datei wird überschrieben).
 */
export async function useDataFolder(pick, { mode = 'save', askPassword } = {}) {
  const handle = pick.handle || await pick.dir.getFileHandle(DATA_FILE_NAME, { create: true });
  fileHandle = handle;
  await idbSet('fileHandle', handle);
  writeSyncInfo({ folderName: pick.folderName, lastModified: 0 });
  if (mode === 'load') {
    const f = await handle.getFile();
    await applyFileText(await f.text(), { askPassword });
    await rememberFileVersion();
  } else {
    forceNextWrite = true;
    await writeFile();
  }
  emit({ label: 'Datenordner verbunden', silent: true });
}

/** Übernimmt einen Datei-Inhalt (verschlüsselt oder nicht) als aktuellen Stand. */
async function applyFileText(text, { askPassword } = {}) {
  const vault = C.parseVaultText(text);
  if (vault) {
    // Verschlüsselte Datei: Tresor übernehmen → Sperrbildschirm, Entsperren mit dem Passwort der Datei
    await flushPending();
    const { exportedAt, ...clean } = JSON.parse(text);
    ls.set(KEY_VAULT, JSON.stringify(clean));
    ls.del(KEY_STATE);
    state = null;
    sec = { vault: C.parseVaultText(JSON.stringify(clean)), dek: null, role: null, via: null, failures: 0 };
    undoStack.length = 0; redoStack.length = 0;
    pendingFileText = null;
    emit({ label: 'Daten aus Datei geladen', security: true, replace: true, silent: true });
    return;
  }
  const next = parseImport(text);
  if (needsUnlock()) { pendingFileText = text; return; } // nach dem Entsperren übernehmen
  if (isReadOnly()) return;
  replace(next, 'Daten aus der Datei auf dem Laufwerk geladen');
  void askPassword;
}

/** Beim Start/Freigeben: Ist die Datei neuer als unser Stand (anderer PC), wird sie geladen. */
export async function syncFromFile() {
  if (!fileHandle) return false;
  try {
    if ((await fileHandle.queryPermission({ mode: 'readwrite' })) !== 'granted') return false;
    const f = await fileHandle.getFile();
    if (!f.size) return false;
    const info = readSyncInfo();
    const localEmpty = isEmpty();
    if (!localEmpty && info.lastModified && f.lastModified <= info.lastModified + 1000) return false;
    if (!localEmpty && !info.lastModified) return false; // alte Verbindung ohne Vergleichswert → Browser-Stand gilt
    await applyFileText(await f.text());
    await rememberFileVersion();
    return true;
  } catch (e) {
    console.warn('Datei lesen', e);
    return false;
  }
}

/** Nach dem Entsperren: zurückgehaltenen Datei-Stand übernehmen */
export function applyPendingFile() {
  if (pendingFileText === null || needsUnlock() || isReadOnly()) return false;
  const text = pendingFileText; pendingFileText = null;
  try { replace(parseImport(text), 'Daten aus der Datei auf dem Laufwerk geladen'); return true; } catch { return false; }
}

/** Konflikt lösen: 'load' = Datei laden, 'overwrite' = eigenen Stand in die Datei schreiben */
export async function resolveFileConflict(choice) {
  if (!fileHandle) return;
  if (choice === 'load') {
    const f = await fileHandle.getFile();
    await applyFileText(await f.text());
    await rememberFileVersion();
  } else {
    forceNextWrite = true;
    await writeFile();
  }
  lastSaveInfo = { ...lastSaveInfo, fileConflict: false };
  emit({ label: 'Konflikt gelöst', silent: true });
}

// ---------- Mini-IndexedDB (nur für den Datei-Handle) ----------
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(IDB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(k) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction('kv').objectStore('kv').get(k); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); });
}
async function idbSet(k, v) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite').objectStore('kv').put(v, k); t.onsuccess = () => res(); t.onerror = () => rej(t.error); });
}

/** Alles löschen (nur Chef-Kalender-Schlüssel, inkl. verschlüsseltem Tresor!) */
export function wipe() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(STORAGE_PREFIX)) localStorage.removeItem(k);
  try { indexedDB.deleteDatabase(IDB_NAME); } catch {}
  state = null;
  sec = { vault: null, dek: null, role: null, via: null, failures: 0 };
  pendingText = null;
  fileHandle = null;
  undoStack.length = 0; redoStack.length = 0;
}

// =====================================================================================
// Passwortschutz
// =====================================================================================
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function checkNewPassword(pw, label = 'Das Passwort') {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD_LENGTH) throw new Error(`${label} muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen lang sein.`);
  if (C.looksLikeRecoveryCode(pw)) throw new Error(`${label} darf nicht wie ein Wiederherstellungscode aussehen.`);
}

/** Admin-Geheimnis (Passwort oder Wiederherstellungscode) prüfen → rohe DEK-Bytes (nach Gebrauch löschen!) */
async function adminDekRaw(secret) {
  const v = sec.vault || readVault();
  if (!v) throw new Error('Der Passwortschutz ist nicht eingeschaltet.');
  const r = await C.unlockVault(v, secret, { roles: ['admin', 'recovery'] });
  if (!r) throw new C.WrongPasswordError('Das Admin-Passwort (oder der Wiederherstellungscode) ist falsch.');
  return r.dekRaw;
}

/** Hüllen ändern und sofort speichern (Daten bleiben unverändert) */
async function saveWraps(role, secret, dekRaw) {
  await flushPending();
  const next = await C.replaceWrap(sec.vault || readVault(), role, secret, dekRaw);
  ls.set(KEY_VAULT, JSON.stringify(next));
  sec.vault = next;
  scheduleFileWrite();
}

async function verifyVaultText(text, secret, expected) {
  const v = C.parseVaultText(text);
  if (!v) return false;
  const r = await C.decryptVaultWithSecret(v, secret);
  return !!r && r.text === expected;
}

export const security = {
  MIN_PASSWORD_LENGTH,

  /** Ist der Passwortschutz eingeschaltet (verschlüsselter Tresor vorhanden)? */
  isEnabled() { return !!(sec.vault || hasVaultKey()); },
  /** Eingeschaltet und (noch) nicht entsperrt */
  isLocked() { return needsUnlock(); },
  /** 'admin' | 'viewer' | null */
  role() { return sec.dek ? sec.role : null; },
  isReadOnly() { return isReadOnly(); },
  /** 'password' | 'recovery' | null – womit zuletzt entsperrt wurde */
  unlockedWith() { return sec.dek ? sec.via : null; },
  /** Überblick für die Einstellungen (keine Geheimnisse) */
  info() {
    const v = sec.vault || readVault();
    return {
      enabled: !!v, locked: needsUnlock(), role: sec.dek ? sec.role : null, unlockedWith: sec.dek ? sec.via : null,
      hasViewer: !!v?.wraps.some((w) => w.role === 'viewer'), hasRecovery: !!v?.wraps.some((w) => w.role === 'recovery'),
      iterations: v?.iterations || null, supported: C.isSupported(),
    };
  },
  isSupported() { return C.isSupported(); },

  /** Entsperren → 'admin' | 'viewer' bei Erfolg, null bei falschem Passwort. Nach Fehlversuchen kurze Wartezeit. */
  async unlock(pw) {
    const v = sec.vault || readVault();
    if (!v) {
      if (hasVaultKey()) throw new Error('Die verschlüsselten Daten sind beschädigt. Bitte eine Sicherung laden.');
      return 'admin';
    }
    if (sec.failures > 0) await sleep(Math.min(8000, 400 * 2 ** (sec.failures - 1)));
    const r = await C.unlockVault(v, pw);
    if (!r) { sec.failures++; return null; }
    let dek;
    try {
      dek = await C.importDek(r.dekRaw, { readOnly: r.role === 'viewer' });
    } finally { C.wipeBytes(r.dekRaw); }
    const text = await C.openVault(v, dek); // wirft nur bei beschädigtem Tresor
    state = migrate(JSON.parse(text));
    sec = { vault: v, dek, role: r.role, via: r.via, failures: 0 };
    undoStack.length = 0; redoStack.length = 0;
    // Klartext-Reste (z. B. von einem abgebrochenen Einschalten) entfernen
    if (r.role === 'admin' && ls.get(KEY_STATE) !== null) ls.del(KEY_STATE);
    emit({ label: 'Entsperrt', unlocked: true, replace: true, silent: true });
    return r.role;
  },

  /** Sofort sperren: Daten und Schlüssel aus dem Speicher verwerfen (ausstehendes Speichern wird noch beendet). */
  lock() {
    if (!this.isEnabled()) return Promise.resolve();
    // Ausstehendes Speichern noch beenden – die Schreibaktion hält den Schlüssel bis dahin selbst fest
    const wait = writing || (pendingText !== null ? flush() : null);
    state = null;
    undoStack.length = 0; redoStack.length = 0;
    sec.dek = null; sec.role = null; sec.via = null;
    emit({ label: 'Gesperrt', locked: true, silent: true });
    return Promise.resolve(wait).catch(() => {});
  },

  /**
   * Passwortschutz einschalten (nur aus entsperrtem/ungeschütztem Zustand mit Daten).
   * @returns {Promise<{recoveryCode:string}>} Code EINMALIG anzeigen – er wird nirgends gespeichert.
   */
  async enable(adminPw, { viewerPw = null, iterations = C.DEFAULT_ITERATIONS } = {}) {
    if (!C.isSupported()) throw new Error('Dieser Browser kann nicht verschlüsseln.');
    if (this.isEnabled()) throw new Error('Der Passwortschutz ist schon eingeschaltet.');
    if (!state) throw new Error('Es sind noch keine Daten vorhanden.');
    checkNewPassword(adminPw, 'Das Admin-Passwort');
    if (viewerPw) {
      checkNewPassword(viewerPw, 'Das Ansichts-Passwort');
      if (viewerPw === adminPw) throw new Error('Ansichts-Passwort und Admin-Passwort müssen verschieden sein.');
    }
    iterations = Math.max(C.MIN_ITERATIONS, iterations);
    const text = JSON.stringify(state);
    const { vault, dekRaw, recoveryCode } = await C.createVault(text, { adminPw, viewerPw, iterations });
    let dek;
    try {
      dek = await C.importDek(dekRaw);
    } finally { C.wipeBytes(dekRaw); }
    // Vorhandene Tagessicherungen mitverschlüsseln (Verlauf bleibt erhalten)
    const oldBackups = readBackups();
    const encBackups = [];
    for (const b of oldBackups) {
      if (b.enc) continue;
      try { encBackups.push({ day: b.day, at: b.at, enc: 1, ...(await C.encryptText(dek, b.json)) }); } catch { /* auslassen */ }
    }
    const vaultText = JSON.stringify(vault);
    // Erst PRÜFEN (wirklich entschlüsseln), dann schreiben, dann Klartext löschen
    if (!(await verifyVaultText(vaultText, adminPw, text))) throw new Error('Prüfung der Verschlüsselung fehlgeschlagen – es wurde nichts geändert.');
    if (!(await verifyVaultText(vaultText, recoveryCode, text))) throw new Error('Prüfung des Wiederherstellungscodes fehlgeschlagen – es wurde nichts geändert.');
    if (viewerPw && !(await verifyVaultText(vaultText, viewerPw, text))) throw new Error('Prüfung des Ansichts-Passworts fehlgeschlagen – es wurde nichts geändert.');
    try {
      ls.set(KEY_VAULT, vaultText);
      if (ls.get(KEY_VAULT) !== vaultText) throw new Error('Tresor konnte nicht gelesen werden.');
    } catch (e) {
      ls.del(KEY_VAULT);
      throw new Error('Verschlüsselte Daten konnten nicht gespeichert werden (Speicher voll?). Es wurde nichts geändert. ' + (e.message || ''));
    }
    sec = { vault, dek, role: 'admin', via: 'password', failures: 0 };
    ls.del(KEY_STATE);
    ls.del(KEY_BACKUPS);
    if (encBackups.length) { try { ls.set(KEY_BACKUPS, JSON.stringify(encBackups)); } catch { /* Platz zu knapp → ohne alte Sicherungen */ } }
    lastSaveInfo = { ...lastSaveInfo, at: new Date().toISOString(), ok: true, error: null };
    if (fileHandle) await writeFile(); // Sicherungsdatei sofort verschlüsselt überschreiben
    emit({ label: 'Passwortschutz eingeschaltet', security: true, silent: true });
    return { recoveryCode };
  },

  /** Admin-Passwort ändern. oldPw = bisheriges Admin-Passwort ODER Wiederherstellungscode. */
  async changePassword(oldPw, newPw) {
    checkNewPassword(newPw, 'Das neue Passwort');
    const raw = await adminDekRaw(oldPw);
    try {
      const v = sec.vault || readVault();
      const viewer = v.wraps.find((w) => w.role === 'viewer');
      if (viewer && (await C.unlockVault({ ...v, wraps: [viewer] }, newPw))) throw new Error('Das neue Passwort darf nicht gleich dem Ansichts-Passwort sein.');
      await saveWraps('admin', newPw, raw);
    } finally { C.wipeBytes(raw); }
    emit({ label: 'Passwort geändert', security: true, silent: true });
    return true;
  },

  /** Ansichts-Passwort (nur lesen) setzen oder mit viewerPw = null entfernen */
  async setViewerPassword(adminPw, viewerPw) {
    if (viewerPw) {
      checkNewPassword(viewerPw, 'Das Ansichts-Passwort');
      if (viewerPw === adminPw) throw new Error('Ansichts-Passwort und Admin-Passwort müssen verschieden sein.');
    }
    const raw = await adminDekRaw(adminPw);
    try {
      if (viewerPw) {
        const v = sec.vault || readVault();
        const admin = v.wraps.find((w) => w.role === 'admin');
        if (admin && (await C.unlockVault({ ...v, wraps: [admin] }, viewerPw))) throw new Error('Ansichts-Passwort und Admin-Passwort müssen verschieden sein.');
      }
      await saveWraps('viewer', viewerPw || null, raw);
    } finally { C.wipeBytes(raw); }
    emit({ label: viewerPw ? 'Ansichts-Passwort gesetzt' : 'Ansichts-Passwort entfernt', security: true, silent: true });
    return true;
  },

  /** Neuen Wiederherstellungscode erzeugen (der alte wird ungültig) → Code einmalig anzeigen */
  async newRecoveryCode(adminPw) {
    const raw = await adminDekRaw(adminPw);
    const code = C.generateRecoveryCode();
    try { await saveWraps('recovery', code, raw); } finally { C.wipeBytes(raw); }
    emit({ label: 'Neuer Wiederherstellungscode', security: true, silent: true });
    return code;
  },

  /** Passwortschutz ausschalten: Daten wieder unverschlüsselt speichern (Admin-Passwort oder Code nötig) */
  async disable(adminPw) {
    const raw = await adminDekRaw(adminPw);
    let dek;
    try { dek = await C.importDek(raw); } finally { C.wipeBytes(raw); }
    await flushPending();
    const v = sec.vault || readVault();
    const text = await C.openVault(v, dek);
    const plainBackups = [];
    for (const b of readBackups()) {
      if (!b.enc) { plainBackups.push(b); continue; }
      try { plainBackups.push({ day: b.day, at: b.at, json: await C.decryptText(dek, b) }); } catch { /* auslassen */ }
    }
    // Erst Klartext schreiben und prüfen, dann Tresor löschen
    ls.set(KEY_STATE, text);
    if (ls.get(KEY_STATE) !== text) throw new Error('Unverschlüsselte Daten konnten nicht gespeichert werden.');
    try { ls.set(KEY_BACKUPS, JSON.stringify(plainBackups)); } catch { ls.del(KEY_BACKUPS); }
    ls.del(KEY_VAULT);
    state = migrate(JSON.parse(text));
    sec = { vault: null, dek: null, role: null, via: null, failures: 0 };
    pendingText = null;
    if (fileHandle) await writeFile(); // Datei wieder im normalen Format
    emit({ label: 'Passwortschutz ausgeschaltet', security: true, silent: true });
    return true;
  },

  /** Passwort prüfen, ohne etwas zu ändern → 'admin' | 'viewer' | null */
  async verify(pw) {
    const v = sec.vault || readVault();
    if (!v) return null;
    const r = await C.unlockVault(v, pw);
    if (!r) return null;
    C.wipeBytes(r.dekRaw);
    return r.role;
  },

  /** Hilfen für die Oberfläche */
  looksLikeRecoveryCode: C.looksLikeRecoveryCode,
};

/** true, wenn die Datei auf dem Laufwerk seit unserem letzten Speichern woanders geändert wurde */
export async function checkFileChanged() {
  if (!fileHandle) return false;
  try { if ((await fileHandle.queryPermission({ mode: 'readwrite' })) !== 'granted') return false; } catch { return false; }
  return fileChangedElsewhere();
}
