// Zustandsverwaltung: Laden/Speichern (nur lokal im Browser), Rückgängig/Wiederholen,
// automatische Sicherungen, optionale Sicherungsdatei auf der Festplatte (Edge/Chrome).
//
// WICHTIG – Trennung von anderen Apps unter pabro666.github.io:
// Alle Schlüssel beginnen mit "chefkalender_". Andere Apps (Kalender, QM) nutzen andere Namen,
// daher kann es keine Überschneidung geben, obwohl der Browser-Speicher pro Domain geteilt wird.
import { migrate, emptyState } from './model.js';

export const STORAGE_PREFIX = 'chefkalender_';
const KEY_STATE = STORAGE_PREFIX + 'state_v1';
const KEY_BACKUPS = STORAGE_PREFIX + 'backups_v1';
const IDB_NAME = STORAGE_PREFIX + 'db';
const MAX_BACKUPS = 14;
const MAX_UNDO = 100;

let state = null;
const listeners = new Set();
const undoStack = [];
const redoStack = [];
let saveTimer = null;
let fileHandle = null;
let lastSaveInfo = { at: null, ok: true, error: null, file: false };

export function get() { return state; }

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function emit(meta) { for (const fn of listeners) { try { fn(state, meta); } catch (e) { console.error(e); } } }

/** Lädt den Zustand aus dem Browser-Speicher */
export async function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY_STATE); } catch (e) { console.warn(e); }
  state = raw ? migrate(JSON.parse(raw)) : null;
  try { fileHandle = await idbGet('fileHandle'); } catch { fileHandle = null; }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  return state;
}

export function isEmpty() { return !state; }

/** Setzt einen kompletten Zustand (Import, Ersteinrichtung) */
export function replace(next, label = 'Daten ersetzt') {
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
 */
export function update(fn, label = 'Änderung') {
  pushUndo(label);
  const draft = structuredClone(state);
  const r = fn(draft);
  state = r && typeof r === 'object' && r.settings ? r : draft;
  persist();
  emit({ label });
}

export function canUndo() { return undoStack.length > 0; }
export function canRedo() { return redoStack.length > 0; }
export function undoLabel() { return undoStack.at(-1)?.label || ''; }
export function redoLabel() { return redoStack.at(-1)?.label || ''; }

export function undo() {
  const u = undoStack.pop();
  if (!u) return;
  redoStack.push({ label: u.label, json: JSON.stringify(state) });
  state = migrate(JSON.parse(u.json));
  persist();
  emit({ label: 'Rückgängig: ' + u.label, undo: true });
}

export function redo() {
  const r = redoStack.pop();
  if (!r) return;
  undoStack.push({ label: r.label, json: JSON.stringify(state) });
  state = migrate(JSON.parse(r.json));
  persist();
  emit({ label: 'Wiederholt: ' + r.label, redo: true });
}

function persist() {
  try {
    localStorage.setItem(KEY_STATE, JSON.stringify(state));
    lastSaveInfo = { ...lastSaveInfo, at: new Date().toISOString(), ok: true, error: null };
  } catch (e) {
    lastSaveInfo = { ...lastSaveInfo, ok: false, error: String(e) };
    console.error('Speichern fehlgeschlagen', e);
  }
  dailyBackup();
  if (fileHandle) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(writeFile, 800);
  }
}

export function saveInfo() { return { ...lastSaveInfo, file: !!fileHandle, fileName: fileHandle?.name || null }; }

// ---------- automatische Sicherungen (eine pro Tag, die letzten 14) ----------
function dailyBackup() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY_BACKUPS) || '[]');
    const day = new Date().toISOString().slice(0, 10);
    const idx = list.findIndex((b) => b.day === day);
    const entry = { day, at: new Date().toISOString(), json: JSON.stringify(state) };
    if (idx >= 0) list[idx] = entry; else list.push(entry);
    while (list.length > MAX_BACKUPS) list.shift();
    localStorage.setItem(KEY_BACKUPS, JSON.stringify(list));
  } catch (e) {
    // Speicher voll → älteste Sicherungen verwerfen
    try { localStorage.removeItem(KEY_BACKUPS); } catch {}
  }
}

export function listBackups() {
  try { return JSON.parse(localStorage.getItem(KEY_BACKUPS) || '[]').map(({ day, at, json }) => ({ day, at, size: json.length })).reverse(); } catch { return []; }
}

export function restoreBackup(day) {
  const list = JSON.parse(localStorage.getItem(KEY_BACKUPS) || '[]');
  const b = list.find((x) => x.day === day);
  if (!b) throw new Error('Sicherung nicht gefunden');
  replace(JSON.parse(b.json), 'Sicherung vom ' + day + ' wiederhergestellt');
}

// ---------- Export / Import ----------
export function exportJSON() {
  return JSON.stringify({ app: 'chef-kalender', exportedAt: new Date().toISOString(), state }, null, 1);
}

export function parseImport(text) {
  const obj = JSON.parse(text);
  if (obj && obj.app === 'chef-kalender' && obj.state) return migrate(obj.state);
  if (obj && obj.settings && obj.staff) return migrate(obj);
  throw new Error('Diese Datei ist keine Chef-Kalender-Sicherung.');
}

export function markBackupDone() {
  state.settings.lastBackupAt = new Date().toISOString();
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
  await writeFile();
  emit({ label: 'Sicherungsdatei verbunden', silent: true });
}

export async function openFile() {
  const [handle] = await window.showOpenFilePicker({ types: [{ description: 'Chef-Kalender Daten', accept: { 'application/json': ['.json'] } }] });
  const file = await handle.getFile();
  const next = parseImport(await file.text());
  fileHandle = handle;
  await idbSet('fileHandle', handle);
  replace(next, 'Daten aus Datei geladen');
}

export async function disconnectFile() {
  fileHandle = null;
  await idbSet('fileHandle', null);
  emit({ label: 'Sicherungsdatei getrennt', silent: true });
}

async function writeFile() {
  if (!fileHandle) return;
  try {
    if ((await fileHandle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
      lastSaveInfo = { ...lastSaveInfo, fileNeedsPermission: true };
      emit({ label: 'Dateizugriff bestätigen', silent: true });
      return;
    }
    const w = await fileHandle.createWritable();
    await w.write(exportJSON());
    await w.close();
    lastSaveInfo = { ...lastSaveInfo, fileAt: new Date().toISOString(), fileNeedsPermission: false };
  } catch (e) {
    lastSaveInfo = { ...lastSaveInfo, fileError: String(e) };
  }
}

export async function grantFilePermission() {
  if (!fileHandle) return false;
  const p = await fileHandle.requestPermission({ mode: 'readwrite' });
  if (p === 'granted') { await writeFile(); emit({ label: 'Dateizugriff erteilt', silent: true }); return true; }
  return false;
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

/** Alles löschen (nur Chef-Kalender-Schlüssel!) */
export function wipe() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(STORAGE_PREFIX)) localStorage.removeItem(k);
  try { indexedDB.deleteDatabase(IDB_NAME); } catch {}
  state = null;
  undoStack.length = 0; redoStack.length = 0;
}
