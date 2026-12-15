import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWeek, readSettings, mergeAuto, mondayOf, fmtTime, cleanTitle, dayMap, expandShared, normEvents, toMin, weekday, calendarWins } from '../rules.js';
import { dress, emojiFor } from '../look.js';
import { SETTINGS, EVENTS, SCHOOL } from './fixtures.mjs';

const settings = readSettings(SETTINGS);
const week = monday => buildWeek({ settings, events: EVENTS, schoolDates: SCHOOL, monday }).map(dress);
const W1 = week('2026-12-14'), W2 = week('2026-12-21');
const get = (rows, kid, date, kind) => rows.filter(r => r.kid === kid && r.date === date && r.kind === kind);
const one = (rows, kid, date, kind) => { const r = get(rows, kid, date, kind); assert.equal(r.length, 1, `${kid} ${date} ${kind}: ${r.length}`); return r[0]; };

test('helpers', () => {
  assert.equal(mondayOf('2026-12-20'), '2026-12-14');
  assert.equal(mondayOf('2026-12-14'), '2026-12-14');
  assert.equal(fmtTime('15:30'), '3:30 pm');
  assert.equal(fmtTime('07:00'), '7:00 am');
  assert.equal(fmtTime('12:00'), '12:00 pm');
  assert.equal(cleanTitle('Ada Ski School', settings.kids), 'Ski School');
  assert.equal(cleanTitle('B - Swim', settings.kids), 'Swim');
  assert.deepEqual(dayMap('Mon=ED; Fri=Carpool'), { Mon: 'ED', Fri: 'Carpool' });
});

test('pickup is the caretaker event start + 30, home + 30 more', () => {
  assert.equal(one(W1, 'ada', '2026-12-14', 'out').time, '15:00');
  assert.equal(one(W1, 'ada', '2026-12-14', 'pickup').time, '16:00');
  assert.equal(one(W1, 'ada', '2026-12-14', 'home').time, '16:30');
  assert.equal(one(W1, 'ada', '2026-12-14', 'after').title, 'ED');
});

test('Wednesday early dismissal and a sister\'s appointment push home later', () => {
  assert.equal(one(W1, 'ada', '2026-12-16', 'out').time, '14:00');
  assert.equal(one(W1, 'ada', '2026-12-16', 'pickup').time, '15:15');
  const home = one(W1, 'ada', '2026-12-16', 'home');
  assert.equal(home.time, '17:00');
  assert.equal(home.note, "Bo's swim");
});

test('a vision therapy appointment counts, home after it; an exam does not', () => {
  const vt = one(W1, 'ada', '2026-12-17', 'vt');
  assert.equal(vt.title, 'Vision therapy appointment');
  assert.equal(one(W1, 'ada', '2026-12-17', 'home').time, '18:15');
  assert.equal(get(W1, 'ada', '2026-12-15', 'vt').length, 0, 'exam day gets no appointment row');
  assert.equal(W1.filter(r => r.kid === 'ada' && r.kind === 'vt').length, 5);
});

test('vision therapy skips the 2 busiest days', () => {
  const vtDays = W1.filter(r => r.kid === 'ada' && r.kind === 'vt').map(r => r.date).sort();
  // Busiest by home time: Tue 5:00 and Wed 5:00 (Thu is the appointment).
  assert.deepEqual(vtDays, ['2026-12-14', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
});

test('writing: 2 × 10 min on the days she is home earliest', () => {
  const w = W1.filter(r => r.kid === 'ada' && r.kind === 'writing');
  assert.deepEqual(w.map(r => r.date).sort(), ['2026-12-14', '2026-12-18']);
  assert.ok(w.every(r => r.title === 'Writing · 10 min'));
  assert.equal(one(W1, 'ada', '2026-12-14', 'writing').time, '17:00', 'after 30 minutes of vision therapy');
  assert.equal(one(W1, 'ada', '2026-12-14', 'writing').end, '17:10');
});

test('early dismissal day uses the time from Settings and the form default', () => {
  assert.equal(one(W1, 'ada', '2026-12-18', 'out').time, '11:30');
  assert.equal(one(W1, 'ada', '2026-12-18', 'out').title, 'Out early');
  assert.equal(one(W1, 'ada', '2026-12-18', 'after').title, 'Carpool');
  assert.equal(one(W1, 'ada', '2026-12-18', 'pickup').time, '11:30');
  assert.equal(one(W1, 'bo', '2026-12-18', 'after').title, 'With Ada');
  assert.equal(one(W1, 'bo', '2026-12-18', 'pickup').time, '11:30');
});

test('younger sister: ED when picked up later than her own dismissal', () => {
  assert.equal(one(W1, 'bo', '2026-12-14', 'after').title, 'ED');
  assert.equal(one(W1, 'bo', '2026-12-16', 'home').note, 'Swim');
  assert.equal(one(W1, 'bo', '2026-12-14', 'home').note, 'School', 'no appointment: home after school');
  assert.equal(get(W1, 'bo', '2026-12-14', 'morning').length, 0, 'no routine set, none shown');
});

test('badges only on school days, routines every day', () => {
  assert.equal(one(W1, 'ada', '2026-12-14', 'badge').title, 'Share day');
  assert.equal(get(W1, 'ada', '2026-12-17', 'badge')[0].title, 'PE day');
  assert.equal(get(W2, 'ada', '2026-12-28', 'badge').length, 0);
  for (const d of ['2026-12-14', '2026-12-19', '2026-12-25']) {
    const rows = d < '2026-12-21' ? W1 : W2;
    assert.equal(one(rows, 'ada', d, 'morning').title, 'Clean ears');
    assert.equal(one(rows, 'ada', d, 'morning').time, '07:00', 'at wake-up');
    assert.equal(one(rows, 'ada', d, 'evening').title, 'Take medicine');
    assert.equal(one(rows, 'ada', d, 'evening').time, '19:30', 'at bedtime');
    assert.equal(get(rows, 'ada', d, 'wake').length + get(rows, 'ada', d, 'bed').length, 0, 'wake-up and bedtime are not items');
  }
});

test('break week: no school chip, events in their own time zone', () => {
  assert.equal(one(W2, 'ada', '2026-12-21', 'noschool').title, 'No school: Winter break');
  assert.equal(get(W2, 'ada', '2026-12-21', 'out').length, 0);
  const ski = one(W2, 'ada', '2026-12-22', 'appt');
  assert.equal(ski.title, 'Ski School');
  assert.equal(ski.time, '09:30', '8:30 Pacific shown as 9:30 Denver time');
  assert.equal(ski.emoji, '⛷️');
  assert.equal(W2.filter(r => r.kid === 'ada' && r.kind === 'vt').length, 5);
  assert.equal(W2.filter(r => r.kid === 'ada' && r.kind === 'writing').length, 2);
});

test('ids are stable between builds', () => {
  assert.deepEqual(week('2026-12-14').map(r => r.id), W1.map(r => r.id));
  assert.equal(new Set(W1.map(r => r.id)).size, W1.length, 'ids unique');
});

test('merge keeps edits, removals and custom rows, and carries ticks', () => {
  const pick = W1.find(r => r.kid === 'ada' && r.kind === 'writing');
  const wake = W1.find(r => r.kid === 'ada' && r.kind === 'morning');
  const bed = W1.find(r => r.kid === 'ada' && r.kind === 'evening');
  const saved = [
    { ...pick, time: '18:00', source: 'edited' },
    { ...wake, source: 'hidden' },
    { ...bed, done: '1' },
    { id: 'ada-2026-12-15-cxyz', kid: 'ada', date: '2026-12-15', title: 'Pack for trip', kind: 'custom', source: 'custom' },
  ];
  const out = mergeAuto(saved, W1);
  assert.ok(!out.some(r => r.id === pick.id), 'edited row not replaced');
  assert.ok(!out.some(r => r.id === wake.id), 'removed row stays removed');
  assert.equal(out.find(r => r.id === bed.id).done, '1');
});

test('fun emoji from words', () => {
  assert.equal(emojiFor({ title: 'Pack for trip', kind: 'custom' }), '🎒');
  assert.equal(emojiFor({ title: 'Grandma call', kind: 'custom' }), '👵');
  assert.equal(emojiFor({ title: 'Carpool', kind: 'after' }), '🚗');
  assert.ok(emojiFor({ title: 'zzqx', kind: 'custom' }).length > 0);
});

test("a parent's calendar: tagged events join that kid's week, no duplicates", () => {
  const p = (title, start, end, kids, uid = '') => ({ cal: 'parent', title, start, end, tz: 'America/Los_Angeles', allDay: false, kids, uid });
  const shared = [
    ...EVENTS.map(e => e.title === 'Flight SFO - DEN' ? { ...e, uid: 'flight-1' } : e),
    p('3rd grade ice skating', '2026-12-18T15:00:00-08:00', '2026-12-18T17:00:00-08:00', ['ada']),
    p('Lunch with Grandpa (Bo)', '2026-12-15T12:00:00-08:00', '2026-12-15T14:00:00-08:00', ['bo']),
    p('Flight SFO - DEN', '2026-12-20T10:50:00-08:00', '2026-12-20T13:37:00-08:00', ['ada', 'bo'], 'flight-1'),
    p('Girls haircut', '2026-12-19T10:00:00-08:00', '2026-12-19T11:00:00-08:00', ['ada', 'bo']),
  ];
  assert.deepEqual(expandShared(shared).filter(e => e.via).map(e => e.cal + ':' + e.title), [
    'ada:3rd grade ice skating', 'bo:Lunch with Grandpa (Bo)', 'bo:Flight SFO - DEN', 'ada:Girls haircut', 'bo:Girls haircut',
  ], "Ada's flight is already on her calendar; Bo's is not");
  const W = buildWeek({ settings, events: shared, schoolDates: SCHOOL, monday: '2026-12-14' }).map(dress);
  const skate = get(W, 'ada', '2026-12-18', 'appt').find(r => /skating/.test(r.title));
  assert.equal(skate.time, '15:00');
  assert.equal(skate.emoji, '⛸️');
  const home = one(W, 'ada', '2026-12-18', 'home');
  assert.equal(home.time, '17:30');
  assert.equal(home.note, '3rd grade ice skating');
  assert.equal(get(W, 'bo', '2026-12-15', 'appt').length, 1);
  assert.ok(!get(W, 'ada', '2026-12-15', 'appt').some(r => /Lunch/.test(r.title)), 'only on the kid it names');
  assert.equal(get(W, 'ada', '2026-12-20', 'appt').length, 1, 'one flight, not two');
  assert.equal(get(W, 'bo', '2026-12-20', 'appt').length, 1);
  assert.equal(get(W, 'ada', '2026-12-19', 'appt').length, 1);
  assert.equal(get(W, 'bo', '2026-12-19', 'appt').length, 1);
});

test('a flight shows departure and arrival each in its own local time', () => {
  const [f] = normEvents([{ cal: 'ada', title: 'Flight DEN - SFO', start: '2026-12-26T12:25:00-08:00', end: '2026-12-26T15:19:00-08:00', tz: 'America/Denver', endTz: 'America/Los_Angeles', allDay: false }], 'America/Los_Angeles');
  assert.equal(f.time, '13:25');
  assert.equal(f.end, '15:19');
});

test('a removed appointment is left out: no item, no later home time, no vision-therapy day', () => {
  const swim = 'bo-2026-12-16-appt-b-swim', eye = 'ada-2026-12-17-vtappt-ada-eye';
  const W = buildWeek({ settings, events: EVENTS, schoolDates: SCHOOL, monday: '2026-12-14', hidden: [swim, eye] }).map(dress);
  assert.ok(W1.some(r => r.id === swim) && W1.some(r => r.id === eye), 'ids match what the week builds');
  assert.ok(!W.some(r => r.id === swim || r.id === eye));
  const home = one(W, 'ada', '2026-12-16', 'home');
  assert.equal(home.time, '15:45', "home 30 min after pickup, not after Bo's swim");
  assert.equal(home.note, 'School');
  assert.equal(one(W, 'ada', '2026-12-17', 'home').time, '17:00');
  assert.equal(W.filter(r => r.kid === 'ada' && r.kind === 'vt').length, 5, 'still five vision-therapy days, one filled in instead');
});

test('a day can have two special days (PE and Library)', () => {
  const two = readSettings([...SETTINGS, { kid: 'bo', key: 'badges', value: 'Mon=PE day; Tue=Dance day; Thu=PE day; Thu=Library day' }]);
  const W = buildWeek({ settings: two, events: EVENTS, schoolDates: SCHOOL, monday: '2026-12-14' }).map(dress);
  assert.deepEqual(get(W, 'bo', '2026-12-17', 'badge').map(r => r.title + ' ' + r.emoji), ['PE day ⚽', 'Library day 📚']);
  assert.deepEqual(get(W, 'bo', '2026-12-15', 'badge').map(r => r.title + ' ' + r.emoji), ['Dance day 💃']);
  assert.equal(get(W, 'bo', '2026-12-14', 'badge').length, 1);
});

test('vision therapy without an appointment lasts 30 minutes (vt_minutes changes it)', () => {
  const vt = W1.filter(r => r.kid === 'ada' && r.kind === 'vt' && !r.id.includes('vtappt'));
  assert.ok(vt.length && vt.every(r => toMin(r.end) - toMin(r.time) === 30), vt.map(r => r.time + '-' + r.end).join(' '));
  const s20 = readSettings([...SETTINGS, { kid: 'ada', key: 'vt_minutes', value: '20' }]);
  const W = buildWeek({ settings: s20, events: EVENTS, schoolDates: SCHOOL, monday: '2026-12-14' });
  assert.equal(one(W, 'ada', '2026-12-14', 'vt').end, '16:50');
});

test('a weekly goal from Settings: 2 × 10 min on the weekend, every week', () => {
  const sg = readSettings([...SETTINGS, { kid: 'ada', key: 'goal:Practice Soccer', value: '2 x 10 min; Sat, Sun' }]);
  for (const monday of ['2026-12-14', '2026-12-21']) {
    const W = buildWeek({ settings: sg, events: EVENTS, schoolDates: SCHOOL, monday }).map(dress);
    const def = W.filter(r => r.kid === 'ada' && r.kind === 'goaldef');
    assert.equal(def.length, 1);
    assert.equal(def[0].id, `ada-${monday}-goal-practice-soccer`);
    assert.equal(def[0].note, '2 × 10 min');
    assert.equal(def[0].emoji, '⚽');
    const times = W.filter(r => r.kid === 'ada' && r.kind === 'goal');
    assert.deepEqual(times.map(r => weekday(r.date)), ['Sat', 'Sun']);
    assert.deepEqual(times.map(r => r.id), [def[0].id + '-1', def[0].id + '-2']);
    for (const r of times) {
      assert.equal(toMin(r.end) - toMin(r.time), 10);
      const clash = W.filter(x => x.kid === 'ada' && x.date === r.date && x.id !== r.id && x.time && x.end && toMin(x.time) < toMin(r.end) && toMin(x.end) > toMin(r.time));
      assert.deepEqual(clash.map(x => x.title), [], `nothing else at ${r.date} ${r.time}`);
    }
  }
  const sat = buildWeek({ settings: sg, events: EVENTS, schoolDates: SCHOOL, monday: '2026-12-14' }).find(r => r.kind === 'goal' && r.date === '2026-12-19');
  assert.equal(sat.time, '09:30', 'after the 9:00 vision therapy');
});

test('Google Calendar wins over a changed appointment, and a log keeps what was lost', () => {
  const withUid = evs => evs.map(e => ({ ...e, uid: 'uid-' + e.title.replace(/ /g, '') }));
  const build = evs => buildWeek({ settings, events: withUid(evs), schoolDates: SCHOOL, monday: '2026-12-14' }).map(dress);
  const A = build(EVENTS);
  const swim = A.find(r => r.kid === 'bo' && r.kind === 'appt' && r.title === 'Swim');
  assert.match(swim.cal, /^uid-B-Swim\|2026-12-16\|16:00\|16:30\|B - Swim$/);
  const mine = { ...swim, time: '16:15', title: 'Swim lesson', source: 'edited' };

  // 1. The calendar did not change: the page's change stands.
  let cw = calendarWins([mine], build(EVENTS));
  assert.deepEqual([cw.replace.length, cw.remove.length, cw.logs.length], [0, 0, 0]);

  // 2. The calendar moved swim to 4:30: the calendar's version comes back, with a log.
  const moved = EVENTS.map(e => e.title === 'B - Swim' ? { ...e, start: '2026-12-16T16:30:00-08:00', end: '2026-12-16T17:15:00-08:00' } : e);
  cw = calendarWins([{ ...mine, done: '1' }], build(moved), { stamp: '2026-12-15T10:00:00Z' });
  assert.equal(cw.replace.length, 1);
  assert.equal(cw.replace[0].time, '16:30');
  assert.equal(cw.replace[0].title, 'Swim');
  assert.equal(cw.replace[0].done, '1', 'the tick stays');
  assert.equal(cw.logs.length, 1);
  assert.match(cw.logs[0].id, new RegExp('^' + swim.id + '~log~'));
  assert.match(cw.logs[0].note, /Overwritten by Google Calendar\. You had 4:15 pm–4:30 pm, "Swim lesson"; the calendar now says 4:30 pm–5:15 pm, "Swim"/);

  // 3. The calendar renamed it: a new item, the old changed one goes, the log sits on the new one.
  const renamed = EVENTS.map(e => e.title === 'B - Swim' ? { ...e, title: 'B - Swim team' } : e);
  const R = build(renamed).map(r => r.cal.startsWith('uid-B-Swimteam') ? { ...r, cal: r.cal.replace('uid-B-Swimteam', 'uid-B-Swim') } : r);
  cw = calendarWins([mine], R);
  assert.deepEqual(cw.remove, [swim.id]);
  assert.match(cw.logs[0].id, /swim-team~log~/);

  // 4. Gone from the calendar: the changed row goes, the log stays on that day.
  cw = calendarWins([mine], build(EVENTS.filter(e => e.title !== 'B - Swim')));
  assert.deepEqual(cw.remove, [swim.id]);
  assert.equal(cw.logs[0].date, '2026-12-16');
  assert.match(cw.logs[0].note, /no longer has this event/);

  // 5. A calendar could not be read: nothing changes.
  cw = calendarWins([mine], build(EVENTS.filter(e => e.title !== 'B - Swim')), { complete: false });
  assert.deepEqual([cw.replace.length, cw.remove.length, cw.logs.length], [0, 0, 0]);

  // 6. Removed on the page, then changed in the calendar: it comes back.
  cw = calendarWins([{ ...swim, source: 'hidden' }], build(moved));
  assert.equal(cw.replace.length, 1);
  assert.match(cw.logs[0].note, /You had removed this/);

  // 7. Rows from before snapshots existed are left alone.
  cw = calendarWins([{ ...mine, cal: '' }], build(moved));
  assert.deepEqual([cw.replace.length, cw.remove.length, cw.logs.length], [0, 0, 0]);
});
