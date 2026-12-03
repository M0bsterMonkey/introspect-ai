---
name: schedule-it
description: Runs the introspect.ai agent. Reads the user's journal, calendar or messages, flags a recurring behaviour pattern unprompted (cancelling on someone, slow replies, a weekday mood slump, double-booking), then drafts an apology, reschedules, or sets if-then check-in reminders. A separate helper does each task, and an independent reviewer approves each one before it is marked complete. Remembers past weeks. Use whenever the user types "Schedule It" / "schedule it" / /schedule-it, or asks for their weekly introspection, check-in, or "what pattern am I stuck in".
---

# Schedule It (introspect.ai)

A weekly reflection agent. **Ingest → spot a pattern → act → review → put it on the calendar → remember.**
Work through the steps in order. Show a one-line status before each step (e.g. `📥 Ingestor: reading your journal…`).

The directory containing this SKILL.md is `SKILL_DIR`. The engine is `SKILL_DIR/engine/cli.mjs` (Node 18+, no dependencies).

## Step 0: Remember last time
- **Claude Code:** read `~/.claude/introspect/history.md` if it exists.
- **Claude app:** if the Google Calendar connector is available, search events titled `introspect.ai check-in` and read the description (it holds last week's summary). Also use any memory of previous runs.
- Note last week's patterns and planned actions. You'll report the trend in Step 6 (e.g. *Maya cancellations: 3 → 1 ↓*).

## Step 1: Gather this week's data (ask, don't assume)
Ask which sources to use. Offer:
1. **Paste/upload a journal** (entries should start with a date like `## 2026-11-23` or `Nov 23`).
2. **Calendar:** an uploaded `.ics`, **or** pull it with the Google Calendar connector (`list_events`, 21 days back → 14 days ahead). Save it as JSON `[{"summary","start","end","status"}]` using local times `YYYY-MM-DDTHH:MM`.
3. **Messages:** a pasted chat log (`[2026-11-03 21:14] Me: text` or a WhatsApp export). Ask which name is theirs.
4. **Plans as texts:** for people without a calendar app or diary, they can just list plans the way they'd text them (`coffee w maya tmrw 3pm`, `gym mon wed fri 7am`, `cancel gym tmrw`). Save one per line, prefixed with when it was sent (`[2026-12-03 09:14] coffee w maya tmrw 3pm`; lines without a stamp count as sent now) and pass `--plans plans.txt`.
5. "Use the sample data" (demo).

Also ask (or reuse last week's answer) how often they want the check-in: daily / weekly / every 2 weeks, plus day and time.

## Step 2: 📥 Ingestor helper
Save each source to a temp file, then run:
```bash
node "SKILL_DIR/engine/cli.mjs" --journal j.md --calendar cal.ics --calendar-json cal.json --messages chat.txt --plans plans.txt --self "Me" \
     --freq weekly --day 0 --time 19:00 --out introspect-plan.ics      # --sample for demo data
```
Pass only the flags you have. The JSON output contains `stats`, `patterns`, `actions`, `review` (the engine's built-in reviewer log) and `icsFile`.
If Node isn't available (e.g. in the Claude app without code execution), do the ingest by hand: list every dated entry and tag cancellations, late replies, stress words and calendar overlaps.
If `safety` is true or the text mentions self-harm: **stop the pattern work.** Gently share crisis resources (US: call/text **988**; elsewhere findahelpline.com) and ask how they're doing.

## Step 3: 🔍 Pattern Spotter helper
Start from the engine's `patterns`, then read the raw text yourself for patterns the keyword rules missed. Keep **max 3**. Each pattern needs **3+ occurrences on different dates**, with a date and a *verbatim* quote for each. Be warm, specific and non-judgemental. Never diagnose.

## Step 4: Action helpers (one per task)
- 🗓️ **Scheduler:** for cancellations, slow replies or double-booking, propose a new time that is free in their calendar, between 8am and 10pm and at least an hour away.
- ✉️ **Apology Drafter:** a 25–85 word text that names the behaviour, owns it ("that's on me"), offers concrete repair (the proposed time), and makes no excuses ("but…", "sorry you feel…"), with "sorry" used at most twice. Draft only: **never send messages for the user.**
- ⏰ **Reminder Setter:** for a mood cycle, a weekly check-in about an hour before the slump, phrased as **"If it's <day> at <time>, then I'll <10-minute action>."** Always include the recurring *introspect.ai check-in* event.

Each action becomes a calendar event with an alarm (apology → a "Send your apology to X" nudge).

## Step 5: 🧐 Reviewer (must be independent)
Nothing is "complete" until the Reviewer approves it, using `SKILL_DIR/references/reviewer-checklist.md`.
- **Claude Code:** launch a **separate subagent** (Agent tool, general-purpose). Give it the raw data, the outputs and the checklist, and ask it for PASS/FAIL per task with reasons. Don't review your own work in the same pass.
- **Claude app:** do a clearly separate review pass. Re-open the raw data and check every item against the checklist line by line.
- On FAIL, the helper revises using the feedback (max 2 revisions). If it still fails, drop it and say why.
Show the result as a table: `Task | Helper | Reviewer | Attempts | Fix applied`.

## Step 6: Present
1. Trend vs last week (from Step 0).
2. Patterns: title, count, evidence (date + quote), and the one-line science note with its citation (`SKILL_DIR/references/science.md`).
3. Actions: the apology text in a copyable block, new times, and if-then reminders.
4. End with 2–3 short suggestions to improve next week's data or habits.

## Step 7: Make it impossible to forget
Explain in one line: *"A website or chat can't ping you later. Your calendar can."*
- If the **Google Calendar connector** is available, ask: "Add these N events to your Google Calendar?" On **yes**, `create_event` each one with a popup reminder (alarm minutes from the plan) and `recurrence: ["RRULE:..."]` for repeating ones. Put this week's summary (patterns + counts + actions, under 600 chars) in the description of the *introspect.ai check-in* event, so next week's Step 0 can read it.
- Otherwise give them the `.ics` file (`icsFile` from the engine). In the Claude app, create it as a downloadable file. One tap adds everything, with alarms, in Google, Apple or Outlook calendars.

## Step 8: Save history
- **Claude Code:** append to `~/.claude/introspect/history.md` (create the folder if needed):
  ```
  ## <YYYY-MM-DD>
  - Patterns: <type/subject: count>, …
  - Actions: <title @ time>, …
  - Last week's plan followed? <user's answer if asked>
  ```
- **Claude app:** end with a 4-line **Carry-forward** block the user can paste next time if no connector/memory is available.

Close with: "Type **Schedule It** next <check-in day> and I'll compare."
