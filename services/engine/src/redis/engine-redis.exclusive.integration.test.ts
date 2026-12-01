/**
 * Integration tests of the engine that act on, or observe, the WHOLE Redis server (PLAN
 * J3-CK1; D-088, EC-55; CONVENTIONS §8): second pass of `npm run test:integration`, one file
 * at a time, on a server nobody else uses.
 *
 * - `monitor` and `secrecy`: `MONITOR` reports the commands of every logical database, and
 *   `PSUBSCRIBE *` receives every channel of the server. Beside another file they would see its
 *   traffic, and slow it down.
 * - `realtime`: lists the connections of the server and cuts one (`CLIENT LIST`, then `CLIENT
 *   KILL ID`: by identifier only, found under the connection name of the test), and measures
 *   real durations (heartbeat at 1 000 ms +/- 50 ms) that a machine busy with other files does
 *   not hold.
 *
 * The suites are registered in this single file and run one after the other.
 */
import './engine-redis.monitor.suite.js';
import './engine-redis.secrecy.suite.js';
import './engine-redis.realtime.suite.js';
