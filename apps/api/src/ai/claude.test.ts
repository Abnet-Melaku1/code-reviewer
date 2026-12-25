import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ClaudeLlm } from './claude.js';

const schema = z.object({ comments: z.array(z.string()) });

function claude(reply: { text?: string; stop_reason?: string }, model = 'claude-haiku-5-5') {
  const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) =>
    Response.json({
      id: 'msg_1', type: 'message', role: 'assistant', model, stop_sequence: null,
      stop_reason: reply.stop_reason ?? 'end_turn',
      content: reply.text === undefined ? [] : [{ type: 'text', text: reply.text, citations: null }],
      usage: { input_tokens: 12, output_tokens: 3 },
    }),
  );
  return { fetch, llm: new ClaudeLlm(model, { apiKey: 'test', fetch, maxRetries: 0 }) };
}
const request = { system: 'Review.', user: 'code', schema };

describe('ClaudeLlm', () => {
  it('asks for the schema and returns the checked answer with its token use', async () => {
    const { fetch, llm } = claude({ text: '{"comments":["a"]}' });
    expect(await llm.complete(request)).toEqual({ value: { comments: ['a'] }, tokensIn: 12, tokensOut: 3 });
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({ model: 'claude-haiku-5-5', system: 'Review.', output_config: { format: { type: 'json_schema' } } });
  });

  it.each([['claude-haiku-5-5', undefined], ['claude-opus-5-6', 'default']])('sends %s the fallback setting %s', async (model, fallbacks) => {
    const { fetch, llm } = claude({ text: '{"comments":[]}' }, model);
    await llm.complete(request);
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)).fallbacks).toBe(fallbacks);
  });

  it.each(['refusal', 'max_tokens', 'schema_enforcement_failed'])('fails on %s instead of reporting no findings', async (stop_reason) => {
    await expect(claude({ stop_reason }).llm.complete(request)).rejects.toThrow(stop_reason);
    await expect(claude({ stop_reason, text: '{"comments":[]}' }).llm.complete(request)).rejects.toThrow(stop_reason);
  });

  it('rejects an answer that does not match the schema', async () => {
    await expect(claude({ text: '{"comments":[1]}' }).llm.complete(request)).rejects.toThrow();
  });
});
