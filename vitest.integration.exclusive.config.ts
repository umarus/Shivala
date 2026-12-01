import { defineConfig } from 'vitest/config';

import base from './vitest.integration.config.js';

// Second pass of `npm run test:integration` (docs/CONVENTIONS.md §8, EC-55): the files named
// `*.exclusive.integration.test.ts`. Such a file acts on, or observes, the WHOLE Redis or
// PostgreSQL server and not only its own database (MONITOR, CLIENT KILL, a shared Pub/Sub
// channel, a freeze of every database...). It runs after the parallel pass, one file at a
// time, on a server nobody else uses, with the same isolation as any integration file.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: [
      '{packages,services,apps,tools}/*/src/**/*.exclusive.integration.test.ts',
      '{db,tests}/src/**/*.exclusive.integration.test.ts',
      'scripts/integration/**/*.exclusive.integration.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**'],
    fileParallelism: false,
    maxWorkers: 1,
    // No such file is not an error: the pass exists for the day one is needed.
    passWithNoTests: true,
  },
});
