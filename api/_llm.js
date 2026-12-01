// AI connection via Vercel AI Gateway (files starting with _ are not routes).
// On Vercel, auth is automatic (OIDC). Locally, set AI_GATEWAY_API_KEY.
// Returns null when no credentials exist, so the agent uses its rule engine.
import { generateText } from 'ai';

const MODEL = process.env.INTROSPECT_MODEL || 'anthropic/claude-haiku-5.5';

export function getLLM() {
  if (process.env.INTROSPECT_DISABLE_AI === '1') return null;
  if (!process.env.AI_GATEWAY_API_KEY && !process.env.VERCEL && !process.env.VERCEL_OIDC_TOKEN) return null;
  return async ({ system, prompt, maxTokens = 600 }) => {
    const { text } = await generateText({
      model: MODEL,
      system,
      prompt,
      maxOutputTokens: maxTokens,
      temperature: 0.4,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(25000),
    });
    return text;
  };
}
