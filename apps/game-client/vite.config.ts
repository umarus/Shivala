import { defineConfig, loadEnv } from 'vite';

// `@shivala/*` workspaces resolve to their TypeScript sources: the client builds without a
// prior build of the packages.
const SOURCE_CONDITION = '@shivala/source';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_');
  const port = Number(env['VITE_DEV_PORT'] ?? '5273');
  // The browser talks to its own origin only: Vite forwards `/sim` (session token) to the
  // simulated platform, which serves the loopback interface and sets no CORS header, and `/ws`
  // (WebSocket) to the gateway. One port is then enough to play from another machine.
  const platformTarget = env['VITE_PLATFORM_PROXY_TARGET'] ?? 'http://127.0.0.1:5274';
  const gatewayTarget = env['VITE_GATEWAY_PROXY_TARGET'] ?? 'ws://127.0.0.1:5274';
  const proxy = {
    '/sim': { target: platformTarget, changeOrigin: true },
    '/ws': { target: gatewayTarget, ws: true, changeOrigin: true, rewrite: (path: string) => path.replace(/^\/ws/, '') },
  };
  const allowedHosts = (env['VITE_DEV_ALLOWED_HOSTS'] ?? '').split(',').map((host) => host.trim()).filter((host) => host !== '');
  return {
    resolve: { conditions: [SOURCE_CONDITION] },
    server: { port, strictPort: true, host: env['VITE_DEV_HOST'] ?? '127.0.0.1', proxy, ...(allowedHosts.length > 0 ? { allowedHosts } : {}) },
    preview: { port, strictPort: true, host: env['VITE_DEV_HOST'] ?? '127.0.0.1', proxy },
    build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 600 },
  };
});
