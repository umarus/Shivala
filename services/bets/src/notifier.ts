import { EventEmitter } from 'node:events';

/**
 * In-process signal "something changed for this bet": a request that waits for the outcome of
 * its bet wakes up at once when this replica applied the change. It is only a shortcut: the
 * database is the truth, and a waiting request polls it as well (the change may be applied by
 * another replica).
 */
export class BetNotifier {
  readonly #emitter = new EventEmitter();

  constructor() {
    this.#emitter.setMaxListeners(0);
  }

  notify(betId: string): void {
    this.#emitter.emit(betId);
  }

  /** Resolves at the next `notify(betId)`, or after `timeoutMs`, whichever comes first. */
  wait(betId: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        this.#emitter.off(betId, done);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      this.#emitter.once(betId, done);
    });
  }
}
