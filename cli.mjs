#!/usr/bin/env node
// introspect.ai command line: runs the same agent as the website (rule engine
// + Reviewer) and writes a calendar file. Used by the "Schedule It" skill.
//
//   node cli.mjs --journal notes.md --calendar cal.ics --messages chat.txt \
//                --calendar-json events.json --freq weekly --day 0 --time 19:00 \
//                --plans plans.txt --out introspect-plan.ics [--self "Me"] [--sample]
//
// --plans takes texted plans, one per line, e.g. "[2026-12-03 09:14] coffee w maya tmrw 3pm"
// (lines without a [stamp] are read as sent right now).
//
// --calendar-json takes [{ "summary", "start", "end", "status" }] with local
// ISO times (e.g. from the Google Calendar connector).
import { readFileSync, writeFileSync } from 'node:fs';
import { runAgent } from './lib/agent.js';
import { buildICS } from './lib/ics.js';

const args = process.argv.slice(2);
const get = (k) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const read = (p) => readFileSync(p, 'utf8');
const sources = [];

if (args.includes('--sample')) {
  const s = await import('./js/samples.js');
  sources.push({ kind: 'journal', text: s.sampleJournal() }, { kind: 'calendar', text: s.sampleCalendar() }, { kind: 'messages', text: s.sampleMessages() }, { kind: 'plans', text: s.samplePlans() });
}
if (get('journal')) sources.push({ kind: 'journal', text: read(get('journal')) });
if (get('messages')) sources.push({ kind: 'messages', text: read(get('messages')), selfName: get('self') });
if (get('plans')) sources.push({ kind: 'plans', text: read(get('plans')) });
if (get('calendar')) sources.push({ kind: 'calendar', text: read(get('calendar')) });
if (get('calendar-json')) {
  const stamp = (s) => String(s).replace(/[-:]/g, '').replace(/\.\d+/, '').slice(0, 15);
  const evs = JSON.parse(read(get('calendar-json')));
  const ics = ['BEGIN:VCALENDAR', ...evs.flatMap((e, i) => ['BEGIN:VEVENT', `UID:j${i}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(e.end || e.start)}`, `SUMMARY:${String(e.summary || '').replace(/\n/g, ' ')}`, e.status ? `STATUS:${String(e.status).toUpperCase()}` : '', 'END:VEVENT'].filter(Boolean)), 'END:VCALENDAR'].join('\n');
  sources.push({ kind: 'calendar', text: ics });
}
if (!sources.length) {
  console.error('Give at least one of --journal, --plans, --calendar, --calendar-json, --messages (or --sample).');
  process.exit(1);
}

const res = await runAgent({
  sources,
  tzOffset: new Date().getTimezoneOffset(),
  checkin: { freq: get('freq') || 'weekly', weekday: +(get('day') ?? 0), time: get('time') || '19:00' },
  siteUrl: get('site') || 'https://introspect-ai.vercel.app',
});

const out = get('out') || 'introspect-plan.ics';
const events = res.actions.map((a) => ({ ...a.event, start: new Date(a.event.start + ':00Z'), end: new Date(a.event.end + ':00Z') }));
if (events.length) writeFileSync(out, buildICS(events, 'introspect.ai plan'));

console.log(JSON.stringify({
  mode: res.mode,
  today: res.today,
  stats: res.stats,
  warnings: res.warnings,
  safety: res.safety,
  patterns: res.patterns.map(({ type, subject, title, insight, count, evidence, science }) => ({ type, subject, title, insight, count, evidence, cite: science?.cite })),
  actions: res.actions.map(({ type, title, text, why, event }) => ({ type, title, text, why, event: { title: event.title, start: event.start, end: event.end, rrule: event.rrule, alarmMinutes: event.alarmMinutes, description: event.description } })),
  review: res.tasks.map((t) => ({ helper: t.helperName, task: t.title, status: t.status, attempts: t.attempts.length, rejected: t.attempts.filter((a) => !a.review.pass).map((a) => a.review.feedback) })),
  icsFile: events.length ? out : null,
}, null, 2));
