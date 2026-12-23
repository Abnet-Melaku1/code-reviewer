import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import { AppModule } from './app.module.js';
import type { Env } from './core/env.js';
import { ENV } from './core/tokens.js';
import { GitHubErrorFilter } from './github/github-error.filter.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
const env = app.get<Env>(ENV);
app.useBodyParser('json', { limit: '5mb' }); // GitHub push events can be large
app.useWebSocketAdapter(new WsAdapter(app));
app.useGlobalFilters(new GitHubErrorFilter());
app.enableCors({ origin: env.WEB_ORIGIN });
app.enableShutdownHooks();
await app.listen(env.PORT, env.HOST);
