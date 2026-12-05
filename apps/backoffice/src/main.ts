import './styles.css';

import { ApiClient } from './api/client.js';
import type { Transport } from './api/client.js';
import { createHttpTransport } from './api/http.js';
import { BackofficeApp } from './app.js';
import type { AppOptions } from './app.js';

/**
 * Entry of the back-office. Until the real API exists (J6-Y2) the page runs against the DOUBLE of
 * the API, loaded as a separate chunk; `VITE_BO_API=http` builds the page for the real `/bo/v1`
 * of its own origin, without the double.
 */
async function boot(): Promise<void> {
  const root = document.getElementById('app');
  if (root === null) throw new Error('#app missing');
  let transport: Transport;
  let demo: AppOptions['demo'] = null;
  if (import.meta.env['VITE_BO_API'] === 'http') {
    transport = createHttpTransport();
  } else {
    const [{ createDoubleTransport, scenarioFromSearch }, personas] = await Promise.all([import('./api/double.js'), import('./api/personas.js')]);
    const double = createDoubleTransport({ scenario: scenarioFromSearch(window.location.search), latencyMs: 250 });
    transport = double;
    demo = { users: personas.DOUBLE_PERSONAS, password: personas.DOUBLE_PASSWORD, codes: personas.DOUBLE_CODES, scenario: double.scenario };
  }
  new BackofficeApp({ root, client: new ApiClient(transport), demo }).start();
}

void boot();
