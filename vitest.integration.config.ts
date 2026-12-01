import { existsSync } from 'node:fs';

import { defineConfig } from 'vitest/config';

// Integration tests (J2-A1): files named `*.integration.test.ts`, run against a real PostgreSQL
// and a real Redis found through DATABASE_URL and REDIS_URL. See docs/CONVENTIONS.md §8.
//
// The two variables come from the environment; when they are not set, the `.env` file of the
// repository root is read (the one `npm run dev:infra` works with).
if ((process.env['DATABASE_URL'] === undefined || process.env['REDIS_URL'] === undefined) && existsSync('.env')) {
  const fromShell = { ...process.env };
  process.loadEnvFile('.env');
  // A variable exported in the shell always wins over the file.
  Object.assign(process.env, fromShell);
}

const SOURCE_CONDITION = '@shivala/source';

export default defineConfig({
  resolve: {
    conditions: [SOURCE_CONDITION],
  },
  ssr: {
    resolve: {
      conditions: [SOURCE_CONDITION],
      externalConditions: [SOURCE_CONDITION],
    },
    noExternal: [/^@shivala\//],
  },
  test: {
    include: [
      '{packages,services,apps,tools}/*/src/**/*.integration.test.ts',
      '{db,tests}/src/**/*.integration.test.ts',
      'scripts/integration/**/*.integration.test.ts',
    ],
    // Files that act on the whole server run alone, in a second pass (CONVENTIONS §8, EC-55):
    // `vitest.integration.exclusive.config.ts`.
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.exclusive.integration.test.ts'],
    environment: 'node',
    passWithNoTests: false,
    // Checks once that PostgreSQL and Redis answer, with an explicit message when they do not.
    globalSetup: ['scripts/integration/global-setup.ts'],
    // Gives every test file its own migrated database and its own Redis logical database.
    setupFiles: ['scripts/integration/setup-file.ts'],
    // One Redis logical database per worker: stay below the 16 databases of a default Redis.
    maxWorkers: 8,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
