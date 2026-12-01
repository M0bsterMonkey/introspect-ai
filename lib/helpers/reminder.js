// HELPER 5 — Reminder Setter
// Turns plans into recurring calendar reminders phrased as implementation
// intentions ("If it's X, then I'll Y"), which reliably boost follow-through
// (Gollwitzer, 1999; Gollwitzer & Sheeran, 2006). Also creates the recurring
// "come back to introspect.ai" check-in, so the user doesn't have to remember
// to open the site; their calendar does it for them.

import { addMin, nextWeekdayAt, fmtTime, WEEKDAYS, ICS_DAYS } from '../time.js';

export async function moodCheckin(pattern, ctx, feedback) {
  const wd = pattern.weekday ?? 0;
  let mins = pattern.typicalMinutes != null ? pattern.typicalMinutes - 60 : pattern.night ? 19 * 60 : 17 * 60;
  mins = Math.min(20 * 60, Math.max(9 * 60, Math.round(mins / 30) * 30));
  const start = nextWeekdayAt(ctx.now, wd, Math.floor(mins / 60), mins % 60, 5);
  const day = WEEKDAYS[wd];

  let text = `If it's ${day} at ${fmtTime(start)}, then I'll spend 10 minutes writing down what's worrying me and pick one small first task for tomorrow.`;
  let engine = 'rules';
  if (ctx.llm && !feedback) {
    try {
      const t = (await ctx.llm({
        system: `You write ONE implementation-intention sentence (Gollwitzer, 1999) for a student. Format exactly: "If it's ${day} at ${fmtTime(start)}, then I'll <specific 10-minute action>." Max 35 words. Kind, concrete, no therapy jargon. Output only the sentence.`,
        prompt: `Pattern: ${pattern.title}. ${pattern.insight}\nEvidence: ${pattern.evidence.map((e) => e.quote).join(' | ')}`,
        maxTokens: 120,
      })).trim().replace(/^["“]|["”]$/g, '');
      if (t) { text = t; engine = 'ai'; }
    } catch { /* keep template */ }
  }

  return {
    type: 'reminder',
    patternId: pattern.id,
    engine,
    title: `${day} check-in`,
    text,
    why: `Lands an hour before your ${day} slump usually starts, so you get ahead of it instead of reacting.`,
    event: {
      uid: `mc-${pattern.id}`,
      title: `10-min ${day} reset (introspect.ai)`,
      start,
      end: addMin(start, 15),
      description: `${text}\n\nWhy: expressive writing lowers anxiety (Pennebaker, 1997); if-then plans boost follow-through (Gollwitzer & Sheeran, 2006).`,
      rrule: `FREQ=WEEKLY;BYDAY=${ICS_DAYS[wd]}`,
      alarmMinutes: 0,
    },
  };
}

export function returnCheckin(ctx) {
  const c = ctx.checkin || {};
  const freq = ['daily', 'weekly', 'biweekly'].includes(c.freq) ? c.freq : 'weekly';
  const [h, m] = String(c.time || '19:00').split(':').map(Number);
  const wd = Number.isInteger(+c.weekday) ? +c.weekday : 0;
  const start = freq === 'daily' ? nextWeekdayAt(ctx.now, (ctx.now.getUTCDay() + (ctx.now.getUTCHours() * 60 + ctx.now.getUTCMinutes() >= h * 60 + m ? 1 : 0)) % 7, h, m, 0) : nextWeekdayAt(ctx.now, wd, h, m, 0);
  const rrule = freq === 'daily' ? 'FREQ=DAILY' : freq === 'weekly' ? `FREQ=WEEKLY;BYDAY=${ICS_DAYS[wd]}` : `FREQ=WEEKLY;INTERVAL=2;BYDAY=${ICS_DAYS[wd]}`;
  const period = freq === 'daily' ? 'day' : freq === 'weekly' ? 'week' : 'two weeks';
  const text = `If it's ${freq === 'daily' ? 'the evening' : WEEKDAYS[wd]} at ${fmtTime(start)}, then I'll paste my last ${period} of journal, calendar or messages into introspect.ai and do whatever it suggests.`;
  return {
    type: 'reminder',
    patternId: 'return',
    engine: 'rules',
    title: `Your ${freq === 'biweekly' ? 'every-2-weeks' : freq} introspect.ai check-in`,
    text,
    why: `Your calendar brings you back here, so you don't have to remember to.`,
    event: {
      uid: `return-checkin-${freq}`,
      title: 'introspect.ai check-in (2 min)',
      start,
      end: addMin(start, 10),
      description: `${text}\n\nOpen: ${ctx.siteUrl || 'introspect.ai'}`,
      rrule,
      alarmMinutes: 0,
    },
  };
}
