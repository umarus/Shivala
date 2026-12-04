import { seedHash } from '@shivala/fairness';
import { openRoundIdOf } from '@shivala/protocol';
import type { ServerMessage } from '@shivala/protocol';

import { SOUNDS_BASE } from './audio/catalogue.js';
import { snapshotOf } from './audio/cues.js';
import { GameAudio, localPrefsStorage } from './audio/engine.js';
import { browserFileFetcher, WebAudioBackend } from './audio/web-backend.js';
import { formatFrancs, formatMultiplier } from './format/units.js';
import { GameController } from './game/controller.js';
import type { FeedMessage } from './game/controller.js';
import { errorLabel } from './i18n/errors.js';
import { GameConnection } from './net/connection.js';
import type { SocketLike } from './net/connection.js';
import { newRequestId } from './net/request-id.js';
import { firstFrameFor, gatewayUrlFor, readSessionSettings, requestSessionTicket } from './net/session.js';
import { sceneModel, tierOf } from './scene/model.js';
import { SceneView } from './scene/view.js';
import { ServerClock } from './state/clock.js';
import type { ConnectionStatus, GameState } from './state/store.js';
import { FairnessDialog } from './ui/fairness.js';
import { BetPanel } from './ui/panel.js';

/** Entry of the game screen: wires the connection, the local state, the scene and the panels. */

const settings = readSessionSettings(import.meta.env, window.location);
const publicSalt = typeof import.meta.env['VITE_PUBLIC_SALT'] === 'string' ? import.meta.env['VITE_PUBLIC_SALT'] : 'shivala-test-public-salt-v1';

function find<T extends HTMLElement>(role: string): T {
  const element = document.querySelector<T>(`[data-role="${role}"]`);
  if (element === null) throw new Error(`page: missing ${role}`);
  return element;
}

function browserSocket(url: string): SocketLike {
  const socket = new WebSocket(url);
  const wrapped: SocketLike = {
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    send: (data) => socket.send(data),
    close: (code) => socket.close(code),
  };
  socket.onopen = () => wrapped.onopen?.();
  socket.onmessage = (event) => wrapped.onmessage?.({ data: event.data as unknown });
  socket.onclose = (event) => wrapped.onclose?.({ code: event.code });
  socket.onerror = () => wrapped.onerror?.();
  return wrapped;
}

// A monotonic local clock expressed as a wall time: the display never jumps with the system clock.
// The screen reads `displayNow()`: after the page slept, it waits for a fresh message (EC-65).
const clock = new ServerClock(() => performance.timeOrigin + performance.now(), 8, () => document.visibilityState === 'hidden');

const connectionRef: { current: GameConnection | null } = { current: null };
const controller = new GameController({
  send: (message) => connectionRef.current?.send(message) ?? false,
  reconnectNow: () => connectionRef.current?.reconnectNow(),
  clock,
  newRequestId,
  hashOfSeed: (seed) => seedHash(seed),
  openRoundIdOf,
});

const fairness = new FairnessDialog(find<HTMLDialogElement>('fairness'), {
  history: () => controller.state.history,
  defaultSalt: publicSalt,
  requestParameters: () => controller.requestParameters(),
  requestVoided: () => controller.requestVoidedRounds(null),
});

function onServerMessage(message: ServerMessage): void {
  if (message.type === 'parameters.schedule') fairness.showParameters(message);
  if (message.type === 'voided.rounds') fairness.showVoided(message);
  controller.handleServerMessage(message);
}

const connection = new GameConnection({
  requestTicket: (previousSessionId) => requestSessionTicket(settings, (url, init) => fetch(url, init), previousSessionId),
  openSocket: (ticket) => browserSocket(gatewayUrlFor(settings, ticket)),
  firstFrame: (ticket) => firstFrameFor(settings, ticket),
  setTimeout: (callback, ms) => window.setTimeout(callback, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
  jitter: () => Math.random(),
  onStatus: (status) => controller.handleConnectionStatus(status),
  onMessage: onServerMessage,
  onTicket: (ticket) => {
    find('player').textContent = ticket.displayName;
  },
  onInvalidFrame: (error) => {
    // Kept on the page for a developer to read; never shown to the player (PROTOCOL §2.5).
    document.body.dataset['protocolFault'] = `${error.reason}:${error.type ?? '?'}:${error.issues.map((issue) => issue.path).join(',')}`;
  },
});
connectionRef.current = connection;

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

const QUALITY_KEY = 'cavale.quality';
const storedQuality = ((): string | null => {
  try {
    return window.localStorage.getItem(QUALITY_KEY);
  } catch {
    return null;
  }
})();
const slowDevice = window.matchMedia('(prefers-reduced-motion: reduce)').matches || (navigator.hardwareConcurrency ?? 8) <= 2;
const scene = new SceneView(
  find('stage'),
  { round: () => controller.state.round, serverNow: () => clock.displayNow(true) },
  storedQuality === 'light' || storedQuality === 'full' ? storedQuality : slowDevice ? 'light' : 'full',
);
const qualityButton = find<HTMLButtonElement>('quality');
const showQuality = (): void => {
  qualityButton.setAttribute('aria-pressed', String(scene.quality === 'light'));
};
qualityButton.addEventListener('click', () => {
  scene.setQuality(scene.quality === 'light' ? 'full' : 'light');
  try {
    window.localStorage.setItem(QUALITY_KEY, scene.quality);
  } catch {
    // Storage refused: the choice holds for this visit only.
  }
  audio.setQuality(scene.quality);
  showQuality();
});

// ---------------------------------------------------------------------------
// Sound: off by default, started by a gesture of the player (see `src/audio/engine.ts`)
// ---------------------------------------------------------------------------

// The sound files are fetched once the sound is on (after a gesture) AND the first playable
// frame is drawn: they never compete with the first load.
let firstFrameDrawn: () => void = () => undefined;
const firstFrame = new Promise<void>((resolve) => {
  firstFrameDrawn = resolve;
});
const audio = new GameAudio(
  new WebAudioBackend(
    () => new AudioContext({ latencyHint: 'interactive' }),
    browserFileFetcher(new URL(SOUNDS_BASE, document.baseURI).href, firstFrame),
  ),
  localPrefsStorage('cavale.sound', () => window.localStorage),
  scene.quality,
);
const soundButton = find<HTMLButtonElement>('sound-toggle');
const soundState = find('sound-state');
const mixButton = find<HTMLButtonElement>('sound-mix-toggle');
const mixPanel = find('sound-mix');
const sliders = [
  { input: find<HTMLInputElement>('sound-volume'), value: find('sound-volume-value'), read: () => audio.volume, write: (level: number) => audio.setVolume(level) },
  { input: find<HTMLInputElement>('sound-music'), value: find('sound-music-value'), read: () => audio.mix('music'), write: (level: number) => audio.setMix('music', level) },
  { input: find<HTMLInputElement>('sound-effects'), value: find('sound-effects-value'), read: () => audio.mix('effects'), write: (level: number) => audio.setMix('effects', level) },
];
const percentFormat = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });
const percent = (level: number): string => percentFormat.format(level);
const openMix = (open: boolean): void => {
  mixPanel.hidden = !open;
  mixButton.setAttribute('aria-expanded', String(open));
};
const showSound = (): void => {
  soundButton.setAttribute('aria-pressed', String(audio.on));
  soundButton.title = audio.on ? 'Couper le son' : 'Activer le son';
  soundState.textContent = audio.on ? 'activé' : 'coupé';
  // The settings (general, music, effects) are offered while the sound is on.
  mixButton.hidden = !audio.on;
  if (!audio.on) openMix(false);
  for (const slider of sliders) {
    const level = slider.read();
    if (document.activeElement !== slider.input) slider.input.value = String(level);
    slider.value.textContent = percent(level);
  }
};
soundButton.addEventListener('click', () => audio.toggle());
mixButton.addEventListener('click', () => openMix(mixButton.getAttribute('aria-expanded') !== 'true'));
for (const slider of sliders) slider.input.addEventListener('input', () => slider.write(Number(slider.input.value)));
// The panel closes with Échap (focus back on its button) or a touch elsewhere.
mixPanel.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  openMix(false);
  mixButton.focus();
});
document.addEventListener('pointerdown', (event) => {
  if (mixButton.getAttribute('aria-expanded') === 'true' && event.target instanceof Node && !mixPanel.contains(event.target) && !mixButton.contains(event.target)) openMix(false);
});
audio.subscribe(showSound);
showSound();
// Browsers start sound only after a gesture of the player: the first one starts it, if wanted.
for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => audio.gesture(), { capture: true });
// A click on any button of the page: a short click, once the sound runs.
document.addEventListener('click', (event) => {
  if (event.target instanceof Element && event.target.closest('button') !== null) audio.click();
});
document.addEventListener('visibilitychange', () => audio.setHidden(document.visibilityState === 'hidden'));
showQuality();

// ---------------------------------------------------------------------------
// Panels
// ---------------------------------------------------------------------------

const panels = [1, 2].map(
  (slot) =>
    new BetPanel(slot === 1 ? 1 : 2, {
      place: (target, amount, autoCashout) => controller.placeBet(target, amount, autoCashout),
      cancel: (target) => controller.cancelBet(target),
      cashOut: (target) => controller.cashOut(target),
      clearError: (target) => controller.clearError(target),
    }),
);
find('panels').append(...panels.map((panel) => panel.element));

// ---------------------------------------------------------------------------
// Head-up display: balance, connection, history, messages
// ---------------------------------------------------------------------------

const STATUS_TEXT: Readonly<Record<ConnectionStatus, string>> = {
  CONNECTING: 'Connexion…',
  ONLINE: 'En ligne',
  RECONNECTING: 'Reconnexion…',
  REPLACED: 'Session ailleurs',
  OUTDATED: 'Mise à jour requise',
};

const balanceElement = find('balance');
const statusElement = find('status');
const statusText = find('status-text');
const historyElement = find('history');
const roundIdElement = find('round-id');
const seedElement = find('seed');
const toasts = find('toasts');
const notice = find('notice');
const blocker = find('blocker');
const blockerText = find('blocker-text');
const blockerAction = find<HTMLButtonElement>('blocker-action');
const feedList = find('feed');

let noticeTimer = 0;
let historyKey = '';
let previous: GameState | null = null;

function toast(text: string, tone: 'win' | 'info'): void {
  const node = document.createElement('div');
  node.className = `toast ${tone}`;
  node.textContent = text;
  toasts.append(node);
  window.setTimeout(() => node.remove(), 3_200);
}

function renderHistory(state: GameState): void {
  const key = state.history.map((entry) => entry.roundId).join(',');
  if (key === historyKey) return;
  historyKey = key;
  historyElement.replaceChildren(
    ...state.history.slice(0, 24).map((entry) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'history-chip';
      chip.dataset['tier'] = entry.voided ? 'void' : String(tierOf(entry.crashPoint));
      chip.textContent = entry.voided ? 'annulée' : formatMultiplier(entry.crashPoint);
      chip.title = `Manche ${entry.roundId} — vérifier`;
      chip.addEventListener('click', () => fairness.open(entry.roundId));
      return chip;
    }),
  );
  if (fairness.isOpen) fairness.refresh();
}

function render(state: GameState): void {
  const balance = state.balance === null ? '—' : `${formatFrancs(state.balance)} CFA`;
  if (balanceElement.textContent !== balance) {
    balanceElement.textContent = balance;
    balanceElement.classList.remove('flash');
    void balanceElement.offsetWidth;
    balanceElement.classList.add('flash');
  }
  statusElement.dataset['status'] = state.connection;
  statusText.textContent = STATUS_TEXT[state.connection];
  roundIdElement.textContent = state.round === null ? '' : `Manche ${state.round.roundId}`;
  renderHistory(state);

  // Revealed seed of the round that just stopped (SPEC §10), with a way to verify it.
  const round = state.round;
  const revealed = round !== null && round.seed !== null && (round.phase === 'CRASHED' || round.phase === 'VOIDED');
  seedElement.hidden = !revealed;
  if (revealed && round.seed !== null && seedElement.dataset['round'] !== round.roundId) {
    seedElement.dataset['round'] = round.roundId;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `Graine révélée : ${round.seed.slice(0, 10)}…${round.seed.slice(-6)} · vérifier`;
    button.addEventListener('click', () => fairness.open(round.roundId));
    seedElement.replaceChildren(button);
  }

  // A confirmed cashout: the payout announced by the server is shown and "put in safety".
  if (previous !== null) {
    for (const slot of [0, 1] as const) {
      const now = state.slots[slot].bet ?? state.slots[slot].previous;
      const before = previous.slots[slot].bet ?? previous.slots[slot].previous;
      if (now !== null && now.status === 'CASHED' && now.payout !== null && (before?.betId !== now.betId || before.status !== 'CASHED')) {
        toast(`+${formatFrancs(now.payout)}${now.multiplier === null ? '' : ` à ${formatMultiplier(now.multiplier)}`}`, 'win');
      }
      if (now !== null && now.status === 'REFUNDED' && before?.betId === now.betId && before.status !== 'REFUNDED') {
        toast(`Remboursé : ${formatFrancs(now.amount)}`, 'info');
      }
    }
  }

  if (state.globalError !== null && state.globalError !== 'SESSION_REPLACED') {
    notice.textContent = errorLabel(state.globalError);
    notice.hidden = false;
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
      notice.hidden = true;
      controller.clearGlobalError();
    }, 4_000);
  }

  const blocked = state.connection === 'REPLACED' || state.connection === 'OUTDATED';
  blocker.hidden = !blocked;
  if (state.connection === 'REPLACED') {
    blockerText.textContent = 'Votre session est ouverte sur un autre appareil ou un autre onglet. Vos mises en cours ne sont pas touchées.';
    blockerAction.textContent = 'Reprendre ici';
  } else if (state.connection === 'OUTDATED') {
    blockerText.textContent = 'Une nouvelle version du jeu est disponible. Rechargez la page pour continuer ; vos mises en cours ne sont pas touchées.';
    blockerAction.textContent = 'Recharger';
  }
  previous = state;
}

blockerAction.addEventListener('click', () => {
  if (controller.state.connection === 'OUTDATED') window.location.reload();
  else connection.start();
});

controller.subscribe(render);
controller.onFeed((message: FeedMessage) => {
  const item = document.createElement('li');
  if (message.type === 'feed.bet') {
    item.textContent = `${message.player} mise ${formatFrancs(message.amount)}`;
  } else {
    item.className = 'win';
    item.textContent = `${message.player} encaisse ${formatFrancs(message.payout)} à ${formatMultiplier(message.multiplier)}`;
  }
  feedList.prepend(item);
  while (feedList.childElementCount > 12) feedList.lastElementChild?.remove();
});

find('open-fairness').addEventListener('click', () => fairness.open());

// Live values (possible payout on « Encaisser ») follow the server clock at every frame.
function tick(): void {
  const state = controller.state;
  const model = sceneModel(state.round, clock.displayNow());
  const live = model.multiplierCents;
  for (const panel of panels) panel.update(state, state.round?.phase === 'RUNNING' ? live : null);
  audio.frame(snapshotOf(state, model, scene.bisonStride, scene.caught));
  firstFrameDrawn();
  window.requestAnimationFrame(tick);
}

render(controller.state);
scene.start();
tick();
connection.start();
if (new URLSearchParams(window.location.search).has('verification')) fairness.open();
