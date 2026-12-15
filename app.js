// app.js: the weekly page. Reads the Sheet (anyone with the link can view),
// edits and refreshes through the family's Google Apps Script (needs the edit
// key), and prints the week on one Letter landscape page.
import { CONFIG } from './config.js';
import { buildWeek, readSettings, mondayOf, weekDates, addDays, weekday, fmtTime, sortItems, mergeAuto, calendarWins, toMin, toHHMM } from './rules.js';
import { dress, emojiFor, colorFor, colorPair, COLORS, EMOJI_CHOICES, weatherKind, weatherSvg, findIcon, GOAL_EMOJI } from './look.js';

const $ = id => document.getElementById(id);
// Kinds shown in the day's header and school box, not in its list.
const BOXED = new Set(['out', 'after', 'pickup', 'home', 'badge', 'noschool']);
// Never shown as items: old wake-up/bedtime rows, and goal definitions (shown under the week).
const HIDE = new Set(['wake', 'bed', 'goaldef', 'log']);
// What can be dragged to another day or time (calendar appointments and school facts can't).
const DRAG = new Set(['writing', 'vt', 'custom', 'goal', 'morning', 'evening']);
const canDrag = r => DRAG.has(r.kind) && !/-vtappt-/.test(r.id);
const Q = 15; // minutes: drags snap to :00, :15, :30, :45
const S = { demo: false, rows: [], settings: { global: {}, kids: [] }, kid: null, monday: null, items: [], weather: {}, key: null, backend: '', school: null, busy: false };
const SCHOOL_DATES = 'https://sffs-class-sites.github.io/class-sites/shared/important-dates/data.json';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: CONFIG.tz }).format(new Date());
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const md = d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8)}`;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}
function status(msg, err) { const s = $('status'); s.textContent = msg; s.classList.toggle('err', !!err); }

// ---------- data in ----------
function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const [head, ...rest] = rows;
  if (!head) return [];
  return rest.filter(r => r.some(x => x !== '')).map(r => Object.fromEntries(head.map((k, i) => [k.trim(), r[i] ?? ''])));
}

async function gviz(sheet, tq) {
  const u = `https://docs.google.com/spreadsheets/d/${CONFIG.sheetId}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(sheet)}` +
    (tq ? '&tq=' + encodeURIComponent(tq) : '') + '&t=' + Date.now();
  const r = await fetch(u, { cache: 'no-store' });
  const t = await r.text();
  if (!r.ok || /^\s*</.test(t) || /setResponse\(/.test(t)) throw new Error('could not read the Sheet');
  return parseCSV(t);
}

async function api(a, body = {}, tries = 2) {
  if (!S.backend) throw new Error('the Google script is not set up yet');
  for (let i = 0; ; i++) {
    try {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 45000);
      const r = await fetch(S.backend, { method: 'POST', body: JSON.stringify({ a, k: S.key, ...body }), signal: ctl.signal });
      clearTimeout(timer);
      const j = await r.json();
      if (!j.ok) { const e = new Error(j.error === 'key' ? 'this device has no edit access' : (j.error || 'failed')); e.final = true; throw e; }
      return j;
    } catch (e) {
      if (e.final || i + 1 >= tries) throw e;
    }
  }
}

async function loadSchool() {
  if (S.school) return S.school;
  try {
    const r = await fetch(S.settings.global.school_dates_url || SCHOOL_DATES);
    S.school = (await r.json()).events || [];
  } catch { S.school = []; }
  return S.school;
}

async function loadWeather() {
  const g = S.settings.global, from = S.monday, to = addDays(S.monday, 6);
  const last = addDays(today(), 15), first = addDays(today(), -80);
  S.weather = {};
  if (from > last || to < first) return;
  const u = 'https://api.open-meteo.com/v1/forecast?daily=weather_code,temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit' +
    `&latitude=${encodeURIComponent(g.weather_lat || '37.7599')}&longitude=${encodeURIComponent(g.weather_lon || '-122.4148')}` +
    `&timezone=${encodeURIComponent(CONFIG.tz)}&start_date=${from < first ? first : from}&end_date=${to > last ? last : to}`;
  try {
    const j = await (await fetch(u)).json();
    const d = j.daily || {};
    (d.time || []).forEach((day, i) => {
      if (d.weather_code[i] == null) return;
      const [kind, words] = weatherKind(d.weather_code[i]);
      S.weather[day] = { kind, words, hi: Math.round(d.temperature_2m_max[i]), lo: Math.round(d.temperature_2m_min[i]) };
    });
  } catch { /* no weather is fine */ }
}

// Anyone in the demo can change things (nothing is saved); otherwise the edit link is needed.
const editable = () => S.demo || !!(S.key && S.backend);
const STALE_MS = 60 * 60 * 1000; // a week older than this is checked again when opened

async function load() {
  status('Loading…');
  const from = S.monday, to = addDays(S.monday, 6), cacheKey = 'kw:week:' + from;
  try {
    const [settingsRows, items] = await Promise.all([
      gviz('Settings'),
      gviz('Items', `select * where C >= '${from}' and C <= '${to}'`),
    ]);
    S.rows = settingsRows; S.items = items;
    store.set(cacheKey, JSON.stringify({ settingsRows, items }));
    status(S.demo ? 'Demo: changes are not saved' : S.key ? '' : 'View only');
  } catch (e) {
    const c = JSON.parse(store.get(cacheKey) || 'null');
    if (c) { S.rows = c.settingsRows; S.items = c.items; status('Showing the copy saved on this device', true); }
    else status('Could not load the schedule: ' + e.message, true);
  }
  applySettings();
  render();
  loadWeather().then(render);
  if (S.demo) { S.demoBase = new Map(S.items.map(r => [r.id, r])); return; }
  if (!S.key || !S.backend) return;
  // Refresh on open: a new week fills itself in; a week checked more than an
  // hour ago (and not over yet) checks the calendars again in the background.
  // Refresh rewrites every default row, so the oldest default row's stamp is
  // the last check (a tick changes one row's stamp, never the oldest).
  const autos = S.items.filter(r => r.source === 'auto');
  const last = autos.map(r => r.updated).filter(Boolean).sort()[0];
  if (!autos.length && !S.items.some(r => r.source === 'edited')) refresh(true);
  else if (addDays(S.monday, 6) >= today() && (!last || Date.now() - Date.parse(last) > STALE_MS)) refresh(false, true);
  else S.items.filter(r => r.kind === 'goaldef' && r.source !== 'auto' && r.emoji === GOAL_EMOJI).forEach(iconJob);
}

function applySettings() {
  S.settings = readSettings(S.rows);
  setTimeout(setUrl);
  S.backend = S.settings.global.backend_url || '';
  if (!S.kid || !S.settings.kids.some(k => k.id === S.kid)) S.kid = (S.settings.kids[0] || {}).id;
}

// ---------- data out ----------
const range = () => ({ from: S.monday, to: addDays(S.monday, 6) });

// Undo: the last 10 changes made on this device (kept across reloads). Each
// entry holds the rows as they were before the change, and the ids it created.
const UNDO_MAX = 10;
let UNDO = [];
const keepUndo = () => { if (!S.demo) store.set('kw:undo', JSON.stringify(UNDO)); };
function undoEntry(upserts, deletes) {
  const by = new Map(S.items.map(r => [r.id, r])), restore = [], remove = [];
  for (const u of upserts) { const b = by.get(u.id); if (b) restore.push(b); else remove.push(u.id); }
  for (const id of deletes) { const b = by.get(id); if (b) restore.push(b); }
  return { restore, remove, at: new Date().toISOString() };
}
function pushUndo(e) {
  if (!e || (!e.restore.length && !e.remove.length)) return;
  UNDO = [...UNDO, e].slice(-UNDO_MAX);
  keepUndo();
  drawUndo();
}
function drawUndo() {
  const b = $('undo');
  b.hidden = !editable();
  b.disabled = S.busy || !UNDO.length;
  b.textContent = UNDO.length ? `↩️ Undo (${UNDO.length})` : '↩️ Undo';
}
async function undo() {
  const e = UNDO.at(-1);
  if (!e || S.busy) return;
  UNDO = UNDO.slice(0, -1);
  keepUndo();
  await save(e.restore, e.remove, false);
  toast('Undone');
}

// undo: an entry to keep, false for none (undoing, icon swaps); default works it out now.
async function save(upserts, deletes = [], undo) {
  const entry = undo === false ? null : undo || undoEntry(upserts, deletes);
  if (S.demo) {
    const stamp = new Date().toISOString(), byId = new Map(S.items.map(r => [r.id, r]));
    upserts.forEach(u => byId.set(u.id, { ...u, updated: stamp }));
    deletes.forEach(id => byId.delete(id));
    S.items = [...byId.values()];
    render();
    status('Demo: changes are not saved');
    pushUndo(entry);
    return;
  }
  busy(true, 'Saving…');
  try {
    const res = await api('save', { upserts, deletes, ...range() });
    S.items = res.items; render(); status('Saved ✓');
    pushUndo(entry);
  } catch (e) { status('Not saved: ' + e.message, true); toast('Not saved'); await load(); }
  finally { busy(false); }
}

// Show a change at once, then save it.
async function commit(upserts, deletes = [], undo) {
  const entry = undo === false ? false : undoEntry(upserts, deletes);
  const byId = new Map(S.items.map(r => [r.id, r]));
  upserts.forEach(u => byId.set(u.id, u));
  deletes.forEach(id => byId.delete(id));
  S.items = [...byId.values()];
  render();
  await save(upserts, deletes, entry);
}

async function refresh(first, quiet) {
  if (S.demo || !S.key || !S.backend || S.busy) return;
  busy(true, first ? 'Filling in the week from the calendars…' : 'Checking the calendars…');
  try {
    const { from, to } = range();
    const [ev, saved, school] = await Promise.all([
      api('events', { from: addDays(from, -1), to: addDays(to, 1) }),
      api('read', range()),
      loadSchool(),
    ]);
    const build = hidden => buildWeek({ settings: S.settings, events: ev.events, schoolDates: school, monday: S.monday, hidden }).map(dress);
    // Google Calendar wins over appointments changed or removed on the page,
    // once the calendar changes them; log rows keep what was lost.
    const cw = calendarWins(saved.items, build([]), { complete: !(ev.warnings || []).length, stamp: new Date().toISOString() });
    const back = new Set([...cw.replace.map(r => r.id), ...cw.remove]);
    const hidden = saved.items.filter(r => r.source === 'hidden' && !back.has(r.id)).map(r => r.id);
    let autos = build(hidden);
    // Weekly goals from Settings get their icon here (the word list, then the emoji index).
    if (autos.some(r => r.kind.startsWith('goal') && r.emoji === GOAL_EMOJI)) {
      const index = await loadIndex();
      autos = autos.map(r => r.kind.startsWith('goal') && r.emoji === GOAL_EMOJI ? { ...r, emoji: findIcon(r.title, index) || GOAL_EMOJI } : r);
    }
    const kept = saved.items.filter(r => !back.has(r.id));
    const rows = [...mergeAuto(kept, autos), ...cw.logs];
    const touchUps = kept.filter(r => r.source !== 'auto' && (!r.emoji || !r.color)).map(dress);
    const replaced = cw.replace.map(r => ({ ...(autos.find(a => a.id === r.id) || r), done: r.done || '' }));
    const res = await api('replaceAuto', { kids: S.settings.kids.map(k => k.id), rows, upserts: [...touchUps, ...replaced], ...range() });
    S.items = res.items;
    if (cw.remove.length) S.items = (await api('save', { upserts: [], deletes: cw.remove, ...range() })).items;
    render();
    const calName = c => c === 'parent' ? 'your own calendar' : (S.settings.kids.find(k => k.id === c) || {}).name || c;
    let warn = (ev.warnings || []).map(w => calName(w.cal)).join(', ');
    if (warn) warn = `Updated, but could not read: ${warn}`;
    // A Google script older than version 2 ignores parent_calendars.
    else if (S.settings.global.parent_calendars && !(ev.version >= 2)) warn = 'Updated, but your own calendar is not read yet: update the Google script (README, step "Updating the script")';
    // A Google script older than version 3 doesn't keep the calendar snapshots calendarWins needs.
    else if (!(ev.version >= 3)) warn = 'Updated, but changes from Google Calendar to items you edited are not noticed yet: update the Google script (README, step "Updating the script")';
    status(warn || (cw.logs.length ? `Updated from the calendars ✓ (${cw.logs.length} change${cw.logs.length > 1 ? 's' : ''} from Google Calendar, see 📜)` : 'Updated from the calendars ✓'), !!warn);
    if (!quiet) toast(first ? 'Week filled in' : 'Updated');
  } catch (e) { status('Refresh failed: ' + e.message, true); }
  finally { busy(false); }
}

function busy(on, msg) {
  S.busy = on;
  if (msg) status(msg);
  $('refresh').disabled = on || !S.backend;
  drawUndo();
}

// ---------- render ----------
function render() {
  // A background refresh can finish mid-drag; draw once the drag ends.
  if (DR.on) { S.renderLater = true; return; }
  S.renderLater = false;
  const kid = S.settings.kids.find(k => k.id === S.kid) || { name: 'Kid' };
  document.documentElement.style.setProperty('--accent', kid.color || '#6C3FD1');
  const title = `${kid.name || kid.id}'s week`;
  $('title').textContent = title; $('ptitle').textContent = title + (S.demo ? ' (demo)' : '');
  document.title = S.demo ? 'Demo: ' + title : title;
  $('demoTag').hidden = !S.demo;
  $('kids').hidden = S.demo;
  const end = addDays(S.monday, 6);
  const rng = S.monday.slice(5, 7) === end.slice(5, 7) ? `${md(S.monday)} – ${+end.slice(8)}` : `${md(S.monday)} – ${md(end)}`;
  $('range').textContent = rng; $('prange').textContent = rng + ', ' + end.slice(0, 4);
  $('pmot').textContent = 'Tick it when it\'s done! ✓';

  $('kids').replaceChildren(...S.settings.kids.map(k => h('button', {
    class: 'pill', 'aria-pressed': String(k.id === S.kid), text: k.name || k.id,
    onclick: () => { S.kid = k.id; setUrl(); render(); },
  })));

  const canEdit = editable();
  $('refresh').hidden = !S.key || S.demo; $('refresh').disabled = S.busy || !S.backend;
  drawUndo();
  const bn = S.demo ? 'Demo: this is a copy of a real week. Drag things to another day or time, tick boxes, add a goal, try Undo. Nothing here is saved; reloading starts over.'
    : S.key && !S.backend ? 'Editing and Refresh turn on once the Google script is set up (see the setup steps).' : '';
  $('banner').hidden = !bn; $('bannerText').textContent = bn;
  $('banner').classList.toggle('demo', S.demo);

  const t = today();
  $('week').replaceChildren(...weekDates(S.monday).map(d => dayCard(d, d === t, canEdit)));
  renderTrack(kid, canEdit);
  const stamps = S.items.filter(r => r.kid === S.kid).map(r => r.updated).filter(Boolean).sort();
  const when = stamps.length ? ` Last change ${new Date(stamps.at(-1)).toLocaleString('en-US', { timeZone: CONFIG.tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.` : '';
  // The demo is linked only from here, quietly; the demo links nowhere back.
  $('foot').replaceChildren(S.demo ? 'Demo of a weekly page built from a family\'s calendars. Nothing you change here is saved.'
    : `Built from the family calendars.${when} `, S.demo ? '' : h('a', { href: 'demo/', target: '_blank', rel: 'noopener', text: 'See the demo' }));
}

function dayCard(d, isToday, canEdit) {
  const mine = S.items.filter(r => r.kid === S.kid && r.date === d && !HIDE.has(r.kind));
  const rows = mine.filter(r => r.source !== 'hidden').map(dress).sort(sortItems);
  const hidden = mine.filter(r => r.source === 'hidden');
  const wd = weekday(d), w = S.weather[d];
  const by = k => rows.find(r => r.kind === k);
  const edit = r => () => { if (r && canEdit && !dragJustEnded()) openEditor(r); };

  // Header: day and date, the weather under them; special days on the right.
  const wx = h('span', { class: 'wx', title: w ? w.words : '' });
  if (w) { wx.innerHTML = weatherSvg(w.kind); wx.append(h('b', { text: `${w.hi}°` }), h('span', { class: 'lo', text: `/${w.lo}°` })); }
  else wx.classList.add('none');
  const head = h('div', { class: 'dh', style: `background:var(--${wd.toLowerCase()})` },
    // The month is in the page title; a day shows it only on the 1st.
    h('div', { class: 'dl' }, h('div', { class: 'dt' }, h('span', { class: 'dn', text: wd }), h('span', { class: 'dd', text: d.endsWith('-01') ? md(d) : String(+d.slice(8)) })), wx),
    h('div', { class: 'bd' }, rows.filter(r => r.kind === 'badge').map(r =>
      h('button', { class: 'bdg', onclick: edit(r), title: r.title }, h('span', { class: 'ej', text: r.emoji }), r.title.replace(/\s+day$/i, '')))));

  // School box: the same five lines every school day; one "No school" box otherwise.
  let box;
  if (by('out')) {
    const line = (r, cls, ...kids) => r ? h('button', { class: 'sr ' + cls, onclick: edit(r), title: r.note || '' }, ...kids) : h('span', { class: 'sr' });
    const out = by('out'), after = by('after'), pickup = by('pickup'), home = by('home');
    box = h('div', { class: 'strip' },
      line(out, 'out', h('span', { class: 'ej', text: out.emoji }), h('span', { class: 'k', text: 'Out' }), h('span', { class: 'v', text: fmtTime(out.time) }),
        out.title === 'Out early' ? h('span', { class: 'fm', text: 'early' }) : null),
      line(after, 'aft', h('span', { class: 'ej', text: after?.emoji }), h('span', { class: 'v', text: after?.title }),
        after?.note ? h('span', { class: 'fm', text: after.note.replace(/^Dismissal form says /, 'form: ') }) : null),
      line(pickup, 'pick', h('span', { class: 'ej', text: pickup?.emoji }), h('span', { class: 'k', text: 'Pickup' }), h('span', { class: 'v', text: pickup?.time ? fmtTime(pickup.time) : '?' })),
      line(home, 'home', h('span', { class: 'ej', text: home?.emoji }), h('span', { class: 'k', text: 'Home' }), h('span', { class: 'v', text: home?.time ? fmtTime(home.time) : '?' })),
      line(home, 'ha', h('span', { class: 'k', text: 'after' }), h('span', { class: 'v', text: home?.note || 'School' })));
  } else {
    const ns = by('noschool');
    const why = ns ? ns.title.replace(/^No school:\s*/i, '') : (wd === 'Sat' || wd === 'Sun' ? 'Weekend' : '');
    box = h('div', { class: 'strip off', onclick: edit(ns) },
      h('span', { class: 'big', text: ns ? ns.emoji : '🏡' }), h('b', { text: 'No school' }), why ? h('span', { class: 'why', text: why }) : null);
  }

  const logs = S.items.filter(r => r.kid === S.kid && r.date === d && r.kind === 'log');
  const list = h('ul', { class: 'items' }, rows.filter(r => !BOXED.has(r.kind)).map(r => itemRow(r, canEdit)));
  const logBtn = logs.length ? h('button', { class: 'logs', title: 'Changes from Google Calendar', onclick: () => openLog(d) }, `📜 ${logs.length}`) : null;
  const foot = h('div', { class: 'addrow' }, logBtn, canEdit ? [
    h('button', { class: 'add', onclick: () => openEditor(null, d) }, '+ Add'),
    hidden.length ? h('button', { class: 'hid', onclick: () => save(hidden.map(r => ({ ...r, source: 'auto' }))) }, `Show ${hidden.length} removed`) : null,
  ] : []);
  return h('section', { class: 'day' + (isToday ? ' today' : ''), 'aria-label': `${wd} ${md(d)}`, 'data-date': d }, head, box, list, foot);
}

function itemRow(r, canEdit) {
  const [bg, ink] = colorPair(r.color);
  const done = !!r.done, dr = canEdit && canDrag(r);
  return h('li', { class: 'it' + (done ? ' done' : '') + (dr ? ' dr' : ''), style: `background:${bg};color:${ink}`, 'data-id': r.id },
    h('button', {
      class: 'tick', 'aria-pressed': String(done), 'aria-label': (done ? 'Done: ' : 'Not done: ') + r.title, disabled: !canEdit,
      onclick: () => save([{ ...r, done: done ? '' : '1' }]),
    }),
    h('button', { class: 'body', onclick: () => { if (canEdit && !dragJustEnded()) openEditor(r); }, title: canEdit ? (dr ? 'Tap to change, or drag to another day or time' : 'Change') : '' },
      h('span', { class: 'em', text: r.emoji }),
      r.time ? h('span', { class: 'tm', text: fmtTime(r.time) }) : null,
      h('span', { class: 'te', text: r.time && r.end ? 'to ' + fmtTime(r.end) : '' }),
      h('span', { class: 'tt', text: r.title }),
      r.note ? h('span', { class: 'nt', text: r.note }) : null,
      S.items.some(x => x.kind === 'log' && x.id.startsWith(r.id + '~log~')) ? h('span', { class: 'cw', text: '📅 Changed by Google Calendar' }) : null),
    S.items.some(x => x.kind === 'log' && x.id.startsWith(r.id + '~log~'))
      ? h('button', { class: 'lgi', 'aria-label': 'What Google Calendar changed', title: 'What Google Calendar changed', onclick: () => openLog(r.date, r.id) }, '📜') : null,
    dr && r.time ? h('span', { class: 'rs', title: 'Drag to change when it ends', 'aria-hidden': 'true' }) : null);
}

const byWhen = (a, b) => (a.date + (a.time || '')) < (b.date + (b.time || '')) ? -1 : 1;

function renderTrack(kid, canEdit) {
  const mine = S.items.filter(r => r.kid === S.kid && r.source !== 'hidden');
  const goals = [];
  const box = (r, label) => h('span', { class: 'box' + (r.done ? ' on' : ''), title: r.title, text: r.done ? '✓ ' + label : label });
  const done = rows => h('span', { class: 'prog', text: `${rows.filter(r => r.done).length} of ${rows.length} done` });
  // Every-week goals (writing, vision therapy, goals from Settings) show day boxes on a
  // computer and on paper; a phone shows "1 of 5 done" instead, so nothing wraps.
  const goal = (cls, name, rows, summary, extra) => h('div', { class: 'goal ' + cls }, name,
    h('span', { class: 'boxes' }, rows.map(r => box(r, weekday(r.date)))), done(rows), summary ? h('span', { class: 'sum', text: summary }) : null, extra || null);
  const writing = mine.filter(r => r.kind === 'writing').sort(byWhen);
  if (+kid.writing_min_week > 0 || writing.length) goals.push(goal('rec', '✏️ Writing', writing, `${kid.writing_min_week || '?'} min`));
  const vt = mine.filter(r => r.kind === 'vt').sort(byWhen);
  if (+kid.vt_days_week > 0 || vt.length) goals.push(goal('rec', '👀 Vision therapy', vt, `${kid.vt_days_week || vt.length} days`));
  for (const g of mine.filter(r => r.kind === 'goaldef').sort(byWhen)) {
    const custom = g.source === 'custom';
    const name = h('button', { class: 'gname', onclick: () => canEdit && openGoal(g), title: canEdit ? 'Change this goal' : '', disabled: !canEdit }, h('span', { class: 'em', text: g.emoji }), g.title);
    const x = canEdit && custom ? h('button', { class: 'gx', 'aria-label': `Remove the goal ${g.title}`, title: 'Remove this goal', onclick: () => removeGoal(g) }, '×') : null;
    goals.push(goal(custom ? 'one' : 'rec', name, goalItems(g.id).filter(r => r.source !== 'hidden').sort(byWhen), g.note, x));
  }
  if (canEdit) goals.push(h('button', { class: 'add addgoal', onclick: () => openGoal(null) }, '+ Goal'));
  $('track').hidden = !goals.length;
  $('track').replaceChildren(h('h2', { text: 'This week\'s goals' }), ...goals);
}

// ---------- weekly goals ----------
// A goal is one 'goaldef' row (dated the week's Monday; note "3 × 15 min") and
// one 'goal' row per time, with ids "<goal id>-1", "-2", … Both are custom rows,
// so Refresh never touches them.
const goalItems = id => S.items.filter(r => r.kind === 'goal' && r.id.startsWith(id + '-') && /^\d+$/.test(r.id.slice(id.length + 1)));
const goalPlan = g => { const m = /(\d+)\D+(\d+)/.exec(g.note || ''); return m ? { n: +m[1], min: +m[2] } : { n: goalItems(g.id).length || 1, min: 15 }; };
const kidOf = () => S.settings.kids.find(k => k.id === S.kid) || {};
const LOAD_KINDS = new Set(['appt', 'vt', 'writing', 'goal', 'custom']);

// The first free quarter hour from `from` that fits `min` minutes on a day.
function freeSlot(rows, from, min, skipId) {
  const busy = rows.filter(r => r.time && r.id !== skipId && LOAD_KINDS.has(r.kind))
    .map(r => [toMin(r.time), r.end ? toMin(r.end) : toMin(r.time) + Q]);
  let t = Math.ceil(from / Q) * Q;
  for (let g = 0; g < 60; g++) { const c = busy.find(([a, b]) => a < t + min && b > t); if (!c) break; t = Math.ceil(c[1] / Q) * Q; }
  return t;
}

// Put `count` new times of a goal on the least busy days, after school or in the morning on days off.
function placeGoal(g, count, min, firstIndex) {
  const k = kidOf(), have = new Set(goalItems(g.id).map(r => r.date));
  const days = weekDates(S.monday).map(d => {
    const rows = S.items.filter(r => r.kid === S.kid && r.date === d && r.source !== 'hidden' && !HIDE.has(r.kind));
    const home = rows.find(r => r.kind === 'home'), school = rows.some(r => r.kind === 'out');
    const from = school ? (toMin(home?.time) ?? 16 * 60) : (toMin(k.weekend_task_time) ?? 9 * 60);
    return { d, rows, from, load: rows.filter(r => LOAD_KINDS.has(r.kind)).length + (have.has(d) ? 10 : 0) };
  });
  const order = [...days].sort((a, b) => a.load - b.load || (a.d < b.d ? -1 : 1));
  const pick = Array.from({ length: count }, (_, i) => order[i % order.length]).sort((a, b) => a.d < b.d ? -1 : 1);
  return pick.map((x, i) => {
    const t = freeSlot(x.rows, x.from, min);
    const row = { id: `${g.id}-${firstIndex + i}`, kid: S.kid, date: x.d, time: toHHMM(t), end: toHHMM(t + min), emoji: g.emoji, title: g.title, kind: 'goal', color: g.color, source: 'custom', done: '', note: '' };
    x.rows.push(row);
    return row;
  });
}

const GD = { goal: null };
function openGoal(g) {
  if (!editable()) return;
  GD.goal = g;
  const plan = g ? goalPlan(g) : { n: 3, min: 15 };
  $('gdTitle').textContent = g ? 'Change this goal' : 'A new goal for this week';
  $('gdWhat').value = g ? g.title : '';
  $('gdTimes').value = String(plan.n);
  $('gdMin').value = String(plan.min);
  $('gdDel').hidden = !g;
  $('gd').showModal();
  $('gdWhat').focus();
}

async function saveGoal() {
  const title = $('gdWhat').value.trim();
  if (!title) return;
  const n = +$('gdTimes').value, min = +$('gdMin').value, note = `${n} × ${min} min`;
  $('gd').close();
  const g = GD.goal;
  if (!g) {
    // Saved at once with a capybara; the icon job swaps in a better icon.
    const def = { id: `${S.kid}-${S.monday}-g${Math.random().toString(36).slice(2, 8)}`, kid: S.kid, date: S.monday, time: '', end: '',
      emoji: GOAL_EMOJI, title, kind: 'goaldef', color: colorFor({ title, kind: 'custom' }), source: 'custom', done: '', note };
    await commit([def, ...placeGoal(def, n, min, 1)]);
    iconJob(def);
    return;
  }
  // A weekly goal from Settings becomes this week's own once changed here, so Refresh keeps the change.
  const own = r => r.source === 'auto' ? 'edited' : r.source;
  const renamed = title !== g.title;
  const def = { ...g, title, note, emoji: renamed ? GOAL_EMOJI : g.emoji, source: own(g) };
  const items = goalItems(g.id).sort((a, b) => +a.id.split('-').pop() - +b.id.split('-').pop());
  const ups = [def], dels = [];
  items.forEach((r, i) => {
    if (i >= n) { if (r.source === 'auto' || r.source === 'edited') ups.push({ ...r, source: 'hidden' }); else dels.push(r.id); return; }
    ups.push({ ...r, title, emoji: renamed && r.emoji === g.emoji ? GOAL_EMOJI : r.emoji, end: r.time ? toHHMM(toMin(r.time) + min) : r.end, source: own(r) });
  });
  if (n > items.length) ups.push(...placeGoal(def, n - items.length, min, Math.max(0, ...items.map(r => +r.id.split('-').pop())) + 1));
  await commit(ups, dels);
  if (renamed) iconJob(def);
}

function wireGoals() {
  $('gdTimes').replaceChildren(...[1, 2, 3, 4, 5, 6, 7].map(n => h('option', { value: n, text: n === 1 ? '1 time' : `${n} times` })));
  $('gdMin').replaceChildren(...[10, 15, 20, 30, 45, 60].map(n => h('option', { value: n, text: `${n} minutes` })));
  $('gdForm').addEventListener('submit', e => { e.preventDefault(); saveGoal(); });
  $('gdCancel').onclick = () => $('gd').close();
  $('gdDel').onclick = () => { const g = GD.goal; $('gd').close(); dropGoal(g); };
}

// Remove a goal and every time it is planned this week. Rows Refresh would
// rebuild (a goal from Settings) are hidden for this week; the rest are deleted.
function dropGoal(g) {
  const all = [g, ...goalItems(g.id)], keep = r => r.source === 'auto' || r.source === 'edited';
  commit(all.filter(keep).map(r => ({ ...r, source: 'hidden' })), all.filter(r => !keep(r)).map(r => r.id));
}
function removeGoal(g) {
  const n = goalItems(g.id).length;
  if (confirm(`Remove the goal "${g.title}"${n ? ` and its ${n === 1 ? 'time' : n + ' times'} this week` : ''}?`)) dropGoal(g);
}

// The icon job: after a goal is saved with its capybara, look its words up
// (the page's own word list, then emoji-index.json, a kid-safe emoji word
// list) and swap the capybara for the best match, on the goal and every time
// it is planned. Nothing found: the capybara stays.
let INDEX = null;
const loadIndex = () => (INDEX ||= fetch('emoji-index.json').then(r => r.json()).catch(() => []));
const tried = new Set();
async function iconJob(g) {
  const key = g.id + '|' + g.title;
  if (tried.has(key)) return;
  tried.add(key);
  const emoji = findIcon(g.title, await loadIndex());
  const cur = S.items.find(r => r.id === g.id);
  if (!emoji || !cur || cur.emoji !== GOAL_EMOJI || cur.title !== g.title) return;
  await commit([{ ...cur, emoji }, ...goalItems(g.id).filter(r => r.emoji === GOAL_EMOJI).map(r => ({ ...r, emoji }))], [], false);
  toast(`${emoji} is the icon for "${g.title}"`);
}

// ---------- drag to move; drag the bottom edge to change the end ----------
const DR = { on: false, pending: null };
let lastDragEnd = 0;
const dragJustEnded = () => Date.now() - lastDragEnd < 400;
const snapQ = m => Math.round(m / Q) * Q;

// When this kid's day runs (wake-up to bedtime), and the school hours a drag skips.
function dayWindow(d) {
  const k = kidOf(), rows = S.items.filter(r => r.kid === S.kid && r.date === d && r.source !== 'hidden');
  const out = rows.find(r => r.kind === 'out'), home = rows.find(r => r.kind === 'home');
  return {
    start: toMin(k.wake) ?? 7 * 60, end: toMin(k.bedtime) ?? 20 * 60,
    schoolFrom: out ? (toMin(S.settings.global.school_start) ?? 8 * 60) : null,
    schoolTo: out ? (toMin(home?.time) ?? toMin(out.time)) : null,
  };
}
function fitTime(t, d, dur) {
  const w = dayWindow(d);
  t = snapQ(t);
  if (w.schoolFrom != null && t > w.schoolFrom - Math.max(dur, Q) && t < w.schoolTo) t = Math.ceil(w.schoolTo / Q) * Q;
  return Math.max(w.start, Math.min(t, w.end));
}
const durOf = r => r.end && r.time ? toMin(r.end) - toMin(r.time) : 0;
function defaultDur(r) {
  if (r.kind === 'goal') { const g = S.items.find(x => x.kind === 'goaldef' && r.id.startsWith(x.id + '-')); if (g) return goalPlan(g).min; }
  const m = /(\d+)\s*min/.exec(r.title || '');
  return m ? +m[1] : Q;
}

// Where each day's list sits, measured once when a drag starts (page coordinates).
function measure(skipId) {
  return [...document.querySelectorAll('#week .day')].map(card => {
    const c = card.getBoundingClientRect(), ul = card.querySelector('ul.items').getBoundingClientRect();
    const rows = [...card.querySelectorAll('ul.items > .it')].filter(li => li.dataset.id !== skipId).map(li => {
      const r = S.items.find(x => x.id === li.dataset.id), b = li.getBoundingClientRect();
      return { t: toMin(r?.time), top: b.top + scrollY, bottom: b.bottom + scrollY, kind: r?.kind };
    }).filter(x => x.t != null);
    return { card, date: card.dataset.date, left: c.left + scrollX, right: c.right + scrollX, top: c.top + scrollY, bottom: c.bottom + scrollY, listTop: ul.top + scrollY, rows };
  });
}

// The list reads as a time line: each item's middle is its time, and the
// space between two items runs between their times. School hours are left out
// of that line, so the space before an evening item is the afternoon, not the
// whole school day.
function timeAt(c, y) {
  const w = dayWindow(c.date), gap = w.schoolFrom != null ? Math.max(0, w.schoolTo - w.schoolFrom) : 0;
  const squeeze = t => gap && t > w.schoolFrom ? Math.max(w.schoolFrom, t - gap) : t;
  const open = e => gap && e > w.schoolFrom ? e + gap : e;
  const pts = [{ y: c.listTop, e: squeeze(w.start) }, ...c.rows.map(r => ({ y: (r.top + r.bottom) / 2, e: squeeze(r.t) })), { y: c.bottom - 6, e: squeeze(w.end) }];
  for (let i = 1; i < pts.length; i++) pts[i].e = Math.max(pts[i].e, pts[i - 1].e);
  if (y <= pts[0].y) return open(pts[0].e);
  for (let i = 1; i < pts.length; i++) {
    if (y <= pts[i].y) { const a = pts[i - 1], b = pts[i]; return open(b.y > a.y ? a.e + (y - a.y) / (b.y - a.y) * (b.e - a.e) : b.e); }
  }
  return open(pts.at(-1).e);
}

function wireDrag() {
  const cancelPending = () => { if (DR.pending) { clearTimeout(DR.pending.timer); DR.pending = null; } };
  $('week').addEventListener('pointerdown', e => {
    if (!editable() || DR.on || e.button > 0) return;
    const li = e.target.closest('.it.dr');
    if (!li || e.target.closest('.tick')) return;
    const r = S.items.find(x => x.id === li.dataset.id);
    if (!r) return;
    const mode = e.target.closest('.rs') ? 'end' : 'move';
    DR.pending = { r, li, mode, x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse' };
    if (mode === 'end') { e.preventDefault(); beginDrag(); }
    else if (DR.pending.touch) DR.pending.timer = setTimeout(beginDrag, 280); // hold, then drag; a quick swipe still scrolls
  });
  $('week').addEventListener('contextmenu', e => { if (e.target.closest('.it.dr')) e.preventDefault(); });
  addEventListener('pointermove', e => {
    const p = DR.pending;
    if (p && e.pointerId === p.id) {
      const dist = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      if (p.touch && dist > 8) cancelPending();
      else if (!p.touch && dist > 5) beginDrag();
    }
    if (DR.on && e.pointerId === DR.id) { DR.cx = e.clientX; DR.cy = e.clientY; moveDrag(); }
  });
  addEventListener('pointerup', e => { if (DR.on && e.pointerId === DR.id) endDrag(true); else cancelPending(); });
  addEventListener('pointercancel', () => { if (DR.on) endDrag(false); else cancelPending(); });
  addEventListener('keydown', e => { if (DR.on && e.key === 'Escape') endDrag(false); });
  addEventListener('touchmove', e => { if (DR.on) e.preventDefault(); }, { passive: false });
}

function beginDrag() {
  const p = DR.pending;
  if (!p) return;
  clearTimeout(p.timer);
  DR.pending = null;
  Object.assign(DR, { on: true, r: p.r, li: p.li, mode: p.mode, id: p.id, cx: p.x, cy: p.y, x0: p.x, y0: p.y, target: null });
  document.documentElement.classList.add('dragging');
  p.li.classList.add('lifted');
  if (navigator.vibrate) try { navigator.vibrate(12); } catch {}
  if (DR.mode === 'move') {
    DR.cards = measure(p.r.id);
    const b = p.li.getBoundingClientRect();
    DR.dx = p.x - b.left; DR.dy = p.y - b.top; DR.h = b.height;
    DR.ghost = p.li.cloneNode(true);
    DR.ghost.classList.remove('lifted');
    DR.ghost.classList.add('ghost');
    DR.ghost.style.width = b.width + 'px';
    DR.bubble = h('span', { class: 'bubble' });
    DR.ghost.append(DR.bubble);
    DR.line = h('div', { class: 'dropline' });
    document.body.append(DR.ghost, DR.line);
  } else {
    DR.start = toMin(p.r.time);
    DR.end0 = p.r.end ? toMin(p.r.end) : DR.start + defaultDur(p.r);
    DR.te = p.li.querySelector('.te');
  }
  const tick = () => {
    if (!DR.on) return;
    const edge = 70, v = DR.cy < edge ? -12 : DR.cy > innerHeight - edge ? 12 : 0;
    if (v) { scrollBy(0, v); moveDrag(); }
    DR.raf = requestAnimationFrame(tick);
  };
  DR.raf = requestAnimationFrame(tick);
  moveDrag();
}

function moveDrag() {
  const r = DR.r;
  if (DR.mode === 'end') {
    const steps = Math.round((DR.cy - DR.y0) / 14);
    DR.newEnd = steps ? Math.min(23 * 60 + 45, Math.max(DR.start + Q, snapQ(DR.end0 + steps * Q))) : null;
    if (DR.te) DR.te.textContent = 'to ' + fmtTime(toHHMM(DR.newEnd ?? DR.end0));
    return;
  }
  DR.ghost.style.left = (DR.cx - DR.dx) + 'px';
  DR.ghost.style.top = (DR.cy - DR.dy) + 'px';
  const px = DR.cx + scrollX, py = DR.cy + scrollY;
  let c = DR.cards.find(x => px >= x.left && px <= x.right && py >= x.top && py <= x.bottom);
  if (!c) c = DR.cards.filter(x => py >= x.top && py <= x.bottom).sort((a, b) => Math.abs(px - (a.left + a.right) / 2) - Math.abs(px - (b.left + b.right) / 2))[0];
  document.querySelectorAll('.day.target').forEach(x => x.classList.remove('target'));
  if (!c) { DR.target = null; DR.line.hidden = true; DR.bubble.textContent = 'Drop on a day'; return; }
  c.card.classList.add('target');
  const dur = durOf(r);
  // The item's middle sets its time, like the items around it.
  const t = fitTime(timeAt(c, py - DR.dy + DR.h / 2), c.date, dur);
  DR.target = { date: c.date, t };
  DR.bubble.textContent = `${weekday(c.date)} · ${fmtTime(toHHMM(t))}` + (dur ? ` to ${fmtTime(toHHMM(t + dur))}` : '');
  // Show where it slots in among that day's items.
  const next = c.rows.find(x => x.t > t);
  const prev = [...c.rows].reverse().find(x => x.t <= t);
  const y = next && prev ? (prev.bottom + next.top) / 2 : next ? next.top - 3 : prev ? prev.bottom + 3 : c.listTop + 4;
  Object.assign(DR.line.style, { left: (c.left + 8) + 'px', width: (c.right - c.left - 16) + 'px', top: (y - 2) + 'px' });
  DR.line.hidden = false;
}

function endDrag(commitIt) {
  cancelAnimationFrame(DR.raf);
  DR.on = false;
  lastDragEnd = Date.now();
  document.documentElement.classList.remove('dragging');
  DR.li?.classList.remove('lifted');
  DR.ghost?.remove(); DR.line?.remove(); DR.ghost = DR.line = null;
  document.querySelectorAll('.day.target').forEach(x => x.classList.remove('target'));
  const r = DR.r, src = r.source === 'auto' ? 'edited' : r.source;
  if (S.renderLater) render();
  if (!commitIt) { if (DR.mode === 'end' && DR.te) DR.te.textContent = r.end ? 'to ' + fmtTime(r.end) : ''; return; }
  if (DR.mode === 'move' && DR.target) {
    const { date, t } = DR.target, dur = durOf(r), time = toHHMM(t);
    if (date !== r.date || time !== r.time) commit([{ ...r, date, time, end: dur ? toHHMM(t + dur) : r.end, source: src }]);
  } else if (DR.mode === 'end' && DR.newEnd != null && toHHMM(DR.newEnd) !== r.end) {
    commit([{ ...r, end: toHHMM(DR.newEnd), source: src }]);
  }
}

// ---------- the log of what Google Calendar overwrote ----------
function openLog(d, itemId) {
  const logs = S.items.filter(r => r.kid === S.kid && r.date === d && r.kind === 'log' && (!itemId || r.id.startsWith(itemId + '~log~')))
    .sort((a, b) => a.updated < b.updated ? 1 : -1);
  const stamp = t => t ? new Date(t).toLocaleString('en-US', { timeZone: CONFIG.tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  $('lgTitle').textContent = `Changes from Google Calendar · ${weekday(d)} ${md(d)}`;
  $('lgList').replaceChildren(...logs.map(r => h('li', {},
    h('div', { class: 'lgh' }, h('span', { text: '📜' }), h('b', { text: r.title }), r.time ? h('span', { class: 'lgt', text: fmtTime(r.time) }) : null),
    h('p', { text: r.note }),
    h('span', { class: 'lgw', text: stamp(r.updated) }))));
  $('lgClear').hidden = !editable() || !logs.length;
  $('lgClear').onclick = () => { $('lg').close(); commit([], logs.map(r => r.id)); };
  $('lg').showModal();
}

// ---------- editor ----------
const ED = { row: null, date: null, emoji: '', color: '', picked: false, days: new Set() };

function openEditor(row, date) {
  if (!editable()) return;
  ED.row = row; ED.date = date || row.date; ED.picked = !!row; ED.days = new Set([ED.date]);
  ED.emoji = row ? row.emoji : '⭐'; ED.color = row ? row.color : '';
  $('edTitle').textContent = row ? 'Change' : `Add to ${weekday(ED.date)} ${md(ED.date)}`;
  $('edWhat').value = row ? row.title : '';
  $('edTime').value = row ? row.time : '';
  $('edNote').value = row ? row.note : '';
  $('edDaysWrap').hidden = !!row;
  $('edDel').hidden = !row;
  $('edDel').textContent = row && row.source === 'custom' ? 'Delete' : 'Remove';
  $('edReset').hidden = !(row && row.source === 'edited');
  $('edGrid').hidden = true;
  drawEditor();
  $('ed').showModal();
  $('edWhat').focus();
}

function drawEditor() {
  if (!ED.picked) ED.emoji = emojiFor({ title: $('edWhat').value, kind: 'custom' });
  const color = ED.color || colorFor({ title: $('edWhat').value || 'x', kind: 'custom' });
  $('edEmoji').textContent = ED.emoji;
  $('edColors').replaceChildren(...Object.keys(COLORS).map(c => h('button', {
    type: 'button', style: `background:${COLORS[c][0]}`, 'aria-label': c, 'aria-pressed': String(c === color),
    onclick: () => { ED.color = c; drawEditor(); },
  })));
  $('edDays').replaceChildren(...weekDates(S.monday).map(d => h('button', {
    type: 'button', 'aria-pressed': String(ED.days.has(d)), text: weekday(d),
    onclick: () => { ED.days.has(d) ? ED.days.delete(d) : ED.days.add(d); if (!ED.days.size) ED.days.add(d); drawEditor(); },
  })));
}

function wireEditor() {
  $('edWhat').addEventListener('input', drawEditor);
  $('edEmoji').onclick = () => {
    const g = $('edGrid');
    if (!g.childElementCount) g.append(...EMOJI_CHOICES.map(e => h('button', { type: 'button', text: e, onclick: () => { ED.emoji = e; ED.picked = true; g.hidden = true; drawEditor(); } })));
    g.hidden = !g.hidden;
  };
  $('edAuto').onclick = () => { ED.picked = false; ED.color = ''; drawEditor(); };
  $('edCancel').onclick = () => $('ed').close();
  $('edDel').onclick = () => {
    const r = ED.row; $('ed').close();
    if (r.source === 'custom') save([], [r.id]); else save([{ ...r, source: 'hidden' }]);
  };
  $('edReset').onclick = async () => {
    const r = ED.row, base = S.demo && S.demoBase.get(r.id);
    $('ed').close();
    if (S.demo) { await save(base && base.source !== 'edited' ? [base] : [], base && base.source !== 'edited' ? [] : [r.id]); return; }
    await save([], [r.id]); refresh();
  };
  $('edForm').addEventListener('submit', e => {
    e.preventDefault();
    const title = $('edWhat').value.trim();
    if (!title) return;
    const time = $('edTime').value, note = $('edNote').value.trim();
    const color = ED.color || colorFor({ title, kind: 'custom' });
    $('ed').close();
    if (ED.row) {
      const r = ED.row;
      if (r.title === title && r.time === time && r.note === note && r.emoji === ED.emoji && r.color === color) return;
      save([{ ...r, title, time, note, emoji: ED.emoji, color, source: r.source === 'auto' ? 'edited' : r.source }]);
    } else {
      save([...ED.days].sort().map(d => ({
        id: `${S.kid}-${d}-c${Math.random().toString(36).slice(2, 8)}`, kid: S.kid, date: d, time, end: '',
        emoji: ED.emoji, title, kind: 'custom', color, source: 'custom', done: '', note,
      })));
    }
  });
}

// ---------- print ----------
// Scale the type so the week fills one Letter landscape page (7.9in of
// height inside the margins): grow a light week, shrink a busy one. Chrome
// lays text out up to ~8% taller for print than on screen, so aim for 7.0in.
function prepPrint() {
  const root = document.documentElement, sheet = $('sheet'), target = 7.0 * 96;
  root.classList.add('pp');
  const days = [...document.querySelectorAll('#week .day')];
  const fits = fs => {
    root.style.setProperty('--fs', fs.toFixed(3));
    return sheet.scrollHeight <= target && days.every(d => d.scrollWidth <= d.clientWidth + 1);
  };
  let lo = 0.5, hi = 1.3;
  if (fits(hi)) return;
  if (!fits(lo)) return;
  for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  fits(lo);
}
const endPrint = () => document.documentElement.classList.remove('pp');
window.__kw = { prepPrint, endPrint, state: S };

// ---------- navigation ----------
// The week a plain link opens: this week, or next week on Saturday and Sunday.
function defaultMonday() {
  const t = today(), wd = weekday(t);
  return wd === 'Sat' || wd === 'Sun' ? addDays(mondayOf(t), 7) : mondayOf(t);
}

// The address bar names the week and kid only when they are not the defaults,
// so on the usual view it reads ".../kid-week/#k=…": a bookmark that always
// opens the current week, ready to edit.
function setUrl() {
  const u = new URL(location.href);
  if (S.monday === defaultMonday()) u.searchParams.delete('week'); else u.searchParams.set('week', S.monday);
  if (!S.kid || S.kid === (S.settings.kids[0] || {}).id) u.searchParams.delete('kid'); else u.searchParams.set('kid', S.kid);
  // The edit key stays in the address bar, so copying it gives an edit link.
  history.replaceState(null, '', u.pathname + u.search + (S.key && !S.demo ? '#k=' + S.key : ''));
}
function goWeek(monday) { S.monday = monday; setUrl(); load(); }

function start() {
  const hk = /[#&]k=([\w-]+)/.exec(location.hash);
  S.demo = new URL(location.href).searchParams.has('demo');
  if (S.demo) S.key = null; // the demo never uses or shows this device's edit key
  else if (hk) { S.key = hk[1]; store.set('kw:key', S.key); }
  else S.key = store.get('kw:key');
  if (!S.demo) try { UNDO = JSON.parse(store.get('kw:undo') || '[]'); } catch { UNDO = []; }
  const u = new URL(location.href), t = today(), wd = weekday(t);
  const week = u.searchParams.get('week');
  S.monday = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? mondayOf(week) : defaultMonday();
  S.kid = S.demo ? null : u.searchParams.get('kid') || null; // the demo shows the first kid
  $('prev').onclick = () => goWeek(addDays(S.monday, -7));
  $('next').onclick = () => goWeek(addDays(S.monday, 7));
  $('thisw').onclick = () => goWeek(mondayOf(today()));
  $('nextw').onclick = () => goWeek(addDays(mondayOf(today()), 7));
  $('refresh').onclick = () => refresh(false);
  $('undo').onclick = undo;
  $('print').onclick = () => { prepPrint(); window.print(); };
  addEventListener('beforeprint', () => { if (!document.documentElement.classList.contains('pp')) prepPrint(); });
  addEventListener('afterprint', endPrint);
  wireEditor();
  wireGoals();
  $('lgClose').onclick = () => $('lg').close();
  wireDrag();
  setUrl();
  load();
}
start();
