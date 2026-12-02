// Standalone demonstration: starts the scripted server (port 5274) and the client (port 5273).
// Stop with Ctrl+C. Nothing else is needed: no gateway, no PostgreSQL, no Redis.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viteBin = path.join(path.dirname(createRequire(import.meta.url).resolve('vite/package.json')), 'bin', 'vite.js');

const children = [
  spawn(process.execPath, ['scripts/run-ts.mjs', 'dev-server/main.ts'], { cwd: root, stdio: 'inherit' }),
  spawn(process.execPath, [viteBin], { cwd: root, stdio: 'inherit' }),
];

let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 300);
};
for (const child of children) child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
