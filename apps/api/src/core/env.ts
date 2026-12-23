import { z } from 'zod';

const optional = z.string().optional();

const envSchema = z
  .object({
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    // The API has no user accounts yet, so it only listens on this machine unless told otherwise.
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8000),
    WEB_ORIGIN: z.url().default('http://localhost:3000'),

    GITHUB_WEBHOOK_SECRET: z.string().min(16).optional(),
    GITHUB_APP_ID: optional,
    GITHUB_PRIVATE_KEY: optional,

    LLM_PROVIDER: z.enum(['fake', 'openai']).default('fake'),
    LLM_MODEL: z.string().default('gpt-4o'),
    EMBEDDINGS_PROVIDER: z.enum(['fake', 'openai', 'voyage']).default('fake'),
    EMBEDDINGS_MODEL: optional,
    OPENAI_API_KEY: optional,
    VOYAGE_API_KEY: optional,
  })
  .superRefine((env, ctx) => {
    const require = (needed: boolean, key: keyof typeof env) => {
      if (needed && !env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'is required by the other settings' });
    };
    require(env.LLM_PROVIDER === 'openai' || env.EMBEDDINGS_PROVIDER === 'openai', 'OPENAI_API_KEY');
    require(env.EMBEDDINGS_PROVIDER === 'voyage', 'VOYAGE_API_KEY');
    require(env.GITHUB_APP_ID !== undefined, 'GITHUB_PRIVATE_KEY');
    require(env.GITHUB_PRIVATE_KEY !== undefined, 'GITHUB_APP_ID');
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  // `KEY=` in an .env file means "not set".
  const set = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const result = envSchema.safeParse(set);
  if (!result.success) throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  return result.data;
}
