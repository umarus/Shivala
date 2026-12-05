import { defineConfig, loadEnv } from 'vite';

// `@shivala/*` workspaces resolve to their TypeScript sources: the application builds without a
// prior build of the packages.
const SOURCE_CONDITION = '@shivala/source';

/**
 * Port 5473 (the game client uses 5273-5274). Until the real API exists (J6-Y2), the application
 * talks to a DOUBLE of the API built from the contract's examples (`src/api/double.ts`): no
 * network call at all. `VITE_BO_API=http` will switch to the real `/bo/v1` of the same origin.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_');
  const port = Number(env['VITE_DEV_PORT'] ?? '5473');
  const host = env['VITE_DEV_HOST'] ?? '127.0.0.1';
  return {
    resolve: { conditions: [SOURCE_CONDITION] },
    server: { port, strictPort: true, host },
    preview: { port, strictPort: true, host },
    build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 300 },
  };
});
