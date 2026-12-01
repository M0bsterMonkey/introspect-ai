// HELPER 3 — Scheduler
// Proposes a new time. Draft 1 is the "obvious" slot (same time next week).
// If the Reviewer finds a clash, the revision scans forward for a genuinely
// free slot, which is the visible "adjustment" in the agent log.

import { addMin, nextWeekdayAt, overlaps, minutesOfDay, wall, fmtDateTime } from '../time.js';

export function busyList(ingested, ctx) {
  return [
    ...ingested.calendar.filter((c) => !c.cancelled).map((c) => ({ start: c.start, end: c.end, title: c.summary })),
    ...(ctx.planned || []),
  ];
}

function findFree(from, durMin, busy, earliest) {
  let t = new Date(Math.max(from.getTime(), earliest.getTime()));
  t = new Date(Math.ceil(t.getTime() / (30 * 60000)) * 30 * 60000);
  for (let i = 0; i < 14 * 48; i++, t = addMin(t, 30)) {
    const m = minutesOfDay(t);
    if (m < 10 * 60 || m + durMin > 20 * 60 + 30) continue;
    const end = addMin(t, durMin);
    if (!busy.some((b) => overlaps(addMin(t, -15), addMin(end, 15), b.start, b.end))) return t;
  }
  return null;
}

export function reschedule(pattern, ingested, ctx, feedback) {
  const { now } = ctx;
  const p = pattern.subject;
  let title, dur, start, why, description;

  if (pattern.type === 'overbook' && pattern.upcoming) {
    const mv = pattern.upcoming.move;
    dur = Math.round((mv.end - mv.start) / 60000);
    title = `${mv.summary} (moved)`;
    start = addMin(mv.start, 24 * 60); // draft 1: same time, next day
    why = `“${mv.summary}” clashes with “${pattern.upcoming.keep.summary}” on ${fmtDateTime(mv.start)}.`;
    description = `Moved by introspect.ai to stop the ${p} double-booking. Remember to tell anyone else involved.`;
  } else if (pattern.type === 'overbook') {
    dur = 60;
    title = `Buffer hour — no new plans`;
    start = nextWeekdayAt(now, pattern.weekday ?? 4, 12, 0, 12 * 60);
    why = `No upcoming clash found, so we're protecting an hour on your next ${p}.`;
    description = `introspect.ai: you tend to double-book ${p}s. Keep this hour empty.`;
  } else {
    const slot = pattern.usualSlot;
    dur = pattern.type === 'late-reply' ? 30 : 60;
    title = pattern.type === 'late-reply' ? `Call ${p} — catch up properly` : `Make-up plans with ${p}`;
    start = slot
      ? nextWeekdayAt(now, slot.weekday, Math.floor(slot.minutes / 60), slot.minutes % 60, 24 * 60)
      : nextWeekdayAt(now, 6, pattern.type === 'late-reply' ? 15 : 11, 0, 24 * 60);
    why = slot ? `Same day and time you usually meet ${p}.` : `A low-pressure weekend slot.`;
    description = `Planned by introspect.ai. You've cancelled/postponed on ${p} ${pattern.count}× recently — this one's protected.`;
  }

  if (feedback) {
    const earliest = addMin(now, 12 * 60);
    const free = findFree(start, dur, busyList(ingested, ctx), earliest);
    if (free) {
      why += ` Adjusted to the next free slot after the reviewer flagged a clash.`;
      start = free;
    }
  }
  if (!start) start = wall(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 2, 11);

  return {
    type: 'reschedule',
    patternId: pattern.id,
    title,
    why,
    event: { uid: `rs-${pattern.id}-${start.getTime()}`, title, start, end: addMin(start, dur), description, alarmMinutes: 30 },
  };
}

