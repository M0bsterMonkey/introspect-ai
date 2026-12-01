// Builds standard .ics calendar files (RFC 5545) and one-click Google Calendar
// links. Times are "floating", so each calendar app shows them in the user's
// own time zone. VALARM blocks make the user's phone pop the reminder, even
// when introspect.ai is closed.

import { icsStamp } from './time.js';

const esc = (s = '') => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

function fold(line) {
  if (line.length <= 74) return line;
  const parts = [line.slice(0, 74)];
  for (let i = 74; i < line.length; i += 73) parts.push(' ' + line.slice(i, i + 73));
  return parts.join('\r\n');
}

/**
 * @param {{uid:string,title:string,start:Date,end:Date,description?:string,rrule?:string,alarmMinutes?:number}[]} events
 */
export function buildICS(events, calName = 'introspect.ai') {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//introspect.ai//agent//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(calName)}`];
  for (const e of events) {
    L.push('BEGIN:VEVENT', `UID:${e.uid}@introspect.ai`, `DTSTAMP:${stamp}`, `DTSTART:${icsStamp(e.start)}`, `DTEND:${icsStamp(e.end)}`, `SUMMARY:${esc(e.title)}`);
    if (e.description) L.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.rrule) L.push(`RRULE:${e.rrule}`);
    L.push(
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`,
      `TRIGGER:-PT${Math.max(0, e.alarmMinutes ?? 10)}M`, 'END:VALARM', 'END:VEVENT'
    );
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

export function gcalLink(e) {
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: `${icsStamp(e.start)}/${icsStamp(e.end)}`,
    details: e.description || '',
  });
  if (e.rrule) p.set('recur', `RRULE:${e.rrule}`);
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

/** Tiny structural validator used by the Reviewer. */
export function validateICS(ics) {
  const problems = [];
  if (!ics.startsWith('BEGIN:VCALENDAR')) problems.push('missing BEGIN:VCALENDAR');
  if (!ics.trimEnd().endsWith('END:VCALENDAR')) problems.push('missing END:VCALENDAR');
  const ev = (ics.match(/BEGIN:VEVENT/g) || []).length;
  if (!ev || ev !== (ics.match(/END:VEVENT/g) || []).length) problems.push('unbalanced VEVENT blocks');
  if ((ics.match(/BEGIN:VALARM/g) || []).length < ev) problems.push('an event has no alarm (VALARM)');
  if (!/DTSTART:\d{8}T\d{6}/.test(ics)) problems.push('bad DTSTART');
  return problems;
}
