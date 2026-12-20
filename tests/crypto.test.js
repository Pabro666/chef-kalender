// Tests für den Passwortschutz (js/core/crypto.js + store.security) – läuft mit node --test (Node 22, WebCrypto).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/core/crypto.js';

const IT = C.MIN_ITERATIONS; // reale Mindeststärke, damit auch die Laufzeit realistisch bleibt

// Mini-localStorage für die Store-Tests (vor dem Import von store.js!)
class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  clear() { this.m.clear(); }
  keys() { return [...this.m.keys()]; }
}
globalThis.localStorage = new MemStorage();

function bigState() {
  const entries = {};
  for (let s = 0; s < 40; s++) {
    const e = (entries['st' + s] = {});
    for (let d = 0; d < 365; d++) e['2028-' + String(1 + (d % 12)).padStart(2, '0') + '-' + String(1 + (d % 28)).padStart(2, '0') + '-' + d] = { code: 'u', hours: d % 3, note: 'Notiz äöü ß € 🎉 ' + d };
  }
  return { settings: { year: 2028 }, staff: Array.from({ length: 40 }, (_, i) => ({ id: 'st' + i, name: 'Person ' + i })), entries };
}

test('Wiederherstellungscode: Format, Alphabet, tolerante Eingabe', () => {
  const codes = new Set();
  for (let i = 0; i < 200; i++) {
    const c = C.generateRecoveryCode();
    assert.match(c, /^[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}$/);
    for (const ch of c.replace(/-/g, '')) assert.ok(C.RECOVERY_ALPHABET.includes(ch), 'Zeichen ' + ch);
    assert.ok(!/[01OIL5S8B2ZUV]/.test(c), 'keine verwechselbaren Zeichen');
    assert.ok(C.looksLikeRecoveryCode(c));
    assert.ok(C.looksLikeRecoveryCode(' ' + c.toLowerCase().replace(/-/g, ' ') + ' '));
    codes.add(c);
  }
  assert.equal(codes.size, 200, 'Codes sind zufällig');
  assert.ok(!C.looksLikeRecoveryCode('geheim123'));
});

test('base64 Hin und zurück (auch große Daten)', () => {
  const u = C.randomBytes(200000);
  assert.deepEqual(C.fromB64(C.toB64(u)), u);
});

test('Tresor: Admin entsperrt, falsches Passwort scheitert, Rolle ist gebunden', async () => {
  const text = JSON.stringify({ hallo: 'Welt', umlaut: 'äöüß' });
  const { vault, dekRaw, recoveryCode } = await C.createVault(text, { adminPw: 'Chef-Passwort!', viewerPw: 'nurlesen', iterations: IT });
  C.wipeBytes(dekRaw);
  assert.ok(C.isVault(vault));
  assert.equal(vault.iterations, IT);
  assert.deepEqual(vault.wraps.map((w) => w.role).sort(), ['admin', 'recovery', 'viewer']);
  // keine Klartexte / Passwörter im Tresor
  const vt = JSON.stringify(vault);
  for (const s of ['Welt', 'Chef-Passwort', 'nurlesen', recoveryCode, recoveryCode.replace(/-/g, '')]) assert.ok(!vt.includes(s), 'Tresor enthält ' + s);
  // Salze verschieden
  assert.equal(new Set(vault.wraps.map((w) => w.salt)).size, 3);

  const a = await C.unlockVault(vault, 'Chef-Passwort!');
  assert.equal(a.role, 'admin'); assert.equal(a.via, 'password');
  const dek = await C.importDek(a.dekRaw);
  assert.equal(await C.openVault(vault, dek), text);

  assert.equal(await C.unlockVault(vault, 'chef-passwort!'), null, 'Groß/klein zählt');
  assert.equal(await C.unlockVault(vault, ''), null);
  assert.equal(await C.unlockVault(vault, 'falsch'), null);

  const v = await C.unlockVault(vault, 'nurlesen');
  assert.equal(v.role, 'viewer');
  const vdek = await C.importDek(v.dekRaw, { readOnly: true });
  assert.equal(await C.openVault(vault, vdek), text);
  await assert.rejects(() => C.encryptText(vdek, 'x'), 'Nur-Lesen-Schlüssel kann nicht verschlüsseln');

  // Rolle umbenennen (viewer → admin) muss scheitern (AAD-Bindung)
  const forged = { ...vault, wraps: vault.wraps.map((w) => (w.role === 'viewer' ? { ...w, role: 'admin' } : w)) };
  assert.equal(await C.unlockVault(forged, 'nurlesen'), null);

  const r = await C.unlockVault(vault, recoveryCode.toLowerCase().replace(/-/g, ' '));
  assert.equal(r.role, 'admin'); assert.equal(r.via, 'recovery');
});

test('Manipulierte Daten werden erkannt', async () => {
  const { vault, dekRaw } = await C.createVault('{"a":1}', { adminPw: 'passwort1', iterations: IT });
  const dek = await C.importDek(dekRaw);
  const bytes = C.fromB64(vault.data); bytes[bytes.length - 1] ^= 1;
  await assert.rejects(() => C.openVault({ ...vault, data: C.toB64(bytes) }, dek));
});

test('Passwortwechsel: altes Passwort ungültig, neues gültig, Code bleibt gültig', async () => {
  const { vault, dekRaw, recoveryCode } = await C.createVault('{"x":42}', { adminPw: 'altpasswort', iterations: IT });
  const v2 = await C.replaceWrap(vault, 'admin', 'neupasswort', dekRaw);
  C.wipeBytes(dekRaw);
  assert.equal(await C.unlockVault(v2, 'altpasswort'), null);
  assert.equal((await C.unlockVault(v2, 'neupasswort')).role, 'admin');
  assert.equal((await C.unlockVault(v2, recoveryCode)).role, 'admin');
  assert.equal(v2.data, vault.data, 'Daten unverändert');
  const r = await C.decryptVaultWithSecret(v2, 'neupasswort');
  assert.equal(r.text, '{"x":42}');
  // Nur-Lesen entfernen
  const v3 = await C.replaceWrap(v2, 'viewer', null, null);
  assert.ok(!v3.wraps.some((w) => w.role === 'viewer'));
});

test('Großer Zustand: Hin und zurück, gzip spart Platz', async () => {
  const text = JSON.stringify(bigState());
  assert.ok(text.length > 1_000_000);
  const { vault, dekRaw } = await C.createVault(text, { adminPw: 'großer-test', iterations: IT });
  const dek = await C.importDek(dekRaw);
  assert.equal(vault.z, 'gzip');
  assert.ok(vault.data.length < text.length / 3, `komprimiert ${vault.data.length} < ${text.length}`);
  assert.equal(await C.openVault(vault, dek), text);
  const sealed = await C.sealVault(vault, dek, text + ' ');
  assert.notEqual(sealed.iv, vault.iv, 'neue IV bei jedem Speichern');
  assert.equal(await C.openVault(sealed, dek), text + ' ');
});

// ---------- Store-Ebene ----------
test('store.security: einschalten, sperren, entsperren, Nur-Lesen, Code, ausschalten', async () => {
  const store = await import('../js/core/store.js');
  const { demoState } = await import('../js/core/demo.js');
  const KEY_STATE = 'chefkalender_state_v1', KEY_VAULT = 'chefkalender_vault_v1', KEY_B = 'chefkalender_backups_v1';
  localStorage.clear();
  localStorage.setItem(KEY_STATE, JSON.stringify(demoState(2028)));
  await store.load();
  assert.ok(!store.isEmpty());
  store.update((s) => { s.dayNotes['2028-03-03'] = 'Geheime Tagesinfo'; }, 'Test');
  assert.ok(localStorage.getItem(KEY_B).includes('Geheime Tagesinfo'));

  await assert.rejects(() => store.security.enable('kurz'), /mindestens/);
  const { recoveryCode } = await store.security.enable('chef-geheim', { viewerPw: 'nur-ansehen', iterations: IT });
  assert.ok(C.looksLikeRecoveryCode(recoveryCode));
  assert.equal(localStorage.getItem(KEY_STATE), null, 'Klartext gelöscht');
  for (const k of localStorage.keys()) assert.ok(!localStorage.getItem(k).includes('Geheime Tagesinfo'), 'Klartext in ' + k);
  assert.ok(JSON.parse(localStorage.getItem(KEY_B)).every((b) => b.enc === 1), 'Tagessicherungen verschlüsselt');
  assert.ok(store.security.isEnabled());
  assert.equal(store.security.role(), 'admin');

  // Änderung → verschlüsselt geschrieben
  store.update((s) => { s.dayNotes['2028-03-04'] = 'Zweite Info'; }, 'Test 2');
  assert.equal(localStorage.getItem(KEY_STATE), null);
  await store.flushPending();
  const enc = store.exportJSON();
  assert.ok(store.isEncryptedBackup(enc));
  assert.ok(!enc.includes('Zweite Info'));
  assert.ok(store.exportJSON({ encrypted: false }).includes('Zweite Info'));

  // sperren
  await store.security.lock();
  assert.equal(store.get(), null);
  assert.ok(store.needsUnlock());
  assert.ok(!store.isEmpty(), 'isEmpty darf bei Tresor nie true sein');
  assert.throws(() => store.update(() => {}), /gesperrt/);

  // neu laden wie nach Reload
  await store.load();
  assert.ok(store.needsUnlock());
  assert.equal(await store.security.unlock('falsch!'), null);
  assert.equal(await store.security.unlock('chef-geheim'), 'admin');
  assert.equal(store.get().dayNotes['2028-03-04'], 'Zweite Info', 'letzte Änderung wurde gespeichert');

  // Nur-Lesen
  await store.security.lock();
  assert.equal(await store.security.unlock('nur-ansehen'), 'viewer');
  assert.ok(store.security.isReadOnly());
  const metas = [];
  const off = store.subscribe((s, m) => metas.push(m));
  const before = store.get();
  store.update((s) => { s.dayNotes['2028-03-05'] = 'darf nicht'; }, 'verboten');
  store.undo(); store.replace({}, 'x');
  off();
  assert.equal(store.get(), before);
  assert.ok(metas.length === 3 && metas.every((m) => m.blocked), 'blockiert gemeldet');

  // Import verschlüsselter Sicherung
  assert.throws(() => store.parseImport(enc), (e) => e.code === 'ENCRYPTED');
  const imp = await store.parseImportAsync(enc, async (n) => (n === 1 ? 'falsch' : 'nur-ansehen'));
  assert.equal(imp.dayNotes['2028-03-04'], 'Zweite Info');
  await assert.rejects(() => store.parseImportAsync(enc, async () => null), (e) => e.name === 'AbortError');

  // Wiederherstellungscode → Passwort neu setzen
  await store.security.lock();
  assert.equal(await store.security.unlock(recoveryCode.toLowerCase()), 'admin');
  assert.equal(store.security.unlockedWith(), 'recovery');
  await assert.rejects(() => store.security.changePassword('chef-geheim-falsch', 'neues-passwort'));
  await store.security.changePassword(recoveryCode, 'neues-passwort');
  assert.equal(await store.security.verify('chef-geheim'), null);
  assert.equal(await store.security.verify('neues-passwort'), 'admin');
  assert.equal(await store.security.verify('nur-ansehen'), 'viewer');

  // Ansichts-Passwort entfernen, neuer Code
  await store.security.setViewerPassword('neues-passwort', null);
  assert.equal(await store.security.verify('nur-ansehen'), null);
  const code2 = await store.security.newRecoveryCode('neues-passwort');
  assert.equal(await store.security.verify(recoveryCode), null, 'alter Code ungültig');
  assert.equal(await store.security.verify(code2), 'admin');

  // ausschalten → Klartext zurück
  await assert.rejects(() => store.security.disable('falsch-falsch'));
  await store.security.disable('neues-passwort');
  assert.ok(!store.security.isEnabled());
  assert.equal(localStorage.getItem(KEY_VAULT), null);
  assert.equal(JSON.parse(localStorage.getItem(KEY_STATE)).dayNotes['2028-03-04'], 'Zweite Info');
  assert.ok(JSON.parse(localStorage.getItem(KEY_B)).every((b) => typeof b.json === 'string'), 'Sicherungen wieder lesbar');
  store.update((s) => { s.dayNotes['2028-03-06'] = 'wieder Klartext'; }, 'Test 3');
  assert.ok(localStorage.getItem(KEY_STATE).includes('wieder Klartext'));
});
