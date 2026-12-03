// Plans: turns casual texts like "coffee w maya tmrw 3pm" or "gym mon wed fri 7am"
// into calendar events. Shared by the browser (live mini calendar), the server
// (/api/agent ingest) and the CLI, so every place reads a plan the same way.
//
// A "plans log" is the list of texts the user sent, each with the time it was
// sent (relative words like "tomorrow" depend on it):
//     [2026-12-03 09:14] coffee w maya tmrw 3pm
// Replaying the log in order gives the plan list, including cancellations
// ("cancel coffee with maya") and follow-ups ("at 4" after "dentist friday").

import { wall, ymd, MIN, DAY, startOfDay, MONTHS, WEEKDAYS, overlaps, fmtTime, fmtDate } from './time.js';
import { CANCEL_RE, NOT_NAMES } from './lexicon.js';

const WD_RE = /\b(sun(?:day)?s?|mon(?:day)?s?|tue(?:s|sday)?s?|wed(?:s|nesday)?s?|thu(?:r|rs|rsday)?s?|fri(?:day)?s?|sat(?:urday)?s?)\b/gi;
const WD_IDX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const MONTH_IDX = Object.fromEntries(MONTHS.map((m, i) => [m.toLowerCase(), i]));
const MONTH_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i;
// Words that hint at a time when none is written. They stay in the title.
const SOFT_TIMES = [
  [/\bbreakfast\b/i, 8 * 60], [/\bbrunch\b/i, 11 * 60], [/\blunch\b/i, 12 * 60], [/\bdinner\b/i, 19 * 60],
];
const PART_OF_DAY = { morning: 9 * 60, afternoon: 14 * 60, evening: 18 * 60, night: 20 * 60, tonight: 20 * 60 };
const NOT_A_NAME = new Set([...NOT_NAMES].map((w) => w.toLowerCase()).concat(
  'the my a an his her their our friends friend team group everyone people roommate roommates bf gf boyfriend girlfriend family classmates squad crew'.split(' ')));
const FILLER_START = /^(?:(?:i\s+(?:have|got|need|want)\s+(?:to\s+)?)|i'?ve got|i'?m (?:going to|gonna)?|im (?:going to|gonna)?|gonna|going to|need to|have to|remind me to|reminder:?|plan:?|plans:?|add:?|schedule:?|i'?ll|will|i\s)+/i;
const EDGE_WORDS = /^(?:at|on|from|to|this|next|every|the|by|and|in|for|@|,|-|–)\s+|\s+(?:at|on|from|to|this|next|every|the|by|and|in|for|@|,|-|–)$/i;

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const atMin = (day, m) => new Date(startOfDay(day).getTime() + m * MIN);

function hour12(h, ap, guessPm = true) {
  ap = (ap || '').replace(/\./g, '').toLowerCase();
  if (ap.startsWith('p')) return h % 12 + 12;
  if (ap.startsWith('a')) return h % 12;
  if (h >= 13) return h;
  if (h === 12) return 12;
  return guessPm && h >= 1 && h <= 6 ? h + 12 : h; // "at 3" means 3pm; "at 9" means 9am
}

/**
 * Parse one text into a plan.
 * @param {string} text
 * @param {Date} sentAt wall-clock date the text was sent
 * @returns {{title:string, who:string[], start:Date|null, end:Date|null, allDay:boolean, repeat:number[]|null,
 *            cancel:boolean, hasDate:boolean, hasTime:boolean, dateOnly:Date|null}}
 */
export function parsePlan(text, sentAt) {
  let s = ` ${String(text || '').replace(/\s+/g, ' ').trim()} `;
  const take = (re, fn) => { s = s.replace(re, (...m) => { fn(m); return ' '; }); };
  const out = { cancel: CANCEL_RE.test(text), repeat: null, hasDate: false, hasTime: false };
  let day = null, startMin = null, endMin = null, durMin = null, softMin = null, relStart = null;

  // Repeats
  take(/\b(?:every\s*day|everyday|daily)\b/i, () => { out.repeat = [0, 1, 2, 3, 4, 5, 6]; });
  take(/\b(?:every\s+)?weekdays\b/i, () => { out.repeat = [1, 2, 3, 4, 5]; });
  take(/\bevery\s+weekend\b|\bweekends\b/i, () => { out.repeat = [0, 6]; });

  // Absolute dates
  take(/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => { day = wall(+m[1], +m[2] - 1, +m[3]); });
  if (!day) take(MONTH_RE, (m) => {
    const mo = MONTH_IDX[m[1].slice(0, 3).toLowerCase()];
    let d = wall(m[3] ? +m[3] : sentAt.getUTCFullYear(), mo, +m[2]);
    if (!m[3] && d < startOfDay(sentAt) - 60 * DAY) d = wall(sentAt.getUTCFullYear() + 1, mo, +m[2]);
    day = d;
  });
  if (!day) take(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/, (m) => {
    let y = m[3] ? +m[3] : sentAt.getUTCFullYear(); if (y < 100) y += 2000;
    let d = wall(y, +m[1] - 1, +m[2]);
    if (!m[3] && d < startOfDay(sentAt) - 60 * DAY) d = wall(y + 1, +m[1] - 1, +m[2]);
    day = d;
  });

  // Relative dates
  const today = startOfDay(sentAt);
  if (!day) take(/\b(?:the\s+)?day after (?:tomorrow|tmrw|tmr)\b/i, () => { day = new Date(today.getTime() + 2 * DAY); });
  if (!day) take(/\b(?:tomorrow|tmrw|tmrow|tmr|tomoz|2morrow)\b/i, () => { day = new Date(today.getTime() + DAY); });
  if (!day) take(/\btoday\b|\btdy\b/i, () => { day = today; });
  if (!day) take(/\bin (\d{1,2}) days?\b/i, (m) => { day = new Date(today.getTime() + +m[1] * DAY); });
  take(/\bin (\d{1,3}|an?|half an?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i, (m) => {
    const n = /half/i.test(m[1]) ? 0.5 : /^an?$/i.test(m[1]) ? 1 : +m[1];
    const mins = /^h/i.test(m[2]) ? n * 60 : n;
    relStart = new Date(Math.ceil((sentAt.getTime() + mins * MIN) / (5 * MIN)) * 5 * MIN);
  });

  // Weekdays: "fri", "next friday", "mon wed fri", "every monday", "tuesdays"
  const wds = [];
  let plural = false;
  take(/\b(?:every|each)\s+(?=\w)/i, () => { plural = true; });
  s = s.replace(new RegExp(String.raw`\b(?:on\s+|this\s+|next\s+)?` + WD_RE.source, 'gi'), (m0, w) => {
    const k = w.toLowerCase().slice(0, 3);
    if (k === 'sat' && /^sat\b/i.test(w) && /\bsat (?:with|w|next|down|in|on)\b/i.test(s)) return m0; // "sat with" is a verb
    if (/(?:days|s)$/i.test(w) && !/^(?:tues|weds|thurs)$/i.test(w)) plural = true;
    wds.push(WD_IDX[k]);
    return ' ';
  });
  const uniqWds = [...new Set(wds)];
  if (uniqWds.length > 1 || (uniqWds.length && plural)) out.repeat = uniqWds.sort();
  else if (uniqWds.length === 1 && !day) {
    const diff = (uniqWds[0] - today.getUTCDay() + 7) % 7;
    day = new Date(today.getTime() + diff * DAY); // today counts if it's the same weekday
    out._sameDayWd = diff === 0;
  }
  take(/\bthis weekend\b/i, () => { if (!day) day = new Date(today.getTime() + ((6 - today.getUTCDay() + 7) % 7) * DAY); });

  // Times: ranges first ("3-5pm", "from 10:30 to 12", "7pm-9pm"), then single ("3pm", "at 4", "15:00")
  take(/\b(?:from\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?\s*(?:-|–|to|till|until|til)\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?(?![\w/])/i, (m) => {
    const [, h1, m1, ap1, h2, m2, ap2] = m;
    if (+h1 > 24 || +h2 > 24) return;
    let e = hour12(+h2, ap2) * 60 + +(m2 || 0);
    let st = hour12(+h1, ap1 || ap2) * 60 + +(m1 || 0);
    if (!ap1 && ap2 && st > e) st -= 12 * 60; // "11-1pm" → 11am
    if (!ap1 && !ap2 && st > e) e += 12 * 60;  // "9-1" → 9am-1pm
    startMin = st; endMin = e;
  });
  if (startMin == null) take(/(?:\b(?:at|@)\s*)?\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=\s|$|[,.!?)])/i, (m) => { startMin = hour12(+m[1], m[3]) * 60 + +(m[2] || 0); });
  if (startMin == null) take(/(?:\b(?:at|@)\s*)?\b([01]?\d|2[0-3]):([0-5]\d)\b/i, (m) => { startMin = hour12(+m[1], '', !/^0/.test(m[1])) * 60 + +m[2]; });
  if (startMin == null) take(/(?:\bat|@)\s*(\d{1,2})\b(?!\s*(?:min|hour|hr|day|week|people|ppl))/i, (m) => { if (+m[1] <= 24) startMin = hour12(+m[1], '') * 60; });
  if (startMin == null) take(/\b(noon|midday|midnight)\b/i, (m) => { startMin = /mid/i.test(m[1]) && !/midday/i.test(m[1]) ? 23 * 60 + 59 : 12 * 60; });

  // Duration: "for 2 hours", "for 30 min", "for an hour"
  take(/\bfor\s+(\d+(?:\.\d+)?|an?|half an?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i, (m) => {
    const n = /half/i.test(m[1]) ? 0.5 : /^an?$/i.test(m[1]) ? 1 : +m[1];
    durMin = Math.round(/^h/i.test(m[2]) ? n * 60 : n);
  });

  // Parts of day ("tomorrow morning", "tonight") only if nothing better
  take(/\b(?:in the\s+|this\s+)?(morning|afternoon|evening|tonight|night)\b/i, (m) => {
    const k = m[1].toLowerCase();
    if (k === 'tonight' && !day) day = today;
    if (startMin == null) softMin = PART_OF_DAY[k];
  });
  if (startMin == null && softMin == null) for (const [re, m] of SOFT_TIMES) if (re.test(text)) { softMin = m; break; }

  // Title + people
  let title = s.replace(/[!?.]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 4; i++) title = title.replace(FILLER_START, '').replace(EDGE_WORDS, '').trim();
  title = title.replace(/\s+(?:at|on|from|@)\s*$/i, '').replace(/^[,\-–:]+|[,\-–:]+$/g, '').trim();
  const who = [];
  title = title.replace(/\b(with|w\/|w|and|&|meet(?:ing)?|see(?:ing)?|call(?:ing)?|text(?:ing)?|on)\s+([A-Za-z][a-z'-]{1,15})\b/gi, (m0, pre, name) => {
    if (NOT_A_NAME.has(name.toLowerCase())) return m0;
    if (/^(?:and|&|on)$/i.test(pre) && !who.length && name[0] !== name[0].toUpperCase()) return m0;
    const n = cap(name.toLowerCase());
    if (!who.includes(n)) who.push(n);
    return `${pre.toLowerCase() === 'w' ? 'w/' : pre} ${n}`;
  });
  title = cap(title.replace(/\bw\/\s+/gi, 'w/ ').replace(/\s+/g, ' ').trim());
  out.title = title;
  out.who = who;

  // Resolve start/end
  if (relStart) { out.start = relStart; out.hasDate = out.hasTime = true; }
  else {
    const m = startMin ?? softMin;
    out.hasDate = !!day || !!out.repeat;
    out.hasTime = startMin != null || softMin != null;
    if (m != null) {
      if (!day && !out.repeat) day = atMin(today, m) > sentAt ? today : new Date(today.getTime() + DAY);
      if (out.repeat && !day) day = nextRepeatDay(out.repeat, sentAt, m);
      if (out._sameDayWd && !out.cancel && atMin(day, m) < sentAt) day = new Date(day.getTime() + 7 * DAY);
      out.start = atMin(day, m);
    } else {
      if (out.repeat && !day) day = nextRepeatDay(out.repeat, sentAt, 0);
      out.start = day ? new Date(day.getTime()) : null;
      out.dateOnly = day || null;
    }
  }
  delete out._sameDayWd;
  if (out.start) {
    const span = durMin ?? (endMin != null && startMin != null ? endMin - startMin : 60);
    out.end = new Date(out.start.getTime() + Math.max(5, span) * MIN);
  } else out.end = null;
  out.allDay = !!out.start && !out.hasTime;
  if (out.allDay) out.end = new Date(out.start.getTime() + DAY);
  return out;
}

function nextRepeatDay(repeat, after, minutes) {
  const base = startOfDay(after);
  for (let i = 0; i < 8; i++) {
    const d = new Date(base.getTime() + i * DAY);
    if (repeat.includes(d.getUTCDay()) && atMin(d, minutes) > after) return d;
  }
  return base;
}

// ---------------- log replay ----------------
const LOG_LINE = /^\s*\[(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})\]\s*(.+)$/;

/** Serialize messages [{at:'YYYY-MM-DDTHH:MM', text}] into a plans log. */
export const toLog = (msgs) => msgs.map((m) => `[${m.at.replace('T', ' ')}] ${m.text.replace(/\s*\n\s*/g, ' ')}`).join('\n');

/** Parse a plans log back into messages. Lines without a stamp use `fallbackAt`. */
export function fromLog(text, fallbackAt) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = line.match(LOG_LINE);
    if (m) out.push({ at: `${m[1]}T${m[2]}:${m[3]}`, text: m[4].trim() });
    else out.push({ at: fallbackAt, text: line.trim() });
  }
  return out;
}

const atToWall = (at) => { const [d, t] = at.split('T'); const [y, mo, da] = d.split('-').map(Number); const [h, mi] = (t || '00:00').split(':').map(Number); return wall(y, mo - 1, da, h, mi); };
const STOP = new Set('with and the for our his her their you not cancel cancelled canceled cancelling cant can make made skip skipping skipped bail bailed bailing flake flaked ditch ditched today tomorrow tmrw tonight anymore going gonna have need off out raincheck rain check'.split(' '));
const keyWords = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((w) => w.length > 2 && !STOP.has(w));

/**
 * Replay messages into plans. Each message is either a new plan, a follow-up
 * that fills in a missing time, or a cancellation of an earlier plan.
 * @returns {{plans: object[], replies: {msg:number, kind:string, planId?:string, note?:string}[]}}
 */
export function replay(msgs) {
  const plans = [];
  const replies = [];
  msgs.forEach((msg, i) => {
    const sentAt = atToWall(msg.at);
    const p = parsePlan(msg.text, sentAt);
    const last = plans[plans.length - 1];

    // Follow-up: "at 4" / "friday 3pm" right after a plan that had no time.
    if (last && last.needsTime && !p.cancel && !keyWords(p.title).length && (p.hasTime || p.hasDate)) {
      const day = p.hasDate && !p.repeat ? p.start : last.start || p.start;
      const mins = p.hasTime ? p.start.getUTCHours() * 60 + p.start.getUTCMinutes() : null;
      if (p.repeat) last.repeat = p.repeat;
      if (mins != null) {
        last.start = atMin(day, mins);
        last.end = new Date(last.start.getTime() + (p.end - p.start));
        last.allDay = false;
      } else { last.start = day; last.end = new Date(day.getTime() + DAY); }
      last.needsTime = !p.hasTime;
      last.msgs.push(i);
      replies.push({ msg: i, kind: 'updated', planId: last.id });
      return;
    }
    if (last && last.needsTime) last.needsTime = false; // moved on: keep it as an all-day plan

    // Cancellation of an existing plan
    if (p.cancel) {
      const target = findTarget(plans, p, sentAt);
      if (target) {
        const occ = target.repeat ? ymd(p.hasDate ? p.start : nextOccurrence(target, sentAt) || target.start) : null;
        if (occ) (target.skips ||= []).push(occ); else target.cancelled = true;
        target.cancelNote = msg.text;
        target.msgs.push(i);
        replies.push({ msg: i, kind: 'cancelled', planId: target.id, note: occ });
        return;
      }
      // "bailed on maya for coffee today": no plan to match, record it as a cancelled plan
      p.cancelled = true;
    }

    if (!p.title && !p.start) { replies.push({ msg: i, kind: 'unclear' }); return; }
    const plan = {
      id: `p${i}`, title: p.title || 'Plan', who: p.who, start: p.start, end: p.end, allDay: p.allDay,
      repeat: p.repeat, cancelled: !!p.cancelled, needsTime: !p.hasTime && !p.cancelled, msgs: [i], text: msg.text, sentAt,
    };
    if (!plan.start) { plan.start = startOfDay(sentAt); plan.end = new Date(plan.start.getTime() + DAY); plan.allDay = true; }
    plans.push(plan);
    replies.push({ msg: i, kind: p.cancelled ? 'cancelled-new' : plan.needsTime ? 'needs-time' : 'added', planId: plan.id });
  });
  return { plans, replies };
}

function findTarget(plans, p, sentAt) {
  const words = keyWords(p.title);
  let best = null, bestScore = 0;
  for (const pl of plans) {
    if (pl.cancelled) continue;
    let score = 0;
    const tw = keyWords(pl.title);
    score += words.filter((w) => tw.some((t) => t.startsWith(w.slice(0, 4)))).length * 2;
    score += p.who.filter((w) => pl.who.includes(w)).length * 3;
    if (p.hasDate && !pl.repeat && ymd(pl.start) === ymd(p.start)) score += 2;
    if (p.hasDate && pl.repeat && pl.repeat.includes(p.start.getUTCDay())) score += 1;
    if (!pl.repeat && pl.end < sentAt) score -= 1; // already over
    if (score > bestScore || (score === bestScore && score > 0 && pl.start > best.start)) { best = pl; bestScore = score; }
  }
  return bestScore >= 2 ? best : null;
}

function nextOccurrence(plan, after) {
  return expand([plan], after, new Date(after.getTime() + 8 * DAY), { keepSkipped: false })[0]?.start || null;
}

/**
 * Expand plans into dated occurrences between `from` and `to` (wall dates).
 * Repeating plans run for 12 weeks from their first day.
 */
export function expand(plans, from, to, { keepSkipped = true } = {}) {
  const out = [];
  for (const p of plans) {
    if (!p.repeat) {
      if (p.end > from && p.start < to) out.push(occ(p, p.start, p.end, p.cancelled));
      continue;
    }
    const dur = p.end - p.start;
    const mins = p.start.getUTCHours() * 60 + p.start.getUTCMinutes();
    const first = startOfDay(p.start);
    const stop = Math.min(to.getTime(), first.getTime() + 12 * 7 * DAY);
    for (let t = Math.max(first.getTime(), startOfDay(from).getTime()); t < stop; t += DAY) {
      const d = new Date(t);
      if (!p.repeat.includes(d.getUTCDay())) continue;
      const s = atMin(d, mins);
      if (s < p.start && ymd(s) !== ymd(p.start)) continue;
      const skipped = p.cancelled || (p.skips || []).includes(ymd(d));
      if (skipped && !keepSkipped) continue;
      if (s.getTime() + dur > from.getTime()) out.push(occ(p, s, new Date(s.getTime() + dur), skipped));
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
const occ = (p, start, end, cancelled) => ({ planId: p.id, title: p.title, who: p.who, start, end, allDay: p.allDay, cancelled, repeat: p.repeat, key: `${p.id}@${ymd(start)}` });

/** Pairs of live, timed occurrences that overlap. */
export function findClashes(occs) {
  const live = occs.filter((o) => !o.cancelled && !o.allDay).sort((a, b) => a.start - b.start);
  const out = [];
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length && live[j].start < live[i].end; j++)
      if (overlaps(live[i].start, live[i].end, live[j].start, live[j].end)) out.push([live[i], live[j]]);
  return out;
}

/** Group occurrences into habits: a repeating plan, or the same kind of plan on 3+ different days. */
export function findHabits(plans, occs) {
  const groups = {};
  for (const o of occs) {
    if (o.cancelled) continue;
    const k = habitKey(o.title);
    if (!k) continue;
    (groups[k] ||= { key: k, title: o.title, days: new Set(), planIds: new Set(), repeat: null });
    groups[k].days.add(ymd(o.start));
    groups[k].planIds.add(o.planId);
    if (o.repeat) groups[k].repeat = o.repeat;
  }
  return Object.values(groups)
    .filter((g) => g.repeat || g.days.size >= 3)
    .map((g) => ({ key: g.key, title: g.title, count: g.days.size, perWeek: g.repeat ? g.repeat.length : null, planIds: [...g.planIds] }))
    .sort((a, b) => b.count - a.count);
}
export function habitKey(title) {
  const w = keyWords(String(title).replace(/\bw\/\s*\w+/gi, '')).filter((x) => !/^(?:session|time|quick|again)$/.test(x));
  return w.slice(0, 2).join(' ');
}

/** Short human description used by the chat replies. */
export function describe(p) {
  if (!p.start) return p.title;
  const when = p.allDay ? fmtDate(p.start) : `${fmtDate(p.start)} · ${fmtTime(p.start)}–${fmtTime(p.end)}`;
  if (!p.repeat) return when;
  const days = p.repeat.length === 7 ? 'every day' : p.repeat.length === 5 && !p.repeat.includes(0) && !p.repeat.includes(6) ? 'weekdays'
    : p.repeat.map((d) => WEEKDAYS[d].slice(0, 3)).join(' ');
  return `${days}${p.allDay ? '' : ` · ${fmtTime(p.start)}–${fmtTime(p.end)}`} (from ${fmtDate(p.start)})`;
}

/**
 * Turn a plans log into calendar events for the agent (same shape parseICS gives).
 * Past + next 4 weeks.
 */
export function plansToEvents(logText, now) {
  const msgs = fromLog(logText, `${ymd(now)}T${now.toISOString().slice(11, 16)}`);
  const { plans } = replay(msgs);
  if (!plans.length) return [];
  const from = new Date(Math.min(...plans.map((p) => p.start.getTime())) - DAY);
  const to = new Date(now.getTime() + 28 * DAY);
  return expand(plans, from, to).map((o) => ({
    start: o.start, end: o.end, allDay: o.allDay, summary: o.title,
    description: o.repeat ? 'repeating plan' : '', cancelled: o.cancelled, fromPlans: true,
  }));
}
