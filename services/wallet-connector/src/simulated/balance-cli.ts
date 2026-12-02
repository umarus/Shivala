import { readDemoBalance } from './balance.js';

/** `npm run balance -w @shivala/wallet-connector [-- <playerId>]`: one JSON line, the balance read at the simulated wallet. */
try {
  process.stdout.write(`${JSON.stringify(await readDemoBalance(process.env, process.argv[2]))}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? `${error.name}: ${error.message}` : 'the balance could not be read'}\n`);
  process.exit(1);
}
