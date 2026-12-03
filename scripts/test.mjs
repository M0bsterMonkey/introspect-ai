// Smoke test: runs the full agent (rules mode) on each sample + all combined,
// and also simulates a hallucinating AI to prove the Reviewer catches it.
// Usage: node scripts/test.mjs
import { runAgent } from '../lib/agent.js';
import { sampleJournal, sampleCalendar, sampleMessages, samplePlans } from '../js/samples.js';
import { parsePlan, replay, expand, findClashes, findHabits, fromLog } from '../lib/plans.js';
import { wall } from '../lib/time.js';

const tz = new Date().getTimezoneOffset();
const sets = {
  journal: [{ kind: 'journal', text: sampleJournal() }],
  calendar: [{ kind: 'calendar', text: sampleCalendar() }],
  messages: [{ kind: 'messages', text: sampleMessages() }],
  plans: [{ kind: 'plans', text: samplePlans() }],
  all: [{ kind: 'journal', text: sampleJournal() }, { kind: 'calendar', text: sampleCalendar() }, { kind: 'messages', text: sampleMessages() }, { kind: 'plans', text: samplePlans() }],
};

let failures = 0;
const expect = (ok, msg) => { if (!ok) { console.log(`  !! ${msg}`); failures++; } };

// ---- Plans parser unit checks (Thu Dec 3 2026, 9:14am) ----
console.log('\n=== plans parser ===');
const T0 = wall(2026, 11, 3, 9, 14);
const P = (t) => parsePlan(t, T0);
const iso = (d) => d?.toISOString().slice(0, 16);
const cases = [
  ['coffee w maya tmrw 3pm', (p) => p.title === 'Coffee w/ Maya' && iso(p.start) === '2026-12-04T15:00' && p.who[0] === 'Maya'],
  ['gym mon wed fri 7am', (p) => p.title === 'Gym' && p.repeat.join() === '1,3,5' && iso(p.start) === '2026-12-04T07:00'],
  ['Chem study group sat 10:30-12:30', (p) => iso(p.start) === '2026-12-05T10:30' && iso(p.end) === '2026-12-05T12:30'],
  ['lab 2-5pm', (p) => iso(p.start) === '2026-12-03T14:00' && iso(p.end) === '2026-12-03T17:00'],
  ['orgo exam dec 10 at 9am for 2 hours', (p) => p.title === 'Orgo exam' && iso(p.end) === '2026-12-10T11:00'],
  ['dentist friday', (p) => p.allDay && !p.hasTime],
  ['call mom tonight', (p) => iso(p.start) === '2026-12-03T20:00'],
  ['every tuesday club meeting 6-7pm', (p) => p.repeat.join() === '2' && p.title === 'Club meeting'],
];
for (const [t, ok] of cases) { const p = P(t); const pass = ok(p); console.log(`  ${pass ? '✓' : '✗'} ${t} → ${p.title} @ ${iso(p.start)}`); expect(pass, `parse: ${t}`); }
const rp = replay(fromLog('[2026-12-01 10:00] coffee w maya sat 11am\n[2026-12-01 10:01] gym mon wed fri 7am\n[2026-12-01 10:02] chem study group sat 10:30-12:30\n[2026-12-02 08:00] dentist friday\n[2026-12-02 08:01] at 4\n[2026-12-03 09:00] skip gym fri'));
const occ = expand(rp.plans, wall(2026, 10, 29), wall(2026, 11, 20));
expect(findClashes(occ).length === 1, 'should find the Sat coffee/study clash');
expect(rp.plans.find((p) => p.title === 'Dentist')?.start.toISOString().slice(11, 16) === '16:00', 'follow-up "at 4" should set dentist time');
expect(rp.plans.find((p) => p.title === 'Gym')?.skips?.[0] === '2026-12-04', '"skip gym fri" should skip only Friday');
expect(findHabits(rp.plans, occ)[0]?.key === 'gym', 'gym should be a habit');
console.log(`  replay: ${rp.plans.length} plans, ${findClashes(occ).length} clash, habits: ${findHabits(rp.plans, occ).map((h) => h.title).join(', ')}`);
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
