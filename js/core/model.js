// Datenmodell: Standardwerte, Kürzel (Codes), Rollen, leerer Zustand, Migrationen.
// Der komplette Zustand ist ein einfaches JSON-Objekt (siehe docs/ARCHITEKTUR.md).

export const SCHEMA_VERSION = 1;

export const uid = (p = 'id') => `${p}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;

/**
 * Kürzel für Kalendereinträge – entsprechen der Legende der Excel (K10:O22).
 * work:     welcher Teil des Tages gearbeitet wird ('vm' | 'nm' | 'full' | null)
 * absent:   welcher Teil fehlt ('vm' | 'nm' | 'full' | null) – bei Teil-Abwesenheit bleibt der Rest der Planschicht bestehen
 * vacation: zählt als Urlaubstag (1 / 0,5 / 0)
 * sick:     zählt als Krankheitstag (1 / 0,5 / 0)
 * request:  Urlaubsanfrage (noch nicht genehmigt)
 */
export const DEFAULT_CODES = [
  { id: 't', label: 'Ganzer Tag', group: 'Schicht', work: 'full', color: '#dbeafe', text: '#1e3a8a', system: true },
  { id: 'v', label: 'Vormittag', group: 'Schicht', work: 'vm', color: '#e0f2fe', text: '#075985', system: true },
  { id: 'n', label: 'Nachmittag', group: 'Schicht', work: 'nm', color: '#ede9fe', text: '#5b21b6', system: true },
  { id: 'u', label: 'Urlaub', group: 'Urlaub', absent: 'full', vacation: 1, color: '#92d050', text: '#14320a', system: true },
  { id: 'uv', label: 'Urlaub Vormittag', group: 'Urlaub', absent: 'vm', vacation: 0.5, color: '#b7e38a', text: '#14320a', system: true },
  { id: 'un', label: 'Urlaub Nachmittag', group: 'Urlaub', absent: 'nm', vacation: 0.5, color: '#b7e38a', text: '#14320a', system: true },
  { id: 'ul', label: 'Urlaub ohne Berechnung', group: 'Urlaub', absent: 'full', vacation: 0, color: '#d9f2c4', text: '#14320a', system: true },
  { id: '?', label: 'Urlaubsanfrage', group: 'Urlaub', absent: 'full', vacation: 1, request: true, color: '#ffccff', text: '#701a75', system: true },
  { id: 'k', label: 'Krank', group: 'Krank', absent: 'full', sick: 1, color: '#ff0000', text: '#ffffff', system: true },
  { id: 'kv', label: 'Krank Vormittag', group: 'Krank', absent: 'vm', sick: 0.5, color: '#ff6b6b', text: '#ffffff', system: true },
  { id: 'kn', label: 'Krank Nachmittag', group: 'Krank', absent: 'nm', sick: 0.5, color: '#ff6b6b', text: '#ffffff', system: true },
  { id: 'kh', label: 'Krank halber Tag', group: 'Krank', absent: 'full', sick: 0.5, color: '#ff9b9b', text: '#7f1d1d', system: true },
  { id: 'f', label: 'Frei / Überstundenabbau', group: 'Sonstiges', absent: 'full', color: '#e5e7eb', text: '#374151', system: false },
  { id: 's', label: 'Schule / Fortbildung', group: 'Sonstiges', absent: 'full', color: '#fde68a', text: '#78350f', system: false },
  { id: '-', label: 'Nicht da (ohne Grund)', group: 'Sonstiges', absent: 'full', color: '#f3f4f6', text: '#6b7280', system: true },
];

/** Rollen/Berufsgruppen. staffing: zu welcher Besetzungsgruppe die Rolle zählt. inTotal: zählt zur Gesamtbesetzung. */
export const DEFAULT_ROLES = [
  { id: 'apo', name: 'Apotheker/in', short: 'Apo', staffing: 'apo', inTotal: true, color: '#1d4ed8' },
  { id: 'pta', name: 'PTA', short: 'PTA', staffing: 'pta', inTotal: true, color: '#0f766e' },
  { id: 'pka', name: 'PKA', short: 'PKA', staffing: 'pta', inTotal: true, color: '#7c3aed' },
  { id: 'azubi', name: 'Auszubildende/r', short: 'Azubi', staffing: null, inTotal: false, color: '#ca8a04' },
  { id: 'fahrer', name: 'Fahrer/Bote', short: 'Fahrer', staffing: null, inTotal: false, color: '#9a3412' },
  { id: 'reinigung', name: 'Reinigung', short: 'Rein.', staffing: null, inTotal: false, color: '#64748b' },
];

/** Besetzungs-Kennzahlen (Zeilen der Soll-Besetzung in der Excel B20:B25) */
export const METRICS = [
  { id: 'vm', label: 'Vormittag gesamt', short: 'VM', half: 'vm', group: 'total' },
  { id: 'nm', label: 'Nachmittag gesamt', short: 'NM', half: 'nm', group: 'total' },
  { id: 'vPta', label: 'Vormittag PTA/PKA', short: 'V-PTA', half: 'vm', group: 'pta' },
  { id: 'nPta', label: 'Nachmittag PTA/PKA', short: 'N-PTA', half: 'nm', group: 'pta' },
  { id: 'vApo', label: 'Vormittag Apotheker', short: 'V-Apo', half: 'vm', group: 'apo' },
  { id: 'nApo', label: 'Nachmittag Apotheker', short: 'N-Apo', half: 'nm', group: 'apo' },
];

/** Soll-Besetzung aus der Excel (B18:I25). null = kein Bedarf (in der Excel -1). Index 0 = Montag. */
export const DEFAULT_TARGETS = {
  vm: [5, 5, 5, 5, 5, 3, null],
  nm: [4, 4, null, 4, 3, null, null],
  vPta: [3, 3, 3, 3, 3, 2, null],
  nPta: [2, 3, null, 2, 2, null, null],
  vApo: [1, 1, 1, 1, 1, 1, null],
  nApo: [1, 1, null, 1, 1, null, null],
};

/** Notdienst-Zeitfenster/Stunden (Excel J46:L55) */
export const DEFAULT_DUTY_TYPES = [
  { id: 'wt_abend', label: 'Mo–Fr 18:30–22:00', days: [0, 1, 2, 3, 4], hours: 3.5 },
  { id: 'wt_nacht', label: 'Mo–Fr 22:00–8:30', days: [0, 1, 2, 3, 4], hours: 6 },
  { id: 'wt_ab1830', label: 'Mo–Fr ab 18:30 (komplett)', days: [0, 1, 2, 3, 4], hours: 9.5 },
  { id: 'mi_ab13', label: 'Mi/Sa ab 13:00', days: [2, 5], hours: 15 },
  { id: 'mi_13_22', label: 'Mi 13:00–22:00', days: [2], hours: 9 },
  { id: 'so_tag', label: 'So 9:00–18:30', days: [6], hours: 9.5 },
  { id: 'so_nacht', label: 'So 18:30–8:30', days: [6], hours: 9.5 },
  { id: 'so_komplett', label: 'So komplett', days: [6], hours: 19 },
];

/**
 * Notdienst-Vergütung (Werkzeuge → Notdienst-Rechner): Regeln, wie viele Stunden ein Notdienst gutgeschrieben bekommt.
 * BEISPIELWERTE – keine Tarif- oder Rechtsauskunft. Bitte an Tarif/Arbeitsvertrag anpassen (alles in der App änderbar).
 * days[0..6] = Notdienst BEGINNT an Mo..So; open* = Öffnungszeit dieses Wochentags (zählt nicht, '' = geschlossen);
 * standby* = Zeitfenster, in dem nur Bereitschaft ist (über Mitternacht möglich); flat = Pauschale in Stunden statt Berechnung (null = rechnen).
 * holiday = Notdienst beginnt an einem Feiertag (Öffnungszeit entfällt). Liegt der Folgetag auf einem Feiertag, entfällt dessen Öffnungszeit.
 * rounding: none | n15 | u15 | d15 | n30 | u30 | d30 (n = kaufmännisch, u = auf, d = ab). stack: max (nur höchster Zuschlag) | sum (addieren).
 */
const dutyDay = (openFrom, openTo) => ({ start: '09:00', end: '09:00', openFrom, openTo, standbyFrom: '22:00', standbyTo: '09:00', flat: null });
export const DEFAULT_DUTY_COMP = {
  standbyPct: 50, // Bereitschaft zählt zu …%
  night: { from: '20:00', to: '06:00', pct: 25 },
  satPct: 0, sunPct: 25, holPct: 50,
  stack: 'max',
  surchargeStandby: false, // Zuschläge auch auf Bereitschaftszeit?
  rounding: 'n15',
  days: [dutyDay('08:30', '18:30'), dutyDay('08:30', '18:30'), dutyDay('08:30', '13:00'), dutyDay('08:30', '18:30'), dutyDay('08:30', '18:30'), dutyDay('08:30', '13:00'), dutyDay('', '')],
  holiday: { start: '09:00', end: '09:00', standbyFrom: '22:00', standbyTo: '09:00', flat: null },
};

/** Einstellungen der Werkzeug-Rechner (Kasse-Waage-Gewichte liegen weiter in settings.cashScale/coinScale, Urlaubs-Rundung in settings.vacationRounding) */
export const DEFAULT_TOOL_SETTINGS = {
  cash: { tolerance: 0.25, countMode: 'round' }, // Warnung ab ±Stück; round | floor
  vacation: { base: 34, basisDays: 6, dpw: 5, prorate: true }, // Grundanspruch bei basisDays-Tage-Woche; anteilig 1/12 je vollem Monat
  date: { saturday: true, holidays: 'closed', inclusive: false }, // holidays: closed (geschlossene Feiertage abziehen) | legal (nur gesetzliche) | none
};

/** Notdienst-Regeln mit Standardwerten auffüllen (für migrate und den Rechner) */
export function normalizeDutyComp(x) {
  const d = structuredClone(DEFAULT_DUTY_COMP);
  if (!x || typeof x !== 'object') return d;
  const out = { ...d, ...x, night: { ...d.night, ...(x.night || {}) }, holiday: { ...d.holiday, ...(x.holiday || {}) } };
  out.days = d.days.map((def, i) => ({ ...def, ...((Array.isArray(x.days) && x.days[i]) || {}) }));
  return out;
}

/** Werkzeug-Einstellungen mit Standardwerten auffüllen */
export function normalizeToolSettings(x) {
  const d = structuredClone(DEFAULT_TOOL_SETTINGS);
  const o = x && typeof x === 'object' ? x : {};
  return { ...o, cash: { ...d.cash, ...(o.cash || {}) }, vacation: { ...d.vacation, ...(o.vacation || {}) }, date: { ...d.date, ...(o.date || {}) } };
}

/** 6 Markierungsfarben (Person + Tag). id bleibt fest, Farbe/Bezeichnung änderbar. */
export const DEFAULT_MARK_COLORS = [
  { id: 'm1', color: '#ef4444', label: 'Wichtig' },
  { id: 'm2', color: '#f59e0b', label: 'Achtung' },
  { id: 'm3', color: '#eab308', label: 'Hinweis' },
  { id: 'm4', color: '#22c55e', label: 'Erledigt' },
  { id: 'm5', color: '#3b82f6', label: 'Info' },
  { id: 'm6', color: '#a855f7', label: 'Sonstiges' },
];

/** Farbvorlagen für das Programm */
export const THEME_PRESETS = {
  navy: { label: 'Navy & Gold (Luisen-Apotheke)', primary: '#1b2a4a', accent: '#c9a227' },
  gruen: { label: 'Apothekengrün', primary: '#14532d', accent: '#e11d48' },
  petrol: { label: 'Petrol', primary: '#0f4c5c', accent: '#f4a259' },
  bordeaux: { label: 'Bordeaux', primary: '#5b1a2e', accent: '#d4a373' },
  grau: { label: 'Schiefergrau', primary: '#334155', accent: '#0ea5e9' },
  violett: { label: 'Violett', primary: '#3b1f6b', accent: '#f472b6' },
};

/** Kalenderfarben, die in den Einstellungen änderbar sind (CSS-Variable → Bezeichnung) */
export const CALENDAR_COLOR_VARS = [
  ['--c-holiday', 'Feiertag'], ['--c-custom', 'Brauchtumstag'], ['--c-event', 'Termin'], ['--c-birthday', 'Geburtstag'],
  ['--c-school', 'Schulferien'], ['--c-duty', 'Notdienst'], ['--c-sunday', 'Sonntag'], ['--c-today', 'Heute'], ['--c-week', 'Aktuelle Woche'],
  ['--c-over-hours', 'Überstunden'], ['--c-minus-hours', 'Minusstunden'], ['--c-daynote', 'Tagesinfo'],
];
export const STATUS_COLOR_VARS = [
  ['--st-under', 'Unterbesetzt (rot)'], ['--st-relaxed', 'Ferien erlaubt (orange)'], ['--st-ok', 'Genau besetzt (gelb)'], ['--st-over', 'Puffer (grün)'],
];

export const DEFAULT_PHARMACY = { id: 'ph_main', name: 'Luisen-Apotheke', short: 'LA', color: '#1b2a4a', active: true };

/** Leerer Wochenplan: pro Wochentag eine Regel {code, every, anchor} */
export function emptyWeek() {
  return Array.from({ length: 7 }, () => ({ code: '', every: 1, anchor: null }));
}

export function newStaff(partial = {}) {
  return {
    id: uid('st'),
    name: '',
    short: '',
    roleId: 'pta',
    pharmacyIds: [DEFAULT_PHARMACY.id],
    homePharmacyId: DEFAULT_PHARMACY.id,
    active: true,
    startDate: '',
    endDate: '',
    birthday: '', // YYYY-MM-DD oder --MM-DD
    weeklyHours: null,
    color: '',
    notes: '',
    wishes: '', // z.B. Blumenwünsche
    isOwner: false, // "Chef"/"Ich"
    canDoDuty: false, // Notdienstfähig
    vacation: {
      base: 34, // Basistage bei 6-Tage-Woche (Excel: 34 bzw. 33)
      daysPerWeek: null, // Arbeitstage pro Woche; null = automatisch aus dem Wochenplan (jede n-te Woche zählt 1/n)
      override: {}, // {jahr: tage} manuell festgelegter Anspruch
      carryOver: {}, // {jahr: resturlaub aus vorjahr}
      selfDeclared: {}, // {jahr: "Urlaub selbsternannt"}
    },
    // Wochenpläne mit Gültigkeit – erlaubt Änderungen wie "ab Mai freitags erst ab 13:30"
    schedules: [{ id: uid('sc'), validFrom: '', week: emptyWeek(), note: '' }],
    sortOrder: 0,
    ...partial,
  };
}

export function emptyState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    settings: {
      year: new Date().getFullYear(),
      state: 'NW',
      ownerName: 'Chef',
      holidaysClosed: true, // an gesetzlichen Feiertagen keine Soll-Besetzung
      schoolHolidayRelaxVm: true, // Excel F18: "in Ferienzeiten Unterschreitung vormittags ok"
      partialAbsenceKeepsRest: true, // "uv" an einem "t"-Tag: nachmittags trotzdem da
      requestCountsAsAbsent: false, // Urlaubsanfrage zählt in der Besetzung schon als abwesend?
      customDays: null, // null = Standard-Brauchtumstage
      disabledHolidays: [],
      dutyTypes: DEFAULT_DUTY_TYPES,
      dutyCreditsOvertime: false,
      vacationRounding: 'floor05', // floor05 | nearest05 | up1 | law | none
      theme: 'auto',
      density: 'normal',
      weekStartsMonday: true,
      cashScale: { 200: 1.1, 100: 1.0, 50: 0.941, 20: 0.864, 10: 0.76, 5: 0.717 }, // Gramm je Schein (Excel H113:H117, neue Serie)
      coinScale: { 200: 8.5, 100: 7.5, 50: 7.8, 20: 5.74, 10: 4.1, 5: 3.92, 2: 3.06, 1: 2.3 }, // Gramm je Münze in Cent (2 €, 1 €, 50 ct …)
      lastBackupAt: null,
      // 6 Markierungsfarben für Person+Tag (entries[..].mark = id). Bezeichnungen frei wählbar.
      markColors: DEFAULT_MARK_COLORS.map((m) => ({ ...m })),
      // Darstellung: Programmfarben und Kalenderfarben (leer = Standard aus css/app.css)
      appearance: { preset: 'navy', primary: '', accent: '', fontScale: 1, density: 'normal', calendarColors: {}, statusColors: {} },
      // Sicherheit (nur Einstellungen, niemals Passwörter!)
      security: { autoLockMinutes: 15, lockOnStart: true },
      // Notdienst-Vergütung (Beispielwerte, siehe DEFAULT_DUTY_COMP) und Einstellungen der Werkzeug-Rechner
      dutyComp: structuredClone(DEFAULT_DUTY_COMP),
      tools: structuredClone(DEFAULT_TOOL_SETTINGS),
    },
    pharmacies: [{ ...DEFAULT_PHARMACY }],
    roles: DEFAULT_ROLES.map((r) => ({ ...r })),
    codes: DEFAULT_CODES.map((c) => ({ ...c })),
    // Soll-Besetzung je Apotheke
    targets: { [DEFAULT_PHARMACY.id]: structuredClone(DEFAULT_TARGETS) },
    // Ausnahmen der Soll-Besetzung für einzelne Tage: {iso: {pharmacyId: {metric: wert|null}}}
    targetOverrides: {},
    staff: [],
    // Kalendereinträge: entries[staffId][iso] = {code?, hours?, note?, pharmacyId?, mark?}  (mark = id aus settings.markColors)
    entries: {},
    // Tagesinfo (kurze Notiz zu einem Tag, für alle sichtbar): dayNotes[iso] = 'Text'
    dayNotes: {},
    // Überstunden-Sondereintragungen: [{id, staffId, date, hours, note}]
    overtimeExtra: [],
    // Notdienste: [{id, date, pharmacyId, typeId, apoId, ptaId, driverId, note}]
    duties: [],
    // Termine: [{id, date, endDate, time, endTime, title, category, staffId, pharmacyId, note, repeat:'none'|'daily'|'weekly'|'monthly'|'yearly', repeatUntil, exDates, private}]
    events: [],
    // Geburtstage/Jahrestage außerhalb des Personals: [{id, name, date:'YYYY-MM-DD' oder '--MM-DD', kind:'privat'|'jubilaeum'|'kunde', note}]
    birthdays: [],
    // Schulferien: [{id, name, start, end}]
    schoolHolidays: [],
    // Notizen/Infos: [{id, text, from, to, pinned, staffId}]
    infos: [],
    // Monatsnotizen: {'2028-05': 'Text'}
    monthNotes: {},
  };
}

/** Bringt einen geladenen Zustand auf den aktuellen Stand (fehlende Felder ergänzen). */
export function migrate(s) {
  const base = emptyState();
  if (!s || typeof s !== 'object') return base;
  const out = { ...base, ...s };
  out.settings = { ...base.settings, ...(s.settings || {}) };
  for (const k of ['pharmacies', 'roles', 'codes', 'staff', 'overtimeExtra', 'duties', 'events', 'birthdays', 'schoolHolidays', 'infos']) {
    if (!Array.isArray(out[k])) out[k] = base[k];
  }
  // neue Standard-Codes/Rollen ergänzen, ohne Nutzeränderungen zu überschreiben
  for (const c of DEFAULT_CODES) if (!out.codes.some((x) => x.id === c.id)) out.codes.push({ ...c });
  for (const r of DEFAULT_ROLES) if (!out.roles.some((x) => x.id === r.id)) out.roles.push({ ...r });
  if (!out.pharmacies.length) out.pharmacies = [{ ...DEFAULT_PHARMACY }];
  out.targets = out.targets || {};
  for (const p of out.pharmacies) if (!out.targets[p.id]) out.targets[p.id] = structuredClone(DEFAULT_TARGETS);
  out.entries = out.entries || {};
  out.targetOverrides = out.targetOverrides || {};
  out.monthNotes = out.monthNotes || {};
  out.dayNotes = out.dayNotes || {};
  out.settings.appearance = { ...base.settings.appearance, ...(out.settings.appearance || {}) };
  out.settings.security = { ...base.settings.security, ...(out.settings.security || {}) };
  out.settings.dutyComp = normalizeDutyComp(out.settings.dutyComp);
  out.settings.tools = normalizeToolSettings(out.settings.tools);
  if (!Array.isArray(out.settings.markColors) || out.settings.markColors.length !== 6) out.settings.markColors = base.settings.markColors;
  out.staff = out.staff.map((st) => {
    const d = newStaff();
    return { ...d, ...st, vacation: { ...d.vacation, ...(st.vacation || {}) }, schedules: st.schedules?.length ? st.schedules : d.schedules };
  });
  out.schemaVersion = SCHEMA_VERSION;
  return out;
}
