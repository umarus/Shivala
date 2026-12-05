// Helpers of `npm run play:full` (scripts/play-full.sh) — DEVELOPMENT ONLY, play money.
//
//   node scripts/play-full-helpers.mjs config-login
//       Creates (once) the login of the configuration role (`shivala_config`, D-075) in the database
//       of DATABASE_URL and prints its URL: the bets service applies a setting validated by two
//       people of the back-office through it (`BETS_CONFIG_DATABASE_URL`).
//
//   node scripts/play-full-helpers.mjs lobby
//       The "site of the operators", simulated: one page with a button per demonstration player.
//       Jane Doe (demo-eur) is launched the real way (D-111): her simulated operator's server
//       asks the platform's launcher for a ticket, and the page sends the browser to the game URL
//       it answers (ticket in the fragment, 60 s, one use: each click makes a new one). Jon Do
//       (demo-xof) opens the game with a session token of the simulated Bet360, as `npm run play`.
//
// Nothing here is a secret: the password of the configuration login is a public placeholder of
// a throw-away local database, refused anywhere else by the address guard of the launcher.
/* global fetch, AbortSignal */
import { createServer } from 'node:http';
import process from 'node:process';
import { URL } from 'node:url';

import pg from 'pg';

const CONFIG_LOGIN = 'shivala_play_full_config';
const CONFIG_PASSWORD = 'dev-only-not-a-secret-play-full-config';

function need(name) {
  const value = process.env[name];
  if (value === undefined || value === '') {
    process.stderr.write(`play-full: ${name} is not set\n`);
    process.exit(2);
  }
  return value;
}

async function configLogin() {
  const databaseUrl = need('DATABASE_URL');
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [CONFIG_LOGIN]);
    if (rowCount === 0) await client.query(`CREATE ROLE ${CONFIG_LOGIN} LOGIN PASSWORD '${CONFIG_PASSWORD}' IN ROLE shivala_config`);
  } finally {
    await client.end();
  }
  const url = new URL(databaseUrl);
  url.username = CONFIG_LOGIN;
  url.password = CONFIG_PASSWORD;
  process.stdout.write(`${url.href}\n`);
}

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function page(title, body) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#10241a;color:#f3f1e8;margin:0;padding:2rem 1rem;line-height:1.5}
main{max-width:40rem;margin:0 auto}
h1{font-size:1.6rem;margin:0 0 .25rem}
.note{color:#c9d6cc;font-size:.95rem}
.card{background:#1b3a2a;border:1px solid #3d6b52;border-radius:12px;padding:1rem 1.25rem;margin:1rem 0}
.card h2{margin:0 0 .25rem;font-size:1.2rem}
a.button{display:inline-block;margin-top:.5rem;padding:.7rem 1.2rem;border-radius:8px;background:#f2b134;color:#1a1300;font-weight:700;text-decoration:none}
a.button:focus-visible{outline:3px solid #fff;outline-offset:2px}
.warn{background:#4a1f1f;border-color:#a55}
code{background:#0b1912;padding:.1rem .3rem;border-radius:4px}
</style></head><body><main>${body}</main></body></html>`;
}

function lobby() {
  const port = Number(need('PLAY_FULL_LOBBY_PORT'));
  const gameUrl = need('PLAY_FULL_GAME_URL');
  const backofficeUrl = need('PLAY_FULL_BACKOFFICE_URL');
  const eurOperatorOrigin = need('PLAY_FULL_EUR_OPERATOR_ORIGIN');
  const jonDoUrl = `${gameUrl}?operator=demo-xof`;

  const home = page(
    'Démonstration — site des opérateurs (simulé)',
    `<h1>Démonstration du jeu — argent fictif</h1>
<p class="note">Page de développement : elle joue le rôle du site de chaque opérateur. Rien de réel, aucun vrai argent.</p>
<div class="card"><h2>Jon Do — opérateur <code>demo-xof</code>, francs CFA</h2>
<p>Solde de départ : 5 000 000 F CFA.</p><a class="button" href="/jouer/jon-do">Jouer en tant que Jon Do</a></div>
<div class="card"><h2>Jane Doe — opérateur <code>demo-eur</code>, euros</h2>
<p>Solde de départ : 5 000,00 €. Chaque clic demande un nouveau ticket de lancement (valable 60 secondes, une seule fois).</p>
<a class="button" href="/jouer/jane-doe">Jouer en tant que Jane Doe</a></div>
<div class="card"><h2>Back-office</h2><p>Suivi en direct, pause et reprise, réglages, rapports.</p>
<a class="button" href="${escapeHtml(backofficeUrl)}">Ouvrir le back-office</a></div>`,
  );

  const failure = (message) =>
    page('Lancement impossible', `<h1>Lancement impossible</h1><div class="card warn"><p>${escapeHtml(message)}</p></div><p><a class="button" href="/">Retour</a></p>`);

  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    const send = (status, html, headers = {}) => {
      response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', ...headers });
      response.end(html);
    };
    if (request.method !== 'GET') return send(405, failure('Méthode non prise en charge.'));
    if (path === '/') return send(200, home);
    if (path === '/jouer/jon-do') return send(302, '', { location: jonDoUrl });
    if (path === '/jouer/jane-doe') {
      fetch(`${eurOperatorOrigin}/sim/launch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId: 'sim-jane-doe', language: 'fr' }),
        signal: AbortSignal.timeout(10_000),
      })
        .then(async (answer) => {
          const body = await answer.json().catch(() => null);
          if (answer.ok && body !== null && body.outcome === 'LAUNCHED' && typeof body.launchUrl === 'string') {
            // The ticket is in the fragment of this URL: never written to a log here.
            return send(302, '', { location: body.launchUrl });
          }
          const code = body !== null && typeof body.code === 'string' ? body.code : `HTTP ${String(answer.status)}`;
          const known = code === 'TOKEN_REFUSED' ? ' Cause connue au 05/12/2026 : la passerelle ne sait pas encore lire le jeton de l’opérateur simulé (docs/DEMO.md, « Ce qui ne marche pas encore »).' : '';
          return send(502, failure(`La plateforme a refusé le lancement de Jane Doe (${code}).${known} Journaux : .play-full/logs/gateway.log et operators.log.`));
        })
        .catch(() => send(502, failure("L'opérateur simulé demo-eur ne répond pas. Voir .play-full/logs/operators.log.")));
      return undefined;
    }
    return send(404, failure('Page inconnue.'));
  });
  server.listen(port, '127.0.0.1', () => {
    process.stdout.write(`lobby listening on http://127.0.0.1:${String(port)}/\n`);
  });
  const stop = () => server.close(() => process.exit(0));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

if (process.env['NODE_ENV'] !== 'development' || process.env['BET360_INTEGRATION_MODE'] !== 'simulated') {
  process.stderr.write('play-full: development only (NODE_ENV=development and BET360_INTEGRATION_MODE=simulated, D-097)\n');
  process.exit(2);
}
const command = process.argv[2];
if (command === 'config-login') await configLogin();
else if (command === 'lobby') lobby();
else {
  process.stderr.write('usage: node scripts/play-full-helpers.mjs config-login|lobby\n');
  process.exit(2);
}
