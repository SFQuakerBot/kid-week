// look.js: a fun emoji and a colour for every item, picked from its kind and
// words. Shared by the page and the tests.

// Colour names stored in the sheet -> [fill, ink]. Light fills so text and
// tick boxes stay readable on paper.
export const COLORS = {
  sun: ['#FFF1B8', '#6B4E00'],
  school: ['#D9ECFF', '#0B3F75'],
  home: ['#DDF5E3', '#14532D'],
  vt: ['#EBDDFF', '#4B1E8F'],
  write: ['#FFE0EC', '#8A1C47'],
  night: ['#DCE3FF', '#1E2A78'],
  fun: ['#FFE3CF', '#7A3300'],
  appt: ['#D5F5F1', '#0F5149'],
  berry: ['#FFD9E6', '#8A1240'],
  mint: ['#D4F7E6', '#0D5A3A'],
  sky: ['#D6EFFF', '#0A4A73'],
  peach: ['#FFE2CC', '#7A3A06'],
  grape: ['#E9DBFF', '#4A1F86'],
  lemon: ['#FFF4BF', '#5F4B00'],
};
export const PICK_COLORS = ['berry', 'mint', 'sky', 'peach', 'grape', 'lemon'];

// A new weekly goal shows a capybara until its icon is found.
export const GOAL_EMOJI = '🦫';

const BY_KIND = {
  wake: ['☀️', 'sun'], morning: ['🪥', 'sun'], badge: ['⭐', 'school'], out: ['🔔', 'school'],
  pickup: ['🚗', 'school'], home: ['🏠', 'home'], vt: ['👀', 'vt'], writing: ['✏️', 'write'],
  evening: ['💊', 'night'], bed: ['🌙', 'night'], noschool: ['🎉', 'fun'], appt: [null, 'appt'],
  goal: [GOAL_EMOJI, null], goaldef: [GOAL_EMOJI, null],
};

// First match wins; checked against the item's title.
const WORDS = [
  [/\bears?\b/, '👂'], [/medicine|vitamin|pill/, '💊'], [/teeth|tooth ?brush|floss/, '🪥'], [/\bbath|shower/, '🛁'],
  [/vision|eye/, '👓'], [/\bshare\b|show.and.tell|star of the week/, '🎤'], [/\bp\.?e\.?\b|gym/, '⚽'],
  [/swim/, '🏊'], [/\bski/, '⛷️'], [/snowboard/, '🏂'], [/skat/, '⛸️'], [/snow/, '☃️'],
  [/flight|fly|airport|plane/, '✈️'], [/\bot\b|occupational/, '🧩'], [/rock band|guitar|band\b/, '🎸'],
  [/piano/, '🎹'], [/violin|cello/, '🎻'], [/music|sing|choir/, '🎵'], [/drum/, '🥁'],
  [/soccer/, '⚽'], [/basketball|hoops/, '🏀'], [/baseball|softball/, '⚾'], [/tennis/, '🎾'], [/football/, '🏈'],
  [/judo|karate|taekwondo|martial/, '🥋'], [/gymnastic|tumbl/, '🤸'], [/ballet/, '🩰'], [/danc/, '💃'],
  [/birthday/, '🎂'], [/party|celebrat/, '🎉'], [/holiday|christmas|winter break/, '🎄'],
  [/dentist|orthodont/, '🦷'], [/doctor|check.?up|pediatric/, '🩺'], [/haircut/, '💇'],
  [/library|book|read/, '📚'], [/math/, '➗'], [/spelling/, '🔤'], [/homework|worksheet|test|quiz/, '📝'],
  [/writ|journal|story/, '✏️'], [/card|letter|note to/, '💌'], [/gift|present/, '🎁'],
  [/\bart\b|paint|draw|craft|papier/, '🎨'], [/drama|play\b|perform|show\b|recital/, '🎭'], [/science|experiment/, '🔬'],
  [/bake|cook|cookie/, '🧁'], [/sushi/, '🍣'], [/pizza/, '🍕'], [/dinner|restaurant/, '🍽️'], [/lunch|snack/, '🍎'],
  [/playdate|friend/, '🧸'], [/sleepover/, '🛏️'], [/movie|film/, '🎬'], [/museum/, '🏛️'], [/zoo/, '🦁'],
  [/park|playground/, '🌳'], [/beach|ocean/, '🏖️'], [/hike|walk/, '🥾'], [/bike|scooter/, '🚲'],
  [/camp|scout/, '🏕️'], [/grandma|grandpa|nana|papa|granny|grandparent/, '👵'], [/call|facetime|zoom/, '📞'],
  [/pack|backpack|suitcase/, '🎒'], [/clean|tidy|chore|room/, '🧹'], [/laundry|clothes/, '🧺'],
  [/dog|puppy/, '🐶'], [/cat\b|kitten/, '🐱'], [/vet\b/, '🐾'], [/horse|riding/, '🐴'], [/garden|plant/, '🌱'],
  [/\bkind|nice to|help(ing)? (mom|dad|my)/, '💖'], [/push.?ups?|sit.?ups?|exercise|workout|stretch/, '💪'], [/times tables?|multipl/, '✖️'],
  [/practice|drill/, '🎯'], [/shoe|sneaker/, '👟'], [/costume|dress up/, '👗'], [/school/, '🏫'],
];
const FUN = ['🌟', '🎈', '🦄', '🌈', '🚀', '🍓', '🐙', '🦋', '🐢', '🍩', '🌻', '🐬', '🪁', '🧸', '🦊', '🐝'];

// Emoji choices offered in the editor.
export const EMOJI_CHOICES = [
  '⭐', '🌟', '🎉', '🎈', '🎁', '🎂', '🦄', '🌈', '🚀', '🐶', '🐱', '🦊', '🐢', '🦋', '🐝', '🐬',
  '✏️', '📚', '📝', '🎨', '🎵', '🎸', '🎹', '🎭', '🔬', '🧩', '🎯', '⚽', '🏀', '🏊', '⛷️', '🤸',
  '🥋', '💃', '🚲', '🌳', '🏖️', '✈️', '🚗', '🏠', '🏫', '🍎', '🍕', '🍣', '🧁', '👀', '👂', '💊',
  '🪥', '🛁', '🌙', '☀️', '🧹', '🧺', '🎒', '👟', '💌', '📞', '👵', '🩺', '🦷', '🧸',
];

const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };

export function emojiFor(item) {
  const t = String(item.title || '').toLowerCase();
  if (item.kind === 'after') return /carpool/.test(t) ? '🚗' : /^with/.test(t) ? '👭' : '🏫';
  if (item.kind !== 'wake' && item.kind !== 'bed' && item.kind !== 'out' && item.kind !== 'pickup' && item.kind !== 'home') {
    for (const [re, e] of WORDS) if (re.test(t)) return e;
  }
  const k = BY_KIND[item.kind];
  return (k && k[0]) || FUN[hash(t) % FUN.length];
}

export function colorFor(item) {
  const k = BY_KIND[item.kind];
  if (item.kind === 'after') return 'school';
  return (k && k[1]) || PICK_COLORS[hash(item.title) % PICK_COLORS.length];
}

// Fill in emoji and colour where they are blank (never overwrite a person's choice).
export const dress = item => ({ ...item, emoji: item.emoji || emojiFor(item), color: item.color || colorFor(item) });

export const colorPair = name => COLORS[name] || COLORS.sky;

// The curated word list's emoji for a title, or null.
export function wordEmoji(title) {
  const t = String(title || '').toLowerCase();
  for (const [re, e] of WORDS) if (re.test(t)) return e;
  return null;
}

// Find an icon for a goal: the curated words first, then the emoji index
// (emoji-index.json: [emoji, "label|tag|tag"], kid-safe). Null when nothing fits.
const STOP = new Set('a an and are at be by day days do each every for from get go i in is it its me minutes mins min more my of on or our per practice practise the this time times to try week with work'.split(' '));
export function findIcon(title, index) {
  const w = wordEmoji(title);
  if (w) return w;
  const tokens = (String(title || '').toLowerCase().match(/[a-z]+/g) || []).filter(x => !STOP.has(x) && x.length > 1);
  if (!tokens.length || !index) return null;
  const stem = x => x.length > 5 && x.endsWith('ing') ? x.slice(0, -3) : x.length > 3 && x.endsWith('es') ? x.slice(0, -2) : x.length > 3 && x.endsWith('s') ? x.slice(0, -1) : x;
  let best = null, bestScore = 1;
  for (const [emoji, words] of index) {
    const parts = words.split('|'), label = parts[0].split(/[\s-]+/), tags = parts.slice(1);
    let score = 0;
    for (const t of tokens) {
      const st = stem(t);
      if (label.includes(t) || label.includes(st)) score += 4;
      else if (tags.includes(t) || tags.includes(st)) score += 2;
      else if (st.length >= 4 && tags.some(g => g.startsWith(st))) score += 1;
    }
    if (score > bestScore || (score === bestScore && best && score > 1 && parts.length < best[1])) { best = [emoji, parts.length]; bestScore = score; }
  }
  return best ? best[0] : null;
}

// Weather codes (WMO, as Open-Meteo sends them) -> a drawn icon and words.
export function weatherKind(code) {
  if (code == null) return null;
  if (code === 0) return ['sun', 'Sunny'];
  if (code === 1) return ['mostly', 'Mostly sunny'];
  if (code === 2) return ['partly', 'Partly cloudy'];
  if (code === 3) return ['cloud', 'Cloudy'];
  if (code === 45 || code === 48) return ['fog', 'Foggy'];
  if (code >= 51 && code <= 57) return ['drizzle', 'Drizzle'];
  if (code >= 61 && code <= 67) return ['rain', 'Rain'];
  if (code >= 71 && code <= 77) return ['snow', 'Snow'];
  if (code >= 80 && code <= 82) return ['showers', 'Showers'];
  if (code === 85 || code === 86) return ['snow', 'Snow showers'];
  if (code >= 95) return ['storm', 'Thunderstorms'];
  return ['cloud', 'Cloudy'];
}

// Small drawn weather icons (40 × 40), so rain shows real drops and a puddle
// the same on every phone, computer and printer.
const CLOUD = 'M12 28h17a6 6 0 0 0 .6-11.97A8.5 8.5 0 0 0 13.4 14.6 6.7 6.7 0 0 0 12 28z';
const cloud = (t, fill = '#EEF3FA', stroke = '#7F93B0') =>
  `<path d="${CLOUD}" transform="${t}" fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>`;
const sun = (cx, cy, r) => {
  let rays = '';
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    rays += `<line x1="${(cx + c * (r + 2.5)).toFixed(1)}" y1="${(cy + s * (r + 2.5)).toFixed(1)}" x2="${(cx + c * (r + 6)).toFixed(1)}" y2="${(cy + s * (r + 6)).toFixed(1)}"/>`;
  }
  return `<g stroke="#F29A00" stroke-width="2.6" stroke-linecap="round">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#FFC531" stroke="#F29A00" stroke-width="2"/>`;
};
const drop = (x, y, r = 3.6) =>
  `<path d="M${x} ${y - r * 1.55}C${x + r * .9} ${y - r * .2} ${x + r} ${y + r * .35} ${x + r} ${y + r * .75}a${r} ${r} 0 0 1-${2 * r} 0c0-.4.1-.95 ${r}-${r * 2.3}z" fill="#1565E0" stroke="#fff" stroke-width="1"/>`;
const puddle = (rx = 13) =>
  `<ellipse cx="20" cy="36.6" rx="${rx}" ry="2.6" fill="#7DBDFF" stroke="#2D7FE0" stroke-width="1.2"/><ellipse cx="15.5" cy="36" rx="${rx / 3.5}" ry=".8" fill="#E2F1FF"/>`;
const flake = (x, y) =>
  `<g stroke="#3D7BE0" stroke-width="2" stroke-linecap="round"><line x1="${x - 3}" y1="${y}" x2="${x + 3}" y2="${y}"/><line x1="${x - 1.5}" y1="${y - 2.6}" x2="${x + 1.5}" y2="${y + 2.6}"/><line x1="${x + 1.5}" y1="${y - 2.6}" x2="${x - 1.5}" y2="${y + 2.6}"/></g>`;
const UP = 'translate(1.2 -5.2) scale(.95 .78)'; // a shorter cloud, high up, leaving room for rain
const ICONS = {
  sun: () => sun(20, 20, 8),
  mostly: () => sun(16, 16, 7.5) + cloud('translate(13 12) scale(.62)'),
  partly: () => sun(14, 13, 7) + cloud('translate(2 4) scale(.95)'),
  cloud: () => cloud('translate(-2.5 -3.5) scale(.8)', '#DCE4EF', '#8A9BB5') + cloud('translate(3.5 4) scale(.88)'),
  fog: () => cloud('translate(1 -6) scale(.95 .9)') + '<g stroke="#8A9BB5" stroke-width="2.4" stroke-linecap="round"><line x1="8" y1="30" x2="32" y2="30"/><line x1="11" y1="35" x2="29" y2="35"/></g>',
  drizzle: () => cloud(UP) + drop(14, 24.5, 3) + drop(25, 27, 3) + puddle(10),
  rain: () => cloud(UP) + drop(11, 24, 3.8) + drop(20, 28, 3.8) + drop(29, 24, 3.8) + puddle(),
  showers: () => sun(29, 8, 5.5) + cloud(UP) + drop(13, 24.5, 3.6) + drop(23, 28, 3.6) + puddle(11),
  snow: () => cloud(UP) + flake(12, 24) + flake(20, 30) + flake(28, 24) + '<ellipse cx="20" cy="37" rx="13" ry="2.4" fill="#fff" stroke="#9DB8DE" stroke-width="1.2"/>',
  storm: () => cloud(UP, '#B9C3D2', '#5E6E86') + '<path d="M21 18l-5 9h4.5l-2.5 8 8-11h-4.8l2.8-6z" fill="#FFC531" stroke="#D98A00" stroke-width="1.2" stroke-linejoin="round"/>' + drop(10, 26, 2.6) + drop(30, 26, 2.6),
};
export function weatherSvg(kind) {
  const f = ICONS[kind] || ICONS.cloud;
  return `<svg class="wsvg" viewBox="0 0 40 40" aria-hidden="true" focusable="false">${f()}</svg>`;
}
