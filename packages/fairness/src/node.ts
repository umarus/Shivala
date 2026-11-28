/**
 * Node-only entry point (`@shivala/fairness/node`). This is the ONLY module of the package
 * that imports `node:crypto`; never import it from code that must run in a browser.
 */
import { createHash, createHmac } from 'node:crypto';

import type { HashProvider } from './hash.js';

/** Hash provider backed by the native `node:crypto` module (OpenSSL). Same results as `pureHashProvider`. */
export const nodeHashProvider: HashProvider = Object.freeze({
  sha256(data: Uint8Array): Uint8Array {
    return new Uint8Array(createHash('sha256').update(data).digest());
  },
  hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
    return new Uint8Array(createHmac('sha256', key).update(message).digest());
  },
});
