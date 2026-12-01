// Smoke test: runs the full agent (rules mode) on each sample + all combined,
// and also simulates a hallucinating AI to prove the Reviewer catches it.
// Usage: node scripts/test.mjs
import { runAgent } from '../lib/agent.js';
import { sampleJournal, sampleCalendar, sampleMessages } from '../js/samples.js';

const tz = new Date().getTimezoneOffset();
const sets = {
  journal: [{ kind: 'journal', text: sampleJournal() }],
  calendar: [{ kind: 'calendar', text: sampleCalendar() }],
  messages: [{ kind: 'messages', text: sampleMessages() }],
  all: [{ kind: 'journal', text: sampleJournal() }, { kind: 'calendar', text: sampleCalendar() }, { kind: 'messages', text: sampleMessages() }],
};

let failures = 0;
for (const [name, sources] of Object.entries(sets)) {
  const r = await runAgent({ sources, tzOffset: tz, checkin: { freq: 'weekly', weekday: 0, time: '19:00' }, siteUrl: 'https://example.vercel.app' });
  console.log(`\n=== ${name} (${r.mode}) ===`);
  r.patterns.forEach((p) => console.log(`  PATTERN ${p.type}: ${p.title}`));
  r.tasks.forEach((t) => {
    console.log(`  [${t.status.padEnd(8)}] ${t.helperName}: ${t.title} (${t.attempts.length} attempt${t.attempts.length > 1 ? 's' : ''})`);
    t.attempts.forEach((a, i) => { if (!a.review.pass) console.log(`        ✗ draft ${i + 1}: ${a.review.feedback.replace(/\n/g, ' ')}`); });
    if (t.status === 'failed') failures++;
  });
  r.actions.forEach((a) => console.log(`  ACTION ${a.type}: ${a.event.title} @ ${a.event.start}${a.text ? `\n     “${a.text}”` : ''}`));
  if (!r.patterns.length && name !== 'none') { console.log('  !! expected at least one pattern'); failures++; }
}

// Fake AI that hallucinates a date on the first try, then behaves.
let calls = 0;
const fakeLLM = async ({ prompt }) => {
  calls++;
  if (prompt.includes('Return JSON')) {
    const bad = calls === 1;
    return JSON.stringify({ patterns: [{ type: 'mood-cycle', subject: 'Sunday', title: 'Sundays keep getting heavy for you', insight: 'Your Sunday entries are anxious.', evidence: bad ? [{ date: '1999-01-01', quote: 'made up' }, { date: '1999-01-02', quote: 'x' }, { date: '1999-01-03', quote: 'y' }] : [] }] });
  }
  return "If it's Sunday at 6pm, then I'll write for 10 minutes about the week and pick my first task.";
};
const r = await runAgent({ sources: sets.journal, tzOffset: tz, llm: fakeLLM, siteUrl: 'x' });
const det = r.tasks.find((t) => t.helper === 'detect');
console.log(`\n=== hallucinating-AI test (${r.mode}) ===\n  detect: ${det.status} after ${det.attempts.length} attempts`);
det.attempts.forEach((a, i) => console.log(`   draft ${i + 1}: ${a.review.pass ? 'PASS' : 'FAIL — ' + a.review.feedback.split('\n')[0]}`));
if (det.attempts[0].review.pass) { console.log('  !! reviewer should have rejected draft 1'); failures++; }

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL GOOD');
process.exit(failures ? 1 : 0);
