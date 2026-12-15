/**
 * Kid week: the small Google Apps Script behind the weekly page.
 *
 * Runs as the person who deploys it, so it can read their Google Calendars.
 * It only reads the calendars named in the Sheet's Settings tab, returns
 * event titles and times, and saves the page's edits to the Items tab.
 * From a parent's own calendar (parent_calendars) it returns only events that
 * name a kid in the title or have her as a guest; nothing else leaves Google.
 * Reading the week needs nothing; reading calendars and saving need the edit
 * key, which setup() makes and keeps in this script's properties.
 *
 * Setup: see README.md in the repo (paste this file and appsscript.json,
 * deploy as a web app, run setup once).
 */

var SHEET_ID = '1QnNm7UCMIQXy8pQeR_YxDp1S6JupIgcsfD369ONt-GQ';
var PAGE_URL = 'https://sfquakerbot.github.io/kid-week/';
var VERSION = 3;
// cal (version 3): what Google Calendar said about an appointment when its row was built.
var COLS = ['id', 'kid', 'date', 'time', 'end', 'emoji', 'title', 'kind', 'color', 'source', 'done', 'note', 'updated', 'cal'];

function doGet(e) { return handle_((e && e.parameter) || {}); }

function doPost(e) {
  var q;
  try { q = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return out_({ ok: false, error: 'bad request' }); }
  return handle_(q);
}

function handle_(q) {
  try {
    var a = q.a || 'ping';
    if (a === 'ping') return out_({ ok: true, version: VERSION });
    if (a === 'read') return out_({ ok: true, items: readItems_(q.from, q.to) });
    if (!keyOk_(q.k)) return out_({ ok: false, error: 'key' });
    if (a === 'events') return out_(events_(q.from, q.to));
    if (a === 'save') return out_(locked_(function () { return save_(q); }));
    if (a === 'replaceAuto') return out_(locked_(function () { return replaceAuto_(q); }));
    return out_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return out_({ ok: false, error: String((err && err.message) || err) });
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function keyOk_(k) {
  var key = PropertiesService.getScriptProperties().getProperty('EDIT_KEY');
  return !!key && !!k && String(k) === key;
}

function locked_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function book_() { return SpreadsheetApp.openById(SHEET_ID); }

function tab_(name, header) {
  var b = book_(), sh = b.getSheetByName(name);
  if (!sh) {
    sh = b.insertSheet(name);
    sh.getRange(1, 1, 1, header.length).setValues([header]);
  }
  return sh;
}

// ---- Settings: which calendars to read ----
// A value with an @ is a calendar id; "primary" is the calendar of the account
// this script runs as; anything else is the calendar's name as it shows in
// Google Calendar, looked up here so no address sits in the Sheet.
function calendarId_(value, list) {
  if (value.indexOf('@') > 0) return value;
  if (value.toLowerCase() === 'primary') return 'primary';
  var want = value.toLowerCase();
  for (var i = 0; i < list.length; i++) {
    var c = list[i];
    if (String(c.summaryOverride || c.summary || '').toLowerCase() === want) return c.id;
  }
  return null;
}

function calendarList_() {
  var out = [], pageToken, guard = 0;
  do {
    var res = Calendar.CalendarList.list({ pageToken: pageToken, maxResults: 250, fields: 'nextPageToken,items(id,summary,summaryOverride)' });
    out = out.concat(res.items || []);
    pageToken = res.nextPageToken;
  } while (pageToken && ++guard < 10);
  return out;
}

function settingsRows_() {
  var vals = tab_('Settings', ['kid', 'key', 'value', 'note']).getDataRange().getDisplayValues(), out = [];
  for (var i = 1; i < vals.length; i++) {
    out.push({ kid: String(vals[i][0]).trim(), key: String(vals[i][1]).trim(), value: String(vals[i][2]).trim() });
  }
  return out;
}

function calendars_(rows) {
  var cals = [];
  (rows || settingsRows_()).forEach(function (r) {
    if (!r.value) return;
    if (r.kid === '*' && r.key === 'caretaker_calendar') cals.push({ cal: 'caretaker', name: r.value });
    else if (r.kid === '*' && r.key === 'family_calendar') cals.push({ cal: 'family', name: r.value });
    else if (r.kid === '*' && r.key === 'parent_calendars') {
      r.value.split(';').forEach(function (v) { if (v.trim()) cals.push({ cal: 'parent', name: v.trim() }); });
    }
    else if (r.kid && r.kid !== '*' && r.key === 'calendar') cals.push({ cal: r.kid, name: r.value });
  });
  var list = null;
  cals.forEach(function (c) {
    if (c.name.indexOf('@') < 0 && c.name.toLowerCase() !== 'primary' && !list) list = calendarList_();
    c.id = calendarId_(c.name, list || []);
  });
  return cals;
}

// "Ada|Addie|3rd grade|A -" -> one any-case pattern: whole words anywhere in
// the title, except a word ending in "-" (a short form like "A -" or "S-"),
// which counts only at the start of the title ("A- dentist", "S - Swim").
function wordsRe_(words) {
  var esc = function (x) { return x.replace(/[.*+?^${}()[\]\\]/g, '\\$&'); };
  var alts = [];
  String(words || '').split('|').forEach(function (w) {
    w = w.trim();
    if (!w) return;
    var pre = /^(.*?)\s*-$/.exec(w);
    if (pre && pre[1]) alts.push('^\\s*' + esc(pre[1]) + '\\s*-');
    else alts.push('(?:^|[^a-z0-9])' + esc(w) + '(?![a-z0-9])');
  });
  return alts.length ? new RegExp(alts.join('|'), 'i') : null;
}

// Gmail ignores dots and +tags, so a.b+x@gmail.com is ab@gmail.com.
function sameAddress_(a, b) {
  var norm = function (x) {
    var m = /^([^@+]+)(?:\+[^@]*)?@(.+)$/.exec(String(x || '').toLowerCase());
    if (!m) return String(x || '').toLowerCase();
    var dom = m[2] === 'googlemail.com' ? 'gmail.com' : m[2];
    return (dom === 'gmail.com' ? m[1].replace(/\./g, '') : m[1]) + '@' + dom;
  };
  return !!a && !!b && norm(a) === norm(b);
}

// Which kids does an event on a parent's calendar belong to? Her match words
// (or her name) in the title, a both-kids word, or her calendar as a guest.
function kidMatchers_(rows, cals) {
  var kids = {}, both = null;
  rows.forEach(function (r) {
    if (r.kid === '*' && r.key === 'both_match') both = wordsRe_(r.value);
    if (!r.kid || r.kid === '*') return;
    var k = kids[r.kid] || (kids[r.kid] = { id: r.kid, words: '', name: '' });
    if (r.key === 'match') k.words = r.value;
    if (r.key === 'name') k.name = r.value;
  });
  var out = [];
  Object.keys(kids).forEach(function (id) {
    var k = kids[id], cal = null;
    cals.forEach(function (c) { if (c.cal === id && c.id) cal = c.id; });
    out.push({ id: id, re: wordsRe_(k.words || k.name), address: cal });
  });
  return function (e) {
    var title = e.summary || '', hit = [];
    out.forEach(function (k) {
      var guest = (e.attendees || []).some(function (a) { return sameAddress_(a.email, k.address); });
      if ((k.re && k.re.test(title)) || (both && both.test(title)) || guest) hit.push(k.id);
    });
    return hit;
  };
}

// ---- Calendar events (titles and times only) ----
function events_(from, to) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '')) return { ok: false, error: 'from/to' };
  var tz = Session.getScriptTimeZone();
  var tMin = Utilities.parseDate(from, tz, 'yyyy-MM-dd');
  var tMax = new Date(Utilities.parseDate(to, tz, 'yyyy-MM-dd').getTime() + 86400000);
  if (tMax - tMin > 40 * 86400000) return { ok: false, error: 'range too long' };
  var events = [], warnings = [], rows = settingsRows_(), cals = calendars_(rows);
  var kidsOf = kidMatchers_(rows, cals);
  cals.forEach(function (c) {
    if (!c.id) { warnings.push({ cal: c.cal, error: 'no calendar named "' + c.name + '"' }); return; }
    try {
      var pageToken, guard = 0;
      do {
        var res = Calendar.Events.list(c.id, {
          timeMin: tMin.toISOString(), timeMax: tMax.toISOString(), singleEvents: true, orderBy: 'startTime',
          maxResults: 250, pageToken: pageToken,
          fields: 'timeZone,nextPageToken,items(status,summary,start,end,iCalUID' + (c.cal === 'parent' ? ',attendees(email)' : '') + ')',
        });
        (res.items || []).forEach(function (e) {
          if (e.status === 'cancelled') return;
          var ev = {
            cal: c.cal, title: e.summary || '', uid: e.iCalUID || '',
            start: e.start.dateTime || e.start.date, end: e.end.dateTime || e.end.date,
            allDay: !e.start.dateTime, tz: e.start.timeZone || res.timeZone || tz,
            endTz: e.end.timeZone || '',
          };
          if (c.cal === 'parent') {
            ev.kids = kidsOf(e);
            if (!ev.kids.length) return;
          }
          events.push(ev);
        });
        pageToken = res.nextPageToken;
      } while (pageToken && ++guard < 10);
    } catch (err) {
      warnings.push({ cal: c.cal, error: String((err && err.message) || err) });
    }
  });
  return { ok: true, version: VERSION, events: events, warnings: warnings };
}

// ---- Items ----
function itemsTab_() {
  var sh = tab_('Items', COLS);
  return sh;
}

function allItems_() {
  var vals = itemsTab_().getDataRange().getDisplayValues();
  var rows = [];
  for (var i = 1; i < vals.length; i++) {
    if (!vals[i][0]) continue;
    var r = {};
    for (var j = 0; j < COLS.length; j++) r[COLS[j]] = vals[i][j] == null ? '' : String(vals[i][j]);
    rows.push(r);
  }
  return rows;
}

function inRange_(r, from, to) { return (!from || r.date >= from) && (!to || r.date <= to); }

function readItems_(from, to) {
  return allItems_().filter(function (r) { return inRange_(r, from, to); });
}

function clean_(r, stamp) {
  var o = {};
  COLS.forEach(function (c) { o[c] = r[c] == null ? '' : String(r[c]).slice(0, 300); });
  if (!o.id || !o.kid || !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) throw new Error('bad row');
  if (stamp) o.updated = stamp;
  return o;
}

function writeAll_(rows) {
  var sh = itemsTab_();
  sh.getRange(1, 1, 1, COLS.length).setValues([COLS]); // keeps the header in step when a column is added
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, COLS.length).clearContent();
  rows.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.kid < b.kid ? -1 : a.kid > b.kid ? 1 : 0; });
  if (rows.length) {
    var rng = sh.getRange(2, 1, rows.length, COLS.length);
    rng.setNumberFormat('@');
    rng.setValues(rows.map(function (r) { return COLS.map(function (c) { return r[c]; }); }));
  }
}

function save_(q) {
  var stamp = new Date().toISOString();
  var rows = allItems_(), at = {};
  rows.forEach(function (r, i) { at[r.id] = i; });
  (q.upserts || []).forEach(function (u) {
    var r = clean_(u, stamp);
    if (at[r.id] != null) rows[at[r.id]] = r;
    else { at[r.id] = rows.length; rows.push(r); }
  });
  var del = {};
  (q.deletes || []).forEach(function (id) { del[id] = true; });
  rows = rows.filter(function (r) { return !del[r.id]; });
  writeAll_(rows);
  return { ok: true, items: rows.filter(function (r) { return inRange_(r, q.from, q.to); }) };
}

// Replace the auto rows of these kids in this date range; rows people edited,
// removed or added stay, and win over a new auto row with the same id.
function replaceAuto_(q) {
  var stamp = new Date().toISOString();
  var kids = {};
  (q.kids || []).forEach(function (k) { kids[k] = true; });
  var rows = allItems_().filter(function (r) {
    return !(r.source === 'auto' && kids[r.kid] && inRange_(r, q.from, q.to));
  });
  var have = {};
  rows.forEach(function (r, i) { have[r.id] = i; });
  (q.upserts || []).forEach(function (u) {
    var r = clean_(u, stamp);
    if (have[r.id] != null) rows[have[r.id]] = r;
  });
  (q.rows || []).forEach(function (u) {
    var r = clean_(u, stamp);
    if (have[r.id] == null) { have[r.id] = rows.length; rows.push(r); }
  });
  writeAll_(rows);
  return { ok: true, items: rows.filter(function (r) { return inRange_(r, q.from, q.to); }) };
}

/**
 * Run this once from the editor (Run ▶ setup). It asks for permission the
 * first time, makes the edit key if there is none, checks each calendar in
 * Settings can be read, and prints the edit link in the Execution log.
 */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('EDIT_KEY');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    props.setProperty('EDIT_KEY', key);
  }
  tab_('Settings', ['kid', 'key', 'value', 'note']);
  itemsTab_();
  var now = new Date();
  calendars_().forEach(function (c) {
    if (!c.id) { Logger.log('Calendar NOT found: ' + c.cal + ' (no calendar named "' + c.name + '")'); return; }
    try {
      Calendar.Events.list(c.id, { timeMin: now.toISOString(), maxResults: 1, fields: 'timeZone' });
      Logger.log('Calendar OK: ' + c.cal + ' (' + c.name + ')');
    } catch (err) {
      Logger.log('Calendar NOT readable: ' + c.cal + ' (' + c.name + '): ' + err);
    }
  });
  Logger.log('Edit link (open it on each device that should edit; keep it private): ' + PAGE_URL + '#k=' + key);
}

/** Run this only to cut off every device that has edit access; then run setup() for a new link. */
function newKey() {
  PropertiesService.getScriptProperties().deleteProperty('EDIT_KEY');
  Logger.log('Old edit key removed. Run setup() for a new edit link.');
}
