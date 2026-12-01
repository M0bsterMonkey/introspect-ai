// Time utilities.
// Every Date used by the agent is a "wall-clock" date: its UTC fields hold the
// user's LOCAL time. This keeps server (UTC) and browser (local) behaviour
// identical, and lets us emit "floating" calendar times that each calendar app
// interprets in the user's own time zone.

export const MIN = 60000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const ICS_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export const wall = (y, m, d, h = 0, mi = 0) => new Date(Date.UTC(y, m, d, h, mi));
export const nowWall = (nowMs, tzOffsetMin = 0) => new Date(nowMs - tzOffsetMin * MIN);
export const ymd = (d) => d.toISOString().slice(0, 10);
export const hm = (d) => d.toISOString().slice(11, 16);
export const addMin = (d, m) => new Date(d.getTime() + m * MIN);
export const startOfDay = (d) => wall(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
export const minutesOfDay = (d) => d.getUTCHours() * 60 + d.getUTCMinutes();
export const icsStamp = (d) => d.toISOString().replace(/[-:]/g, '').slice(0, 15); // YYYYMMDDTHHMMSS

export function fromYmd(s) {
  const [y, m, d] = s.split('-').map(Number);
  return wall(y, m - 1, d);
}

export function fmtTime(d) {
  let h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const ap = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return m ? `${h}:${String(m).padStart(2, '0')}${ap}` : `${h}${ap}`;
}

export function fmtDate(d) {
  return `${WEEKDAYS[d.getUTCDay()].slice(0, 3)}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export const fmtDateTime = (d) => `${fmtDate(d)} · ${fmtTime(d)}`;

/** Next occurrence of weekday `wd` at hh:mm that is strictly after `after` (+ minLead minutes). */
export function nextWeekdayAt(after, wd, h, m = 0, minLeadMin = 0) {
  const base = startOfDay(after);
  for (let i = 0; i < 15; i++) {
    const d = new Date(base.getTime() + i * DAY);
    if (d.getUTCDay() !== wd) continue;
    const t = wall(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m);
    if (t.getTime() > after.getTime() + minLeadMin * MIN) return t;
  }
  return null;
}

export const overlaps = (aS, aE, bS, bE) => aS < bE && bS < aE;
