import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const base = { DATABASE_URL: 'postgresql://u:p@localhost/db', REDIS_URL: 'redis://localhost' };

describe('parseEnv', () => {
  it('runs offline and on this machine only by default', () => {
    expect(parseEnv(base)).toMatchObject({ HOST: '127.0.0.1', PORT: 8000, LLM_PROVIDER: 'fake', EMBEDDINGS_PROVIDER: 'fake' });
  });
  it('has no default webhook secret, and treats an empty one as unset', () => {
    expect(parseEnv({ ...base, GITHUB_WEBHOOK_SECRET: '' }).GITHUB_WEBHOOK_SECRET).toBeUndefined();
    expect(() => parseEnv({ ...base, GITHUB_WEBHOOK_SECRET: 'short' })).toThrow(/GITHUB_WEBHOOK_SECRET/);
  });
  it('refuses to start without the key a provider needs', () => {
    expect(() => parseEnv({ ...base, LLM_PROVIDER: 'openai' })).toThrow(/OPENAI_API_KEY/);
    expect(() => parseEnv({ ...base, EMBEDDINGS_PROVIDER: 'voyage' })).toThrow(/VOYAGE_API_KEY/);
    expect(() => parseEnv({ ...base, GITHUB_APP_ID: '1' })).toThrow(/GITHUB_PRIVATE_KEY/);
  });
});
