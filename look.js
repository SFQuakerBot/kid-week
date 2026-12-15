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

const BY_KIND = {
  wake: ['☀️', 'sun'], morning: ['🪥', 'sun'], badge: ['⭐', 'school'], out: ['🔔', 'school'],
  pickup: ['🚗', 'school'], home: ['🏠', 'home'], vt: ['👀', 'vt'], writing: ['✏️', 'write'],
  evening: ['💊', 'night'], bed: ['🌙', 'night'], noschool: ['🎉', 'fun'], appt: [null, 'appt'],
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
  [/art|paint|draw|craft|papier/, '🎨'], [/drama|play\b|perform|show\b|recital/, '🎭'], [/science|experiment/, '🔬'],
  [/bake|cook|cookie/, '🧁'], [/sushi/, '🍣'], [/pizza/, '🍕'], [/dinner|restaurant/, '🍽️'], [/lunch|snack/, '🍎'],
  [/playdate|friend/, '🧸'], [/sleepover/, '🛏️'], [/movie|film/, '🎬'], [/museum/, '🏛️'], [/zoo/, '🦁'],
  [/park|playground/, '🌳'], [/beach|ocean/, '🏖️'], [/hike|walk/, '🥾'], [/bike|scooter/, '🚲'],
  [/camp|scout/, '🏕️'], [/grandma|grandpa|nana|papa|granny|grandparent/, '👵'], [/call|facetime|zoom/, '📞'],
  [/pack|backpack|suitcase/, '🎒'], [/clean|tidy|chore|room/, '🧹'], [/laundry|clothes/, '🧺'],
  [/dog|puppy/, '🐶'], [/cat\b|kitten/, '🐱'], [/vet\b/, '🐾'], [/horse|riding/, '🐴'], [/garden|plant/, '🌱'],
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

// Weather codes (WMO, as Open-Meteo sends them) -> emoji and words.
export function weatherEmoji(code) {
  if (code == null) return ['', ''];
  if (code === 0) return ['☀️', 'Sunny'];
  if (code === 1) return ['🌤️', 'Mostly sunny'];
  if (code === 2) return ['⛅', 'Partly cloudy'];
  if (code === 3) return ['☁️', 'Cloudy'];
  if (code === 45 || code === 48) return ['🌫️', 'Foggy'];
  if (code >= 51 && code <= 57) return ['🌦️', 'Drizzle'];
  if (code >= 61 && code <= 67) return ['🌧️', 'Rain'];
  if (code >= 71 && code <= 77) return ['🌨️', 'Snow'];
  if (code >= 80 && code <= 82) return ['🌦️', 'Showers'];
  if (code === 85 || code === 86) return ['🌨️', 'Snow showers'];
  if (code >= 95) return ['⛈️', 'Thunderstorms'];
  return ['🌥️', 'Cloudy'];
}
