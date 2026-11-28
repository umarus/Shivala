import { defineConfig } from 'vitest/config';

// Resolve @shivala/* workspaces to their TypeScript sources through the
// "@shivala/source" export condition, so tests run without a prior build.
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
    include: ['{packages,services,apps,tools}/*/src/**/*.test.ts', '{db,tests}/src/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    environment: 'node',
    passWithNoTests: false,
  },
});
