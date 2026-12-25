import type { Settings } from '@codereviewer/shared';
import { Controller, Get, Inject } from '@nestjs/common';
import type { Env } from './core/env.js';
import { ENV } from './core/tokens.js';

@Controller('api/v1/settings')
export class SettingsController {
  constructor(@Inject(ENV) private readonly env: Env) {}

  /** Says what is configured. The secrets themselves must never be part of the answer. */
  @Get()
  get(): Settings {
    return {
      review_model: this.env.LLM_PROVIDER === 'fake' ? null : this.env.LLM_MODEL,
      semantic_search: this.env.EMBEDDINGS_PROVIDER !== 'fake',
      webhook_secret_set: this.env.GITHUB_WEBHOOK_SECRET !== undefined,
      github_app_set: this.env.GITHUB_APP_ID !== undefined,
    };
  }
}
