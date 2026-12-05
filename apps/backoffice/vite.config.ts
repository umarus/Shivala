import { defineConfig, loadEnv } from 'vite';

// `@shivala/*` workspaces resolve to their TypeScript sources: the application builds without a
// prior build of the packages.
const SOURCE_CONDITION = '@shivala/source';

/**
 * Port 5473 (the game client uses 5273-5274). The page talks to the real back-office API
 * (J6-Y2) through this server: `/bo/v1` is proxied to `VITE_BO_API_TARGET` (default
 * `http://127.0.0.1:8090`, the API's own default), so the page and the API share ONE origin
 * (cookie `SameSite=Strict`, `Origin` checked by the API). The double of the API stays as an
 * explicit development mode (`?doublure`, `VITE_BO_API=double`): `src/api/mode.ts`.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_');
  const port = Number(env['VITE_DEV_PORT'] ?? '5473');
  const host = env['VITE_DEV_HOST'] ?? '127.0.0.1';
  return {
    resolve: { conditions: [SOURCE_CONDITION] },
    server: {
      port,
      strictPort: true,
      host,
      // `Origin` and `Host` are kept as the browser sent them: the API checks the origin of every POST.
      proxy: { '/bo/v1': { target: env['VITE_BO_API_TARGET'] ?? 'http://127.0.0.1:8090', changeOrigin: false } },
    },
    preview: { port, strictPort: true, host },
    build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 300 },
  };
});
