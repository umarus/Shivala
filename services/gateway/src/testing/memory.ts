import { judgeHolderReread, nextSessionGeneration, sessionMayReplaceHolder } from '@shivala/protocol';
import type { SessionHolder } from '@shivala/protocol';

import type { GatewayPubSub, GatewayStore } from '../gateway.js';
import type { AcceptOutcome, AcceptedSession, RereadOutcome, SessionStore } from '../session-registry.js';

/**
 * IN-MEMORY STAND-IN FOR REDIS, for the unit tests of the gateway (`npm test`, no
 * infrastructure). One hub is "one Redis": several gateways of a test share it.
 *
 * The session rules are NOT rewritten here: the hub calls the functions of the contract
 * (`sessionMayReplaceHolder`, `nextSessionGeneration`, `judgeHolderReread`). The Redis script
 * of `session-registry.ts` is compared with the same functions by the integration tests.
 */
export class MemoryHub {
  /** Value of the round snapshot key, as text. */
  snapshot: string | null = null;
  /** Value of the generation counter; a test deletes it by setting 0. */
  generation = 0;
  readonly holders = new Map<string, { readonly holder: SessionHolder; readonly json: string }>();
  /** Payloads appended to the engine commands stream, in order. */
  readonly commands: string[] = [];
  /** Everything published on the sessions channel. */
  readonly signals: string[] = [];
  /** `true`: session signals are published into the void (a cut Pub/Sub channel). */
  dropSignals = false;
  /** `true`: appending an engine command fails. */
  failCommands = false;
  readonly #subscribers = new Set<{ readonly onBroadcast: (raw: string) => void; readonly onSessionSignal: (raw: string) => void }>();

  /** Publishes on the broadcast channel, as the engine and the bets service do. Delivered asynchronously, like Pub/Sub. */
  publish(envelope: unknown): void {
    const raw = typeof envelope === 'string' ? envelope : JSON.stringify(envelope);
    for (const subscriber of [...this.#subscribers]) queueMicrotask(() => {
      subscriber.onBroadcast(raw);
    });
  }

  /** Every text the hub holds, for the search of a token "in all of Redis". */
  dump(): string {
    return JSON.stringify({ snapshot: this.snapshot, generation: this.generation, holders: [...this.holders.entries()], commands: this.commands, signals: this.signals });
  }

  ports(gatewayId: string, holderLifeMs = 60_000): { readonly store: GatewayStore; readonly pubsub: GatewayPubSub; readonly sessions: SessionStore } {
    let subscription: { readonly onBroadcast: (raw: string) => void; readonly onSessionSignal: (raw: string) => void } | null = null;
    const sameConnection = (a: SessionHolder, b: SessionHolder): boolean => a.generation === b.generation && a.gatewayId === b.gatewayId && a.connectionId === b.connectionId;
    const sessions: SessionStore = {
      gatewayId,
      holderLifeMs,
      accept: (input): Promise<AcceptOutcome> => {
        const current = this.holders.get(input.playerId)?.holder ?? null;
        if (!sessionMayReplaceHolder({ playerId: input.playerId, issuedAtMs: input.issuedAtMs }, current)) return Promise.resolve({ accepted: false });
        this.generation = nextSessionGeneration(this.generation + 1, current?.generation ?? null);
        const holder: SessionHolder = { playerId: input.playerId, generation: this.generation, gatewayId, connectionId: input.connectionId, openedAtMs: input.openedAtMs };
        const json = JSON.stringify(holder);
        this.holders.set(input.playerId, { holder, json });
        const signal = JSON.stringify({ type: 'gateway.session_opened', ...holder });
        this.signals.push(signal);
        if (!this.dropSignals) {
          for (const subscriber of [...this.#subscribers]) queueMicrotask(() => {
            subscriber.onSessionSignal(signal);
          });
        }
        return Promise.resolve({ accepted: true, session: { holder, holderJson: json } });
      },
      reread: (session: AcceptedSession): Promise<RereadOutcome> => {
        const verdict = judgeHolderReread(session.holder, this.holders.get(session.holder.playerId)?.holder ?? null);
        if (verdict === 'REWRITE') this.holders.set(session.holder.playerId, { holder: session.holder, json: session.holderJson });
        return Promise.resolve(verdict === 'EVICT' || verdict === 'EVICT_COUNTER_REGRESSED' ? verdict : 'KEEP');
      },
      release: (session: AcceptedSession): Promise<void> => {
        const current = this.holders.get(session.holder.playerId);
        if (current !== undefined && sameConnection(current.holder, session.holder)) this.holders.delete(session.holder.playerId);
        return Promise.resolve();
      },
    };
    return {
      sessions,
      store: {
        readRoundSnapshot: () => Promise.resolve(this.snapshot),
        appendEngineCommand: (payloadJson) => {
          if (this.failCommands) return Promise.reject(new Error('stream unavailable'));
          this.commands.push(payloadJson);
          return Promise.resolve();
        },
      },
      pubsub: {
        subscribe: (onBroadcast, onSessionSignal) => {
          subscription = { onBroadcast, onSessionSignal };
          this.#subscribers.add(subscription);
          return Promise.resolve();
        },
        unsubscribe: () => {
          if (subscription !== null) this.#subscribers.delete(subscription);
          subscription = null;
          return Promise.resolve();
        },
      },
    };
  }
}
