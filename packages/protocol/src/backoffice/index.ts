/**
 * `@shivala/protocol/backoffice` — contract of the back-office API (`/bo/v1`), written before the
 * service (`services/backoffice-api`, Yao) and the application (`apps/backoffice`, Inès):
 * J6-A1, D-108 to D-110, D-115 to D-118; BACKOFFICE.md §4 to §7. Browser-safe (no Node module).
 */
export * from './actions.js';
export * from './change-requests.js';
export * from './enrollment.js';
export * from './errors.js';
export * from './examples.js';
export * from './finance.js';
export * from './roles.js';
export * from './routes.js';
export * from './scope.js';
export * from './screens.js';
