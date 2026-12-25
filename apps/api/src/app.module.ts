import { Controller, Get, Inject, Module } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { CoreModule } from './core/core.module.js';
import type { Database } from './core/database.js';
import { DATABASE, REDIS } from './core/tokens.js';
import { EventsGateway } from './events/events.gateway.js';
import { RepositoriesController } from './repositories/repositories.controller.js';
import { RepositoriesService } from './repositories/repositories.service.js';
import { ReviewsController } from './reviews/reviews.controller.js';
import { ReviewsService } from './reviews/reviews.service.js';
import { SettingsController } from './settings.controller.js';
import { WebhooksController } from './webhooks/webhooks.controller.js';
import { WebhooksService } from './webhooks/webhooks.service.js';

@Controller('healthz')
class HealthController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  async check(): Promise<{ status: 'ok' }> {
    await Promise.all([this.db.execute(sql`select 1`), this.redis.ping()]);
    return { status: 'ok' };
  }
}

@Module({
  imports: [CoreModule],
  controllers: [HealthController, RepositoriesController, ReviewsController, SettingsController, WebhooksController],
  providers: [RepositoriesService, ReviewsService, WebhooksService, EventsGateway],
})
export class AppModule {}
