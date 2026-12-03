// introspect.ai: browser UI.
import { sampleJournal, sampleCalendar, sampleMessages } from './samples.js';
import { buildICS, gcalLink } from '../lib/ics.js';
import { fmtDateTime, WEEKDAYS, fmtTime } from '../lib/time.js';
import { initPlanner, getPlansLog, hasPlans, loadSample as loadSamplePlans, clearPlans } from './planner.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tz = new Date().getTimezoneOffset();
const PLAN_KEY = 'introspect.plan.v1';

const HINTS = {
  journal: 'Paste diary entries. Start each one with a date, like “## 2026-11-23” or “Nov 23”.',
  calendar: 'Upload a .ics export (Google Calendar → Settings → Import & export → Export) or paste its text.',
  messages: 'Paste a chat log, e.g. “[2026-11-03 21:14] Me: sorry for the late reply” or a WhatsApp export.',
  plans: 'No calendar app? Text your plans like you would a friend. They’re saved only on this device.',
};
const SAMPLES = { journal: sampleJournal, calendar: sampleCalendar, messages: sampleMessages };
const state = { tab: 'journal', inputs: { journal: '', calendar: '', messages: '', plans: '' }, freq: 'weekly', last: null };
const isPlans = () => state.tab === 'plans';

// ---------------- toast ----------------
let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------------- tabs & inputs ----------------
function setTab(kind) {
  if (!isPlans()) state.inputs[state.tab] = $('#input').value;
  state.tab = kind;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.kind === kind));
  $('#input').hidden = kind === 'plans';
  $('#plans-pane').hidden = kind !== 'plans';
  $('#file-btn').hidden = kind === 'plans';
  if (kind !== 'plans') $('#input').value = state.inputs[kind];
  $('#input').classList.toggle('mono', kind === 'calendar');
  $('#tab-hint').textContent = HINTS[kind];
  $('#self-name-wrap').hidden = kind !== 'messages';
  refreshFilled();
}
function refreshFilled() {
  if (!isPlans()) state.inputs[state.tab] = $('#input').value;
  state.inputs.plans = getPlansLog();
  const filled = Object.entries(state.inputs).filter(([, v]) => v.trim());
  document.querySelectorAll('.tab').forEach((b) => {
    b.querySelector('.dot')?.remove();
    if (state.inputs[b.dataset.kind].trim()) b.insertAdjacentHTML('beforeend', '<span class="dot"></span>');
  });
  $('#filled').textContent = filled.length ? `${filled.length} source${filled.length > 1 ? 's' : ''} ready` : '';
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.kind)));
$('#input').addEventListener('input', refreshFilled);
$('#sample-one').addEventListener('click', () => {
  if (isPlans()) {
    if (hasPlans() && !confirm('Replace your plans with the sample week?')) return;
    loadSamplePlans(); return toast('Loaded a sample week of texted plans');
  }
  $('#input').value = SAMPLES[state.tab](); refreshFilled(); toast(`Loaded a sample ${state.tab}`);
});
$('#clear-one').addEventListener('click', () => {
  if (isPlans()) { if (hasPlans() && confirm('Delete all your texted plans from this device?')) clearPlans(); return; }
  $('#input').value = ''; refreshFilled();
});
$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  if (f.size > 2_000_000) return toast('That file is over 2 MB. Try a shorter export.');
  const text = await f.text();
  const kind = /\.ics$/i.test(f.name) || text.includes('BEGIN:VCALENDAR') ? 'calendar' : state.tab;
  if (kind !== state.tab) setTab(kind);
  $('#input').value = text; refreshFilled();
  toast(`Loaded ${f.name}`);
  e.target.value = '';
});

document.querySelectorAll('#freq button').forEach((b) => b.addEventListener('click', () => {
  state.freq = b.dataset.v;
  document.querySelectorAll('#freq button').forEach((x) => x.classList.toggle('on', x === b));
  $('#checkin-day').disabled = state.freq === 'daily';
}));

$('#hero-demo').addEventListener('click', startDemo);
function startDemo() {
  for (const k of Object.keys(SAMPLES)) state.inputs[k] = SAMPLES[k]();
  if (!hasPlans()) loadSamplePlans(); // never overwrite someone's real plans
  if (!isPlans()) $('#input').value = state.inputs[state.tab];
  refreshFilled();
  $('#workspace').scrollIntoView({ behavior: 'smooth' });
  setTimeout(run, 650);
}

// ---------------- engine availability ----------------
fetch('/api/agent').then((r) => r.ok ? r.json() : null).then((j) => {
  $('#engine-note').textContent = j?.ai ? 'uses Claude when available · rule engine as backup' : 'running on the built-in rule engine';
}).catch(() => { $('#engine-note').textContent = 'offline: running on your device'; });

// ---------------- run ----------------
$('#run').addEventListener('click', run);

async function run() {
  refreshFilled();
  const sources = Object.entries(state.inputs).filter(([, v]) => v.trim()).map(([kind, text]) => ({ kind, text, selfName: $('#self-name').value }));
  if (!sources.length) { toast('Add a journal, plans, calendar or messages first, or try a sample.'); if (!isPlans()) $('#input').focus(); return; }
  const btn = $('#run');
  btn.disabled = true; btn.classList.add('loading'); btn.querySelector('span').textContent = 'Reading';
  const payload = {
    sources, tzOffset: tz, private: $('#private').checked,
    checkin: { freq: state.freq, weekday: +$('#checkin-day').value, time: $('#checkin-time').value || '19:00' },
  };
  let result;
  try {
    if (payload.private) throw new Error('private');
    const r = await fetch('/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => null);
    if (!r.ok) { if (r.status === 400 || r.status === 413) { toast(j?.error || 'Request rejected'); return; } throw new Error(j?.error || r.status); }
    result = j;
  } catch (e) {
    // Private mode, offline, or no server: run the exact same agent in the browser (rules only).
    const { runAgent } = await import('../lib/agent.js');
    result = await runAgent({ ...payload, nowMs: Date.now(), siteUrl: location.origin, llm: null });
    if (!payload.private) toast('Server unavailable, so it ran on your device instead');
  } finally {
    btn.disabled = false; btn.classList.remove('loading'); btn.querySelector('span').textContent = 'Run introspection';
  }
  if (result) await render(result);
}

// ---------------- render ----------------
const toDate = (s) => new Date(s + ':00Z'); // wall-clock ISO → wall Date
const realMs = (s) => toDate(s).getTime() + tz * 60000;
const evOf = (a) => ({ ...a.event, start: toDate(a.event.start), end: toDate(a.event.end) });

async function render(res) {
  state.last = res;
  $('#results').hidden = false;
  $('#safety').hidden = !res.safety;
  const chip = $('#mode-chip');
  chip.className = 'mode-chip' + (res.mode === 'ai' ? '' : ' rules');
  chip.textContent = { ai: '● AI mode: Claude + independent reviewer', 'ai→rules': '● AI → rule engine fallback', rules: '● Rule engine: private & offline-safe' }[res.mode];
  $('#patterns').innerHTML = ''; $('#actions').innerHTML = ''; $('#did').hidden = true;
  const log = $('#log');
  log.innerHTML = '';
  if (res.warnings.length) log.insertAdjacentHTML('beforeend', `<li class="task show"><div class="task-card" style="background:#fff4d6">⚠️ ${res.warnings.map(esc).join('<br>')}</div></li>`);
  $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });

  for (const t of res.tasks) {
    const li = document.createElement('li');
    li.className = 'task';
    li.innerHTML = taskHTML(t, true);
    log.appendChild(li);
    await sleep(60); li.classList.add('show');
    await sleep(380);
    li.className = `task show ${t.status}`;
    li.innerHTML = taskHTML(t, false);
    await sleep(160);
  }

  if (!res.tasks.find((t) => t.helper === 'ingest' && t.status !== 'failed')) return;
  $('#patterns').innerHTML = res.patterns.length
    ? res.patterns.map(patternHTML).join('')
    : `<div class="pattern"><div class="tape"></div><h3>Nothing's repeating (yet)</h3><p class="insight">No pattern showed up 3+ times. That's a good sign! Add a few more weeks of entries for a sharper read. Your check-in below will remind you.</p></div>`;
  const groups = res.patterns.map((p) => ({ p, acts: res.actions.filter((a) => a.patternId === p.id) })).filter((g) => g.acts.length);
  $('#actions').innerHTML = groups.map(planCardHTML).join('');
  const ret = res.actions.find((a) => a.patternId === 'return');
  $('#return-row').innerHTML = ret ? `<span class="ev-ico">🔁</span><span><b>${esc(ret.event.title)}</b><small>${esc(fmtDateTime(toDate(ret.event.start)) + repeatText(ret.event.rrule))}</small></span>${calBtns(ret)}` : '';
  $('#did').hidden = !res.actions.length;
  bindActions(res);
  savePlan(res, true);
}

function taskHTML(t, pending) {
  const label = { approved: 'APPROVED', revised: 'REVISED ✓', failed: 'BLOCKED' }[t.status];
  const head = `<div class="task-head"><span class="helper-badge">${t.icon} ${esc(t.helperName)}</span><span class="task-title">${esc(t.title)}</span>
    <span class="verdict ${pending ? 'pending' : t.status}">${pending ? 'REVIEWING…' : label}</span></div>`;
  if (pending) return `<div class="task-card">${head}</div>`;
  const attempts = t.attempts.map((a, i) => {
    const last = i === t.attempts.length - 1;
    const checks = `<ul class="checks">${a.review.checks.map((c) => `<li class="${c.ok ? '' : 'no'}">${esc(c.label)}</li>`).join('')}</ul>`;
    if (!a.review.pass) {
      return `<div class="attempt rejected"><span class="lbl">Draft ${i + 1} · sent back by Reviewer</span><div>${esc(a.summary)}</div><div class="fb">${esc(a.review.feedback.replace(/^- /gm, '').split('\n').join(' · '))}</div></div>`;
    }
    return `<details class="attempt" ${last && t.attempts.length > 1 ? 'open' : ''}><summary><span class="lbl">${t.attempts.length > 1 ? `Draft ${i + 1} · ` : ''}Reviewer: ${a.review.checks.length} checks passed ▾</span><div>${esc(a.summary)}</div></summary>${checks}</details>`;
  }).join('');
  return `<div class="task-card">${head}${attempts}</div>`;
}

function patternHTML(p) {
  const label = { cancel: 'cancellations', 'late-reply': 'slow replies', 'mood-cycle': 'mood cycle', overbook: 'double-booking' }[p.type];
  return `<article class="pattern"><div class="tape"></div>
    <span class="count">${p.count}<small>×</small></span>
    <span class="p-type">pattern · ${label}</span>
    <h3>${esc(p.title)}</h3>
    <p class="insight">${esc(p.insight)}</p>
    <ul class="evidence">${p.evidence.map((e) => `<li><time>${esc(e.date)}</time><q>${esc(e.quote)}</q></li>`).join('')}</ul>
    ${p.science ? `<div class="science-note">${esc(p.science.note)}<cite>${esc(p.science.cite)}</cite></div>` : ''}
  </article>`;
}

function repeatText(rrule) {
  if (!rrule) return '';
  if (rrule.startsWith('FREQ=DAILY')) return ' · repeats daily';
  const d = WEEKDAYS[['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(rrule.match(/BYDAY=(\w\w)/)?.[1])];
  return rrule.includes('INTERVAL=2') ? ` · every other ${d}` : ` · every ${d}`;
}

const calBtns = (a) => `<span class="ev-btns"><a class="icon-btn" href="${esc(gcalLink(evOf(a)))}" target="_blank" rel="noopener" title="Add to Google Calendar">G+</a><button class="icon-btn" data-ics="${esc(a.event.uid)}" title="Download .ics (Apple / Outlook)">⤓</button></span>`;

const TYPE_LABEL = { cancel: 'cancellations', 'late-reply': 'slow replies', 'mood-cycle': 'mood cycle', overbook: 'double-booking' };
const ICON = { apology: '✉️', reschedule: '🗓️', reminder: '⏰' };

function evRow(a) {
  const ev = evOf(a);
  const mins = Math.round((ev.end - ev.start) / 60000);
  return `<li><span class="ev-ico">${ICON[a.type]}</span><span><b>${esc(ev.title)}</b><small>${esc(fmtDateTime(ev.start) + repeatText(ev.rrule))}${ev.rrule ? '' : ` · ${mins} min`}</small></span>${calBtns(a)}</li>`;
}

function planCardHTML({ p, acts }) {
  const apology = acts.find((a) => a.type === 'apology');
  const reminder = acts.find((a) => a.type === 'reminder');
  let body = '';
  if (apology) {
    body = `<div class="bubble-wrap"><span class="bubble-to">to ${esc(apology.recipient)}${apology.engine === 'ai' ? ' · written by Claude' : ''}</span>
      <textarea class="bubble" rows="4" data-letter="${esc(apology.event.uid)}" aria-label="Apology text (editable)">${esc(apology.text)}</textarea>
      <div class="bubble-btns"><button class="btn primary small" data-copy="${esc(apology.event.uid)}">Copy</button><a class="btn ghost small" href="sms:?&body=${encodeURIComponent(apology.text)}">Text it</a></div></div>`;
  } else if (reminder) {
    body = `<p class="ifthen">“${esc(reminder.text)}”</p>`;
  } else {
    body = `<p class="plan-why">${esc(acts[0].why)}</p>`;
  }
  return `<article class="plan-card t-${esc(p.type)}">
    <header><span class="p-type">${esc(p.subject)} · ${TYPE_LABEL[p.type] || p.type}</span><span class="approved-tag">REVIEWED</span>
    <h3>${esc(p.title)}</h3></header>
    ${body}
    <ul class="ev-list">${acts.map(evRow).join('')}</ul>
  </article>`;
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function currentEvents(res) {
  return res.actions.map((a) => {
    const ev = evOf(a);
    const letter = document.querySelector(`[data-letter="${CSS.escape(a.event.uid)}"]`);
    if (letter) ev.description = `Your drafted text (from introspect.ai):\n\n${letter.value}`;
    return ev;
  });
}

function bindActions(res) {
  document.querySelectorAll('[data-ics]').forEach((b) => b.addEventListener('click', () => {
    const ev = currentEvents(res).find((e) => e.uid === b.dataset.ics);
    download(`${ev.title.replace(/[^\w]+/g, '-').toLowerCase()}.ics`, buildICS([ev]));
  }));
  document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const text = document.querySelector(`[data-letter="${CSS.escape(b.dataset.copy)}"]`).value;
    try { await navigator.clipboard.writeText(text); toast('Copied. Go send it 💛'); } catch { toast('Select the text and copy it manually'); }
  }));
  $('#dl-all').onclick = () => { download('introspect-plan.ics', buildICS(currentEvents(res), 'introspect.ai plan')); toast('Open the file to add everything to your calendar'); };
  $('#save-plan').onclick = () => savePlan(res, false);
}

// ---------------- plan memory + in-tab nudges ----------------
function loadPlan() { try { return JSON.parse(localStorage.getItem(PLAN_KEY)) || []; } catch { return []; } }
function storePlan(p) { localStorage.setItem(PLAN_KEY, JSON.stringify(p)); }

function savePlan(res, silent) {
  const old = loadPlan();
  const items = res.actions.map((a) => ({
    id: a.event.uid, title: a.event.title, start: a.event.start, rrule: a.event.rrule || null,
    done: old.find((o) => o.id === a.event.uid)?.done || false,
  }));
  const merged = [...old.filter((o) => !items.some((i) => i.id === o.id)), ...items].slice(-30);
  storePlan(merged);
  renderPlan();
  scheduleNudges();
  if (!silent) toast('Saved on this device. You\'ll see it next time you open introspect.ai');
}

function renderPlan() {
  const plan = loadPlan().sort((a, b) => a.done - b.done || a.start.localeCompare(b.start));
  $('#plan-banner').hidden = !plan.length;
  $('#plan-list').innerHTML = plan.map((p) => `<li class="${p.done ? 'done' : ''}"><input type="checkbox" data-plan="${esc(p.id)}" ${p.done ? 'checked' : ''} aria-label="Done"/>
    <span>${esc(p.title)}</span><span class="due">${esc(fmtDateTime(toDate(p.start)))}${esc(repeatText(p.rrule))}</span></li>`).join('');
  document.querySelectorAll('[data-plan]').forEach((c) => c.addEventListener('change', () => {
    const plan = loadPlan(); const it = plan.find((x) => x.id === c.dataset.plan);
    if (it) it.done = c.checked;
    storePlan(plan); renderPlan();
  }));
}
$('#plan-clear').addEventListener('click', () => { storePlan(loadPlan().filter((p) => !p.done || p.rrule)); renderPlan(); });

let nudgeTimers = [];
function scheduleNudges() {
  nudgeTimers.forEach(clearTimeout); nudgeTimers = [];
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const now = Date.now();
  for (const p of loadPlan()) {
    if (p.done || p.rrule) continue;
    const ms = realMs(p.start) - now;
    if (ms < -3600e3 || ms > 24 * 3600e3) continue;
    nudgeTimers.push(setTimeout(() => new Notification('introspect.ai', { body: `Now: ${p.title}`, icon: 'favicon.svg' }), Math.max(0, ms)));
  }
}
$('#plan-notify').addEventListener('click', async () => {
  if (!('Notification' in window)) return toast('This browser does not support notifications. Use the calendar file instead.');
  const p = await Notification.requestPermission();
  if (p === 'granted') { scheduleNudges(); toast('Nudges on while this tab is open. Your calendar covers the rest.'); }
  else toast('Notifications blocked. The calendar alarms still work.');
});

// ---------------- 🦫 secret capybara ----------------
const CAPY_LINES = [
  'ok I pull up', 'you are doing better than you think', 'hydrate. then apologise to Maya.',
  'I have no thoughts. only vibes.', 'touch grass (I live there)', 'proud of you for checking in',
  'reviewed: you are allowed to rest', 'the orange on my head is load-bearing', 'one small task. then a snack.',
];
let capyT, capyI = 0;
function popCapy() {
  const c = $('#capy');
  $('#capy-says').textContent = CAPY_LINES[capyI++ % CAPY_LINES.length];
  c.classList.remove('up'); void c.offsetWidth; c.classList.add('up');
  clearTimeout(capyT); capyT = setTimeout(() => c.classList.remove('up'), 4200);
}
$('#capy-btn').addEventListener('click', popCapy);
$('#capy').addEventListener('click', () => $('#capy').classList.remove('up'));

// ---------------- boot ----------------
initPlanner({ toast, onChange: refreshFilled, isPrivate: () => $('#private').checked });
setTab(location.hash === '#plans' ? 'plans' : 'journal');
if (location.hash === '#plans') setTimeout(() => $('#workspace').scrollIntoView({ behavior: 'smooth' }), 200);
renderPlan();
if (location.hash === '#demo') startDemo(); // shareable link for presentations
scheduleNudges();
