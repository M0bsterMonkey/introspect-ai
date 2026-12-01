// Runs the agent with the real AI. Needs AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN:
//   vercel env pull .env.local && node --env-file=.env.local scripts/ai-smoke.mjs
import { runAgent } from '../lib/agent.js';
import { getLLM } from '../api/_llm.js';
import { sampleJournal, sampleCalendar, sampleMessages } from '../js/samples.js';

const t0 = Date.now();
const r = await runAgent({
  sources: [{ kind: 'journal', text: sampleJournal() }, { kind: 'calendar', text: sampleCalendar() }, { kind: 'messages', text: sampleMessages() }],
  tzOffset: new Date().getTimezoneOffset(), llm: getLLM(), siteUrl: 'https://introspect-ai.vercel.app',
});
console.log('MODE', r.mode, `${Date.now() - t0}ms`);
r.tasks.forEach((t) => {
  console.log(`[${t.status}] ${t.helperName}: ${t.title}`);
  t.attempts.forEach((a, i) => console.log(`   ${i + 1}. ${a.review.pass ? 'PASS' : 'FAIL ' + a.review.feedback.replace(/\n/g, ' ')} | ${a.summary.slice(0, 160)}`));
});
r.actions.filter((a) => a.text).forEach((a) => console.log(`\n${a.type}: ${a.text}`));
