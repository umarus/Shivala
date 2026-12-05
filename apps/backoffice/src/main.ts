import './styles.css';

import { ApiClient } from './api/client.js';
import type { Transport } from './api/client.js';
import { createHttpTransport, probeApi } from './api/http.js';
import { chooseApiMode } from './api/mode.js';
import { BackofficeApp } from './app.js';
import type { AppOptions } from './app.js';

/**
 * Entry of the back-office. The real API (`/bo/v1` of the same origin, J6-Y2) by default; the
 * DOUBLE of the API (examples of the contract, loaded as a separate chunk) only as an explicit
 * development mode, or when no API answers in development (`src/api/mode.ts`).
 */
async function boot(): Promise<void> {
  const root = document.getElementById('app');
  if (root === null) throw new Error('#app missing');
  const mode = await chooseApiMode({ configured: import.meta.env['VITE_BO_API'], production: import.meta.env.PROD, search: window.location.search, probe: () => probeApi() });
  let transport: Transport;
  let demo: AppOptions['demo'] = null;
  if (mode.kind === 'HTTP') {
    transport = createHttpTransport();
  } else {
    const [{ createDoubleTransport, scenarioFromSearch }, personas] = await Promise.all([import('./api/double.js'), import('./api/personas.js')]);
    const double = createDoubleTransport({ scenario: scenarioFromSearch(window.location.search), latencyMs: 250 });
    transport = double;
    demo = { users: personas.DOUBLE_PERSONAS, password: personas.DOUBLE_PASSWORD, codes: personas.DOUBLE_CODES, scenario: double.scenario, reason: mode.reason };
  }
  new BackofficeApp({ root, client: new ApiClient(transport), demo }).start();
}

void boot();
