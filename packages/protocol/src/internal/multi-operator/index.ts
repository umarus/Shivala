/**
 * `@shivala/protocol/multi-operator` — internal contracts of the multi-operator platform
 * (J6-A1, D-101, D-102, D-107, D-111, D-114, D-118).
 *
 * The schemas carry THE SAME NAMES as their single-operator equivalents at the root of the
 * package: a service migrates by changing its import from `@shivala/protocol` to
 * `@shivala/protocol/multi-operator` and following the compiler. Both coexist until J6-A2.
 * Shared building blocks (operators, rooms, currencies, money, configuration scopes) are at the
 * root of the package, because the game client and the back-office need them too.
 */
export * from './bets-api.js';
export * from './bets-api-v2.js';
export * from './broadcast.js';
export * from './catalog.js';
export * from './engine-broadcast.js';
export * from './events.js';
export * from './examples.js';
export * from './game-state.js';
export * from './identifiers.js';
export * from './launcher.js';
export * from './ops-api.js';
export * from './platform-keys.js';
export * from './refused-credit.js';
export * from './rooms.js';
export * from './round-snapshot.js';
export * from './sessions.js';
