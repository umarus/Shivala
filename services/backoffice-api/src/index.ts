/**
 * `@shivala/backoffice-api` — the API of the back-office (`/bo/v1`, J6-Y2, D-110), served by
 * its own process (`main.ts`). Exported for the tests of the repository and the tester (J6-S2).
 */
export { startBackofficeApi } from './app.js';
export type { RunningBackofficeApi, StartOptions } from './app.js';
export { BackofficeConfigError, readBackofficeConfig } from './config.js';
export type { BackofficeConfig } from './config.js';
export { CSRF_HEADER, decodeQuery, encodeQuery } from './http-codec.js';
export { SESSION_COOKIE } from './auth.js';
export { DEMO_ACCOUNTS, DEMO_PASSWORD, DEMO_TOTP_SECRET_BASE32, createDemoAccounts, demoCode } from './demo.js';
export { UNAVAILABLE_ROUTES, PARTLY_AVAILABLE_ROUTES } from './handlers/index.js';
