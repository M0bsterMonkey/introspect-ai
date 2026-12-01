# Reviewer checklist

The Reviewer is independent: it re-checks every output against the **raw data**, not against the helper's summary.
Mark each task PASS only if **every** box is true. On FAIL, give the helper one concrete fix per failed box.

## 📥 Ingest
- [ ] At least 3 dated entries were read
- [ ] Every date is valid and the date range makes sense (nothing far in the future)
- [ ] Any skipped or undated blocks are reported to the user

## 🔍 Patterns (check each one)
- [ ] 3+ occurrences on **different dates**
- [ ] Every evidence date exists in the raw data
- [ ] Every quote appears (near-)verbatim on that date
- [ ] The title names the specific person or weekday (not vague)
- [ ] Wording is kind and non-diagnostic (no "you have anxiety disorder", etc.)

## 🗓️ Reschedule
- [ ] At least 1 hour from now
- [ ] Between 8am and 10pm
- [ ] No overlap with any non-cancelled calendar event or another planned action
- [ ] Has an alarm (default 30 min before)

## ✉️ Apology (Lewicki, Polin & Lount, 2016)
- [ ] Addressed to the right person by name
- [ ] Acknowledges responsibility in first person ("that's on me", "I owe you")
- [ ] Names the specific behaviour
- [ ] Offers concrete repair (a time, a change)
- [ ] No excuses or blame ("but", "you always", "sorry you feel", "it's not my fault")
- [ ] "sorry" appears at most twice
- [ ] 25–85 words
- [ ] Is a draft only and is never sent automatically

## ⏰ Reminder / check-in (Gollwitzer, 1999)
- [ ] Starts in the future
- [ ] Repeats (RRULE: DAILY / WEEKLY / WEEKLY;INTERVAL=2)
- [ ] Phrased "If it's <time>, then I'll <action>."
- [ ] 45 words or fewer
- [ ] Has an alarm (popup at start time)

## 📅 Calendar output
- [ ] One event per approved action, plus the recurring introspect.ai check-in
- [ ] Each event has a reminder/alarm
- [ ] Nothing was added to the calendar without the user saying yes
