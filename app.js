// app.js: the weekly page. Reads the Sheet (anyone with the link can view),
// edits and refreshes through the family's Google Apps Script (needs the edit
// key), and prints the week on one Letter landscape page.
import { CONFIG } from './config.js';
import { buildWeek, readSettings, mondayOf, weekDates, addDays, weekday, fmtTime, sortItems, mergeAuto } from './rules.js';
import { dress, emojiFor, colorFor, colorPair, COLORS, EMOJI_CHOICES, weatherEmoji } from './look.js';

const $ = id => document.getElementById(id);
const STRIP = ['out', 'after', 'pickup', 'home'];
const CHIP = ['badge', 'noschool'];
const S = { rows: [], settings: { global: {}, kids: [] }, kid: null, monday: null, items: [], weather: {}, key: null, backend: '', school: null, busy: false };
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
      const [emoji, words] = weatherEmoji(d.weather_code[i]);
      S.weather[day] = { emoji, words, hi: Math.round(d.temperature_2m_max[i]), lo: Math.round(d.temperature_2m_min[i]) };
    });
  } catch { /* no weather is fine */ }
}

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
    status(S.key ? '' : 'View only');
  } catch (e) {
    const c = JSON.parse(store.get(cacheKey) || 'null');
    if (c) { S.rows = c.settingsRows; S.items = c.items; status('Showing the copy saved on this device', true); }
    else status('Could not load the schedule: ' + e.message, true);
  }
  applySettings();
  render();
  loadWeather().then(render);
  if (S.key && S.backend && !S.items.length) refresh(true);
}

function applySettings() {
  S.settings = readSettings(S.rows);
  S.backend = S.settings.global.backend_url || '';
  if (!S.kid || !S.settings.kids.some(k => k.id === S.kid)) S.kid = (S.settings.kids[0] || {}).id;
}

// ---------- data out ----------
const range = () => ({ from: S.monday, to: addDays(S.monday, 6) });

async function save(upserts, deletes = []) {
  busy(true, 'Saving…');
  try {
    const res = await api('save', { upserts, deletes, ...range() });
    S.items = res.items; render(); status('Saved ✓');
  } catch (e) { status('Not saved: ' + e.message, true); toast('Not saved'); await load(); }
  finally { busy(false); }
}

async function refresh(first) {
  if (!S.key || !S.backend || S.busy) return;
  busy(true, first ? 'Filling in the week from the calendars…' : 'Checking the calendars…');
  try {
    const { from, to } = range();
    const [ev, saved, school] = await Promise.all([
      api('events', { from: addDays(from, -1), to: addDays(to, 1) }),
      api('read', range()),
      loadSchool(),
    ]);
    const autos = buildWeek({ settings: S.settings, events: ev.events, schoolDates: school, monday: S.monday }).map(dress);
    const rows = mergeAuto(saved.items, autos);
    const touchUps = saved.items.filter(r => r.source !== 'auto' && (!r.emoji || !r.color)).map(dress);
    const res = await api('replaceAuto', { kids: S.settings.kids.map(k => k.id), rows, upserts: touchUps, ...range() });
    S.items = res.items;
    render();
    const calName = c => c === 'parent' ? 'your own calendar' : (S.settings.kids.find(k => k.id === c) || {}).name || c;
    let warn = (ev.warnings || []).map(w => calName(w.cal)).join(', ');
    if (warn) warn = `Updated, but could not read: ${warn}`;
    // A Google script older than version 2 ignores parent_calendars.
    else if (S.settings.global.parent_calendars && !(ev.version >= 2)) warn = 'Updated, but your own calendar is not read yet: update the Google script (README, step "Updating the script")';
    status(warn || 'Updated from the calendars ✓', !!warn);
    toast(first ? 'Week filled in' : 'Updated');
  } catch (e) { status('Refresh failed: ' + e.message, true); }
  finally { busy(false); }
}

function busy(on, msg) {
  S.busy = on;
  if (msg) status(msg);
  $('refresh').disabled = on || !S.backend;
}

// ---------- render ----------
function render() {
  const kid = S.settings.kids.find(k => k.id === S.kid) || { name: 'Kid' };
  document.documentElement.style.setProperty('--accent', kid.color || '#6C3FD1');
  const title = `${kid.name || kid.id}'s week`;
  $('title').textContent = title; $('ptitle').textContent = title; document.title = title;
  const end = addDays(S.monday, 6);
  const rng = S.monday.slice(5, 7) === end.slice(5, 7) ? `${md(S.monday)} – ${+end.slice(8)}` : `${md(S.monday)} – ${md(end)}`;
  $('range').textContent = rng; $('prange').textContent = rng + ', ' + end.slice(0, 4);
  $('pmot').textContent = 'Tick it when it\'s done! ✓';

  $('kids').replaceChildren(...S.settings.kids.map(k => h('button', {
    class: 'pill', 'aria-pressed': String(k.id === S.kid), text: k.name || k.id,
    onclick: () => { S.kid = k.id; setUrl(); render(); },
  })));

  const canEdit = !!(S.key && S.backend);
  $('refresh').hidden = !S.key; $('refresh').disabled = S.busy || !S.backend;
  const bn = S.key && !S.backend ? 'Editing and Refresh turn on once the Google script is set up (see the setup steps).' : '';
  $('banner').hidden = !bn; $('bannerText').textContent = bn;

  const t = today();
  $('week').replaceChildren(...weekDates(S.monday).map(d => dayCard(d, d === t, canEdit)));
  renderTrack(kid, canEdit);
  const stamps = S.items.filter(r => r.kid === S.kid).map(r => r.updated).filter(Boolean).sort();
  $('foot').textContent = stamps.length ? `Built from the family calendars. Last change ${new Date(stamps.at(-1)).toLocaleString('en-US', { timeZone: CONFIG.tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.` : '';
}

function dayCard(d, isToday, canEdit) {
  const mine = S.items.filter(r => r.kid === S.kid && r.date === d);
  const rows = mine.filter(r => r.source !== 'hidden').map(dress).sort(sortItems);
  const hidden = mine.filter(r => r.source === 'hidden');
  const wd = weekday(d), w = S.weather[d];
  const by = k => rows.find(r => r.kind === k);

  const card = h('section', { class: 'day' + (isToday ? ' today' : ''), 'aria-label': `${wd} ${md(d)}`, 'data-date': d },
    h('div', { class: 'dh', style: `background:var(--${wd.toLowerCase()})` },
      h('span', { class: 'dn', text: wd }), h('span', { class: 'dd', text: md(d) }),
      w ? h('span', { class: 'wx', title: w.words }, h('b', { class: 'ej', text: w.emoji }), `${w.hi}°/${w.lo}°`) : null));

  const chips = rows.filter(r => CHIP.includes(r.kind));
  if (chips.length) card.append(h('div', { class: 'chips' }, chips.map(r => {
    const [bg, ink] = colorPair(r.color);
    return h('button', { class: 'chip', style: `background:${bg};color:${ink}`, onclick: () => canEdit && openEditor(r) }, h('span', { class: 'ej', text: r.emoji }), ' ' + r.title);
  })));

  if (STRIP.some(by)) {
    const cell = (r, label) => r ? h('button', { onclick: () => canEdit && openEditor(r), title: r.note || '' },
      h('span', { class: 'ej', text: r.emoji }), h('span', { class: 'k', text: label }), h('span', { class: 'v', text: r.time ? fmtTime(r.time) : (r.kind === 'after' ? '' : '?') })) : h('span');
    const after = by('after'), home = by('home');
    const why = [after && after.note, home && home.note && `Home ${home.note}`].filter(Boolean).join(' · ');
    card.append(h('div', { class: 'strip' },
      cell(by('out'), by('out')?.title === 'Out early' ? 'Out early' : 'Out'),
      after ? h('button', { onclick: () => canEdit && openEditor(after) }, h('span', { class: 'ej', text: after.emoji }), h('span', { class: 'v', text: after.title })) : h('span'),
      cell(by('pickup'), 'Pickup'), cell(home, 'Home'),
      why ? h('span', { class: 'why', text: why }) : null));
  }

  card.append(h('ul', { class: 'items' }, rows.filter(r => !STRIP.includes(r.kind) && !CHIP.includes(r.kind)).map(r => itemRow(r, canEdit))));

  if (canEdit) card.append(h('div', { class: 'addrow' },
    h('button', { class: 'add', onclick: () => openEditor(null, d) }, '+ Add'),
    hidden.length ? h('button', { class: 'hid', onclick: () => save(hidden.map(r => ({ ...r, source: 'auto' }))) }, `Show ${hidden.length} removed`) : null));
  return card;
}

function itemRow(r, canEdit) {
  const [bg, ink] = colorPair(r.color);
  const done = !!r.done;
  return h('li', { class: 'it' + (done ? ' done' : ''), style: `background:${bg};color:${ink}` },
    h('button', {
      class: 'tick', 'aria-pressed': String(done), 'aria-label': (done ? 'Done: ' : 'Not done: ') + r.title, disabled: !canEdit,
      onclick: () => save([{ ...r, done: done ? '' : '1' }]),
    }),
    h('button', { class: 'body', onclick: () => canEdit && openEditor(r), title: canEdit ? 'Change' : '' },
      h('span', { class: 'em', text: r.emoji }),
      r.time ? h('span', { class: 'tm', text: fmtTime(r.time) }) : null,
      r.time && r.end ? h('span', { class: 'te', text: 'to ' + fmtTime(r.end) }) : null,
      h('span', { class: 'tt', text: r.title }),
      r.note ? h('span', { class: 'nt', text: r.note }) : null));
}

function renderTrack(kid, canEdit) {
  const mine = S.items.filter(r => r.kid === S.kid && r.source !== 'hidden');
  const goals = [];
  const box = (r, label) => h('span', { class: 'box' + (r.done ? ' on' : ''), title: r.title, text: r.done ? '✓ ' + label : label });
  const writing = mine.filter(r => r.kind === 'writing').sort((a, b) => a.date < b.date ? -1 : 1);
  if (+kid.writing_min_week > 0 || writing.length)
    goals.push(h('div', { class: 'goal' }, '✏️ Writing', writing.map(r => box(r, weekday(r.date))), h('span', { text: `= ${kid.writing_min_week || '?'} min` })));
  const vt = mine.filter(r => r.kind === 'vt').sort((a, b) => a.date < b.date ? -1 : 1);
  if (+kid.vt_days_week > 0 || vt.length)
    goals.push(h('div', { class: 'goal' }, '👀 Vision therapy', vt.map(r => box(r, weekday(r.date))), h('span', { text: `${kid.vt_days_week || vt.length} days` })));
  $('track').hidden = !goals.length;
  $('track').replaceChildren(h('h2', { text: 'This week\'s goals' }), ...goals);
}

// ---------- editor ----------
const ED = { row: null, date: null, emoji: '', color: '', picked: false, days: new Set() };

function openEditor(row, date) {
  if (!S.key || !S.backend) return;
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
  $('edReset').onclick = async () => { const r = ED.row; $('ed').close(); await save([], [r.id]); refresh(); };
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
function setUrl() {
  const u = new URL(location.href);
  u.searchParams.set('week', S.monday); u.searchParams.set('kid', S.kid || '');
  history.replaceState(null, '', u.pathname + u.search);
}
function goWeek(monday) { S.monday = monday; setUrl(); load(); }

function start() {
  const hk = /[#&]k=([\w-]+)/.exec(location.hash);
  if (hk) { S.key = hk[1]; store.set('kw:key', S.key); history.replaceState(null, '', location.pathname + location.search); }
  else S.key = store.get('kw:key');
  const u = new URL(location.href), t = today(), wd = weekday(t);
  const week = u.searchParams.get('week');
  S.monday = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? mondayOf(week) : (wd === 'Sat' || wd === 'Sun' ? addDays(mondayOf(t), 7) : mondayOf(t));
  S.kid = u.searchParams.get('kid') || null;
  $('prev').onclick = () => goWeek(addDays(S.monday, -7));
  $('next').onclick = () => goWeek(addDays(S.monday, 7));
  $('thisw').onclick = () => goWeek(mondayOf(today()));
  $('nextw').onclick = () => goWeek(addDays(mondayOf(today()), 7));
  $('refresh').onclick = () => refresh(false);
  $('print').onclick = () => { prepPrint(); window.print(); };
  addEventListener('beforeprint', () => { if (!document.documentElement.classList.contains('pp')) prepPrint(); });
  addEventListener('afterprint', endPrint);
  wireEditor();
  load();
}
start();
