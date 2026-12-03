// introspect.ai: Plans tab. Text your plans, see them on a bullet-journal
// calendar with double-bookings and habits marked. Saved only on this device.
import { parsePlan, replay, expand, findClashes, findHabits, habitKey, describe, toLog } from '../lib/plans.js';
import { wall, ymd, DAY, MONTHS, WEEKDAYS, fmtTime, fmtDate, startOfDay } from '../lib/time.js';
import { gcalLink } from '../lib/ics.js';
import { samplePlanMessages } from './samples.js';

const KEY = 'introspect.plans.v1';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const nowStamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const nowWall = () => { const d = new Date(); return wall(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()); };
const sameDay = (a, b) => ymd(a) === ymd(b);
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

let msgs = load();
let view = 'month';
let cursor = startOfDay(nowWall());
let selected = null;
let derived = null;
let hooks = { toast: () => {}, onChange: () => {}, isPrivate: () => false };

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } }
function save() { localStorage.setItem(KEY, JSON.stringify(msgs.slice(-300))); }

export const getPlansLog = () => (msgs.length ? toLog(msgs.slice(-300)) : '');
export const hasPlans = () => msgs.length > 0;

export function loadSample() {
  msgs = samplePlanMessages();
  save(); refresh(true);
}
export function clearPlans() {
  msgs = []; selected = null; save(); refresh();
}

// ---------------- derive ----------------
function derive() {
  const { plans, replies } = replay(msgs);
  const now = nowWall();
  const from = plans.length ? new Date(Math.min(...plans.map((p) => p.start.getTime())) - DAY) : now;
  const all = expand(plans, from, new Date(Math.max(now.getTime(), cursor.getTime()) + 60 * DAY));
  const clashes = findClashes(all);
  const clashWith = {};
  for (const [a, b] of clashes) { (clashWith[a.key] ||= []).push(b); (clashWith[b.key] ||= []).push(a); }
  const habits = findHabits(plans, all);
  const habitKeys = new Set(habits.map((h) => h.key));
  return { plans, replies, all, clashes, clashWith, habits, habitKeys, now };
}

function refresh(scrollChat) {
  derived = derive();
  renderChat(scrollChat);
  renderCal();
  renderHabits();
  renderDetail();
  hooks.onChange();
}

// ---------------- chat ----------------
function planReply(r) {
  const d = derived;
  const p = d.plans.find((x) => x.id === r.planId);
  if (r.kind === 'unclear') return `<span class="bot-x">?</span> Hmm, I couldn't find a plan in that. Try “lunch w sam fri 1pm”.`;
  if (!p) return '';
  const clashes = d.all.filter((o) => o.planId === p.id && !o.cancelled && o.start >= startOfDay(d.now)).flatMap((o) => (d.clashWith[o.key] || []).map((c) => ({ o, c })));
  const clashTxt = clashes.length ? `<span class="bot-warn">⚠ double-booked with “${esc(clashes[0].c.title)}” on ${esc(fmtDate(clashes[0].o.start))}${clashes.length > 1 ? ` (+${clashes.length - 1} more)` : ''}</span>` : '';
  const habitTxt = d.habitKeys.has(habitKey(p.title)) ? `<span class="bot-habit">★ habit</span>` : '';
  switch (r.kind) {
    case 'added': return `<span class="bot-ok">✓</span> <b>${esc(p.title)}</b> · ${esc(describe(p))} ${habitTxt}${clashTxt}`;
    case 'updated': return `<span class="bot-ok">✓</span> <b>${esc(p.title)}</b> set for ${esc(describe(p))} ${clashTxt}`;
    case 'needs-time': return `<span class="bot-q">✎</span> <b>${esc(p.title)}</b> on ${esc(fmtDate(p.start))}. What time? <i>(reply like “at 3:30”, or skip it for all-day)</i>`;
    case 'cancelled': return `<span class="bot-x">✗</span> ${r.note ? `Skipped <b>${esc(p.title)}</b> on ${esc(fmtDate(new Date(r.note + 'T00:00Z')))}` : `Cancelled <b>${esc(p.title)}</b> (${esc(describe(p))})`}`;
    case 'cancelled-new': return `<span class="bot-x">✗</span> Noted: <b>${esc(p.title)}</b> didn't happen.`;
    default: return '';
  }
}

function renderChat(scroll) {
  const chat = $('#chat');
  if (!msgs.length) {
    chat.innerHTML = `<div class="chat-empty"><p class="hand">No Google Calendar? No diary? No problem.</p><p>Text your plans here the way you'd text a friend. I'll put them on your calendar below, circle anything double-booked and star the habits you keep.</p></div>`;
    return;
  }
  const replyByMsg = Object.fromEntries(derived.replies.map((r) => [r.msg, r]));
  const start = Math.max(0, msgs.length - 40);
  let html = '', lastDay = '';
  for (let i = start; i < msgs.length; i++) {
    const m = msgs[i];
    const day = m.at.slice(0, 10);
    if (day !== lastDay) { html += `<div class="chat-day">${esc(fmtDate(new Date(day + 'T00:00Z')))}</div>`; lastDay = day; }
    html += `<div class="msg me"><span class="bubble-me">${esc(m.orig || m.text)}${m.orig ? `<small class="ai-read" title="Read by Claude as: ${esc(m.text)}">✦ AI read</small>` : ''}</span>
      <span class="msg-meta">${esc(m.at.slice(11))}<button class="msg-del" data-del="${i}" aria-label="Delete this message">×</button></span></div>`;
    const r = replyByMsg[i];
    if (r) html += `<div class="msg bot">${planReply(r)}</div>`;
  }
  chat.innerHTML = html;
  if (scroll !== false) chat.scrollTop = chat.scrollHeight;
}

async function submit(text) {
  text = text.trim();
  if (!text) return;
  const msg = { at: nowStamp(), text };
  // Rule parser first. If it found a plan but no date or time at all, ask Claude (when allowed).
  const p = parsePlan(text, nowWall());
  const last = derived.plans[derived.plans.length - 1];
  const looksLikeFollowUp = last?.needsTime && (p.hasTime || p.hasDate) && p.title.split(' ').length <= 1;
  if (!p.cancel && !p.hasTime && !p.hasDate && !looksLikeFollowUp && !hooks.isPrivate()) {
    $('#composer').classList.add('thinking');
    try {
      const r = await fetch('/api/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, sentAt: msg.at }), signal: AbortSignal.timeout(8000) });
      const j = r.ok ? await r.json() : null;
      if (j?.canonical) { msg.orig = text; msg.text = j.canonical; }
    } catch { /* offline or AI off: the rule parser handles it */ }
    $('#composer').classList.remove('thinking');
  }
  msgs.push(msg);
  save();
  const before = derived.clashes.length;
  refresh(true);
  const plan = derived.plans.find((x) => x.msgs.includes(msgs.length - 1));
  if (plan) { cursor = startOfDay(plan.start); selected = ymd(plan.start); renderCal(); renderDetail(); }
  if (derived.clashes.length > before) hooks.toast('Heads up: that double-books you ⚠');
}

// ---------------- calendar ----------------
function occsOn(day) {
  const s = startOfDay(day), e = new Date(s.getTime() + DAY);
  return derived.all.filter((o) => o.start < e && o.end > s && (o.allDay ? sameDay(o.start, day) : true));
}

function cellBadges(list) {
  const clash = list.some((o) => derived.clashWith[o.key]);
  const habit = list.some((o) => !o.cancelled && derived.habitKeys.has(habitKey(o.title)));
  return { clash, habit };
}

function itemHTML(o, compact) {
  const cls = ['it', o.cancelled ? 'cancelled' : '', derived.clashWith[o.key] ? 'clash' : '', derived.habitKeys.has(habitKey(o.title)) ? 'habit' : ''].join(' ');
  const t = o.allDay ? '' : `<time>${esc(fmtTime(o.start))}</time>`;
  return `<span class="${cls}" title="${esc(o.title)}">${compact ? '' : t}${esc(o.title)}</span>`;
}

function renderMonth() {
  const first = wall(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1);
  const gridStart = new Date(first.getTime() - first.getUTCDay() * DAY);
  const today = derived.now;
  $('#cal-title').innerHTML = `${MONTHS_LONG[first.getUTCMonth()]} <small>${first.getUTCFullYear()}</small>`;
  let html = `<div class="m-grid">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<span class="m-wd">${d}</span>`).join('')}`;
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart.getTime() + i * DAY);
    if (i === 35 && d.getUTCMonth() !== first.getUTCMonth()) break;
    const list = occsOn(d);
    const { clash, habit } = cellBadges(list);
    const cls = ['m-cell', d.getUTCMonth() !== first.getUTCMonth() ? 'out' : '', sameDay(d, today) ? 'today' : '', clash ? 'has-clash' : '', ymd(d) === selected ? 'sel' : '', d < startOfDay(today) ? 'past' : ''].join(' ');
    const items = list.slice(0, 3).map((o) => itemHTML(o, false)).join('');
    const more = list.length > 3 ? `<span class="more">+${list.length - 3}</span>` : '';
    const dots = list.slice(0, 5).map((o) => `<i class="dot ${o.cancelled ? 'c' : derived.clashWith[o.key] ? 'x' : ''}"></i>`).join('');
    html += `<button class="${cls}" data-day="${ymd(d)}" aria-label="${esc(fmtDate(d))}: ${list.length} plan${list.length === 1 ? '' : 's'}">
      <span class="num">${d.getUTCDate()}</span>${habit ? '<span class="star">★</span>' : ''}${clash ? '<span class="bang">!</span>' : ''}
      <span class="items">${items}${more}</span><span class="dots">${dots}</span></button>`;
  }
  return html + '</div>';
}

function lanes(list) {
  // Side-by-side lanes for overlapping blocks within one day.
  const timed = list.filter((o) => !o.allDay).sort((a, b) => a.start - b.start);
  const laneEnd = [];
  for (const o of timed) {
    let l = laneEnd.findIndex((e) => e <= o.start);
    if (l < 0) { l = laneEnd.length; laneEnd.push(0); }
    laneEnd[l] = o.end; o._lane = l;
  }
  for (const o of timed) o._lanes = Math.max(1, ...timed.filter((x) => x.start < o.end && o.start < x.end).map((x) => x._lane + 1));
  return timed;
}

function renderWeek() {
  const ws = new Date(cursor.getTime() - cursor.getUTCDay() * DAY);
  const days = [...Array(7)].map((_, i) => new Date(ws.getTime() + i * DAY));
  const we = days[6];
  $('#cal-title').innerHTML = ws.getUTCMonth() === we.getUTCMonth()
    ? `${MONTHS[ws.getUTCMonth()]} ${ws.getUTCDate()}–${we.getUTCDate()} <small>${we.getUTCFullYear()}</small>`
    : `${MONTHS[ws.getUTCMonth()]} ${ws.getUTCDate()} – ${MONTHS[we.getUTCMonth()]} ${we.getUTCDate()}`;
  const per = days.map((d) => occsOn(d));
  const timed = per.flat().filter((o) => !o.allDay);
  let h0 = 7, h1 = 22;
  for (const o of timed) {
    if (days.some((d) => sameDay(o.start, d))) h0 = Math.min(h0, o.start.getUTCHours());
    const e = new Date(o.end.getTime() - 1);
    if (days.some((d) => sameDay(e, d))) h1 = Math.max(h1, e.getUTCHours() + 1);
  }
  const span = (h1 - h0) * 60;
  const today = derived.now;
  let html = `<div class="w-grid" style="--hours:${h1 - h0}"><span class="w-corner"></span>`;
  html += days.map((d) => { const { clash, habit } = cellBadges(occsOn(d)); return `<button class="w-head ${sameDay(d, today) ? 'today' : ''} ${ymd(d) === selected ? 'sel' : ''} ${clash ? 'has-clash' : ''}" data-day="${ymd(d)}"><span>${WEEKDAYS[d.getUTCDay()].slice(0, 3)}</span><b>${d.getUTCDate()}</b>${habit ? '<i class="star">★</i>' : ''}</button>`; }).join('');
  html += `<span class="w-corner small">all day</span>` + per.map((list) => `<div class="w-allday">${list.filter((o) => o.allDay).map((o) => itemHTML(o, true)).join('')}</div>`).join('');
  html += `<div class="w-hours">${[...Array(h1 - h0)].map((_, i) => `<span>${fmtTime(wall(2000, 0, 1, h0 + i))}</span>`).join('')}</div>`;
  html += per.map((list, di) => {
    const blocks = lanes(list).map((o) => {
      const base = days[di].getTime() + h0 * 3600e3;
      const top = Math.max(0, (o.start - base) / 60000);
      const endMin = Math.min(span, (o.end - base) / 60000);
      const cls = ['blk', o.cancelled ? 'cancelled' : '', derived.clashWith[o.key] ? 'clash' : '', derived.habitKeys.has(habitKey(o.title)) ? 'habit' : ''].join(' ');
      return `<button class="${cls}" data-day="${ymd(days[di])}" style="top:${(top / span) * 100}%;height:${Math.max(4, ((endMin - top) / span) * 100)}%;left:${(o._lane / o._lanes) * 100}%;width:${100 / o._lanes}%" title="${esc(o.title)} · ${esc(fmtTime(o.start))}–${esc(fmtTime(o.end))}">
        <time>${esc(fmtTime(o.start))}</time><span>${esc(o.title)}</span></button>`;
    }).join('');
    const nowLine = sameDay(days[di], today) && today.getUTCHours() >= h0 && today.getUTCHours() < h1 ? `<i class="now-line" style="top:${(((today.getUTCHours() - h0) * 60 + today.getUTCMinutes()) / span) * 100}%"></i>` : '';
    return `<div class="w-col ${sameDay(days[di], today) ? 'today' : ''}">${blocks}${nowLine}</div>`;
  }).join('');
  return html + '</div>';
}

function renderCal() {
  if (!derived) return;
  $('#cal').className = `cal ${view}`;
  $('#cal').innerHTML = view === 'month' ? renderMonth() : renderWeek();
  const upcoming = derived.clashes.filter(([a]) => a.start >= startOfDay(derived.now));
  const banner = $('#clash-banner');
  banner.hidden = !upcoming.length;
  if (upcoming.length) {
    const [a, b] = upcoming[0];
    banner.innerHTML = `<b>⚠ ${upcoming.length} double-booking${upcoming.length > 1 ? 's' : ''} coming up.</b> Next: “${esc(a.title)}” and “${esc(b.title)}” on ${esc(fmtDate(a.start))}. <button class="link" data-day="${ymd(a.start)}">show me</button>`;
  }
}

function renderHabits() {
  const h = derived.habits;
  $('#habits').innerHTML = h.length
    ? `<span class="habits-label hand">habits I'm noticing</span>${h.map((x) => `<span class="habit-sticker">★ ${esc(x.title)}<small>${x.perWeek ? `${x.perWeek}×/week` : `${x.count} times`}</small></span>`).join('')}`
    : '';
}

function renderDetail() {
  const box = $('#day-detail');
  if (!selected || !derived) { box.hidden = true; return; }
  const d = new Date(selected + 'T00:00Z');
  const list = occsOn(d);
  box.hidden = false;
  box.innerHTML = `<div class="dd-head"><span class="hand">${esc(WEEKDAYS[d.getUTCDay()])}, ${esc(MONTHS_LONG[d.getUTCMonth()])} ${d.getUTCDate()}</span><button class="dd-close" aria-label="Close">×</button></div>
    ${list.length ? `<ul>${list.map((o) => {
      const cw = derived.clashWith[o.key];
      const habit = !o.cancelled && derived.habitKeys.has(habitKey(o.title));
      const ev = { title: o.title, start: o.start, end: o.allDay ? new Date(o.start.getTime() + DAY) : o.end, description: 'Added from introspect.ai' };
      return `<li class="${o.cancelled ? 'cancelled' : ''} ${cw ? 'clash' : ''}"><span class="dd-time">${o.allDay ? 'all day' : `${esc(fmtTime(o.start))}–${esc(fmtTime(o.end))}`}</span>
        <span class="dd-title">${esc(o.title)}${habit ? ' <i class="tag habit">★ habit</i>' : ''}${o.cancelled ? ' <i class="tag cancel">cancelled</i>' : ''}${cw ? ` <i class="tag clash">⚠ overlaps ${esc(cw.map((c) => c.title).join(', '))}</i>` : ''}</span>
        ${o.cancelled ? '' : `<a class="icon-btn" href="${esc(gcalLink(ev))}" target="_blank" rel="noopener" title="Add to Google Calendar">G+</a>`}</li>`;
    }).join('')}</ul>` : '<p class="dd-empty">Nothing planned. Text one above.</p>'}`;
}

// ---------------- wiring ----------------
export function initPlanner(h) {
  hooks = { ...hooks, ...h };
  $('#composer').addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = $('#plan-text');
    const t = inp.value; inp.value = '';
    await submit(t);
    inp.focus();
  });
  $('#chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { $('#plan-text').value = b.textContent; $('#plan-text').focus(); } });
  $('#chat').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    msgs.splice(+b.dataset.del, 1); save(); refresh(false);
  });
  document.querySelectorAll('#cal-view button').forEach((b) => b.addEventListener('click', () => {
    view = b.dataset.v;
    document.querySelectorAll('#cal-view button').forEach((x) => x.classList.toggle('on', x === b));
    renderCal();
  }));
  const step = (dir) => {
    cursor = view === 'month' ? wall(cursor.getUTCFullYear(), cursor.getUTCMonth() + dir, 1) : new Date(cursor.getTime() + dir * 7 * DAY);
    derived = derive(); renderCal();
  };
  $('#cal-prev').addEventListener('click', () => step(-1));
  $('#cal-next').addEventListener('click', () => step(1));
  $('#cal-today').addEventListener('click', () => { cursor = startOfDay(nowWall()); selected = ymd(cursor); derived = derive(); renderCal(); renderDetail(); });
  const pick = (e) => {
    const b = e.target.closest('[data-day]');
    if (!b) return;
    selected = selected === b.dataset.day && !b.classList.contains('link') ? null : b.dataset.day;
    if (selected) { const d = new Date(selected + 'T00:00Z'); if (view === 'month' && d.getUTCMonth() !== cursor.getUTCMonth()) cursor = d; if (view === 'week') cursor = d; }
    renderCal(); renderDetail();
  };
  $('#cal').addEventListener('click', pick);
  $('#clash-banner').addEventListener('click', pick);
  $('#day-detail').addEventListener('click', (e) => { if (e.target.closest('.dd-close')) { selected = null; renderCal(); renderDetail(); } });
  window.addEventListener('storage', (e) => { if (e.key === KEY) { msgs = load(); refresh(false); } });
  refresh(true);
}
