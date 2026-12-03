// Demo data, generated relative to today so the patterns always look "recent"
// and suggested times always land in the future.

const pad = (n) => String(n).padStart(2, '0');
const DAYMS = 86400000;
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function local(now = new Date()) { return new Date(now.getFullYear(), now.getMonth(), now.getDate()); }
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ics = (d, h, m = 0) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(h)}${pad(m)}00`;
/** The weekday `wd` that is `weeksAgo` weeks before the most recent one (0 = most recent, strictly before today). */
function lastWeekday(wd, weeksAgo, now) {
  const t = local(now);
  let diff = (t.getDay() - wd + 7) % 7 || 7;
  return new Date(t.getTime() - (diff + 7 * weeksAgo) * DAYMS);
}
function nextWeekday(wd, now) {
  const t = local(now);
  const diff = (wd - t.getDay() + 7) % 7 || 7;
  return new Date(t.getTime() + diff * DAYMS);
}

export function sampleJournal(now = new Date()) {
  const e = [];
  const add = (d, body) => e.push({ d, text: `## ${iso(d)} (${WD[d.getDay()]})\n${body}\n` });
  add(lastWeekday(0, 2, now), `Can't sleep again. Dreading Monday — three deadlines and I'm already behind on orgo. Anxious and kind of spiraling at 11pm.`);
  add(lastWeekday(6, 2, now), `Bailed on Maya for coffee this morning. Said I was sick but honestly I just felt drained. Felt guilty all day.`);
  add(lastWeekday(3, 2, now), `Good day! Aced the bio quiz, got boba with Priya. Proud of myself.`);
  add(lastWeekday(0, 1, now), `Sunday night scaries hit hard. Stressed about the chem midterm, couldn't focus. In bed by 1am still worrying.`);
  add(lastWeekday(6, 1, now), `Cancelled on Maya again — study session this time. Told her I'd make it up to her. I keep doing this.`);
  add(lastWeekday(2, 1, now), `Gym in the morning, felt calm and energized. Lab report done early.`);
  add(lastWeekday(5, 0, now), `Texted Maya that I can't make it to the farmers market tomorrow. She just said "ok." Third time this month, I think she's hurt.`);
  add(lastWeekday(0, 0, now), `Overwhelmed. Sunday again and the week ahead feels huge. Anxious about my presentation, can't sleep.`);
  add(lastWeekday(4, 0, now), `Lecture was actually fun today. Called Mom, felt grateful.`);
  return e.sort((a, b) => a.d - b.d).map((x) => x.text).join('\n');
}

export function sampleCalendar(now = new Date()) {
  const ev = [];
  const add = (d, h, m, dur, summary, status) => {
    const end = new Date(d.getTime() + (h * 60 + m + dur) * 60000);
    ev.push(['BEGIN:VEVENT', `UID:sample-${ev.length}@introspect.ai`, `DTSTART:${ics(d, h, m)}`, `DTEND:${ics(end, end.getHours(), end.getMinutes())}`, `SUMMARY:${summary}`, status ? `STATUS:${status}` : '', 'END:VEVENT'].filter(Boolean).join('\r\n'));
  };
  for (let w = 2; w >= 0; w--) {
    add(lastWeekday(6, w, now), 11, 0, 60, 'Coffee w/ Maya', 'CANCELLED');
    add(lastWeekday(4, w, now), 14, 0, 180, 'BIO 201 Lab');
    add(lastWeekday(4, w, now), 16, 0, 60, 'Pre-Med Club meeting');
    add(lastWeekday(1, w, now), 10, 0, 50, 'CHEM 210 Lecture');
  }
  // Upcoming week
  const sat = nextWeekday(6, now), thu = nextWeekday(4, now), mon = nextWeekday(1, now);
  add(sat, 10, 30, 120, 'Chem study group'); // sits on top of the "usual" Maya slot → reviewer will catch it
  add(thu, 14, 0, 180, 'BIO 201 Lab');
  add(thu, 16, 0, 60, 'Pre-Med Club meeting');
  add(mon, 10, 0, 50, 'CHEM 210 Lecture');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//introspect.ai//sample//EN', ...ev, 'END:VCALENDAR'].join('\r\n');
}

/** Texted plans, as [{at, text}] (at = when the text was sent, local 'YYYY-MM-DDTHH:MM'). */
export function samplePlanMessages(now = new Date()) {
  const msgs = [];
  const at = (d, h, m = 0) => `${iso(d)}T${pad(h)}:${pad(m)}`;
  const start = lastWeekday(0, 3, now); // Sunday, 3 weeks back
  msgs.push({ at: at(start, 20, 5), text: 'gym mon wed fri 7am' });
  for (let w = 2; w >= 0; w--) {
    const mon = lastWeekday(1, w, now);
    msgs.push({ at: at(mon, 18, 40), text: 'study w priya tmrw 4-6pm' });
    msgs.push({ at: at(mon, 21, 10), text: 'TA office hours tues 5pm' });
  }
  msgs.push({ at: at(lastWeekday(3, 1, now), 6, 30), text: 'skip gym today' });
  const yest = new Date(local(now).getTime() - DAYMS);
  msgs.push({ at: at(yest, 12, 0), text: 'dentist friday' });
  msgs.push({ at: at(yest, 12, 1), text: 'at 3:30' });
  msgs.push({ at: at(yest, 19, 45), text: 'study w priya tues 4-6pm' });
  msgs.push({ at: at(yest, 19, 46), text: 'TA office hours tues 5pm' });
  msgs.push({ at: at(yest, 22, 15), text: 'call mom sunday at 7pm' });
  return msgs.sort((a, b) => a.at.localeCompare(b.at));
}
export const samplePlans = (now = new Date()) => samplePlanMessages(now).map((m) => `[${m.at.replace('T', ' ')}] ${m.text}`).join('\n');

export function sampleMessages(now = new Date()) {
  const lines = [];
  const add = (d, h, m, who, text) => lines.push(`[${iso(d)} ${pad(h)}:${pad(m)}] ${who}: ${text}`);
  const days = [12, 10, 7, 5, 3, 1].map((n) => new Date(local(now).getTime() - n * DAYMS));
  add(days[0], 13, 2, 'Jordan', 'yo did you finish the physics pset?');
  add(days[0], 22, 41, 'Me', 'sorry for the late reply!! yeah mostly, stuck on 4');
  add(days[1], 9, 15, 'Jordan', 'are we still on for lunch?');
  add(days[1], 9, 40, 'Me', "omg I can't make it, rain check?");
  add(days[2], 15, 30, 'Jordan', 'sent you the notes');
  add(days[2], 23, 55, 'Me', 'just saw this, thank you sm');
  add(days[3], 12, 0, 'Jordan', 'hello??');
  add(days[3], 20, 10, 'Me', 'sorry for the slow reply, crazy week');
  add(days[4], 18, 5, 'Jordan', 'movie friday?');
  add(days[4], 18, 20, 'Me', 'yesss');
  add(days[5], 11, 0, 'Jordan', 'you good? haven’t heard from you');
  add(days[5], 21, 30, 'Me', 'sorry about the late reply, yeah just tired');
  return lines.join('\n');
}
