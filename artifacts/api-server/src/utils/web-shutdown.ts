import type { Server, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';

export const WEB_SHUTDOWN_TIMEOUT_MS = 65_000;
export const WEB_DRAIN_TIMEOUT_MS = 60_000;

// Node closeAllConnections() excludes upgraded sockets. Radio relays can
// also run indefinitely. Only retire these connections near the deadline.
// Ordinary requests, including OAuth callbacks, keep the full drain window.
export class WebLongConnections {
  private readonly sockets = new Set<Duplex>();

  trackUpgrade(socket: Duplex) {
    this.sockets.add(socket);
    socket.once('close', () => this.sockets.delete(socket));
  }

  trackStream(socket: Duplex, response: ServerResponse) {
    this.sockets.add(socket);
    // A finished relay may reuse its TCP connection for an unrelated request.
    const release = () => { this.sockets.delete(socket); };
    response.once('finish', release);
    response.once('close', release);
  }

  retire(drainMs: number) {
    const margin = Math.min(1_000, drainMs / 5);
    const end = setTimeout(() => {
      for (const socket of this.sockets) if (!socket.destroyed) socket.end();
    }, drainMs - 2 * margin);
    const destroy = setTimeout(() => {
      for (const socket of this.sockets) socket.destroy();
    }, drainMs - margin);
    return () => { clearTimeout(end); clearTimeout(destroy); };
  }
}

interface WebShutdownOptions {
  longConnections?: WebLongConnections;
  servers: Array<Pick<Server, 'close' | 'closeAllConnections'>>;
  onStart: (signal: string) => void;
  closeResources: () => Promise<void>;
  exitCode: () => number;
  exit?: (code: number) => void;
  timeoutMs?: number;
  drainMs?: number;
}

export function createWebShutdown({
  servers, longConnections, onStart, closeResources, exitCode, exit = code => process.exit(code),
  timeoutMs = WEB_SHUTDOWN_TIMEOUT_MS, drainMs = WEB_DRAIN_TIMEOUT_MS,
}: WebShutdownOptions): (signal: string) => Promise<void> {
  let shutdown: Promise<void> | undefined;
  return signal => {
    if (shutdown) return shutdown;
    onStart(signal);
    shutdown = (async () => {
      let finished = false;
      let drainTimer: ReturnType<typeof setTimeout> | undefined;
      const finish = (code: number) => {
        if (finished) return;
        finished = true;
        exit(code);
      };
      const hardDeadline = setTimeout(() => finish(1), timeoutMs);
      const cancelRetirement = longConnections?.retire(drainMs);
      try {
        await Promise.race([
          Promise.all(servers.map(server => new Promise<void>((resolve, reject) => {
            server.close(error => {
              if (error && (error as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
              else resolve();
            });
          }))),
          new Promise<never>((_resolve, reject) => {
            drainTimer = setTimeout(() => {
              for (const server of servers) server.closeAllConnections();
              reject(new Error('Web request drain deadline exceeded'));
            }, drainMs);
          }),
        ]);
        clearTimeout(drainTimer);
        await closeResources();
        finish(exitCode());
      } catch {
        finish(1);
      } finally {
        cancelRetirement?.();
        clearTimeout(drainTimer);
        clearTimeout(hardDeadline);
      }
    })();
    return shutdown;
  };
}
