// Made-up family for the tests: Ada (older, 3:00 dismissal) and Bo (younger,
// 2:45). Shapes match the real Settings tab and the backend's events.
export const SETTINGS = [
  ['*', 'pickup_title', 'Pickup'], ['*', 'pickup_after_min', '30'], ['*', 'travel_min', '30'],
  ['*', 'early:2026-12-18', '11:30'], ['*', 'caretaker_calendar', 'care@example.com'],
  ['ada', 'name', 'Ada'], ['ada', 'order', '1'], ['ada', 'calendar', 'ada@example.com'], ['ada', 'color', '#2D7BC9'],
  ['ada', 'dismissal', '15:00'], ['ada', 'dismissal_wed', '14:00'],
  ['ada', 'after_school', 'Mon=ED; Tue=ED; Wed=ED; Thu=ED; Fri=Carpool'],
  ['ada', 'badges', 'Mon=Share day; Thu=PE day; Fri=PE day'],
  ['ada', 'wake', '07:00'], ['ada', 'morning', 'Clean ears'], ['ada', 'bedtime', '19:30'], ['ada', 'evening', 'Take medicine'],
  ['ada', 'writing_min_week', '20'], ['ada', 'writing_sessions', '2'], ['ada', 'vt_days_week', '5'],
  ['bo', 'name', 'Bo'], ['bo', 'order', '2'], ['bo', 'calendar', 'bo@example.com'],
  ['bo', 'dismissal', '14:45'], ['bo', 'dismissal_wed', '13:45'],
  ['bo', 'after_school', 'Mon=ED; Tue=ED; Wed=ED; Thu=ED; Fri=With Ada'],
].map(([kid, key, value]) => ({ kid, key, value, note: '' }));

const LA = 'America/Los_Angeles', DEN = 'America/Denver';
const ev = (cal, title, start, end, tz = LA) => ({ cal, title, start, end, tz, allDay: false });
export const EVENTS = [
  ev('caretaker', 'Pickup', '2026-12-14T15:30:00-08:00', '2026-12-14T20:00:00-08:00'),
  ev('caretaker', 'Pickup', '2026-12-15T16:00:00-08:00', '2026-12-15T19:00:00-08:00'),
  ev('caretaker', 'Pickup, B swim', '2026-12-16T14:45:00-08:00', '2026-12-16T20:00:00-08:00'),
  ev('caretaker', 'Pickup', '2026-12-17T16:00:00-08:00', '2026-12-17T22:00:00-08:00'),
  ev('caretaker', 'Morning & Dropoff', '2026-12-18T07:00:00-08:00', '2026-12-18T09:00:00-08:00'),
  ev('ada', 'Ada eye', '2026-12-17T17:00:00-08:00', '2026-12-17T17:45:00-08:00'),
  ev('ada', 'Ada Eye Exam', '2026-12-15T08:00:00-08:00', '2026-12-15T08:30:00-08:00'),
  ev('ada', 'Flight SFO - DEN', '2026-12-20T10:50:00-08:00', '2026-12-20T13:37:00-08:00'),
  ev('bo', 'B - Swim', '2026-12-16T16:00:00-08:00', '2026-12-16T16:30:00-08:00'),
  ev('ada', 'Ada Ski School', '2026-12-22T08:30:00-08:00', '2026-12-22T14:30:00-08:00', DEN),
  { cal: 'caretaker', title: 'Away', start: '2026-12-19', end: '2027-01-03', allDay: true },
];

export const SCHOOL = [
  { date: '2026-12-18', cat: 'early', title: 'Winter Celebration' },
  { date: '2026-12-21', end: '2027-01-01', cat: 'break', title: 'Winter break' },
];
