// HELPER 4 — Apology Drafter
// Writes a short, sendable apology text grounded in apology research:
// acknowledge responsibility + offer repair are the two components that matter
// most (Lewicki, Polin & Lount, 2016). It also schedules a "send it" nudge so
// the apology actually gets sent, even if the user never reopens the site.

import { addMin, wall, fmtDate, fmtTime } from '../time.js';

function nudgeTime(now) {
  let t = addMin(now, 30);
  t = new Date(Math.ceil(t.getTime() / (30 * 60000)) * 30 * 60000);
  const h = t.getUTCHours();
  if (h >= 21 || h < 9) {
    const base = h >= 21 ? addMin(t, 24 * 60) : t;
    t = wall(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), 10);
  }
  return t;
}

function template(pattern, slot) {
  const p = pattern.subject;
  const when = slot ? `${fmtDate(slot.start)} at ${fmtTime(slot.start)}` : 'this weekend';
  if (pattern.type === 'late-reply')
    return `Hey ${p}, I owe you an apology. I've left you waiting on replies way too often lately, and that's on me, not you. You deserve better than “just saw this.” I'm going to reply same-day from now on. Could we catch up properly on ${when}? I'd really like that.`;
  return `Hey ${p}, I owe you a real apology. I've cancelled on you ${pattern.count} times recently, and that's on me. I know it makes it hard to count on me, and I don't want to be that friend. Can I make it up to you on ${when}? I'll be there, promise.`;
}

export async function draftApology(pattern, slot, ctx, feedback, prev) {
  const p = pattern.subject;
  let text = null;
  let engine = 'rules';
  if (ctx.llm) {
    try {
      const when = slot ? `${fmtDate(slot.start)} at ${fmtTime(slot.start)}` : 'this weekend';
      text = (await ctx.llm({
        system: `You are the Apology Drafter in introspect.ai. Write ONE casual text message a college student could send to a friend.
Must: (1) acknowledge responsibility in first person (e.g. "that's on me"), (2) name the specific behaviour, (3) offer concrete repair: propose ${when}.
Must NOT: make excuses, blame them, use "but", say "sorry you feel", or say sorry more than twice. 35-75 words. No hashtags, at most one emoji. Output only the message.`,
        prompt: `Friend: ${p}\nPattern: ${pattern.title}. ${pattern.insight}\nEvidence: ${pattern.evidence.map((e) => `${e.date}: ${e.quote}`).join(' | ')}` +
          (feedback ? `\n\nYour last draft was REJECTED by the reviewer:\n"${prev?.text}"\nFix: ${feedback}` : ''),
        maxTokens: 250,
      })).trim().replace(/^["“]|["”]$/g, '');
      engine = 'ai';
    } catch {
      text = null;
    }
  }
  if (!text || (feedback && engine === 'rules')) text = template(pattern, slot);

  const start = nudgeTime(ctx.now);
  return {
    type: 'apology',
    patternId: pattern.id,
    engine,
    recipient: p,
    title: `Apology to ${p}`,
    text,
    why: 'Acknowledges responsibility and offers repair, the two strongest apology components (Lewicki et al., 2016).',
    event: {
      uid: `ap-${pattern.id}-${start.getTime()}`,
      title: `Send your apology to ${p}`,
      start,
      end: addMin(start, 15),
      description: `Your drafted text (from introspect.ai):\n\n${text}`,
      alarmMinutes: 0,
    },
  };
}
