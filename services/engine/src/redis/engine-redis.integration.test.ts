/**
 * Integration tests of the engine against a real Redis, PARALLEL pass (PLAN J2-K3, J3-CK1;
 * `npm run test:integration`, CONVENTIONS §8, D-088).
 *
 * This file runs beside the integration files of the other workspaces, on the same Redis
 * server. Its keys and streams are those of its own logical database. What a logical database
 * does not isolate is kept apart by `createTestEngineIdentity()`: every engine started here
 * carries a connection name of its own and publishes on a broadcast channel of its own.
 * Nothing here observes or acts on the whole server: the suites that do (`MONITOR`,
 * `PSUBSCRIBE *`, `CLIENT KILL`, real-time measurements) are in
 * `engine-redis.exclusive.integration.test.ts`, which runs alone in the second pass.
 */
import './engine-redis.adapters.suite.js';
