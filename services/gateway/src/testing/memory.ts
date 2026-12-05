import { formatPlayerRef, judgeHolderReread, nextSessionGeneration, sessionMayReplaceHolder } from '@shivala/protocol';
import type { PlayerRef } from '@shivala/protocol';
import type { SessionHolder } from '@shivala/protocol/multi-operator';

import type { EngineGeneration, GatewayPubSub, GatewayStore } from '../gateway.js';
import type { TicketStore } from '../launcher.js';
import type { AcceptOutcome, AcceptedSession, RereadOutcome, SessionStore } from '../session-registry.js';

/**
 * IN-MEMORY STAND-IN FOR REDIS, for the unit tests of the gateway (`npm test`, no
 * infrastructure). One hub is "one Redis": several gateways of a test share it.
 *
 * The session rules are NOT rewritten here: the hub calls the functions of the contract
 * (`sessionMayReplaceHolder`, `nextSessionGeneration`, `judgeHolderReread`). The Redis script
 * of `session-registry.ts` is compared with the same functions by the integration tests.
 *
 * Multi-operator (J6-Y1): holders are keyed by the pair (`formatPlayerRef`); the hub has the
 * names of the room (`roomSnapshot`, `roomCommands`, `publishRoom`) beside the single-operator
 * ones (`snapshot`, `commands`, `publish`), and the launch tickets (by digest).
 */
export class MemoryHub {
  /** Value of the single-operator round snapshot key, as text. */
  snapshot: string | null = null;
  /** Value of the round snapshot key of the room `main` (multi-operator engine, J6-K1). */
  roomSnapshot: string | null = null;
  /** Value of the play state key of the room `main`. */
  roomPlayState: string | null = null;
  /** Value of the generation counter; a test deletes it by setting 0. */
  generation = 0;
  /** Holders by `formatPlayerRef` (`<operatorId>/<playerId>`). */
  readonly holders = new Map<string, { readonly holder: SessionHolder; readonly json: string }>();
  /** Payloads appended to the single-operator engine commands stream, in order. */
  readonly commands: string[] = [];
  /** Payloads appended to the engine commands stream of the room `main`. */
  readonly roomCommands: string[] = [];
  /** Everything published on the sessions channel. */
  readonly signals: string[] = [];
  /** Launch tickets: digest -> record and expiry. */
  readonly tickets = new Map<string, { readonly json: string; readonly expiresAtMs: number }>();
  /** `true`: session signals are published into the void (a cut Pub/Sub channel). */
  dropSignals = false;
  /** `true`: appending an engine command fails. */
  failCommands = false;
  /** `true`: the ticket store does not answer. */
  failTickets = false;
  readonly #subscribers = new Set<{ readonly onBroadcast: (raw: string, source: EngineGeneration) => void; readonly onSessionSignal: (raw: string) => void }>();

  /** Publishes on the single-operator broadcast channel, as the engine and the bets service do today. Delivered asynchronously, like Pub/Sub. */
  publish(envelope: unknown): void {
    this.#publish(envelope, 'LEGACY');
  }

  /** Publishes on the broadcast channel of the room `main` (multi-operator engine and bets service, back-office API). */
  publishRoom(envelope: unknown): void {
    this.#publish(envelope, 'ROOM');
  }

  #publish(envelope: unknown, source: EngineGeneration): void {
    const raw = typeof envelope === 'string' ? envelope : JSON.stringify(envelope);
    for (const subscriber of [...this.#subscribers]) queueMicrotask(() => {
      subscriber.onBroadcast(raw, source);
    });
  }

  holderOf(player: PlayerRef): { readonly holder: SessionHolder; readonly json: string } | undefined {
    return this.holders.get(formatPlayerRef(player));
  }

  /** Every text the hub holds, for the search of a token "in all of Redis". */
  dump(): string {
    return JSON.stringify({
      snapshot: this.snapshot,
      roomSnapshot: this.roomSnapshot,
      roomPlayState: this.roomPlayState,
      generation: this.generation,
      holders: [...this.holders.entries()],
      commands: this.commands,
      roomCommands: this.roomCommands,
      signals: this.signals,
      tickets: [...this.tickets.entries()],
    });
  }

  ticketStore(nowMs: () => number = Date.now): TicketStore {
    return {
      put: (digest, json, ttlMs) => {
        if (this.failTickets) return Promise.reject(new Error('ticket store unavailable'));
        if (this.tickets.has(digest)) return Promise.reject(new Error('digest exists'));
        this.tickets.set(digest, { json, expiresAtMs: nowMs() + ttlMs });
        return Promise.resolve();
      },
      take: (digest) => {
        if (this.failTickets) return Promise.reject(new Error('ticket store unavailable'));
        const entry = this.tickets.get(digest);
        this.tickets.delete(digest);
        return Promise.resolve(entry === undefined || entry.expiresAtMs <= nowMs() ? null : entry.json);
      },
    };
  }

  ports(gatewayId: string, holderLifeMs = 60_000): { readonly store: GatewayStore; readonly pubsub: GatewayPubSub; readonly sessions: SessionStore; readonly tickets: TicketStore } {
    let subscription: { readonly onBroadcast: (raw: string, source: EngineGeneration) => void; readonly onSessionSignal: (raw: string) => void } | null = null;
    const sameConnection = (a: SessionHolder, b: SessionHolder): boolean => a.generation === b.generation && a.gatewayId === b.gatewayId && a.connectionId === b.connectionId;
    const sessions: SessionStore = {
      gatewayId,
      holderLifeMs,
      accept: (input): Promise<AcceptOutcome> => {
        const key = formatPlayerRef(input);
        const current = this.holders.get(key)?.holder ?? null;
        if (!sessionMayReplaceHolder({ playerId: input.playerId, issuedAtMs: input.issuedAtMs }, current)) return Promise.resolve({ accepted: false });
        this.generation = nextSessionGeneration(this.generation + 1, current?.generation ?? null);
        const holder: SessionHolder = { operatorId: input.operatorId, playerId: input.playerId, generation: this.generation, gatewayId, connectionId: input.connectionId, openedAtMs: input.openedAtMs };
        const json = JSON.stringify(holder);
        this.holders.set(key, { holder, json });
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
        const key = formatPlayerRef(session.holder);
        const verdict = judgeHolderReread(session.holder, this.holders.get(key)?.holder ?? null);
        if (verdict === 'REWRITE') this.holders.set(key, { holder: session.holder, json: session.holderJson });
        return Promise.resolve(verdict === 'EVICT' || verdict === 'EVICT_COUNTER_REGRESSED' ? verdict : 'KEEP');
      },
      release: (session: AcceptedSession): Promise<void> => {
        const key = formatPlayerRef(session.holder);
        const current = this.holders.get(key);
        if (current !== undefined && sameConnection(current.holder, session.holder)) this.holders.delete(key);
        return Promise.resolve();
      },
    };
    return {
      sessions,
      tickets: this.ticketStore(),
      store: {
        readPublicState: () => Promise.resolve({ roomSnapshot: this.roomSnapshot, legacySnapshot: this.snapshot, roomPlayState: this.roomPlayState }),
        appendEngineCommand: (target, payloadJson) => {
          if (this.failCommands) return Promise.reject(new Error('stream unavailable'));
          (target === 'ROOM' ? this.roomCommands : this.commands).push(payloadJson);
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
