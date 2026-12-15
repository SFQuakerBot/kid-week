// Builds emoji-index.json, the word list the page searches to find an icon
// for a new goal. Source: emojibase-data (MIT), en/data.json.
//   npm pack emojibase-data@16 && tar xzf emojibase-data-*.tgz
//   node tools/build_emoji_index.mjs package/en/data.json
// Kept: emoji up to Unicode/Emoji 13 (so older iPads draw them), no skin-tone
// variants, no flags, and nothing a kid's fridge page shouldn't show.
import fs from 'node:fs';

const src = process.argv[2];
if (!src) { console.error('usage: node tools/build_emoji_index.mjs <emojibase en/data.json>'); process.exit(1); }
const data = JSON.parse(fs.readFileSync(src, 'utf8'));

const SKIP_GROUPS = new Set([2, 9]); // components, flags
const SKIP = new Set([...'🍺🍻🥂🍷🥃🍸🍹🍾🍶🧉🚬🔫🔪🗡⚔💣🪓🩸💀☠⚰⚱🖕🤬🤮🤢💩🍆🍑💋👅🔞🎰🩲👙🥵😈👿👹👺💔🤡🥴😵🤯🧟🧛🪦👻'].map(c => c.replace(/️/g, '')));
const SKIP_WORDS = /\b(drunk|alcohol|beer|wine|cocktail|cigarette|smoking|weapon|gun|knife|dagger|bomb|blood|skull|coffin|funeral|vomit|nauseated|middle finger|swear|cursing|kiss|lips|underwear|bikini|devil|ogre|goblin|zombie|vampire|headstone|ghost|gambl|slot)\b/i;

const out = [];
for (const e of data) {
  if (SKIP_GROUPS.has(e.group) || !e.emoji || e.version > 13) continue;
  if (SKIP.has(e.emoji.replace(/️/g, ''))) continue;
  const words = [e.label, ...(e.tags || [])].join('|').toLowerCase();
  if (SKIP_WORDS.test(words)) continue;
  out.push([e.emoji, words]);
}
fs.writeFileSync(new URL('../emoji-index.json', import.meta.url), JSON.stringify(out));
console.log(`${out.length} emoji written`);
