// Demo-Daten mit ERFUNDENEN Namen – Aufbau wie die Excel-Vorlage (Wochenplan B4:J16, Soll-Besetzung B20:I25).
// Dient zum Ausprobieren und für Tests. Echte Daten kommen über den Excel-Import oder die Eingabe.
import { emptyState, newStaff, emptyWeek, uid } from './model.js';
import * as D from './dates.js';

function week(codes, year) {
  // codes: 7 Einträge wie in der Excel, z.B. 't', 'v', 'v/2/1'
  const w = emptyWeek();
  codes.forEach((c, i) => {
    if (!c) return;
    const m = String(c).match(/^([tvn])\s*(?:\/(\d+)\/(\d+))?$/i);
    if (!m) return;
    const every = m[2] ? Number(m[2]) : 1;
    let anchor = null;
    if (every > 1) {
      const start = Number(m[3]) || 0; // Excel: Startwoche nach WEEKNUM(…;2)
      anchor = D.addDays(D.mondayOf(`${year}-01-01`), 7 * (start - 1));
    }
    w[i] = { code: m[1].toLowerCase(), every, anchor };
  });
  return w;
}

export function demoState(year = new Date().getFullYear()) {
  const s = emptyState();
  s.settings.year = year;
  const ph = s.pharmacies[0].id;
  const people = [
    ['Chef (Ich)', 'Ich', 'apo', ['t', 't', 'v', 't', 'v', '', ''], 34, true],
    ['Anna Beispiel', 'AB', 'apo', ['t', 't', 'v', 't', 't', 'v/2/1', ''], 33],
    ['Petra Muster', 'PM', 'apo', ['n', '', 'v', 'n', '', 'v/2/0', ''], 34],
    ['Clara Quelle', 'CQ', 'pta', ['t', 't', 'v', 't', 't', 'v/4/1', ''], 34],
    ['Hanna Hügel', 'HH', 'pta', ['v', 't', 'v', 'v', 'v', 'v/2/0', ''], 34],
    ['Paula Pfad', 'PP', 'pta', ['t', 't', '', 't', '', 'v/4/3', ''], 33],
    ['Maria Mond', 'MM', 'pta', ['', 'v', 'v', 'v', 'n', 'v', ''], 33],
    ['Sofia Sonne', 'SS', 'pta', ['n', '', '', '', 'v', '', ''], 33],
    ['Ida Insel', 'II', 'pta', ['', '', '', '', 'v', '', ''], 33],
    ['Mia Kasten', 'MK', 'pka', ['t', 't', 'v', 't', 't', '', ''], 33],
    ['Sabine Wisch', 'SW', 'reinigung', ['v', '', 'v', '', 'v', '', ''], 24],
  ];
  people.forEach(([name, short, roleId, codes, base, isOwner], i) => {
    s.staff.push(newStaff({
      name, short, roleId, isOwner: !!isOwner, sortOrder: i,
      pharmacyIds: [ph], homePharmacyId: ph,
      canDoDuty: roleId === 'apo',
      birthday: D.makeISO(1970 + i * 2, ((i * 5) % 12) + 1, ((i * 7) % 27) + 1),
      vacation: { base, daysPerWeek: null, override: {}, carryOver: {}, selfDeclared: {} },
      schedules: [{ id: uid('sc'), validFrom: '', week: week(codes, year), note: '' }],
    }));
  });
  // ein paar Einträge
  const [chef, , pm, cq, hh, pp] = s.staff;
  const put = (st, iso, e) => { (s.entries[st.id] ||= {})[iso] = e; };
  for (const iso of D.range(`${year}-07-13`, `${year}-07-24`)) if (D.weekday(iso) < 6) put(cq, iso, { code: 'u' });
  for (const iso of D.range(`${year}-07-20`, `${year}-07-31`)) if (D.weekday(iso) < 6) put(hh, iso, { code: 'u' });
  put(pp, `${year}-03-10`, { code: 'k' });
  put(pp, `${year}-03-11`, { code: 'k' });
  put(pm, `${year}-05-15`, { code: '?' });
  put(chef, `${year}-02-02`, { hours: 1.5, note: 'Inventur' });
  put(cq, `${year}-02-03`, { hours: -2 });
  s.duties.push({ id: uid('nd'), date: `${year}-02-11`, pharmacyId: ph, typeId: 'wt_ab1830', apoId: chef.id, ptaId: cq.id, driverId: '', note: '' });
  s.events.push({ id: uid('ev'), date: `${year}-03-04`, time: '14:00', title: 'Steuerberater', category: 'apotheke', repeat: 'none' });
  s.birthdays.push({ id: uid('bd'), name: 'Apotheken-Jubiläum (1962)', date: '1962-06-22', kind: 'jubilaeum' });
  s.schoolHolidays.push({ id: uid('sf'), name: 'Sommerferien', start: `${year}-07-13`, end: `${year}-08-25` });
  s.infos.push({ id: uid('in'), text: 'Beispiel: Freitags erst ab 13:30', from: `${year}-05-01`, to: '', pinned: true });
  return s;
}
