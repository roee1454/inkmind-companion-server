import { Logger, OnModuleDestroy } from '@nestjs/common';
import {
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { WebSocket } from 'ws';
import { CLOSE, parseClientFrame, type ServerFrame } from './protocol.rules.js';
import { RelayService, type LiveClient } from './relay.service.js';
import {
  StreamAuthService,
  type StreamIdentity,
} from './stream-auth.service.js';

/** The app's watchdog gives up after 45 s of silence, so something is sent well within that. */
const PING_MS = 20_000;
/** A connection that has not said hello by then is closed. */
const HELLO_MS = 10_000;
/** A token may run out this long before the app's refresh lands. */
const EXPIRY_GRACE_MS = 60_000;

interface Connection extends LiveClient {
  socket: WebSocket;
  identity: StreamIdentity | null;
  alive: boolean;
  helloTimer: NodeJS.Timeout;
}

/**
 * `/v1/stream`: the live stream (BC-067, docs/live-stream.md). The first frame is `hello {token, cursor?}`;
 * the server answers with the catch-up (or `reset`), then `live`, then every change as it commits. A `ping`
 * frame every 20 seconds keeps proxies from closing it and lets the app notice a dead link.
 */
@WebSocketGateway({ path: '/v1/stream' })
export class StreamGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  private readonly logger = new Logger(StreamGateway.name);
  private readonly connections = new Map<WebSocket, Connection>();
  private readonly beat: NodeJS.Timeout;

  constructor(
    private readonly relay: RelayService,
    private readonly auth: StreamAuthService,
  ) {
    this.beat = setInterval(() => void this.heartbeat(), PING_MS);
    this.beat.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.beat);
  }

  handleConnection(socket: WebSocket): void {
    const conn: Connection = {
      socket,
      identity: null,
      alive: true,
      live: false,
      send: (frame: ServerFrame) => {
        if (socket.readyState === socket.OPEN)
          socket.send(JSON.stringify(frame));
      },
      helloTimer: setTimeout(
        () => socket.close(CLOSE.unauthorized, 'hello expected'),
        HELLO_MS,
      ),
    };
    this.connections.set(socket, conn);
    socket.on('pong', () => (conn.alive = true));
    socket.on(
      'message',
      (raw: Buffer) => void this.onFrame(conn, raw.toString()),
    );
  }

  handleDisconnect(socket: WebSocket): void {
    const conn = this.connections.get(socket);
    if (!conn) return;
    clearTimeout(conn.helloTimer);
    this.relay.remove(conn);
    this.connections.delete(socket);
  }

  private async onFrame(conn: Connection, raw: string): Promise<void> {
    conn.alive = true;
    const frame = parseClientFrame(raw);
    if (!frame) return conn.socket.close(CLOSE.badFrame, 'unreadable frame');
    if (frame.type === 'pong') return;
    if (frame.type === 'hello' && conn.identity) return;
    if (frame.type === 'auth' && !conn.identity) return;
    const identity = await this.auth.identify(frame.token);
    if (!identity)
      return conn.socket.close(CLOSE.unauthorized, 'token_invalid');
    conn.identity = identity;
    if (frame.type === 'hello') {
      clearTimeout(conn.helloTimer);
      this.relay.add(conn);
      await this.relay.hello(conn, frame.cursor);
    }
  }

  private async heartbeat(): Promise<void> {
    const at = new Date().toISOString();
    for (const conn of this.connections.values()) {
      if (!conn.alive) {
        conn.socket.terminate();
        continue;
      }
      conn.alive = false;
      conn.socket.ping();
      if (!conn.identity) continue;
      if (conn.identity.expiresAt.getTime() + EXPIRY_GRACE_MS < Date.now()) {
        conn.socket.close(CLOSE.unauthorized, 'token_expired');
        continue;
      }
      conn.send({ type: 'ping', at });
    }
    // Deactivated staff lose the stream as they lose the API (the HTTP guard reads the row on each request).
    for (const conn of this.connections.values()) {
      const staffId = conn.identity?.staffId;
      if (staffId && !(await this.auth.stillActive(staffId).catch(() => true)))
        conn.socket.close(CLOSE.unauthorized, 'account_inactive');
    }
  }
}
