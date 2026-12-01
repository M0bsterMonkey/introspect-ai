// introspect.ai: orchestrator.
// Runs each task with its own helper, sends every output to the Reviewer, and
// lets the helper revise (up to 2 times) until the Reviewer approves. Only
// approved outputs are marked complete. Runs identically on the server
// (Vercel function, with AI) and in the browser (Private mode, rules only).

import { nowWall, ymd } from './time.js';
import { ingest } from './helpers/ingest.js';
import { detectPatterns } from './helpers/detect.js';
import { rulesDetect, SCIENCE } from './helpers/rules.js';
import { reschedule } from './helpers/reschedule.js';
import { draftApology } from './helpers/apology.js';
import { moodCheckin, returnCheckin } from './helpers/reminder.js';
import { reviewIngest, reviewPatterns, reviewApology, reviewSchedule, reviewReminder } from './helpers/reviewer.js';

export const HELPERS = {
  ingest: { name: 'Ingestor', icon: '📥' },
  detect: { name: 'Pattern Spotter', icon: '🔍' },
  schedule: { name: 'Scheduler', icon: '🗓️' },
  apology: { name: 'Apology Drafter', icon: '✉️' },
  reminder: { name: 'Reminder Setter', icon: '⏰' },
};

const serialEvent = (e) => e && { ...e, start: e.start.toISOString().slice(0, 16), end: e.end.toISOString().slice(0, 16) };

export async function runAgent({ sources, nowMs = Date.now(), tzOffset = 0, checkin, siteUrl, llm = null }) {
  const now = nowWall(nowMs, tzOffset);
  let aiBroken = false;
  // Circuit breaker: if the AI errors once, the rest of the run uses rules.
  const safeLLM = llm && (async (args) => {
    if (aiBroken) throw new Error('ai disabled');
    try { return await llm(args); } catch (e) { aiBroken = true; throw e; }
  });
  const ctx = { now, tzOffset, checkin, siteUrl, llm: safeLLM, planned: [] };
  const tasks = [];
  const actions = [];

  async function task(helper, title, run, review, maxRevisions = 2) {
    const t = { id: `t${tasks.length + 1}`, helper, title, attempts: [], status: 'failed' };
    tasks.push(t);
    let feedback = null, out = null, prev = null;
    for (let i = 0; i <= maxRevisions; i++) {
      try {
        out = await run(feedback, prev, i);
      } catch (err) {
        t.attempts.push({ summary: `Helper error: ${err.message}`, review: { pass: false, checks: [{ label: 'Helper ran', ok: false }], feedback: err.message } });
        feedback = err.message; continue;
      }
      const r = review(out);
      t.attempts.push({ summary: summarize(helper, out), review: { pass: r.pass, checks: r.checks, feedback: r.feedback } });
      if (r.pass) { t.status = i === 0 ? 'approved' : 'revised'; break; }
      feedback = r.feedback; prev = out;
    }
    t.output = out;
    return { out, ok: t.status !== 'failed' };
  }

  // 1. Ingest
  const { out: ing, ok: ingOk } = await task('ingest', 'Read your data', async () => ingest(sources, ctx), reviewIngest, 0);
  if (!ingOk) return finish();

  // 2. Detect patterns: AI first, then fall back to rules if review keeps failing.
  let usedRulesFallback = false;
  const { out: det } = await task('detect', 'Look for recurring patterns',
    async (feedback, _prev, i) => {
      if (i === 2 || !ctx.llm || aiBroken) {
        usedRulesFallback = !!llm;
        return { patterns: rulesDetect(ing, ctx), engine: 'rules' };
      }
      try { return await detectPatterns(ing, ctx, feedback); }
      catch { usedRulesFallback = true; return { patterns: rulesDetect(ing, ctx), engine: 'rules' }; }
    },
    (o) => reviewPatterns(o, ing));
  const patterns = det?.patterns || [];

  // 3. One action plan per pattern, each step its own helper + review.
  for (const p of patterns) {
    p.science = SCIENCE[p.type];
    if (p.type === 'cancel' || p.type === 'late-reply' || p.type === 'overbook') {
      const rs = await task('schedule', p.type === 'overbook' ? `Fix the ${p.subject} double-booking` : `Find a new time with ${p.subject}`,
        async (fb) => reschedule(p, ing, ctx, fb), (o) => reviewSchedule(o, ing, ctx));
      if (rs.ok) { actions.push(rs.out); ctx.planned.push({ start: rs.out.event.start, end: rs.out.event.end, title: rs.out.event.title }); }
      if (p.type !== 'overbook') {
        const ap = await task('apology', `Draft an apology to ${p.subject}`,
          async (fb, prev) => draftApology(p, rs.ok ? rs.out.event : null, ctx, fb, prev), (o) => reviewApology(o, p, ctx));
        if (ap.ok) actions.push(ap.out);
      }
    } else if (p.type === 'mood-cycle') {
      const mc = await task('reminder', `Set a ${p.subject} check-in`, async (fb) => moodCheckin(p, ctx, fb), (o) => reviewReminder(o, ctx));
      if (mc.ok) actions.push(mc.out);
    }
  }

  // 4. The "you won't forget" loop: a recurring check-in back to the site.
  const rc = await task('reminder', 'Schedule your next check-in', async () => returnCheckin(ctx), (o) => reviewReminder(o, ctx));
  if (rc.ok) actions.push(rc.out);

  return finish();

  function finish() {
    return {
      mode: llm && !aiBroken && !usedRulesFallback ? 'ai' : llm ? 'ai→rules' : 'rules',
      today: ymd(now),
      stats: ing?.stats || null,
      warnings: ing?.warnings || [],
      safety: !!ing?.safety,
      patterns: patterns.map(({ upcoming, ...p }) => p),
      actions: actions.map((a) => ({ ...a, event: serialEvent(a.event) })),
      tasks: tasks.map((t) => ({ id: t.id, helper: t.helper, helperName: HELPERS[t.helper].name, icon: HELPERS[t.helper].icon, title: t.title, status: t.status, attempts: t.attempts })),
    };
  }
}

function summarize(helper, o) {
  if (!o) return '';
  switch (helper) {
    case 'ingest': return `Read ${o.stats.total} entries${o.stats.range ? ` (${o.stats.range.from} → ${o.stats.range.to})` : ''}: ${Object.entries(o.stats.bySource).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}.`;
    case 'detect': return o.patterns.length ? `${o.engine === 'ai' ? 'AI' : 'Rule engine'} found: ${o.patterns.map((p) => p.title).join(' · ')}` : `${o.engine === 'ai' ? 'AI' : 'Rule engine'} found no recurring pattern.`;
    case 'schedule': return `Proposed ${o.event.title}: ${o.event.start.toISOString().slice(0, 16).replace('T', ' ')}`;
    case 'apology': return `Draft: “${o.text.slice(0, 90)}${o.text.length > 90 ? '…' : ''}”`;
    case 'reminder': return `${o.text}`;
    default: return '';
  }
}
