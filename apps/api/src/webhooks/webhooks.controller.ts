import {
  BadRequestException, Controller, Headers, HttpCode, Inject, Post, type RawBodyRequest, Req, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { ZodError } from 'zod';
import type { Env } from '../core/env.js';
import { ENV } from '../core/tokens.js';
import { isValidSignature } from '../github/signature.js';
import { WebhooksService } from './webhooks.service.js';

@Controller('webhooks/github')
export class WebhooksController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(WebhooksService) private readonly webhooks: WebhooksService,
  ) {}

  @Post()
  @HttpCode(202)
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-github-event') event = '',
    @Headers('x-hub-signature-256') signature?: string,
  ): Promise<{ status: 'accepted' }> {
    const secret = this.env.GITHUB_WEBHOOK_SECRET;
    if (!secret) throw new ServiceUnavailableException('GITHUB_WEBHOOK_SECRET is not set.');
    // GitHub signs the exact bytes it sent, so the parsed body cannot be used here.
    if (!request.rawBody || !isValidSignature(secret, signature, request.rawBody)) throw new UnauthorizedException('Invalid signature');
    try {
      await this.webhooks.handle(event, request.body);
    } catch (error) {
      if (error instanceof ZodError) throw new BadRequestException('Unexpected payload');
      throw error;
    }
    return { status: 'accepted' };
  }
}
