import { runEngineProcess } from './engine-process.js';

/**
 * Executable of the engine process: `npm run start -w @shivala/engine` (built files) or `npm
 * run start:dev -w @shivala/engine` (TypeScript sources). Everything is in `engine-process.ts`;
 * this file only wires the real process: environment, standard output, signals, exit code.
 */
const engine = runEngineProcess({
  env: process.env,
  writeLine: (line) => {
    process.stdout.write(`${line}\n`);
  },
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    engine.requestStop(signal);
  });
}

// Everything is closed by then (connections, timers): the process ends by itself, with this code.
void engine.exited.then((exitCode) => {
  process.exitCode = exitCode;
});
