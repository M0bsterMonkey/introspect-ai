// Rule-based pattern engine — the "always works" brain used when no AI key is
// set, in Private mode, or when the AI's answer fails review.

import { WEEKDAYS, ymd, minutesOfDay, overlaps } from '../time.js';

export const SCIENCE = {
  cancel: {
    note: 'Repeated cancellations quietly erode trust. Apologies work best when they acknowledge responsibility and offer repair — the two strongest of six apology components.',
    cite: 'Lewicki, Polin & Lount (2016), Negotiation and Conflict Management Research, 9(2), 177–196.',
  },
  'late-reply': {
    note: 'Chronic slow replies read as low priority even when they aren’t. Owning it plus a concrete fix (“I’ll reply same-day”) is what repairs it.',
    cite: 'Lewicki, Polin & Lount (2016); Gollwitzer (1999), American Psychologist, 54(7), 493–503.',
  },
  'mood-cycle': {
    note: 'Anxiety that clusters before a predictable stressor (e.g. the “Sunday scaries”) responds well to a short, pre-planned writing check-in: expressive writing lowers distress, and if-then plans roughly double follow-through.',
    cite: 'Pennebaker (1997), Psychological Science, 8(3), 162–166; Gollwitzer & Sheeran (2006), Adv. Exp. Social Psychology, 38, 69–119.',
  },
  overbook: {
    note: 'Double-booking the same slot again and again is the planning fallacy in action — we underestimate how long things take, so we stack them.',
    cite: 'Buehler, Griffin & Ross (1994), Journal of Personality and Social Psychology, 67(3), 366–381.',
  },
};

const quote = (t, max = 110) => (t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t);
const ev = (e) => ({ date: e.dateStr, quote: quote(e.text) });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function byPerson(entries, flag) {
  const g = {};
  for (const e of entries) {
    if (!e.flags[flag]) continue;
    for (const p of e.who) (g[p] ||= []).push(e);
  }
  return g;
}

/** Keep at most one item per date so one bad day doesn't count three times. */
const uniqueDays = (list) => {
  const seen = new Set();
  return list.filter((e) => (seen.has(e.dateStr) ? false : seen.add(e.dateStr)));
};

export function rulesDetect(ingested, { now }) {
  const { entries, calendar } = ingested;
  const out = [];
  const past = entries.filter((e) => e.date <= now);

  // 1) Cancelling on the same person
  for (const [person, list] of Object.entries(byPerson(past, 'cancel'))) {
    const days = uniqueDays(list);
    if (days.length < 3) continue;
    const timed = days.filter((e) => e.hasTime);
    out.push({
      id: `cancel-${person}`, type: 'cancel', subject: person,
      title: `You've cancelled on ${person} ${days.length} times`,
      insight: `Between ${days[0].dateStr} and ${days[days.length - 1].dateStr} you backed out of plans with ${person} ${plural(days.length, 'time')}. That's a pattern ${person} has probably noticed too.`,
      evidence: days.slice(-5).map(ev), count: days.length,
      usualSlot: timed.length ? { weekday: timed[timed.length - 1].date.getUTCDay(), minutes: minutesOfDay(timed[timed.length - 1].date) } : null,
      confidence: Math.min(0.95, 0.55 + days.length * 0.1),
    });
  }

  // 2) Late replies to the same person
  for (const [person, list] of Object.entries(byPerson(past, 'lateReply'))) {
    const days = uniqueDays(list);
    if (days.length < 3 || out.some((p) => p.type === 'cancel' && p.subject === person && p.count >= days.length)) continue;
    out.push({
      id: `late-${person}`, type: 'late-reply', subject: person,
      title: `You keep leaving ${person} waiting`,
      insight: `You opened with “sorry for the late reply” (or similar) to ${person} on ${plural(days.length, 'separate day')}.`,
      evidence: days.slice(-5).map(ev), count: days.length, confidence: Math.min(0.9, 0.5 + days.length * 0.1),
    });
  }

  // 3) Negative mood clustering on one weekday
  const neg = uniqueDays(past.filter((e) => e.flags.neg && e.source !== 'calendar' && e.source !== 'plans'));
  if (neg.length >= 3) {
    const byDay = {};
    neg.forEach((e) => (byDay[e.date.getUTCDay()] ||= []).push(e));
    const [wd, list] = Object.entries(byDay).sort((a, b) => b[1].length - a[1].length)[0];
    if (list.length >= 3 && list.length / neg.length >= 0.35) {
      const night = list.filter((e) => e.flags.night).length >= list.length / 2;
      const day = WEEKDAYS[wd];
      const timed = list.filter((e) => e.hasTime);
      out.push({
        id: `mood-${day}`, type: 'mood-cycle', subject: day,
        title: `${day}${night ? ' nights' : 's'} keep getting heavy`,
        insight: `${list.length} of your ${neg.length} stressed or anxious entries land on a ${day}${night ? ', mostly at night' : ''}. That's not random; something about ${day} sets it off.`,
        evidence: list.slice(-5).map(ev), count: list.length, weekday: +wd, night,
        // Times after midnight belong to the previous night, so count them as ~11:30pm.
        typicalMinutes: timed.length ? Math.round(timed.reduce((s, e) => s + (minutesOfDay(e.date) < 300 ? 1410 : minutesOfDay(e.date)), 0) / timed.length) : null,
        confidence: Math.min(0.9, 0.4 + (list.length / neg.length) * 0.5),
      });
    }
  }

  // 4) Double-booking on the same weekday
  const live = calendar.filter((c) => !c.cancelled && !c.allDay).sort((a, b) => a.start - b.start);
  const clashes = [];
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length && live[j].start < live[i].end; j++)
      if (overlaps(live[i].start, live[i].end, live[j].start, live[j].end)) clashes.push([live[i], live[j]]);
  if (clashes.length >= 3) {
    const byDay = {};
    clashes.forEach((c) => (byDay[c[0].start.getUTCDay()] ||= []).push(c));
    const [wd, list] = Object.entries(byDay).sort((a, b) => b[1].length - a[1].length)[0];
    const pastList = list.filter(([a]) => a.start <= now);
    if (pastList.length >= 3) {
      out.push({
        id: `overbook-${WEEKDAYS[wd]}`, type: 'overbook', subject: WEEKDAYS[wd],
        title: `You double-book ${WEEKDAYS[wd]}s`,
        insight: `${pastList.length} times your ${WEEKDAYS[wd]} plans overlapped (e.g. “${pastList[0][0].summary}” vs “${pastList[0][1].summary}”).`,
        evidence: pastList.slice(-5).map(([a, b]) => ({ date: ymd(a.start), quote: `${a.summary} overlaps ${b.summary}` })),
        count: pastList.length, weekday: +wd,
        upcoming: list.filter(([a]) => a.start > now).map(([a, b]) => ({ keep: a, move: b }))[0] || null,
        confidence: 0.85,
      });
    }
  }

  return out.sort((a, b) => b.count * b.confidence - a.count * a.confidence).slice(0, 4);
}
