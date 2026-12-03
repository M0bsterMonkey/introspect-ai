# introspect.ai

**Notice what you keep doing.** An agent that reads your journal, calendar (.ics), chat log, or plans you simply *text* it, flags a recurring pattern *without being asked*, and then acts: it drafts the apology, finds a new time, or sets an if-then check-in reminder.

## How it works
| # | Helper | Job | Reviewer checks |
|---|---|---|---|
| 1 | 📥 Ingestor | Parses journals, texted plans, `.ics` calendars, chat logs | ≥3 dated entries, valid dates |
| 2 | 🔍 Pattern Spotter | Finds repeats: cancelling on someone, slow replies, weekday mood slumps, double-booking | 3+ dates, every date and quote exists in your data (blocks AI hallucinations) |
| 3 | 🗓️ Scheduler | Proposes a free new time | Future, 8am–10pm, **no calendar clash** |
| 4 | ✉️ Apology Drafter | Writes the text | Owns it, offers repair, no excuses, 25–85 words |
| 5 | ⏰ Reminder Setter | If-then check-ins + recurring return check-in | If-then format, repeats, has alarm |
| 6 | 🧐 Reviewer | Rule-based and independent of the AI | If a check fails → the helper revises (max 2×) |

**Brain:** Claude Haiku 5.5 via Vercel AI Gateway when available, otherwise a built-in rule engine. *Private mode* runs everything in the browser.

**Remembering without opening the site:** every action becomes a calendar event with an alarm (Google link or `.ics`), plus a repeating "introspect.ai check-in" event that brings you back. The plan is also saved in `localStorage`, and the page shows in-tab notifications while it's open.

## Plans tab (no calendar app needed)
Text plans the way you'd text a friend: `coffee w maya tmrw 3pm`, `gym mon wed fri 7am`, `dentist friday` → `at 3:30`, `cancel gym tmrw`.
- `lib/plans.js` parses them (dates, times, ranges, repeats, people, follow-ups, cancellations). It's the same code in the browser, the API and the CLI.
- A bullet-journal **mini calendar** (month ⇄ week) circles double-bookings in red and stars habits (repeating plans or the same plan on 3+ days).
- Messy texts the parser can't place go to `api/plan.js` (Claude rewrites them into a strict line that the rule parser then reads). Skipped in Private mode.
- Saved only in `localStorage`. When you run the agent, the plans go in as a calendar source, so the cancel, double-booking and reschedule logic all apply.
- `/#plans` opens straight to the tab.

## Run / test
```bash
npm install
npm test                      # full pipeline on sample data + hallucination test
node cli.mjs --sample         # command-line version (used by the Schedule It skill)
vercel dev                    # local site + API
```

## Deploy (free)
Vercel Hobby. Static files plus two serverless functions (`api/agent.js`, `api/plan.js`). To turn on the AI: Vercel dashboard → **AI Gateway** → add a card to unlock the free monthly credits (no charge for normal use). Without it the app runs on the rule engine.

## "Schedule It" skill
`skill/schedule-it/` is a Claude skill version of this agent (subagent reviewer, Google Calendar connector, weekly history).
`bash scripts/build-skill.sh` installs it for Claude Code (`~/.claude/skills/`) and makes `../output/schedule-it.zip` for the Claude app.

## Sources
- Lewicki, Polin & Lount (2016). *Negotiation and Conflict Management Research, 9*(2), 177–196.
- Gollwitzer (1999). *American Psychologist, 54*(7), 493–503; Gollwitzer & Sheeran (2006). *Adv. Exp. Soc. Psych., 38*, 69–119.
- Pennebaker (1997). *Psychological Science, 8*(3), 162–166.
- Buehler, Griffin & Ross (1994). *JPSP, 67*(3), 366–381.

*A reflection tool, not therapy. US crisis line: call/text 988.*
