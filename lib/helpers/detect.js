// HELPER 2 — Pattern Spotter
// Finds recurring patterns the user didn't ask about. Uses Claude when
// available (richer, catches things keywords miss) and the rule engine
// otherwise. The Reviewer verifies every piece of evidence against the
// ingested data, so an AI hallucination can't sneak through.

import { rulesDetect } from './rules.js';

const TYPES = ['cancel', 'late-reply', 'mood-cycle', 'overbook'];

function extractJson(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('no JSON');
  return JSON.parse(m[0]);
}

export async function detectPatterns(ingested, ctx, feedback) {
  const rule = rulesDetect(ingested, ctx);
  if (!ctx.llm) return { patterns: rule, engine: 'rules' };

  const lines = ingested.entries
    .filter((e) => e.date <= ctx.now)
    .slice(-160)
    .map((e) => `${e.dateStr} ${e.hasTime ? e.date.toISOString().slice(11, 16) : '--:--'} [${e.source}${e.source === 'messages' ? (e.fromSelf ? ' me→' : ' from ') + e.who[0] : ''}] ${e.text.slice(0, 220)}`)
    .join('\n');

  const system = `You are the Pattern Spotter inside introspect.ai, a self-reflection agent for students.
Find RECURRING behavioural patterns (3+ occurrences on different dates) in the user's data.
Allowed types: cancel (backing out of plans with one person), late-reply (repeatedly slow to reply to one person),
mood-cycle (stress/anxiety clustering on one weekday), overbook (calendar overlaps on one weekday).
Rules: every evidence item must use a date that appears in the data and a short quote copied verbatim from that line.
Be warm, specific and non-judgemental. Never diagnose. Return ONLY JSON.`;

  const prompt = `DATA (date time [source] text):
${lines}

The rule engine pre-found these candidates (you may confirm, refine or drop them, and add others):
${JSON.stringify(rule.map((p) => ({ type: p.type, subject: p.subject, count: p.count })))}
${feedback ? `\nYour previous answer was REJECTED by the reviewer. Fix these issues:\n${feedback}\n` : ''}
Return JSON: {"patterns":[{"type":"cancel|late-reply|mood-cycle|overbook","subject":"person name or weekday","title":"<=60 chars, second person","insight":"1-2 sentences, specific, kind","evidence":[{"date":"YYYY-MM-DD","quote":"verbatim snippet"}]}]}
Max 3 patterns, strongest first. If nothing recurs, return {"patterns":[]}.`;

  const raw = await ctx.llm({ system, prompt, maxTokens: 900 });
  const parsed = extractJson(raw);
  const patterns = (parsed.patterns || [])
    .filter((p) => TYPES.includes(p.type) && p.subject && Array.isArray(p.evidence))
    .slice(0, 3)
    .map((p) => {
      // Merge in structured fields the rule engine knows how to compute (times, weekdays, clashes).
      const twin = rule.find((r) => r.type === p.type && r.subject.toLowerCase() === String(p.subject).toLowerCase());
      return {
        ...(twin || {}),
        id: twin?.id || `${p.type}-${p.subject}`,
        type: p.type,
        subject: String(p.subject),
        title: String(p.title || twin?.title || '').slice(0, 80),
        insight: String(p.insight || twin?.insight || ''),
        evidence: p.evidence.slice(0, 5).map((e) => ({ date: String(e.date), quote: String(e.quote || '').slice(0, 160) })),
        count: Math.max(p.evidence.length, twin?.count || 0),
        weekday: twin?.weekday ?? weekdayIndex(p.subject),
        confidence: twin?.confidence ?? 0.7,
      };
    });
  return { patterns, engine: 'ai' };
}

function weekdayIndex(s) {
  const i = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(String(s).slice(0, 3).toLowerCase());
  return i < 0 ? undefined : i;
}
