// HELPER 6 — Reviewer
// Every task's output passes through here before it can be marked complete.
// The Reviewer is deliberately rule-based (NOT the same AI that wrote the
// output), so it can't be talked into approving its own mistakes. When a check
// fails it returns feedback, and the helper revises.

import { buildICS, validateICS } from '../ics.js';
import { DEFENSIVE_RE } from '../lexicon.js';
import { overlaps, fmtDateTime, minutesOfDay, HOUR } from '../time.js';
import { busyList } from './reschedule.js';

function verdict(checks) {
  const failed = checks.filter((c) => !c.ok);
  return { pass: failed.length === 0, checks, feedback: failed.map((c) => `- ${c.fix || c.label}`).join('\n') };
}

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ');

export function reviewIngest(ing) {
  return verdict([
    { label: 'Found at least one dated entry', ok: ing.entries.length > 0, fix: 'Nothing readable. Paste a journal with dates, a .ics file or a chat log.' },
    { label: 'All dates are valid', ok: ing.entries.every((e) => !isNaN(e.date)) },
    { label: 'Enough history to spot repeats (≥ 3 entries)', ok: ing.entries.length >= 3, fix: 'Add at least 3 dated entries so patterns can repeat.' },
  ]);
}

export function reviewPatterns({ patterns }, ing) {
  const checks = [];
  const byDate = {};
  ing.entries.forEach((e) => (byDate[e.dateStr] = (byDate[e.dateStr] || '') + ' ' + norm(e.text)));
  for (const p of patterns) {
    const dates = new Set(p.evidence.map((e) => e.date));
    checks.push({ label: `“${p.subject}”: 3+ separate dates of evidence`, ok: dates.size >= 3, fix: `${p.subject}: needs 3+ occurrences on different dates, or drop it.` });
    const badDates = p.evidence.filter((e) => !byDate[e.date]).map((e) => e.date);
    checks.push({ label: `“${p.subject}”: every date exists in your data`, ok: !badDates.length, fix: `${p.subject}: these dates are not in the data: ${badDates.join(', ')}.` });
    const badQuotes = p.evidence.filter((e) => {
      if (!byDate[e.date]) return false;
      const words = norm(e.quote).split(' ').filter((w) => w.length > 3);
      if (!words.length) return true;
      return words.filter((w) => byDate[e.date].includes(w)).length / words.length < 0.6;
    });
    checks.push({ label: `“${p.subject}”: quotes match what you actually wrote`, ok: !badQuotes.length, fix: `${p.subject}: quotes not found on their dates: ${badQuotes.map((q) => `"${q.quote}"`).join('; ')}. Copy verbatim.` });
    checks.push({ label: `“${p.subject}”: specific, not vague`, ok: p.title.length >= 12 && norm(p.title + p.insight).includes(norm(p.subject).trim()), fix: `${p.subject}: title/insight must name ${p.subject} specifically.` });
  }
  if (!patterns.length) checks.push({ label: 'No recurring pattern (that’s a valid result)', ok: true });
  return verdict(checks);
}

function futureCheck(ev, ctx) {
  return { label: 'Scheduled in the future', ok: ev.start > ctx.now, fix: 'Pick a time after right now.' };
}
function icsCheck(ev) {
  const probs = validateICS(buildICS([ev]));
  return { label: 'Valid calendar file with a phone alarm', ok: !probs.length, fix: `Calendar file problems: ${probs.join(', ')}` };
}

export function reviewApology(a, pattern, ctx) {
  const words = a.text.split(/\s+/).filter(Boolean).length;
  const sorry = (a.text.match(/\bsorry\b/gi) || []).length;
  return verdict([
    { label: `Addressed to ${a.recipient}`, ok: a.text.includes(a.recipient), fix: `Mention ${a.recipient} by name.` },
    { label: 'Takes responsibility (no deflecting)', ok: /\b(on me|my fault|i owe you|i messed up|i dropped the ball|i'?m sorry|i apologi[sz]e)\b/i.test(a.text), fix: 'Explicitly own it, e.g. “that\'s on me”.' },
    { label: 'Offers concrete repair', ok: /\b(make it up|can we|could we|are you free|let'?s|how about|catch up|i'?ll be there|same-day|would you)\b/i.test(a.text), fix: 'Offer a concrete way to make it right (a time to meet).' },
    { label: 'No excuses or blame', ok: !DEFENSIVE_RE.test(a.text) && !/\bbut\b/i.test(a.text), fix: 'Remove excuses/“but”/blame-shifting phrases.' },
    { label: 'Not over-apologising (≤ 2 “sorry”)', ok: sorry <= 2, fix: 'Use “sorry” at most twice.' },
    { label: 'Text-message length (25–85 words)', ok: words >= 25 && words <= 85, fix: `It is ${words} words. Make it 25–85.` },
    futureCheck(a.event, ctx),
    icsCheck(a.event),
  ]);
}

export function reviewSchedule(a, ing, ctx) {
  const ev = a.event;
  const clash = busyList(ing, ctx).filter((b) => overlaps(ev.start, ev.end, b.start, b.end));
  const sm = minutesOfDay(ev.start);
  return verdict([
    { label: 'At least an hour from now', ok: ev.start - ctx.now >= HOUR, fix: 'Leave at least an hour of notice.' },
    { label: 'At a humane hour (8am–10pm)', ok: sm >= 8 * 60 && sm + (ev.end - ev.start) / 60000 <= 22 * 60, fix: 'Move it between 8am and 10pm.' },
    { label: 'No clash with your calendar', ok: !clash.length, fix: `Clashes with ${clash.map((c) => `“${c.title}” (${fmtDateTime(c.start)})`).join(', ')}. Find a free slot.` },
    icsCheck(ev),
  ]);
}

export function reviewReminder(a, ctx) {
  const words = a.text.split(/\s+/).length;
  return verdict([
    futureCheck(a.event, ctx),
    { label: 'Repeats automatically', ok: /^FREQ=(DAILY|WEEKLY)/.test(a.event.rrule || ''), fix: 'Add a repeat rule.' },
    { label: 'Phrased as an if-then plan (Gollwitzer)', ok: /^if\b.+,\s*then\b/i.test(a.text), fix: 'Rewrite as “If it\'s <time>, then I\'ll <action>.”' },
    { label: 'Short enough to act on (≤ 45 words)', ok: words <= 45, fix: 'Shorten to 45 words or fewer.' },
    icsCheck(a.event),
  ]);
}
