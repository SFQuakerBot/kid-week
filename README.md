# Kid week

A weekly schedule page for kids. It shows each day's routines and after-school plan, and when they'll get home. A Print button fits the week on one Letter landscape page for the fridge.

- **Page:** https://sfquakerbot.github.io/kid-week/ (GitHub Pages, this repo)
- **Data:** a Google Sheet (`config.js` has its ID) with two tabs, **Settings** and **Items**. The family's names, calendars and times live only there. This repo holds code, never a family's data.
- **Backend:** a small Google Apps Script (`apps-script/`) that runs as the person whose calendars it reads. It reads those calendars and saves edits from the page.

## What it does

- **Every day:** morning tasks at wake-up time and evening tasks at bedtime (wake-up and bedtime themselves aren't items). Every day has the same three parts, lined up across the week: a header (day, weather, special days such as Share or PE on the right), a school box, then the day's list.
- **School box:** when school is out, ED or Carpool, pickup time, home time, and what she comes home after ("School", or the afternoon's last appointment). Days without school show a "No school" box in the same place.
  - **Pickup** is the caretaker calendar's "Pickup" event start + 30 min.
  - **Home** is pickup + 30 min. If a kid has an appointment that afternoon, home is the appointment's end + 30 min instead.
  - **Appointments** come from each kid's calendar, the family calendar, and a parent's own calendar (only the events that name her).
  - **ED or Carpool:** Carpool when pickup is at dismissal, ED when it's later. With no pickup event, it uses the dismissal-form default from Settings.
- **Badges** (Share day, PE day) on the school days Settings names.
- **Vision therapy** on N of 7 days. An appointment on the kid's calendar counts as one; the rest go on the least busy days.
- **Writing:** N sessions on the days the kid gets home earliest.
- **Weather:** a drawn icon (rain shows drops and a puddle) plus the day's high and low, from Open-Meteo (free, no key).
- **Editing (edit link only):**
  - Tap any item to change its time, words, emoji or colour, or to remove it.
  - "+ Add" puts a special item on one or more days, and picks an emoji from its words.
  - Tick boxes mark items done.
  - **Undo** takes back the last change made on this device, up to 10 (kept across reloads). Refresh itself is not undone.
  - **Drag** a goal or task (writing, vision therapy, routines, added items, goals) to another day or time; it snaps to :00, :15, :30 or :45, skips school hours, and slots in among that day's items. Drag the little bar under it to change when it ends. Calendar appointments and the school box can't be dragged. On a touch screen, hold for a moment, then drag.
  - **+ Goal** (under the week) adds a goal for this week: what, how many times, how long. It goes on the least busy days right away with a 🦫, then the page looks the words up (its own word list, then `emoji-index.json`) and swaps in a matching icon. Tap the goal's name to change or delete it.
- **Refresh** reads the calendars again and rebuilds the default rows. Edited, removed and added rows stay as they are.
  - A **removed** calendar appointment stays removed and is left out entirely: it no longer moves home time or counts as vision therapy. "Show N removed" under that day brings it back.
  - **Google Calendar wins:** an appointment changed or removed on the page keeps that change only while the calendar's event stays the same. Once the calendar changes it (time, title or day), Refresh puts the calendar's version back, the item says "📅 Changed by Google Calendar", and a 📜 log line keeps what was lost (also under the day, 📜 N). If the calendar deletes it, the changed item goes and the log line stays on that day. If a calendar can't be read, nothing is overwritten. Needs the Google script at version 3 (it keeps what the calendar said in the Items tab's `cal` column).
  - A week with nothing in it fills itself the first time someone with the edit link opens it.
  - **Refresh on open:** a week that isn't over and was last checked more than an hour ago checks the calendars again, in the background, whenever the edit link opens it. Nothing checks on a schedule.
  - "Back to default" on a changed item lets Refresh rebuild it.
- **Print** scales the type so the week fills one page, then opens the browser's print dialog.

**Demo:** `…/kid-week/demo/` (linked quietly from the footer) shows the first kid's week, labelled DEMO. Anyone can drag, tick, add goals and undo there; nothing is saved (no calls to the Google script), the edit key is never used or shown, and a reload starts over.

**Bookmark:** on the current week the address bar reads `…/kid-week/#k=<key>` (the week and kid appear only when they aren't the defaults), so bookmarking it always opens the current week, ready to edit (next week on Saturday and Sunday).

Anyone with the page link can view and print. Only devices that opened the **edit link** (`…/kid-week/#k=<key>`; the key is kept in that browser) can change things.

## Setting up the Google script (once, by the calendar owner)

1. Open https://script.google.com/home/projects/create, signed in as the account that owns the calendars. Name the project "Kid week".
2. **Project Settings** (gear icon): tick **Show "appsscript.json" manifest file in editor**.
3. **Editor:** replace `appsscript.json` with [`apps-script/appsscript.json`](apps-script/appsscript.json), and `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs). Save.
4. **Deploy → New deployment:**
   1. Under **Select type**, choose **Web app**. Set **Execute as: Me** and **Who has access: Anyone**.
   2. Click **Deploy** and allow the permissions. Google warns that it hasn't verified the app: choose **Advanced → Go to Kid week**.
   3. Copy the **Web app URL** (it ends in `/exec`) into the Settings tab as `* | backend_url`.
5. **Run → `setup`:** the Execution log lists each calendar as OK or not, and prints the **edit link**. Open it on each device that should edit. To cut every device off, run `newKey`, then `setup` again.

### Updating the script

When `Code.gs` changes, paste the new version over the old one and save. Then go to **Deploy → Manage deployments**, click the pencil, set **Version: New version**, and click **Deploy**. The URL and the edit link stay the same. The page says so on Refresh if the script is older than the page expects.

## Settings tab

One row per value: `kid | key | value | note`. A kid of `*` means everyone. Blank values are ignored.

| key | who | example | meaning |
|---|---|---|---|
| `caretaker_calendar` | `*` | `Caretaker Calendar` | Calendar whose "Pickup" events set pickup. A name as shown in Google Calendar, or an address |
| `family_calendar` | `*` | `Family` | Its timed events show on every kid's week |
| `parent_calendars` | `*` | `Pat (Personal)` | A parent's own calendars, separated by `;` (`primary` = the script owner's). Only events that name a kid in the title, or have her calendar as a guest, are read; the rest never leave Google |
| `both_match` | `*` | `girls\|kids` | Words in a parent-calendar title that put the event on every kid's week |
| `pickup_title` | `*` | `Pickup` | Word that marks the pickup event |
| `pickup_after_min`, `travel_min` | `*` | `30` | Minutes from the event's start to pickup; minutes from pickup to home |
| `early:YYYY-MM-DD` | `*` | `11:30` | Early-dismissal time on that date |
| `weather_lat`, `weather_lon` | `*` | `37.76`, `-122.41` | Forecast location |
| `backend_url` | `*` | `https://script.google.com/…/exec` | The script's web app URL |
| `name`, `order`, `color` | kid | `Ada`, `1`, `#2D6FD1` | Tab label, tab order, page colour |
| `calendar` | kid | `Ada Calendar` | The kid's own calendar: appointments, trips |
| `match` | kid | `Ada\|Addie\|3rd grade\|A -` | Words in a parent-calendar title that mean this kid (whole words, any case; default: her name). A short form ending in `-`, like `A -`, counts only at the start of a title (`A- dentist`) |
| `dismissal`, `dismissal_wed` | kid | `15:00`, `14:00` | School-out times |
| `after_school` | kid | `Mon=ED; Fri=Carpool` | Dismissal-form default per weekday (`With <sibling>` works too) |
| `badges` | kid | `Mon=Share day; Thu=PE day; Thu=Library day` | Special days shown in the day header on school days (a day can have two) |
| `wake`, `morning` | kid | `07:00`, `Clean ears` | Wake time; morning tasks, separated by `;` |
| `bedtime`, `evening` | kid | `19:30`, `Take medicine` | Bedtime; evening tasks |
| `writing_min_week`, `writing_sessions` | kid | `20`, `2` | Weekly writing goal, split into sessions |
| `vt_days_week`, `vt_match`, `vt_exclude` | kid | `5`, `eye\|vision`, `exam` | Vision therapy days a week; which calendar events count |
| `vt_minutes` | kid | `30` | How long a vision therapy session lasts when it isn't an appointment (default 30) |
| `goal:<name>` | kid | `goal:Practice Soccer` = `2 x 10 min; Sat, Sun` | A goal every week: how many times, how long, and which days (`weekend`, `weekdays`, or days; none = least busy days). One row per goal |
| `weekend_task_time` | kid | `09:00` | Default time for tasks on days without school |
| `school_start` | `*` | `08:00` | Start of the school day; drags skip from here to home time (default 08:00) |

## Items tab (written by the page; edit on the page, not here)

`id | kid | date | time | end | emoji | title | kind | color | source | done | note | updated | cal`

`source` is `auto` (built by Refresh), `edited`, `hidden` or `custom`. Refresh replaces only `auto` rows. All cells are plain text.

A weekly goal is one `goaldef` row (dated the week's Monday, `note` like `3 × 15 min`) and one `goal` row per time, with ids `<goal id>-1`, `-2`, ….

## Emoji index

`emoji-index.json` is built from [emojibase-data](https://github.com/milesj/emojibase) (MIT) by `tools/build_emoji_index.mjs`, which keeps emoji up to Emoji 13 and drops flags, skin-tone variants and anything not for kids.

## Tests

```bash
node --test tests/rules.test.mjs tests/apps_script.test.mjs   # rules and the script, made-up family
node tests/page_check.mjs                                     # the page in Chromium: fill, add, edit, refresh, phone, print = 1 page
```

The page check runs the real `Code.gs` in Node behind fake Google services. Screenshots and PDFs go to `tests/out/`. CI runs everything on each push.
