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
  return { timeZone: 'America/Los_Angeles', items: EVENTS.filter(e => e.cal === cal).map(e => ({ status: 'confirmed', summary: e.title, start: e.allDay ? { date: e.start } : { dateTime: e.start, timeZone: e.tz }, end: e.allDay ? { date: e.end } : { dateTime: e.end } })) };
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
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1440, height: 900 }, deviceScaleFactor: 1, timezoneId: 'America/Los_Angeles' });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(BASE) || url.startsWith('data:')) return route.continue();
    if (url.includes('docs.google.com/spreadsheets')) return route.fulfill({ status: 200, contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' }, body: gviz(url) });
    if (url.startsWith(BACKEND)) {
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
  const { p, errors } = await page(browser, { key: 'testkey123' });
  await p.waitForFunction(() => document.querySelectorAll('.day').length === 7 && document.querySelector('.strip'), null, { timeout: 15000 });
  await p.waitForFunction(() => /Updated|filled/i.test(document.getElementById('status').textContent + document.getElementById('toast').textContent), null, { timeout: 15000 }).catch(() => {});
  const mon = await p.locator('.day[data-date="2026-12-14"]').innerText();
  check(/Pickup\s*4:00 pm/.test(mon) && /Home\s*4:30 pm/.test(mon), 'Monday strip: pickup 4:00, home 4:30');
  check(/Share day/.test(mon), 'Monday shows Share day');
  check(/Clean ears/.test(mon) && /Take medicine/.test(mon) && /Bedtime/.test(mon), 'Monday routines shown');
  const wed = await p.locator('.day[data-date="2026-12-16"]').innerText();
  check(/after Bo's swim/.test(wed), 'Wednesday explains the later home time');
  check(await p.locator('.track .box').count() === 7, 'goal boxes: 2 writing + 5 vision therapy');
  check(/☀️/.test(mon) && /60°\/45°/.test(mon), 'weather on the day card');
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

  // 3. Change Monday's wake-up time; Refresh keeps the change.
  await p.locator('.day[data-date="2026-12-14"] .it .body', { hasText: 'Wake up' }).click();
  await p.fill('#edTime', '07:15');
  await p.locator('#edSave').click();
  await p.waitForFunction(() => /7:15 am/.test(document.querySelector('.day[data-date="2026-12-14"]').innerText), null, { timeout: 10000 });
  await p.locator('#refresh').click();
  await p.waitForFunction(() => /Updated from the calendars/.test(document.getElementById('status').textContent), null, { timeout: 15000 });
  check(/7:15 am/.test(await p.locator('.day[data-date="2026-12-14"]').innerText()), 'edited time survives Refresh');
  check(tabs.Items.filter(r => r[6] === 'Pack for trip').length === 2, 'custom items survive Refresh');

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
  const overlap = await p.evaluate(() => [...document.querySelectorAll('.strip button')].filter(b => {
    const s = [...b.children].map(c => c.getBoundingClientRect()).filter(r => r.width);
    return s.some((r, i) => s.some((q, j) => j > i && r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1));
  }).length);
  check(!overlap, `print: no overlapping words in the school box (${overlap})`);
  await p.setViewportSize({ width: 1056, height: 816 });
  await p.screenshot({ path: path.join(OUT, 'print-view.png') });
  await p.emulateMedia({ media: 'screen' });
  await p.evaluate(() => window.__kw.endPrint());
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

  // 6. Phone, view only (no key): no editing, nothing wider than the screen.
  const v = await page(browser, { viewport: { width: 390, height: 844 } });
  await v.p.waitForFunction(() => document.querySelectorAll('.day').length === 7 && document.querySelector('.strip'), null, { timeout: 15000 });
  check(await v.p.locator('.add').count() === 0, 'view only: no Add buttons');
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
} finally {
  await browser.close();
  server.close();
}
console.log(fails.length ? `\n${fails.length} failed` : '\nall passed');
process.exit(fails.length ? 1 : 0);
