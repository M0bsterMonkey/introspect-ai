// HELPER 1 — Ingestor
// Turns raw journal text, calendar (.ics) files and chat logs into one list of
// normalized, dated entries the other helpers can reason about.

import { wall, ymd, MIN, DAY, startOfDay, MONTHS } from '../time.js';
import { plansToEvents } from '../plans.js';
import { CANCEL_RE, LATE_RE, NEG_RE, POS_RE, NIGHT_RE, CRISIS_RE, NAME_RE, NOT_NAMES } from '../lexicon.js';

const MONTH_IDX = Object.fromEntries(MONTHS.map((m, i) => [m.toLowerCase(), i]));
const SELF_NAMES = new Set(['me', 'myself', 'i', 'you']);

function tag(text) {
  return {
    cancel: CANCEL_RE.test(text),
    lateReply: LATE_RE.test(text),
    neg: NEG_RE.test(text),
    pos: POS_RE.test(text),
    night: NIGHT_RE.test(text),
    crisis: CRISIS_RE.test(text),
  };
}

function namesIn(text) {
  const out = new Set();
  for (const m of text.matchAll(NAME_RE)) if (!NOT_NAMES.has(m[1])) out.add(m[1]);
  return [...out];
}

function firstTime(text) {
  const m = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (!m) return null;
  let h = +m[1] % 12;
  if (m[3].toLowerCase() === 'pm') h += 12;
  return { h, m: +(m[2] || 0) };
}

// ---------- date parsing (journal headers / message stamps) ----------
function parseLooseDate(s, now) {
  s = s.trim();
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return wall(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
  if (m && MONTH_IDX[m[1].slice(0, 3).toLowerCase()] !== undefined) {
    const mo = MONTH_IDX[m[1].slice(0, 3).toLowerCase()];
    let y = m[3] ? +m[3] : now.getUTCFullYear();
    let d = wall(y, mo, +m[2]);
    if (!m[3] && d.getTime() > now.getTime() + DAY) d = wall(y - 1, mo, +m[2]);
    return d;
  }
  m = s.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if (m) {
    let y = m[3] ? +m[3] : now.getUTCFullYear();
    if (y < 100) y += 2000;
    return wall(y, +m[1] - 1, +m[2]);
  }
  return null;
}

const HEADER_RE = /^\s*(?:#+\s*|\*\*)?(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+)?(\d{4}-\d{2}-\d{2}|[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/;

function parseJournal(text, now, warnings) {
  const lines = text.split(/\r?\n/);
  const entries = [];
  let cur = null;
  for (const line of lines) {
    const hm_ = line.length < 70 ? line.match(HEADER_RE) : null;
    const d = hm_ ? parseLooseDate(hm_[1], now) : null;
    if (d) {
      if (cur) entries.push(cur);
      const rest = line.slice(hm_.index + hm_[0].length).replace(/^\s*(\([^)]*\))?\s*[:\-—]?\s*/, '');
      cur = { date: d, body: rest.trim() ? [rest.trim()] : [] };
    } else if (line.trim()) {
      if (!cur) cur = { date: null, body: [] };
      cur.body.push(line.trim());
    }
  }
  if (cur) entries.push(cur);

  const dated = entries.filter((e) => e.date);
  if (!dated.length && entries.length) {
    // No dates at all: treat paragraphs as consecutive days ending today.
    warnings.push('No dates found in the journal — assumed one paragraph per day, ending today.');
    const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    return paras.map((p, i) => ({ date: new Date(startOfDay(now).getTime() - (paras.length - 1 - i) * DAY), body: [p] }));
  }
  if (dated.length < entries.length) warnings.push(`${entries.length - dated.length} journal block(s) had no date and were skipped.`);
  return dated;
}

// ---------- ICS ----------
function parseIcsDate(val, params, tzOffset) {
  const m = val.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
  if (!m) return null;
  let d = wall(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  if (m[7] === 'Z') d = new Date(d.getTime() - tzOffset * MIN); // UTC -> user's wall time
  return { date: d, allDay: !m[4] || /VALUE=DATE(?!-)/.test(params) };
}

function parseICS(text, tzOffset) {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const events = [];
  for (const block of unfolded.split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0];
    const ev = {};
    for (const line of body.split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const [key, ...params] = line.slice(0, i).split(';');
      const val = line.slice(i + 1).replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
      if (key === 'DTSTART') ev.start = parseIcsDate(val, params.join(';'), tzOffset);
      else if (key === 'DTEND') ev.end = parseIcsDate(val, params.join(';'), tzOffset);
      else if (key === 'SUMMARY') ev.summary = val.trim();
      else if (key === 'DESCRIPTION') ev.description = val.trim();
      else if (key === 'STATUS') ev.status = val.trim().toUpperCase();
    }
    if (!ev.start) continue;
    const start = ev.start.date;
    const end = ev.end ? ev.end.date : new Date(start.getTime() + (ev.start.allDay ? DAY : 60 * MIN));
    events.push({ start, end, allDay: ev.start.allDay, summary: ev.summary || '(untitled)', description: ev.description || '', cancelled: ev.status === 'CANCELLED' });
  }
  return events;
}

// ---------- chat logs ----------
const MSG_PATTERNS = [
  // [2026-11-03 21:14] Me: text
  /^\[?(\d{4}-\d{2}-\d{2})[ T,]+(\d{1,2}:\d{2})(?::\d{2})?\s*(am|pm)?\]?\s*[-–]?\s*([^:]{1,40}):\s*(.+)$/i,
  // 11/3/26, 9:14 PM - Name: text   (WhatsApp)
  /^\[?(\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(\d{1,2}:\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?\]?\s*[-–]?\s*([^:]{1,40}):\s*(.+)$/i,
];

function parseMessages(text, now, selfName, warnings) {
  const msgs = [];
  for (const line of text.split(/\r?\n/)) {
    for (const re of MSG_PATTERNS) {
      const m = line.trim().match(re);
      if (!m) continue;
      const d = parseLooseDate(m[1], now);
      if (!d) break;
      let [h, mi] = m[2].split(':').map(Number);
      const ap = (m[3] || '').replace(/\./g, '').toLowerCase();
      if (ap === 'pm' && h < 12) h += 12;
      if (ap === 'am' && h === 12) h = 0;
      const sender = m[4].trim();
      msgs.push({ date: new Date(d.getTime() + (h * 60 + mi) * MIN), sender, text: m[5].trim() });
      break;
    }
  }
  if (!msgs.length) return [];
  const self = (selfName || '').trim().toLowerCase();
  const isSelf = (s) => (self ? s.toLowerCase() === self : SELF_NAMES.has(s.toLowerCase()));
  const others = {};
  msgs.forEach((m) => { if (!isSelf(m.sender)) others[m.sender] = (others[m.sender] || 0) + 1; });
  const partner = Object.entries(others).sort((a, b) => b[1] - a[1])[0]?.[0] || 'them';
  if (!msgs.some((m) => isSelf(m.sender))) warnings.push(`Couldn't tell which messages are yours — set "Your name in chat" (we assumed "Me").`);
  return msgs.map((m) => ({ ...m, fromSelf: isSelf(m.sender), partner: isSelf(m.sender) ? partner : m.sender }));
}

/**
 * @param {{kind:'journal'|'calendar'|'messages', text:string, selfName?:string}[]} sources
 * @param {{now:Date, tzOffset:number}} ctx
 */
export function ingest(sources, ctx) {
  const { now, tzOffset } = ctx;
  const entries = [];
  const calendar = [];
  const warnings = [];
  let n = 0;
  const push = (e) => entries.push({ id: `e${++n}`, dateStr: ymd(e.date), ...e, flags: tag(e.text) });

  for (const src of sources || []) {
    const text = String(src.text || '').slice(0, 200000);
    if (!text.trim()) continue;
    if (src.kind === 'journal') {
      for (const j of parseJournal(text, now, warnings)) {
        const body = j.body.join(' ');
        const t = firstTime(body);
        push({ source: 'journal', date: t ? new Date(j.date.getTime() + (t.h * 60 + t.m) * MIN) : j.date, hasTime: !!t, text: body, who: namesIn(body) });
      }
    } else if (src.kind === 'calendar') {
      const evs = parseICS(text, tzOffset);
      if (!evs.length) warnings.push('The calendar file had no events (is it a .ics export?).');
      for (const ev of evs) {
        calendar.push(ev);
        const t = `${ev.summary}${ev.description ? ' — ' + ev.description : ''}${ev.cancelled ? ' (cancelled)' : ''}`;
        push({ source: 'calendar', date: ev.start, end: ev.end, hasTime: !ev.allDay, text: t, who: namesIn(ev.summary + ' ' + ev.description), cancelled: ev.cancelled, event: ev });
      }
    } else if (src.kind === 'plans') {
      // Texted plans ("coffee w maya tmrw 3pm") become calendar events, so
      // double-booking, cancellations and rescheduling all work as with a .ics file.
      const evs = plansToEvents(text, now);
      if (!evs.length) warnings.push("Couldn't read any plans. Try texts like “coffee w Maya tmrw 3pm”.");
      for (const ev of evs) {
        calendar.push(ev);
        push({ source: 'plans', date: ev.start, end: ev.end, hasTime: !ev.allDay, text: `${ev.summary}${ev.cancelled ? ' (cancelled)' : ''}`, who: namesIn(ev.summary.replace(/\bw\/\s*/g, 'with ')), cancelled: ev.cancelled, event: ev });
      }
    } else if (src.kind === 'messages') {
      const msgs = parseMessages(text, now, src.selfName, warnings);
      if (!msgs.length) warnings.push("Couldn't read the message log — use lines like “[2026-11-03 21:14] Me: text”.");
      for (const m of msgs) push({ source: 'messages', date: m.date, hasTime: true, text: m.text, who: [m.partner], fromSelf: m.fromSelf, sender: m.sender });
    }
  }
  entries.sort((a, b) => a.date - b.date);
  for (const e of entries) {
    if ((e.source === 'calendar' || e.source === 'plans') && e.cancelled) e.flags.cancel = true;
    if (e.source === 'messages' && !e.fromSelf) { e.flags.cancel = false; e.flags.lateReply = false; }
  }

  const people = {};
  entries.forEach((e) => e.who.forEach((p) => (people[p] = (people[p] || 0) + 1)));
  const range = entries.length ? { from: ymd(entries[0].date), to: ymd(entries[entries.length - 1].date) } : null;
  return {
    entries,
    calendar,
    people,
    warnings,
    safety: entries.some((e) => e.flags.crisis),
    stats: {
      total: entries.length,
      bySource: entries.reduce((o, e) => ((o[e.source] = (o[e.source] || 0) + 1), o), {}),
      range,
      upcomingEvents: calendar.filter((c) => !c.cancelled && c.start > now).length,
    },
  };
}

