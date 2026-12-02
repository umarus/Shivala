/**
 * `@shivala/protocol/simulated` — contract of the SIMULATED Bet360 integration (D-096 to
 * D-098). Development and tests only. It is a separate entry of the package on purpose: the
 * root entry does not export it, and a service that is not in simulated mode has no reason to
 * import it (what such a service needs to refuse the simulation is in
 * `internal/session-admission.ts`, exported by the root).
 */
export * from './examples.js';
export * from './platform.js';
export * from './session-token.js';
