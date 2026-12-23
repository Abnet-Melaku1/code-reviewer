import { Inject, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { WebSocket, type WebSocketServer as Server } from 'ws';
import { EventBus } from './event-bus.js';

/** Forwards every live event to every connected browser. */
@WebSocketGateway({ path: '/ws' })
export class EventsGateway implements OnApplicationBootstrap, OnApplicationShutdown {
  @WebSocketServer() private readonly server?: Server; // absent when a script runs without HTTP
  private unsubscribe: (() => void) | undefined;

  constructor(@Inject(EventBus) private readonly events: EventBus) {}

  async onApplicationBootstrap(): Promise<void> {
    this.unsubscribe = await this.events.subscribe((json) => {
      for (const client of this.server?.clients ?? []) if (client.readyState === WebSocket.OPEN) client.send(json);
    });
  }

  onApplicationShutdown(): void {
    this.unsubscribe?.();
  }
}
