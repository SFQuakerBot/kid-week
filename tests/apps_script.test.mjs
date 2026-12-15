// Runs apps-script/Code.gs in Node against fake Google services, so the
// backend's contract is checked without deploying it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function fakeGoogle({ settings, calendars }) {
  const tabs = {};
  const mkSheet = (name, values) => {
    const sh = {
      name, values,
      getDataRange: () => ({ getDisplayValues: () => sh.values.map(r => r.map(v => v == null ? '' : String(v))) }),
      getLastRow: () => sh.values.length,
      getRange: (row, col, nr, nc) => ({
        setValues: vals => { for (let i = 0; i < nr; i++) { sh.values[row - 1 + i] = sh.values[row - 1 + i] || []; for (let j = 0; j < nc; j++) sh.values[row - 1 + i][col - 1 + j] = vals[i][j]; } },
        clearContent: () => { for (let i = 0; i < nr; i++) if (sh.values[row - 1 + i]) for (let j = 0; j < nc; j++) sh.values[row - 1 + i][col - 1 + j] = ''; },
        setNumberFormat: () => {},
      }),
    };
    // Trailing blank rows count as data in getDataRange; trim like Sheets does.
    const trim = () => { while (sh.values.length > 1 && sh.values.at(-1).every(v => v === '' || v == null)) sh.values.pop(); };
    const orig = sh.getDataRange; sh.getDataRange = () => { trim(); return orig(); };
    tabs[name] = sh; return sh;
  };
  mkSheet('Settings', [['kid', 'key', 'value', 'note'], ...settings]);
  const props = {};
  const calls = [];
  const ctx = {
    SpreadsheetApp: { openById: () => ({ getSheetByName: n => tabs[n] || null, insertSheet: n => mkSheet(n, []) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType: () => ({ body: JSON.parse(s) }) }) },
    Session: { getScriptTimeZone: () => 'America/Los_Angeles' },
    Utilities: {
      parseDate: (s) => new Date(s + 'T00:00:00-08:00'),
      getUuid: () => '0123456789abcdef0123456789abcdef',
    },
    Calendar: {
      Events: { list: (id, opts) => { calls.push({ id, opts }); if (!calendars[id]) throw new Error('Not Found'); return calendars[id]; } },
      CalendarList: { list: () => ({ items: [{ id: 'care@example.com', summary: 'Caretaker Calendar' }, { id: 'ada@example.com', summary: 'Mine', summaryOverride: 'Ada Calendar' }] }) },
    },
    Logger: { log: () => {} },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), ctx);
  const post = q => ctx.doPost({ postData: { contents: JSON.stringify(q) } }).body;
  return { ctx, tabs, props, calls, post };
}

const SETTINGS = [['*', 'caretaker_calendar', 'Caretaker Calendar', ''], ['ada', 'calendar', 'ada calendar', ''], ['bo', 'calendar', 'missing@example.com', ''], ['cy', 'calendar', 'Nobody Calendar', ''], ['ada', 'name', 'Ada', '']];
const CALS = {
  'care@example.com': { timeZone: 'America/Los_Angeles', items: [
    { status: 'confirmed', summary: 'Pickup', start: { dateTime: '2026-12-14T15:30:00-08:00' }, end: { dateTime: '2026-12-14T20:00:00-08:00' } },
    { status: 'cancelled', summary: 'Old', start: { dateTime: '2026-12-15T15:30:00-08:00' }, end: { dateTime: '2026-12-15T16:00:00-08:00' } },
  ] },
  'ada@example.com': { timeZone: 'America/Los_Angeles', items: [
    { status: 'confirmed', summary: 'Ski', start: { dateTime: '2026-12-22T08:30:00-08:00', timeZone: 'America/Denver' }, end: { dateTime: '2026-12-22T14:30:00-08:00' } },
    { status: 'confirmed', summary: 'Trip', start: { date: '2026-12-19' }, end: { date: '2026-12-21' } },
  ] },
};
const row = (id, date, extra = {}) => ({ id, kid: 'ada', date, time: '07:00', end: '', emoji: '☀️', title: 'Wake up', kind: 'wake', color: 'sun', source: 'auto', done: '', note: '', ...extra });

test('ping and read need no key; everything else does', () => {
  const g = fakeGoogle({ settings: SETTINGS, calendars: CALS });
  assert.equal(g.post({ a: 'ping' }).ok, true);
  assert.deepEqual(g.post({ a: 'read', from: '2026-12-14', to: '2026-12-20' }), { ok: true, items: [] });
  assert.equal(g.post({ a: 'events', from: '2026-12-14', to: '2026-12-20' }).error, 'key');
  g.ctx.setup();
  assert.equal(g.post({ a: 'events', k: 'wrong', from: '2026-12-14', to: '2026-12-20' }).error, 'key');
  assert.equal(g.props.EDIT_KEY.length, 24);
});

test('events: only the Settings calendars, cancelled dropped, all-day kept, failures reported', () => {
  const g = fakeGoogle({ settings: SETTINGS, calendars: CALS });
  g.ctx.setup(); const k = g.props.EDIT_KEY;
  const r = g.post({ a: 'events', k, from: '2026-12-13', to: '2026-12-21' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.events.map(e => e.cal + ':' + e.title), ['caretaker:Pickup', 'ada:Ski', 'ada:Trip']);
  assert.equal(r.events[1].tz, 'America/Denver');
  assert.equal(r.events[2].allDay, true);
  assert.deepEqual(r.warnings.map(w => w.cal), ['bo', 'cy'], 'unknown address and unknown name both reported');
  assert.match(r.warnings[1].error, /no calendar named/);
  assert.deepEqual([...new Set(g.calls.map(c => c.id))].sort(), ['ada@example.com', 'care@example.com', 'missing@example.com']);
  assert.equal(g.post({ a: 'events', k, from: '2026-01-01', to: '2026-12-31' }).error, 'range too long');
});

test('save upserts and deletes; replaceAuto keeps edits, removals and custom rows', () => {
  const g = fakeGoogle({ settings: SETTINGS, calendars: CALS });
  g.ctx.setup(); const k = g.props.EDIT_KEY;
  const w = { from: '2026-12-14', to: '2026-12-20' };
  let r = g.post({ a: 'replaceAuto', k, kids: ['ada'], ...w, rows: [row('ada-2026-12-14-wake', '2026-12-14'), row('ada-2026-12-15-wake', '2026-12-15'), row('ada-2026-12-16-wake', '2026-12-16')] });
  assert.equal(r.items.length, 3);
  r = g.post({ a: 'save', k, ...w, upserts: [
    row('ada-2026-12-14-wake', '2026-12-14', { time: '07:30', source: 'edited' }),
    row('ada-2026-12-15-wake', '2026-12-15', { source: 'hidden' }),
    row('ada-2026-12-15-cabc', '2026-12-15', { title: 'Pack', kind: 'custom', source: 'custom' }),
  ] });
  assert.equal(r.items.length, 4);
  // A refresh with fresh auto rows: the edited and hidden ids stay as they are.
  r = g.post({ a: 'replaceAuto', k, kids: ['ada'], ...w, rows: [row('ada-2026-12-14-wake', '2026-12-14'), row('ada-2026-12-15-wake', '2026-12-15'), row('ada-2026-12-17-wake', '2026-12-17')] });
  const by = Object.fromEntries(r.items.map(x => [x.id, x]));
  assert.equal(by['ada-2026-12-14-wake'].time, '07:30');
  assert.equal(by['ada-2026-12-15-wake'].source, 'hidden');
  assert.ok(by['ada-2026-12-15-cabc']);
  assert.ok(by['ada-2026-12-17-wake']);
  assert.ok(!by['ada-2026-12-16-wake'], 'stale auto row replaced');
  r = g.post({ a: 'save', k, ...w, deletes: ['ada-2026-12-15-cabc'] });
  assert.ok(!r.items.some(x => x.id === 'ada-2026-12-15-cabc'));
  // Other weeks are untouched by a week's replace.
  g.post({ a: 'save', k, upserts: [row('ada-2027-01-04-wake', '2027-01-04')] });
  g.post({ a: 'replaceAuto', k, kids: ['ada'], ...w, rows: [] });
  assert.equal(g.post({ a: 'read', from: '2027-01-04', to: '2027-01-10' }).items.length, 1);
  assert.ok(g.post({ a: 'save', k, upserts: [{ id: 'x', kid: 'ada', date: 'nope' }] }).error);
});
