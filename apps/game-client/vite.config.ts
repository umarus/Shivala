import { defineConfig, loadEnv } from 'vite';
import type { Plugin } from 'vite';

import { GAME_NAME, GAME_TAB_TITLE } from './src/brand.js';

// `@shivala/*` workspaces resolve to their TypeScript sources: the client builds without a
// prior build of the packages.
const SOURCE_CONDITION = '@shivala/source';

/** The name of the game (`src/brand.ts`) written into the page: header and tab title. */
function gameName(): Plugin {
  const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return {
    name: 'shivala-game-name',
    transformIndexHtml: (html) => html.replaceAll('%GAME_TAB_TITLE%', escape(GAME_TAB_TITLE)).replaceAll('%GAME_NAME%', escape(GAME_NAME)),
  };
}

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
    plugins: [gameName()],
    resolve: { conditions: [SOURCE_CONDITION] },
    server: { port, strictPort: true, host: env['VITE_DEV_HOST'] ?? '127.0.0.1', proxy, ...(allowedHosts.length > 0 ? { allowedHosts } : {}) },
    preview: { port, strictPort: true, host: env['VITE_DEV_HOST'] ?? '127.0.0.1', proxy },
    build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 600 },
  };
});
