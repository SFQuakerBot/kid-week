// rules.js: builds each kid's default week from the Settings tab, calendar
// events and the school calendar. Pure functions (no page, no network), shared
// by the page and the tests. Times are "HH:MM" (24h) strings in the event's own
// time zone; dates are "YYYY-MM-DD".

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const weekday = iso => DAYS[new Date(iso + 'T12:00:00Z').getUTCDay()];
export function mondayOf(iso) {
  const wd = new Date(iso + 'T12:00:00Z').getUTCDay();
  return addDays(iso, wd === 0 ? -6 : 1 - wd);
}
export const weekDates = monday => [0, 1, 2, 3, 4, 5, 6].map(i => addDays(monday, i));

export function toMin(t) {
  const m = /^(\d{1,2}):(\d{2})/.exec(t || '');
  return m ? +m[1] * 60 + +m[2] : null;
}
export const toHHMM = m => m == null ? '' :
  String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

// "15:30" -> "3:30 pm"
export function fmtTime(t) {
  const m = toMin(t);
  if (m == null) return '';
  const h = Math.floor(m / 60), mm = m % 60;
  return ((h + 11) % 12 + 1) + ':' + String(mm).padStart(2, '0') + (h < 12 ? ' am' : ' pm');
}

// Local date and time of an instant in a time zone.
export function localParts(dateTime, tz) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(dateTime))) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'x';

// "Mon=ED; Fri=Carpool" -> {Mon: 'ED', Fri: 'Carpool'}
export function dayMap(s) {
  const out = {};
  for (const part of String(s || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const v = part.slice(i + 1).trim();
    for (const d of part.slice(0, i).split(',')) if (d.trim()) out[d.trim().slice(0, 3)] = v;
  }
  return out;
}
const list = s => String(s || '').split(';').map(x => x.trim()).filter(Boolean);

// "Mon=PE day; Thu=PE day; Thu=Library day" -> [['Mon','PE day'], ['Thu','PE day'], ['Thu','Library day']]
// (like dayMap, but a day can have more than one)
export function dayList(s) {
  const out = [];
  for (const part of String(s || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const v = part.slice(i + 1).trim();
    for (const d of part.slice(0, i).split(',')) if (d.trim() && v) out.push([d.trim().slice(0, 3), v]);
  }
  return out;
}

// Settings rows [{kid, key, value}] -> {global, kids: [{id, ...keys}]}
export function readSettings(rows) {
  const global = {}, kids = new Map();
  for (const r of rows) {
    const kid = String(r.kid || '').trim(), key = String(r.key || '').trim();
    if (!kid || !key) continue;
    const value = String(r.value ?? '').trim();
    if (kid === '*') global[key] = value;
    else {
      if (!kids.has(kid)) kids.set(kid, { id: kid });
      kids.get(kid)[key] = value;
    }
  }
  return { global, kids: [...kids.values()].sort((a, b) => (+a.order || 99) - (+b.order || 99)) };
}

// School status of a date from the school calendar's events.
export function schoolDay(date, schoolDates) {
  const wd = weekday(date);
  if (wd === 'Sat' || wd === 'Sun') return { school: false };
  for (const e of schoolDates || []) {
    if ((e.cat === 'noschool' || e.cat === 'break') && date >= e.date && date <= (e.end || e.date))
      return { school: false, why: e.title };
  }
  const early = (schoolDates || []).find(e => e.cat === 'early' && e.date === date);
  return { school: true, early: early ? early.title : null };
}

// Calendar events from the backend -> local date/time in each event's zone.
// ev: {cal, title, start, end, allDay, tz, endTz?}
export function normEvents(events, defaultTz) {
  const out = [];
  for (const e of events || []) {
    const tz = e.tz || defaultTz;
    if (e.allDay || /^\d{4}-\d{2}-\d{2}$/.test(e.start)) {
      const last = addDays(e.end || e.start, -1);
      for (let d = e.start; d <= (last < e.start ? e.start : last); d = addDays(d, 1))
        out.push({ ...e, allDay: true, date: d });
      continue;
    }
    // A flight starts in one zone and ends in another: each end in its own.
    const s = localParts(e.start, tz), f = localParts(e.end || e.start, e.endTz || tz);
    out.push({
      ...e, allDay: false, date: s.date, time: s.time,
      end: f.date === s.date ? f.time : '23:59',
      startMin: toMin(s.time), endMin: f.date === s.date ? toMin(f.time) : 24 * 60 - 1,
    });
  }
  return out;
}

// Events from a parent's calendar arrive tagged with the kids they name
// ({cal: 'parent', kids: [...]}). Each becomes that kid's own event, unless the
// same event is already on her calendar or the family one (a flight she is
// invited to shows on both).
export function expandShared(events) {
  // Same event = same calendar UID, or same title and start.
  const keys = (e, who) => [who + '|' + e.title + '|' + e.start].concat(e.uid ? [who + '|' + e.uid] : []);
  const seen = new Set(events.filter(e => e.cal !== 'parent').flatMap(e => keys(e, e.cal)));
  const out = [];
  for (const e of events) {
    if (e.cal !== 'parent') { out.push(e); continue; }
    for (const kid of e.kids || []) {
      if ([...keys(e, kid), ...keys(e, 'family')].some(x => seen.has(x))) continue;
      keys(e, kid).forEach(x => seen.add(x));
      out.push({ ...e, cal: kid, via: 'parent' });
    }
  }
  return out;
}

// "B - Swim" -> "Swim", "Ada Ski School" -> "Ski School"
export function cleanTitle(title, kids) {
  let t = String(title || '').trim();
  for (const k of kids || []) if (k.name) t = t.replace(new RegExp('^' + k.name + "(?:'s)?\\b[\\s:-]*", 'i'), '');
  t = t.replace(/^[A-Z]\s?-\s*/, '').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : String(title || '');
}

// Does this event title count as the kid's vision therapy? (an appointment, not an exam)
export function isVt(k, title) {
  if (!k || !(parseFloat(k.vt_days_week) > 0)) return false;
  return new RegExp(k.vt_match || 'eye|vision', 'i').test(title) && !new RegExp(k.vt_exclude || 'exam', 'i').test(title);
}

function num(v, d) { const n = parseFloat(v); return Number.isFinite(n) ? n : d; }

// The main entry: every kid's auto rows for the week starting `monday`.
// hidden: ids of rows someone removed on the page. A removed appointment is
// left out completely: no item, no later home time, no vision-therapy day.
export function buildWeek({ settings, events, schoolDates, monday, hidden }) {
  const g = settings.global, kids = settings.kids;
  const tz = g.timezone || 'America/Los_Angeles';
  const dates = weekDates(monday);
  const ev = normEvents(expandShared(events || []), tz);
  const pickupAfter = num(g.pickup_after_min, 30), travel = num(g.travel_min, 30);
  const pickupWord = (g.pickup_title || 'pickup').toLowerCase();
  const kidIds = new Set(kids.map(k => k.id));
  const nameOf = id => (kids.find(k => k.id === id) || {}).name || id;
  const gone = new Set(hidden || []);
  // The id an event's item gets on kid k's week (the same ids add() makes below).
  const apptId = (k, e) => `${k.id}-${e.date}-${e.cal === k.id && isVt(k, e.title) ? 'vtappt-' : 'appt-'}${slug(e.title)}`;
  const shown = (k, e) => !k || !gone.has(apptId(k, e));

  // School facts per kid per day (needed across siblings).
  const info = {};
  for (const k of kids) {
    info[k.id] = {};
    for (const d of dates) {
      const s = schoolDay(d, schoolDates);
      let dismissal = null;
      if (s.school) dismissal = s.early ? toMin(g['early:' + d]) : toMin(weekday(d) === 'Wed' ? (k.dismissal_wed || k.dismissal) : k.dismissal);
      info[k.id][d] = { ...s, dismissal };
    }
  }

  const rows = [];
  for (const k of kids) {
    const kidRows = [];
    const add = (date, kind, extra) => kidRows.push({
      id: extra.id || `${k.id}-${date}-${extra.idSuffix || kind}`, kid: k.id, date, kind,
      time: extra.time || '', end: extra.end || '', title: extra.title, note: extra.note || '',
      emoji: '', color: '', source: 'auto', done: '', cal: extra.cal || '',
    });
    const defaults = dayMap(k.after_school), badges = dayList(k.badges);
    const bedtime = toMin(k.bedtime) ?? 21 * 60;
    const mine = d => ev.filter(e => e.date === d && (e.cal === k.id || e.cal === 'family') && !e.allDay && shown(k, e));
    const busy = {}, home = {};

    for (const d of dates) {
      const wd = weekday(d), it = info[k.id][d];

      // Wake-up and bedtime set the routines' times; they are not items themselves.
      list(k.morning).forEach((t, i) => add(d, 'morning', { idSuffix: 'm' + i, time: k.wake || '', title: t }));

      if (it.school) {
        const def = defaults[wd] || 'ED';
        const caretaker = ev.filter(e => e.cal === 'caretaker' && e.date === d && !e.allDay &&
          e.title.toLowerCase().includes(pickupWord)).sort((a, b) => a.startMin - b.startMin)[0];
        let pickup = caretaker ? caretaker.startMin + pickupAfter : null;
        const sibWith = /^with\s+(.+)/i.exec(def);
        const sib = sibWith && kids.find(x => x.name && x.name.toLowerCase() === sibWith[1].trim().toLowerCase());
        const sibOut = sib ? info[sib.id][d].dismissal : null;
        let after, note = '';
        if (pickup != null && it.dismissal != null) {
          if (pickup <= it.dismissal + 10) after = 'Carpool';
          else if (sib && sibOut != null && pickup <= sibOut + 10) after = def;
          else after = 'ED';
          if (after !== def) note = `Dismissal form says ${def}`;
        } else {
          after = def;
          if (pickup == null) pickup = after === 'Carpool' ? it.dismissal : sib ? sibOut : null;
        }

        // What she comes home after: school, or the afternoon's last appointment (hers or her sister's).
        let homeAt = pickup != null ? pickup + travel : null, why = 'School';
        if (homeAt != null) {
          const later = ev.filter(e => e.date === d && !e.allDay && kidIds.has(e.cal) && shown(kids.find(x => x.id === e.cal), e) &&
            e.startMin >= 12 * 60 && e.startMin < bedtime && e.endMin > pickup);
          for (const e of later) {
            if (e.endMin + travel > homeAt) {
              homeAt = e.endMin + travel;
              const what = isVt(kids.find(x => x.id === e.cal), e.title) ? 'vision therapy' : cleanTitle(e.title, kids).toLowerCase();
              why = e.cal === k.id ? what[0].toUpperCase() + what.slice(1) : `${nameOf(e.cal)}'s ${what}`;
            }
          }
        }
        home[d] = homeAt;
        busy[d] = homeAt ?? 17 * 60;

        for (const [day, t] of badges) if (day === wd) add(d, 'badge', { idSuffix: 'badge-' + slug(t), title: t });
        add(d, 'out', { time: toHHMM(it.dismissal), title: it.early ? 'Out early' : 'Out of school', note: it.early ? it.early : '' });
        add(d, 'after', { title: after, note });
        add(d, 'pickup', { time: toHHMM(pickup), title: 'Picked up' });
        add(d, 'home', { time: toHHMM(homeAt), title: 'Home', note: why });
      } else {
        if (it.why) add(d, 'noschool', { title: `No school: ${it.why}` });
        busy[d] = 9 * 60 + 60 * mine(d).length;
      }

      for (const e of mine(d)) {
        const vt = e.cal === k.id && isVt(k, e.title);
        add(d, vt ? 'vt' : 'appt', {
          idSuffix: (vt ? 'vtappt-' : 'appt-') + slug(e.title), time: e.time, end: e.end,
          title: vt ? 'Vision therapy appointment' : cleanTitle(e.title, kids), cal: calSnap(e),
        });
      }

      list(k.evening).forEach((t, i) => add(d, 'evening', { idSuffix: 'e' + i, time: k.bedtime || '', title: t }));
    }

    // Free time slot on a non-school day: the default time, moved past this kid's events.
    const slot = (d, start, dur) => {
      let t = start;
      for (let guard = 0; guard < 20; guard++) {
        const clash = kidRows.find(r => r.date === d && r.end && toMin(r.time) < t + dur && toMin(r.end) > t);
        if (!clash) break;
        t = toMin(clash.end);
      }
      return t;
    };
    const taskStart = toMin(k.weekend_task_time) ?? 9 * 60;

    // Vision therapy: appointments count; fill the rest on the least busy days.
    const vtDays = num(k.vt_days_week, 0), vtMin = num(k.vt_minutes, 30), vtAt = {};
    if (vtDays > 0) {
      const appt = new Set(kidRows.filter(r => r.kind === 'vt').map(r => r.date));
      const need = Math.max(0, vtDays - appt.size);
      const pick = dates.filter(d => !appt.has(d)).sort((a, b) => busy[a] - busy[b] || (a < b ? -1 : 1)).slice(0, need);
      for (const d of dates) if (pick.includes(d)) {
        const t = info[k.id][d].school ? home[d] : slot(d, taskStart, vtMin);
        vtAt[d] = t;
        add(d, 'vt', { idSuffix: 'vt', time: toHHMM(t), end: toHHMM(t + vtMin), title: 'Vision therapy' });
      }
    }

    // Writing: N sessions on the days she is home earliest.
    const wMin = num(k.writing_min_week, 0), wN = Math.max(1, Math.round(num(k.writing_sessions, 1)));
    if (wMin > 0) {
      const order = [...dates].sort((a, b) => {
        const sa = info[k.id][a].school && home[a] != null, sb = info[k.id][b].school && home[b] != null;
        if (sa !== sb) return sa ? -1 : 1;
        return (sa ? home[a] - home[b] : busy[a] - busy[b]) || (a < b ? -1 : 1);
      });
      const each = Math.round(wMin / wN);
      for (const d of dates) if (order.slice(0, wN).includes(d)) {
        let t;
        if (vtAt[d] != null) t = vtAt[d] + vtMin;
        else t = info[k.id][d].school ? home[d] : slot(d, taskStart, each);
        add(d, 'writing', { idSuffix: 'writing', time: toHHMM(t), end: toHHMM(t + each), title: `Writing · ${each} min` });
      }
    }

    // Weekly goals from Settings, one row each: key "goal:Practice Soccer",
    // value "2 x 10 min; Sat, Sun" (or "weekend", "weekdays"; no days = least
    // busy days). Like a goal added on the page: a 'goaldef' row on Monday and
    // one 'goal' row per time, ids "<goaldef id>-1", "-2", …
    for (const key of Object.keys(k).filter(x => x.startsWith('goal:'))) {
      const name = key.slice(5).trim(), spec = String(k[key] || '');
      const m = /(\d+)\s*[x×*]\s*(\d+)/i.exec(spec);
      if (!name || !m) continue;
      const count = +m[1], min = +m[2];
      const want = (spec.match(/\b(mon|tue|wed|thu|fri|sat|sun)/gi) || []).map(x => x[0].toUpperCase() + x.slice(1, 3).toLowerCase());
      if (/weekend/i.test(spec)) want.push('Sat', 'Sun');
      if (/weekday/i.test(spec)) want.push('Mon', 'Tue', 'Wed', 'Thu', 'Fri');
      let days = dates.filter(d => want.includes(weekday(d)));
      if (!days.length) days = [...dates];
      const order = [...days].sort((a, b) => busy[a] - busy[b] || (a < b ? -1 : 1));
      const pick = Array.from({ length: count }, (_, i) => order[i % order.length]).sort();
      const defId = `${k.id}-${monday}-goal-${slug(name)}`;
      add(monday, 'goaldef', { id: defId, title: name, note: `${count} × ${min} min` });
      pick.forEach((d, i) => {
        const t = slot(d, info[k.id][d].school && home[d] != null ? home[d] : taskStart, min);
        add(d, 'goal', { id: `${defId}-${i + 1}`, time: toHHMM(t), end: toHHMM(t + min), title: name });
      });
    }

    rows.push(...kidRows);
  }
  return rows;
}

// Sort order inside a day: timed items by time; untimed badges first.
const KIND_ORDER = { noschool: 0, badge: 1, wake: 2, morning: 3, out: 4, after: 5, pickup: 6, home: 7, appt: 8, vt: 9, writing: 10, goal: 11, custom: 12, evening: 13, bed: 14 };
export function sortItems(a, b) {
  const ta = toMin(a.time), tb = toMin(b.time);
  if ((ta == null) !== (tb == null)) return ta == null ? -1 : 1;
  return (ta ?? 0) - (tb ?? 0) || (KIND_ORDER[a.kind] ?? 11) - (KIND_ORDER[b.kind] ?? 11) || String(a.title).localeCompare(b.title);
}

// What Google Calendar said about an appointment when its row was built:
// "uid|date|time|end|title". An edited row keeps the snapshot it was edited
// from, so Refresh can tell whether the calendar changed since.
export function calSnap(e) {
  return e.uid ? [e.uid, e.date, e.time || '', e.end || '', String(e.title || '').slice(0, 80)].join('|') : '';
}
const snapParts = c => { const p = String(c || '').split('|'); return { uid: p[0], date: p[1], time: p[2], end: p[3], title: p.slice(4).join('|') }; };
const when = (t, e) => t ? fmtTime(t) + (e ? '–' + fmtTime(e) : '') : 'any time';

// Google Calendar wins: an appointment someone changed or removed on the page
// goes back to the calendar's version once the calendar changes it, and a
// 'log' row keeps what was lost. If the calendar no longer has it, the changed
// row goes and the log row stays on that day. complete: every calendar was
// read (if one wasn't, nothing is changed, so nothing is lost by mistake).
// Returns autos to put back over saved rows (replace), ids to delete, log rows.
export function calendarWins(saved, autos, { complete = true, stamp = '' } = {}) {
  const replace = [], remove = [], logs = [];
  const uidOf = r => snapParts(r.cal).uid;
  for (const r of saved) {
    if (!(r.source === 'edited' || r.source === 'hidden') || !r.cal || !uidOf(r)) continue;
    const a = autos.find(x => x.kid === r.kid && x.cal && uidOf(x) === uidOf(r));
    if (a && a.cal === r.cal) continue; // the calendar hasn't changed: the page's change stands
    if (!a && !complete) continue;
    const had = `${when(r.time, r.end)}, "${r.title}"`;
    let line;
    if (!a) line = r.source === 'hidden' ? 'Google Calendar no longer has this event (you had removed it).'
      : `Google Calendar no longer has this event, so your version (${had}) was removed.`;
    else line = r.source === 'hidden' ? `You had removed this. Google Calendar changed it (now ${when(a.time, a.end)}, "${a.title}"${a.date !== r.date ? ' on ' + a.date : ''}), so it is back.`
      : `Overwritten by Google Calendar. You had ${had}${a.date !== r.date ? ' on ' + r.date : ''}; the calendar now says ${when(a.time, a.end)}, "${a.title}".`;
    if (a) {
      if (a.id === r.id) replace.push({ ...a, done: r.done || '' });
      else remove.push(r.id);
    } else remove.push(r.id);
    const at = a || r;
    logs.push({ id: `${at.id}~log~${(stamp || 'x').replace(/\D/g, '').slice(0, 14)}${logs.length}`, kid: r.kid, date: at.date, time: at.time || '', end: '',
      emoji: '📜', title: at.title, kind: 'log', color: '', source: 'custom', done: '', note: line, cal: '' });
  }
  return { replace, remove, logs };
}

// Merge freshly built auto rows with what is saved: edits, hides and custom
// rows win; ticks on auto rows carry over.
export function mergeAuto(saved, autos) {
  const kept = new Set(saved.filter(r => r.source !== 'auto').map(r => r.id));
  const done = Object.fromEntries(saved.filter(r => r.source === 'auto' && r.done).map(r => [r.id, r.done]));
  return autos.filter(r => !kept.has(r.id)).map(r => ({ ...r, done: done[r.id] || '' }));
}
