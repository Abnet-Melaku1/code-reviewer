import type { LiveEvent } from '@codereviewer/shared';
import type { Redis } from 'ioredis';

const CHANNEL = 'codereviewer:events';

/** Carries progress from the worker process to the browsers connected to the API process. */
export class EventBus {
  constructor(private readonly redis: Redis) {}

  /** Progress is best effort: losing an event must never fail the work it describes. */
  async publish(event: LiveEvent): Promise<void> {
    try {
      await this.redis.publish(CHANNEL, JSON.stringify(event));
    } catch (error) {
      console.warn('Could not publish a live event', { type: event.type, error: String(error) });
    }
  }

  async subscribe(onMessage: (json: string) => void): Promise<() => void> {
    const subscriber = this.redis.duplicate();
    subscriber.on('message', (_channel, json) => onMessage(json));
    await subscriber.subscribe(CHANNEL);
    return () => subscriber.disconnect();
  }
}
