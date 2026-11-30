/**
 * Integration tests of the engine against a real Redis (PLAN J2-K3; `npm run test:integration`,
 * CONVENTIONS §8).
 *
 * ONE test file on purpose. The logical database of a file isolates its keys and streams, but
 * NOT Pub/Sub: a channel is shared by every database of a Redis server, and `MONITOR` reports
 * every database. Test files run in parallel; three files of the engine publishing on
 * `REDIS_PUBSUB_CHANNELS.broadcast` at the same time would read each other's messages. The
 * suites below are therefore registered in this single file and run one after the other.
 */
import './engine-redis.adapters.suite.js';
import './engine-redis.secrecy.suite.js';
import './engine-redis.realtime.suite.js';
