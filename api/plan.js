// POST /api/plan: AI fallback for texted plans the rule parser can't place.
// Claude rewrites the text into a strict form ("Title 2026-12-04 15:00-16:00"),
// then the SAME rule parser reads that, so a bad AI answer can't invent fields.
// Nothing is stored.
import { getLLM } from './_llm.js';
import { parsePlan } from '../lib/plans.js';
import { wall, WEEKDAYS } from '../lib/time.js';

const STAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const text = String(body?.text || '').trim().slice(0, 300);
  const m = String(body?.sentAt || '').match(STAMP);
  if (!text || !m) return res.status(400).json({ error: 'Send {text, sentAt: "YYYY-MM-DDTHH:MM"}' });
  const llm = getLLM();
  if (!llm) return res.status(503).json({ error: 'AI is off' });

  const sentAt = wall(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  try {
    const raw = await llm({
      system: 'You turn a student\'s casual text about a plan into ONE line: "<short title> YYYY-MM-DD HH:MM-HH:MM" (24-hour), or "<short title> YYYY-MM-DD" if no time can be inferred. Keep people\'s names in the title (e.g. "Coffee w/ Maya"). If it repeats weekly, use "<title> every mon wed HH:MM-HH:MM". Reply with the line only. If the text is not a plan, reply NONE.',
      prompt: `Now: ${WEEKDAYS[sentAt.getUTCDay()]} ${body.sentAt.replace('T', ' ')}\nText: ${text}`,
      maxTokens: 60,
    });
    const line = String(raw).trim().split('\n')[0].replace(/^["'`]+|["'`]+$/g, '').slice(0, 160);
    if (!line || /^none$/i.test(line)) return res.status(200).json({ canonical: null });
    const p = parsePlan(line, sentAt);
    if (!p.start || !p.title) return res.status(200).json({ canonical: null });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ canonical: line, hasTime: p.hasTime });
  } catch (err) {
    console.error('plan ai failed', err?.message);
    return res.status(502).json({ error: 'AI unavailable' });
  }
}
