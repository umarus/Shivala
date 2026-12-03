/**
 * The sounds of the game: ONE table. Each sound has a name the game triggers it by, what it is
 * for, whether it loops, and the FILE that plays it. While a file is `null` the sound is
 * synthesized in code (`synth.ts`, provisional). To replace a sound by a real recording from
 * the owner: drop the file in `public/sounds/` and write its name here; nothing else changes.
 * A file that cannot be fetched or decoded falls back on the synthesized sound.
 *
 * No sound here is taken from an existing game.
 */

export type SoundName =
  /** Night on the plain: a light wind, continuous. Loop. */
  | 'night'
  /** The gallop of the bison, one stride (four hoof beats and a suspension). Loop, paced on its stride. */
  | 'gallop'
  /** The bison blows as it closes in, at each tier. */
  | 'breath'
  /** The last seconds of the betting countdown. */
  | 'tick'
  /** The start of the race. */
  | 'start'
  /** A cashout confirmed by the server: clear and pleasant. */
  | 'cashout'
  /** A bet accepted by the server. */
  | 'betAccepted'
  /** A bet refused (by the server, or before sending). */
  | 'betRefused'
  /** The runner is caught: a dull impact, dust. */
  | 'caught'
  /** A voided round: neutral. */
  | 'voided';

export type LoopName = Extract<SoundName, 'night' | 'gallop'>;

export interface SoundEntry {
  /** File in `public/sounds/` (any format the browser decodes: ogg, mp3, wav…), or `null`: synthesized. */
  readonly file: string | null;
  readonly loop: boolean;
  /** Seconds a synthesized sound lasts (a loop: its period). */
  readonly seconds: number;
  /** Level of the sound in the mix, 0 to 1. */
  readonly gain: number;
  /** What the sound is, in French, for whoever records the real one. */
  readonly description: string;
}

/** The reference cadence of the gallop loop, strides per second: the loop is played faster or slower by the ratio to it. */
export const GALLOP_REFERENCE_CADENCE = 2;

export const SOUNDS: Readonly<Record<SoundName, SoundEntry>> = {
  night: { file: null, loop: true, seconds: 4, gain: 0.5, description: 'Ambiance de nuit sur la plaine : vent léger, continu, sans mélodie (boucle, raccord invisible).' },
  gallop: { file: null, loop: true, seconds: 1 / GALLOP_REFERENCE_CADENCE, gain: 0.75, description: 'Galop du bison : une foulée (quatre appuis puis suspension), bouclée, à 2 foulées par seconde ; le jeu la ralentit ou l’accélère de 15 % à 40 % selon la course.' },
  breath: { file: null, loop: false, seconds: 0.55, gain: 0.7, description: 'Souffle du bison, un ébrouement bref, quand il se rapproche (paliers 2x, 10x, 100x).' },
  tick: { file: null, loop: false, seconds: 0.08, gain: 0.5, description: 'Tic du compte à rebours des mises, une fois par seconde sur les 5 dernières secondes.' },
  start: { file: null, loop: false, seconds: 0.4, gain: 0.7, description: '« Top » de départ de la course : net, deux notes montantes.' },
  cashout: { file: null, loop: false, seconds: 0.75, gain: 0.8, description: 'Encaissement confirmé : confirmation nette et agréable (arpège clair montant).' },
  betAccepted: { file: null, loop: false, seconds: 0.16, gain: 0.5, description: 'Mise acceptée : un petit « pop » discret.' },
  betRefused: { file: null, loop: false, seconds: 0.32, gain: 0.55, description: 'Mise refusée : deux notes graves descendantes, neutres, pas agressives.' },
  caught: { file: null, loop: false, seconds: 1, gain: 0.9, description: 'Rattrapé : impact sourd, puis la poussière qui retombe.' },
  voided: { file: null, loop: false, seconds: 0.5, gain: 0.45, description: 'Manche annulée : deux notes égales, neutres.' },
};

export const SOUND_NAMES: readonly SoundName[] = ['night', 'gallop', 'breath', 'tick', 'start', 'cashout', 'betAccepted', 'betRefused', 'caught', 'voided'];

/** Where the files of the table are served from, relative to the page. */
export const SOUNDS_BASE = 'sounds/';
