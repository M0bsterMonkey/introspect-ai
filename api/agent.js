// POST /api/agent: runs the full introspect.ai pipeline server-side.
// Nothing is stored: data lives only for the length of this request.
import { runAgent } from '../lib/agent.js';
import { getLLM } from './_llm.js';

export default async function handler(req, res) {
  if (req.method === 'GET') return res.status(200).json({ ok: true, ai: !!getLLM() });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  body ||= {};
  const sources = Array.isArray(body.sources) ? body.sources.slice(0, 4) : [];
  const size = sources.reduce((n, s) => n + String(s?.text || '').length, 0);
  if (!size) return res.status(400).json({ error: 'Add some journal, plans, calendar or message text first.' });
  if (size > 250000) return res.status(413).json({ error: 'That is a lot of text! Please trim to the last few weeks (≈250k characters).' });

  try {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const result = await runAgent({
      sources,
      nowMs: Date.now(),
      tzOffset: Number(body.tzOffset) || 0,
      checkin: body.checkin,
      siteUrl: `${proto}://${req.headers.host}`,
      llm: body.private ? null : getLLM(),
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(result);
  } catch (err) {
    console.error('agent failed', err);
    return res.status(500).json({ error: 'The agent hit a snag. Try again, or switch on Private mode.' });
  }
}
