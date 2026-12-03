# introspect.ai: quick context for new sessions

Agent website: ingests journal / .ics calendar / chat log → flags a recurring pattern → acts (apology draft, reschedule, if-then reminder). Each task has its own helper; an independent rule-based Reviewer approves every output (max 2 revisions).

- **Live:** https://introspect-ai-phi.vercel.app (`/#demo` auto-runs samples) · **Repo:** github.com/M0bsterMonkey/introspect-ai (branch `main`)
- **Deploy:** `git push` auto-deploys on Vercel (project `introspect-ai`, Hobby plan).
- **AI:** Claude Haiku 5.5 via Vercel AI Gateway (`api/_llm.js`). It currently falls back to rules because the Gateway needs a card on file.
- **Style:** warm journal (cream paper, Fraunces/Newsreader/Caveat, terracotta #b5532f, sage #61805c). Vanilla HTML/CSS/JS, no framework.

## Map
- `lib/agent.js`: orchestrator (task → review → revise loop)
- `lib/helpers/`: ingest, detect (AI) + rules (fallback), reschedule, apology, reminder, reviewer
- `lib/plans.js`: texted-plans parser (Plans tab): parse → replay log → expand repeats → clashes/habits. `js/planner.js` = Plans tab UI (chat + month/week bujo calendar, localStorage `introspect.plans.v1`); `api/plan.js` = AI fallback for unparseable texts
- `lib/ics.js` (calendar files + Google links), `lib/time.js` (wall-clock times), `lib/lexicon.js` (keyword lists)
- `api/agent.js`: Vercel function; the browser falls back to running `lib/` locally (Private mode)
- `index.html`, `css/style.css`, `js/app.js`, `js/samples.js`: UI
- `cli.mjs`: command-line runner used by the skill
- `skill/schedule-it/`: Claude skill. After changing `lib/`, run `bash scripts/build-skill.sh` (reinstalls `~/.claude/skills/schedule-it` and rebuilds `../output/schedule-it.zip` with SKILL.md at the zip root)

## Commands
- `npm test`: full pipeline on samples + hallucination test (must print ALL GOOD)
- `node cli.mjs --sample`: CLI run
