// End-to-end check of the page in Chromium: the real page and the real
// Code.gs (in Node, behind fake Google services), with Google's servers,
// the weather and the school calendar answered locally.
//   node tests/page_check.mjs [outdir]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { SETTINGS, EVENTS, SCHOOL } from './fixtures.mjs';

let chromium;
// PW_MODULE: path to another Playwright install's index.mjs, if this repo has none.
({ chromium } = await import(process.env.PW_MODULE || 'playwright'));

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = process.argv[2] || path.join(ROOT, 'tests', 'out');
fs.mkdirSync(OUT, { recursive: true });
const BACKEND = 'https://script.google.com/macros/s/TEST/exec';
const fails = [];
let backendHits = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };

// ---- fake Google: Sheet tabs + Code.gs ----
const tabs = {
  Settings: [['kid', 'key', 'value', 'note'], ...SETTINGS.map(r => [r.kid, r.key, r.value, '']), ['*', 'backend_url', BACKEND, '']],
  Items: [['id', 'kid', 'date', 'time', 'end', 'emoji', 'title', 'kind', 'color', 'source', 'done', 'note', 'updated']],
};
const sheet = name => ({
  getDataRange: () => ({ getDisplayValues: () => tabs[name].filter((r, i) => i === 0 || r.some(v => v !== '' && v != null)).map(r => r.map(v => v == null ? '' : String(v))) }),
  getLastRow: () => tabs[name].length,
  getRange: (row, col, nr, nc) => ({
    setValues: v => { for (let i = 0; i < nr; i++) { tabs[name][row - 1 + i] = tabs[name][row - 1 + i] || []; for (let j = 0; j < nc; j++) tabs[name][row - 1 + i][col - 1 + j] = v[i][j]; } },
    clearContent: () => { for (let i = 0; i < nr; i++) if (tabs[name][row - 1 + i]) tabs[name][row - 1 + i] = tabs[name][row - 1 + i].map(() => ''); },
    setNumberFormat: () => {},
  }),
});
const props = { EDIT_KEY: 'testkey123' };
const calendarItems = id => {
  const cal = { 'care@example.com': 'caretaker', 'ada@example.com': 'ada', 'bo@example.com': 'bo' }[id];
  return { timeZone: 'America/Los_Angeles', items: EVENTS.filter(e => e.cal === cal).map(e => ({ status: 'confirmed', summary: e.title, iCalUID: 'uid-' + e.title, start: e.allDay ? { date: e.start } : { dateTime: e.start, timeZone: e.tz }, end: e.allDay ? { date: e.end } : { dateTime: e.end } })) };
};
const ctx = {
  SpreadsheetApp: { openById: () => ({ getSheetByName: n => tabs[n] ? sheet(n) : null, insertSheet: n => { tabs[n] = []; return sheet(n); } }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ setMimeType: () => s }) },
  Session: { getScriptTimeZone: () => 'America/Los_Angeles' },
  Utilities: { parseDate: s => new Date(s + 'T00:00:00-08:00'), getUuid: () => 'x' },
  Calendar: { Events: { list: id => calendarItems(id) }, CalendarList: { list: () => ({ items: [] }) } },
  Logger: { log() {} },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script', 'Code.gs'), 'utf8'), ctx);

const csv = rows => rows.map(r => r.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\n');
function gviz(url) {
  const u = new URL(url), name = u.searchParams.get('sheet'), tq = u.searchParams.get('tq') || '';
  const rows = (tabs[name] || []).filter((r, i) => i === 0 || r.some(v => v !== '' && v != null));
  const m = /C >= '([\d-]+)' and C <= '([\d-]+)'/.exec(tq);
  return csv([rows[0], ...rows.slice(1).filter(r => !m || (r[2] >= m[1] && r[2] <= m[2]))]);
}
const weather = url => {
  const u = new URL(url), out = { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [] };
  for (let d = u.searchParams.get('start_date'), i = 0; d <= u.searchParams.get('end_date'); i++) {
    out.time.push(d); out.weather_code.push([0, 3, 61, 2, 1, 80, 45][i % 7]); out.temperature_2m_max.push(60 + i); out.temperature_2m_min.push(45 + i);
    const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10);
  }
  return JSON.stringify({ daily: out });
};

// ---- static server for the repo ----
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    const idx = path.join(p, 'index.html');
    if (fs.existsSync(idx)) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(fs.readFileSync(idx)); }
    res.writeHead(404); return res.end();
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  res.end(fs.readFileSync(p));
});
await new Promise(r => server.listen(0, r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

async function page(browser, opts = {}) {
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1440, height: 900 }, deviceScaleFactor: 1, timezoneId: 'America/Los_Angeles', isMobile: !!opts.mobile, hasTouch: !!opts.mobile });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (url.endsWith('emoji-index.json')) return new Promise(r => setTimeout(r, opts.slowIndex || 0)).then(() => route.continue());
    if (url.startsWith(BASE) || url.startsWith('data:')) return route.continue();
    if (url.includes('docs.google.com/spreadsheets')) return route.fulfill({ status: 200, contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' }, body: gviz(url) });
    if (url.startsWith(BACKEND)) {
      backendHits++;
      const body = ctx.doPost({ postData: { contents: route.request().postData() || '{}' } });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
    }
    if (url.includes('api.open-meteo.com')) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: weather(url) });
    if (url.includes('important-dates/data.json')) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ events: SCHOOL }) });
    if (url.includes('fonts.g')) return route.fulfill({ status: 200, body: '' });
    return route.abort();
  });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(String(e)));
  p.on('console', m => { if (m.type() === 'error' && !/fonts/.test(m.text())) errors.push(m.text()); });
  await p.goto(BASE + 'index.html?week=2026-12-14&kid=ada' + (opts.key ? '#k=' + opts.key : ''));
  return { p, context, errors };
}

const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
try {
  // 1. Edit link, empty week: the page fills it in from the calendars.
  const { p, errors } = await page(browser, { key: 'testkey123', slowIndex: 1500 });
  await p.waitForFunction(() => document.querySelectorAll('.day').length === 7 && document.querySelector('.strip'), null, { timeout: 15000 });
  await p.waitForFunction(() => /Updated|filled/i.test(document.getElementById('status').textContent + document.getElementById('toast').textContent), null, { timeout: 15000 }).catch(() => {});
  const mon = await p.locator('.day[data-date="2026-12-14"]').innerText();
  check(/Pickup\s*4:00 pm/.test(mon) && /Home\s*4:30 pm/.test(mon), 'Monday strip: pickup 4:00, home 4:30');
  check(/after\s*School/.test(mon), 'Monday: home after School');
  check(/Share/.test(await p.locator('.day[data-date="2026-12-14"] .dh').innerText()), 'Monday header shows Share (day)');
  check(/Clean ears/.test(mon) && /Take medicine/.test(mon), 'Monday routines shown');
  check(!/Wake up|Bedtime/.test(await p.locator('#week').innerText()), 'no Wake up or Bedtime items');
  const wed = await p.locator('.day[data-date="2026-12-16"]').innerText();
  check(/after\s*Bo's swim/.test(wed), 'Wednesday explains the later home time');
  check(/No school\s*Weekend/.test(await p.locator('.day[data-date="2026-12-19"] .strip').innerText()), 'Saturday: a No school box in the same place');
  check(await p.locator('.track .box').count() === 7, 'goal boxes: 2 writing + 5 vision therapy');
  check(await p.locator('.day[data-date="2026-12-14"] .wx svg').count() === 1 && /60°\s*\/45°/.test(mon), 'weather icon and high/low on the day card');
  const rain = await p.locator('.day[data-date="2026-12-16"] .wx svg').evaluate(svg => ({ drops: svg.querySelectorAll('path[fill="#1565E0"]').length, puddle: svg.querySelectorAll('ellipse').length }));
  check(rain.drops === 3 && rain.puddle >= 1, `rain: three drops and a puddle (${rain.drops}, ${rain.puddle})`);
  const lineUp = await p.evaluate(() => {
    const days = [...document.querySelectorAll('#week .day')];
    const spread = f => { const v = days.map(f); return Math.max(...v) - Math.min(...v); };
    return { head: spread(d => d.querySelector('.dh').getBoundingClientRect().height), box: spread(d => d.querySelector('.strip').getBoundingClientRect().height),
      list: spread(d => d.querySelector('ul.items').getBoundingClientRect().top) };
  });
  check(lineUp.head < 1 && lineUp.box < 1 && lineUp.list < 1, `headers, school boxes and lists line up across the week (${JSON.stringify(lineUp)})`);
  check(/Ada's week/.test(await p.locator('h1#title').innerText()), 'title uses the kid name from Settings');
  await p.screenshot({ path: path.join(OUT, 'desktop.png'), fullPage: true });

  // 2. Add a custom item on Tuesday and Thursday.
  await p.locator('.day[data-date="2026-12-15"] .add').click();
  await p.fill('#edWhat', 'Pack for trip');
  check((await p.locator('#edEmoji').innerText()).trim() === '🎒', 'emoji picked from the words');
  await p.locator('#edDays button', { hasText: 'Thu' }).click();
  await p.locator('#edSave').click();
  await p.waitForFunction(() => document.querySelectorAll('.tt').length && [...document.querySelectorAll('.tt')].filter(e => e.textContent === 'Pack for trip').length === 2, null, { timeout: 10000 });
  check(tabs.Items.filter(r => r[6] === 'Pack for trip' && r[9] === 'custom').length === 2, 'custom item saved on two days');

  // 3. Change Monday's ear-cleaning time; Refresh keeps the change.
  await p.locator('.day[data-date="2026-12-14"] .it .body', { hasText: 'Clean ears' }).click();
  await p.fill('#edTime', '07:15');
  await p.locator('#edSave').click();
  await p.waitForFunction(() => /7:15 am/.test(document.querySelector('.day[data-date="2026-12-14"]').innerText), null, { timeout: 10000 });
  await p.locator('#refresh').click();
  await p.waitForFunction(() => /Updated from the calendars/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
  check(/7:15 am/.test(await p.locator('.day[data-date="2026-12-14"]').innerText()), 'edited time survives Refresh');
  check(tabs.Items.filter(r => r[6] === 'Pack for trip').length === 2, 'custom items survive Refresh');

  // 3b. Drag Monday's writing to Wednesday: it lands after school, on a quarter hour.
  const itemRow = id => tabs.Items.find(r => r[0] === id);
  const settle = () => p.waitForFunction(() => !/Saving/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
  const drag = async (from, to, steps = 12) => {
    await p.mouse.move(from.x, from.y); await p.mouse.down();
    for (let i = 1; i <= steps; i++) await p.mouse.move(from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps);
    await p.mouse.up();
  };
  const centre = async loc => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  check(await p.locator('.it.dr').count() > 0 && await p.locator('.it.dr', { hasText: 'appointment' }).count() === 0, 'goals can be dragged; calendar appointments cannot');
  const wr = p.locator('[data-id="ada-2026-12-14-writing"] .body');
  const wedItems = await p.locator('.day[data-date="2026-12-16"] ul.items > .it').all();
  const a = await wedItems[0].boundingBox(), b = await wedItems.at(-1).boundingBox();
  await drag(await centre(wr), { x: a.x + a.width / 2, y: (a.y + a.height + b.y) / 2 });
  await p.waitForFunction(() => document.querySelector('.day[data-date="2026-12-16"] [data-id="ada-2026-12-14-writing"]'), null, { timeout: 10000 });
  await settle();
  let moved = itemRow('ada-2026-12-14-writing');
  check(moved && moved[2] === '2026-12-16' && /^1[7-9]:(00|15|30|45)$/.test(moved[3]) && moved[9] === 'edited', `dragged to Wednesday, after school, on a quarter hour (${moved && moved.slice(2, 4)}, ${moved && moved[9]})`);
  const wedAt = moved[3];
  check(await p.locator('.day[data-date="2026-12-14"] [data-id="ada-2026-12-14-writing"]').count() === 0, 'gone from Monday');
  check(/Wed/.test(await p.locator('.track .goal', { hasText: 'Writing' }).innerText()), 'the goal boxes follow it to Wednesday');
  // Drag it down Wednesday's list, past 5 pm: it stays on a quarter hour.
  const wr2 = p.locator('.day[data-date="2026-12-16"] [data-id="ada-2026-12-14-writing"] .body');
  const med = await p.locator('.day[data-date="2026-12-16"] .it', { hasText: 'Take medicine' }).boundingBox();
  const c2 = await centre(wr2);
  await drag(c2, { x: c2.x, y: med.y - 4 });
  await settle();
  moved = itemRow('ada-2026-12-14-writing');
  check(moved[2] === '2026-12-16' && /^(1[7-9]):(00|15|30|45)$/.test(moved[3]) && moved[3] > wedAt, `slid later on Wednesday, on a quarter hour (${wedAt} to ${moved[3]})`);
  // Stretch its end: whole quarter hours, after the start.
  const rs = p.locator('.day[data-date="2026-12-16"] [data-id="ada-2026-12-14-writing"] .rs');
  const c3 = await centre(rs);
  await drag(c3, { x: c3.x, y: c3.y + 30 }, 6);
  await settle();
  moved = itemRow('ada-2026-12-14-writing');
  check(/^\d\d:(00|15|30|45)$/.test(moved[4]) && moved[4] > moved[3], `end stretched to a quarter hour (${moved[3]} to ${moved[4]})`);
  check(!(await p.locator('#ed').evaluate(d => d.open)), 'a drag does not open the editor');

  // 3b'. Undo: back step by step (the stretch, then the slide).
  check(/#k=testkey123$/.test(p.url()), `the address bar keeps the edit key, so a copied link can edit (${p.url().split('/').pop()})`);
  const bm = await page(browser, { key: 'testkey123' });
  await bm.p.goto(BASE + '#k=testkey123');
  await bm.p.waitForFunction(() => document.querySelectorAll('.day').length === 7, null, { timeout: 15000 });
  await bm.p.waitForTimeout(500);
  check(/\/#k=testkey123$/.test(bm.p.url()), `on the current week the address is the plain edit link, good to bookmark (${bm.p.url().replace(BASE, '/')})`);
  await bm.context.close();
  const endNow = itemRow('ada-2026-12-14-writing')[4], timeNow = itemRow('ada-2026-12-14-writing')[3];
  await p.locator('#undo').click(); await settle(); await p.waitForTimeout(300);
  check(itemRow('ada-2026-12-14-writing')[4] !== endNow && itemRow('ada-2026-12-14-writing')[3] === timeNow, `Undo takes back the stretched end (${endNow} to ${itemRow('ada-2026-12-14-writing')[4]})`);
  await p.locator('#undo').click(); await settle(); await p.waitForTimeout(300);
  check(itemRow('ada-2026-12-14-writing')[3] === wedAt, `Undo again takes back the slide (${itemRow('ada-2026-12-14-writing')[3]})`);

  // 3c. A new goal: on the week at once with a capybara, then its own icon.
  await p.locator('.addgoal').click();
  await p.fill('#gdWhat', 'Practice piano');
  await p.selectOption('#gdTimes', '3');
  await p.selectOption('#gdMin', '15');
  await p.locator('#gdSave').click();
  await p.waitForFunction(() => [...document.querySelectorAll('#week .it')].filter(e => /Practice piano/.test(e.textContent)).length === 3, null, { timeout: 5000 });
  const firstLook = await p.locator('#week .it', { hasText: 'Practice piano' }).first().locator('.em').innerText();
  check(firstLook === '🦫', `new goal shows a capybara first (${firstLook})`);
  await p.waitForFunction(() => [...document.querySelectorAll('#week .it')].filter(e => /Practice piano/.test(e.textContent)).every(e => e.querySelector('.em').textContent === '🎹'), null, { timeout: 10000 });
  await settle();
  const def = tabs.Items.find(r => r[7] === 'goaldef' && r[6] === 'Practice piano');
  const times = tabs.Items.filter(r => r[7] === 'goal' && r[6] === 'Practice piano');
  check(def && def[5] === '🎹' && times.length === 3 && times.every(r => r[5] === '🎹'), 'the icon job swapped in 🎹 everywhere, and saved it');
  check(new Set(times.map(r => r[2])).size === 3 && times.every(r => /:(00|15|30|45)$/.test(r[3]) && r[4] > r[3]), `three different days, quarter hours, 15 minutes each (${times.map(r => r[2].slice(8) + ' ' + r[3] + '-' + r[4]).join(', ')})`);
  check(times.every(r => !['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'].includes(r[2]) || r[3] >= '16:00'), 'never during school');
  check(/Practice piano/.test(await p.locator('.track').innerText()) && await p.locator('.track .goal', { hasText: 'Practice piano' }).locator('.box').count() === 3, 'the goal is listed with its boxes');
  await p.locator('.addgoal').click();
  await p.fill('#gdWhat', 'Learn a cartwheel');
  await p.selectOption('#gdTimes', '2');
  await p.locator('#gdSave').click();
  await p.waitForFunction(() => /🤸/.test(document.querySelector('.track').textContent), null, { timeout: 10000 }).catch(() => {});
  check(/🤸/.test(await p.locator('.track').innerText()), 'a goal the word list lacks finds its icon in the emoji index (🤸)');
  await settle();
  p.once('dialog', d => d.accept());
  await p.locator('.goal', { hasText: 'Learn a cartwheel' }).locator('.gx').click();
  await p.waitForFunction(() => !/cartwheel/.test(document.querySelector('.track').textContent), null, { timeout: 10000 });
  await settle();
  check(!tabs.Items.some(r => /cartwheel/i.test(r[6] || '')) && !/cartwheel/i.test(await p.locator('#week').innerText()), 'the × removes a goal and its times');
  await p.locator('#undo').click(); await settle();
  await p.waitForFunction(() => /cartwheel/.test(document.querySelector('.track').textContent), null, { timeout: 10000 }).catch(() => {});
  check(tabs.Items.filter(r => /cartwheel/i.test(r[6] || '')).length === 3, 'Undo brings a removed goal back with its times');

  // 3d. Google Calendar wins: change an appointment here, then in the calendar.
  const eyeLi = p.locator('.day[data-date="2026-12-17"] .it', { hasText: 'appointment' });
  await eyeLi.locator('.body').click();
  await p.fill('#edTime', '17:15');
  await p.locator('#edSave').click();
  await p.waitForFunction(() => /5:15 pm/.test(document.querySelector('.day[data-date="2026-12-17"]').innerText), null, { timeout: 10000 });
  await settle();
  const eyeId = await eyeLi.getAttribute('data-id');
  check(/\|17:00\|17:45\|/.test(itemRow(eyeId)[13] || ''), `an edited appointment keeps what the calendar said (${itemRow(eyeId)[13]})`);
  await p.locator('#refresh').click();
  await p.waitForFunction(() => /Updated from the calendars/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
  check(itemRow(eyeId)[3] === '17:15', 'calendar unchanged: the change made here stands');
  const eyeEv = EVENTS.find(e => e.title === 'Ada eye');
  const eyeWas = { ...eyeEv };
  Object.assign(eyeEv, { start: '2026-12-17T17:30:00-08:00', end: '2026-12-17T18:15:00-08:00' });
  await p.locator('#refresh').click();
  await p.waitForFunction(() => /change from Google Calendar/.test(document.getElementById('status').textContent), null, { timeout: 15000 }).catch(() => {});
  check(itemRow(eyeId)[3] === '17:30' && itemRow(eyeId)[9] === 'auto', `calendar changed it: the calendar's 5:30 wins (${itemRow(eyeId)[3]}, ${itemRow(eyeId)[9]})`);
  check(/Changed by Google Calendar/.test(await p.locator(`[data-id="${eyeId}"]`).innerText()), 'the item says it was changed by Google Calendar');
  await p.locator(`[data-id="${eyeId}"] .lgi`).click();
  const logText = await p.locator('#lgList').innerText();
  check(/Overwritten by Google Calendar\. You had 5:15 pm–5:45 pm/.test(logText) && /5:30 pm–6:15 pm/.test(logText), 'the 📜 log shows what was lost and what the calendar says now');
  await p.locator('#lgClose').click();
  check(await p.locator('.day[data-date="2026-12-17"] .logs').count() === 1, 'the day shows a 📜 button too');
  Object.assign(eyeEv, eyeWas);

  // 4. Tick something.
  await p.locator('.day[data-date="2026-12-14"] .it', { hasText: 'Clean ears' }).locator('.tick').click();
  await p.waitForFunction(() => document.querySelector('.day[data-date="2026-12-14"] .it.done'), null, { timeout: 10000 });
  check(true, 'tick saved');

  // 5. Print: one Letter landscape page.
  await p.evaluate(() => window.__kw.prepPrint());
  await p.emulateMedia({ media: 'print' });
  const pdf = await p.pdf({ format: 'Letter', landscape: true, printBackground: true, preferCSSPageSize: true });
  fs.writeFileSync(path.join(OUT, 'print.pdf'), pdf);
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  const fsVar = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fs'));
  check(pages === 1, `print is one page (got ${pages}, scale ${fsVar})`);
  const clipped = await p.evaluate(() => [...document.querySelectorAll('#week .day')].filter(d => d.scrollWidth > d.clientWidth + 1).map(d => d.dataset.date));
  check(!clipped.length, 'print: nothing wider than its day column' + (clipped.length ? ': ' + clipped.join(', ') : ''));
  const overlap = await p.evaluate(() => [...document.querySelectorAll('.strip .sr')].filter(b => {
    const s = [...b.children].map(c => c.getBoundingClientRect()).filter(r => r.width);
    return s.some((r, i) => s.some((q, j) => j > i && r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1));
  }).length);
  check(!overlap, `print: no overlapping words in the school box (${overlap})`);
  const squeezed = await p.evaluate(() => [...document.querySelectorAll('.strip .ha .k')].filter(k => k.scrollWidth > k.clientWidth + 1).length);
  check(!squeezed, `print: the "after" label is never squeezed (${squeezed})`);
  await p.setViewportSize({ width: 1056, height: 816 });
  await p.screenshot({ path: path.join(OUT, 'print-view.png') });
  await p.emulateMedia({ media: 'screen' });
  await p.evaluate(() => window.__kw.endPrint());
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

  // 6. Phone, view only (no key): no editing, nothing wider than the screen.
  const v = await page(browser, { viewport: { width: 390, height: 844 } });
  await v.p.waitForFunction(() => document.querySelectorAll('.day').length === 7 && document.querySelector('.strip'), null, { timeout: 15000 });
  check(await v.p.locator('.add').count() === 0, 'view only: no Add buttons');
  check(await v.p.locator('.it.dr').count() === 0 && await v.p.locator('.rs').count() === 0, 'view only: nothing to drag');
  check(await v.p.locator('#refresh').isHidden(), 'view only: no Refresh');
  check(await v.p.locator('#print').isVisible(), 'view only: Print still there');
  const wide = await v.p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(wide <= 0, `phone: no sideways scroll (${wide}px)`);
  await v.p.screenshot({ path: path.join(OUT, 'phone.png'), fullPage: false });
  await v.p.screenshot({ path: path.join(OUT, 'phone-full.png'), fullPage: true });
  await v.p.evaluate(() => window.__kw.prepPrint());
  const pdfPhone = await v.p.pdf({ format: 'Letter', landscape: true, printBackground: true, preferCSSPageSize: true });
  const pagesPhone = (pdfPhone.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  check(pagesPhone === 1, `printing from a phone is one page too (got ${pagesPhone})`);
  fs.writeFileSync(path.join(OUT, 'print-phone.pdf'), pdfPhone);
  await v.p.evaluate(() => window.__kw.endPrint());
  check(!v.errors.length, 'no page errors (view only)' + (v.errors.length ? ': ' + v.errors.join(' | ') : ''));

  // 7. A big week still prints on one page.
  await p.setViewportSize({ width: 1440, height: 900 });
  for (const d of ['2026-12-16', '2026-12-17']) {
    for (let i = 0; i < 6; i++) {
      await p.locator(`.day[data-date="${d}"] .add`).click();
      await p.fill('#edWhat', `Extra thing number ${i + 1} with a long name`);
      await p.locator('#edSave').click();
      await p.waitForFunction(n => [...document.querySelectorAll('.tt')].some(e => e.textContent === n), `Extra thing number ${i + 1} with a long name`, { timeout: 10000 });
    }
  }
  await p.evaluate(() => window.__kw.prepPrint());
  const m = () => p.evaluate(() => ['sheet', 'week', 'track', 'foot'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return `${id} ${Math.round(r.width)}x${Math.round(r.height)}`; }).join(', ') + ` scroll ${document.getElementById('sheet').scrollHeight} body ${document.body.scrollWidth}`);
  if (process.env.KW_DEBUG) console.log('screen:', await m());
  await p.emulateMedia({ media: 'print' });
  if (process.env.KW_DEBUG) console.log('print: ', await m());
  const pdf2 = await p.pdf({ format: 'Letter', landscape: true, printBackground: true, preferCSSPageSize: true });
  const pages2 = (pdf2.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  const fit2 = await p.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--fs'), document.getElementById('sheet').scrollHeight, innerWidth]);
  check(pages2 === 1, `busy week prints on one page (got ${pages2}, scale ${fit2[0]}, height ${fit2[1]}px at ${fit2[2]}px)`);
  fs.writeFileSync(path.join(OUT, 'print-busy.pdf'), pdf2);

  // 8. Phone with the edit link: hold, then drag with a finger; + Goal is there.
  const ph = await page(browser, { viewport: { width: 390, height: 844 }, key: 'testkey123', mobile: true });
  await ph.p.waitForFunction(() => document.querySelectorAll('.day').length === 7 && document.querySelector('.it.dr'), null, { timeout: 15000 });
  check(await ph.p.locator('.addgoal').isVisible(), 'phone with the edit link: + Goal is there');
  check(await ph.p.locator('.add').first().isVisible(), 'phone with the edit link: + Add is there');
  check(await ph.p.locator('.goal.rec .box').first().isHidden() && /of 5 done/.test(await ph.p.locator('.goal.rec', { hasText: 'Vision therapy' }).innerText()), 'phone: every-week goals show "x of 5 done", no day boxes');
  check(await ph.p.locator('.goal.one .box').first().isVisible(), 'phone: this week\'s own goals keep their day boxes');
  const cdp = await ph.context.newCDPSession(ph.p);
  const touch = async (type, pt) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pt ? [{ x: pt.x, y: pt.y }] : [] });
  const vt = ph.p.locator('.day[data-date="2026-12-14"] .it.dr', { hasText: 'Vision therapy' });
  await vt.scrollIntoViewIfNeeded();
  const vb = await vt.boundingBox(), med2 = await ph.p.locator('.day[data-date="2026-12-14"] .it', { hasText: 'Take medicine' }).boundingBox();
  const before = itemRow('ada-2026-12-14-vt')[3];
  const from = { x: vb.x + vb.width / 2, y: vb.y + vb.height / 2 };
  await touch('touchStart', from);
  await ph.p.waitForTimeout(450); // hold
  const toY = med2.y + 2;
  for (let i = 1; i <= 10; i++) { await touch('touchMove', { x: from.x, y: from.y + (toY - from.y) * i / 10 }); await ph.p.waitForTimeout(16); }
  const dragging = await ph.p.evaluate(() => document.documentElement.classList.contains('dragging'));
  await touch('touchEnd');
  check(dragging, 'phone: holding an item picks it up');
  await ph.p.waitForFunction(() => !/Saving/.test(document.getElementById('status').textContent), null, { timeout: 10000 }).catch(() => {});
  await ph.p.waitForTimeout(500);
  const after = itemRow('ada-2026-12-14-vt')[3];
  check(after !== before && /:(00|15|30|45)$/.test(after), `phone: a finger drag moves it (${before} to ${after})`);
  // A quick swipe still scrolls the page.
  const y0 = await ph.p.evaluate(() => scrollY);
  const sw = await ph.p.locator('.day[data-date="2026-12-15"] .it.dr').first().boundingBox();
  await touch('touchStart', { x: sw.x + 40, y: sw.y + 10 });
  for (let i = 1; i <= 8; i++) { await touch('touchMove', { x: sw.x + 40, y: sw.y + 10 - i * 25 }); await ph.p.waitForTimeout(16); }
  await touch('touchEnd');
  await ph.p.waitForTimeout(300);
  check(await ph.p.evaluate(() => scrollY) !== y0 && !(await ph.p.evaluate(() => document.documentElement.classList.contains('dragging'))), 'phone: a quick swipe scrolls, it does not drag');
  await ph.p.screenshot({ path: path.join(OUT, 'phone-edit.png'), fullPage: true });
  check(!ph.errors.length, 'no page errors (phone, edit link)' + (ph.errors.length ? ': ' + ph.errors.join(' | ') : ''));

  // 9. Refresh on open: a week last checked over an hour ago checks again by itself.
  check(await p.locator('.foot a[href="demo/"]').count() === 1, 'the footer links to the demo');
  const old = new Date(Date.now() - 2 * 3600e3).toISOString();
  tabs.Items.forEach((r, i) => { if (i && r[9] === 'auto') r[12] = old; });
  const ro = await page(browser, { key: 'testkey123' });
  await ro.p.waitForFunction(() => /Updated from the calendars/.test(document.getElementById('status').textContent), null, { timeout: 15000 }).catch(() => {});
  check(tabs.Items.filter((r, i) => i && r[9] === 'auto').every(r => r[12] > old), 'a week last checked 2 hours ago checks the calendars again on open');
  const hitsFresh = backendHits;
  const fresh = await page(browser, { key: 'testkey123' });
  await fresh.p.waitForFunction(() => document.querySelectorAll('.day').length === 7, null, { timeout: 15000 });
  await fresh.p.waitForTimeout(1500);
  check(backendHits === hitsFresh, `a week checked just now is not checked again (${backendHits - hitsFresh} calls)`);

  // 10. The demo: Annika's week, clearly labelled; changes stay on the page.
  const sheetBefore = JSON.stringify(tabs.Items), hits0 = backendHits;
  const dm = await page(browser, { key: 'testkey123' });
  await dm.p.goto(BASE + 'demo/');
  await dm.p.waitForFunction(() => document.querySelectorAll('.day').length === 7 && document.querySelector('.it.dr'), null, { timeout: 15000 });
  check(/\?demo=1/.test(dm.p.url()) && !/#k=|testkey/.test(dm.p.url()), `demo/ opens the demo, without the edit key in the address (${dm.p.url().split('/').pop()})`);
  await dm.p.goto(BASE + 'index.html?demo=1&week=2026-12-14');
  await dm.p.waitForFunction(() => document.querySelectorAll('.day').length === 7 && document.querySelector('.it.dr'), null, { timeout: 15000 });
  check(await dm.p.locator('#demoTag').isVisible() && /Demo: this is a copy/.test(await dm.p.locator('#banner').innerText()), 'the demo is labelled DEMO, with a banner');
  check(await dm.p.locator('#kids').isHidden() && await dm.p.locator('#refresh').isHidden() && /Ada's week/.test(await dm.p.locator('#title').innerText()), "the demo shows one kid's week, no Refresh");
  const dwr = dm.p.locator('.day[data-date="2026-12-15"] .it.dr').first();
  const dwrId = await dwr.getAttribute('data-id');
  const db = await dwr.boundingBox(), dTo = await dm.p.locator('.day[data-date="2026-12-17"] ul.items').boundingBox();
  await dm.p.mouse.move(db.x + db.width / 2, db.y + db.height / 2); await dm.p.mouse.down();
  for (let i = 1; i <= 12; i++) await dm.p.mouse.move(db.x + db.width / 2 + (dTo.x + 40 - db.x - db.width / 2) * i / 12, db.y + db.height / 2 + (dTo.y + 60 - db.y - db.height / 2) * i / 12);
  if (process.env.KW_DEBUG) console.log('demo drag', dwrId, db, dTo, await dm.p.evaluate(() => document.documentElement.className));
  await dm.p.mouse.up();
  await dm.p.waitForTimeout(300);
  if (process.env.KW_DEBUG) console.log('after', await dm.p.evaluate(id => document.querySelector(`[data-id="${id}"]`)?.closest('.day')?.dataset.date, dwrId), await dm.p.textContent('#status'));
  check(await dm.p.locator(`.day[data-date="2026-12-17"] [data-id="${dwrId}"]`).count() === 1, 'demo: dragging works');
  await dm.p.locator('.addgoal').click();
  await dm.p.fill('#gdWhat', 'Practice violin');
  await dm.p.locator('#gdSave').click();
  await dm.p.waitForFunction(() => /🎻/.test(document.querySelector('.track').textContent), null, { timeout: 10000 }).catch(() => {});
  check(/🎻/.test(await dm.p.locator('.track').innerText()), 'demo: adding a goal works, icon and all');
  await dm.p.locator('#undo').click(); await dm.p.locator('#undo').click();
  await dm.p.waitForTimeout(300);
  check(!/violin/.test(await dm.p.locator('.track').innerText()) && await dm.p.locator(`.day[data-date="2026-12-15"] [data-id="${dwrId}"]`).count() === 1, 'demo: Undo works');
  check(JSON.stringify(tabs.Items) === sheetBefore && backendHits === hits0, `demo: nothing reached the Sheet or the script (${backendHits - hits0} calls)`);
  check(!dm.errors.length, 'no page errors (demo)' + (dm.errors.length ? ': ' + dm.errors.join(' | ') : ''));
  await dm.p.screenshot({ path: path.join(OUT, 'demo.png'), fullPage: true });
} finally {
  await browser.close();
  server.close();
}
console.log(fails.length ? `\n${fails.length} failed` : '\nall passed');
process.exit(fails.length ? 1 : 0);
