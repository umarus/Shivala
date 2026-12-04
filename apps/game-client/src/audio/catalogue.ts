/**
 * The sounds of the game: ONE table. Each sound has a name the game triggers it by, what it is
 * for, whether it loops, the FILE that plays it, its level in the mix and the slider (bus) it
 * answers to. The files are the owner's recordings, processed by `scripts/sound-pipeline.py`
 * (from `art-source/audio/` to `public/sounds/`, all brought to the same loudness): the level of
 * a sound against the others is ONLY its `gain` here.
 *
 * A sound with no file, or whose file cannot be fetched or decoded, falls back on the sound
 * synthesized in code (`synth.ts`) named by `synth`; with no synthesized stand-in it stays
 * silent. No sound here is taken from an existing game.
 */

/** The sounds that have a synthesized version (`synth.ts`): the first, provisional set. */
export type SynthName = 'night' | 'gallop' | 'breath' | 'tick' | 'start' | 'cashout' | 'betAccepted' | 'betRefused' | 'caught' | 'voided';

export type SoundName =
  | SynthName
  /** Background music, always, under the effects. Loop. */
  | 'music'
  /** Rising tension during the race: its level climbs with the multiplier. Loop. */
  | 'tension'
  /** The runner's steps during the race. Loop. */
  | 'steps'
  /** A tier of the multiplier passed (2x, 10x, 100x). */
  | 'tier'
  /** A click on a button of the page. */
  | 'click'
  /** A big cashout (see `BIG_WIN`), in place of `cashout`. */
  | 'bigCashout'
  /** The round is lost for a player who had a bet running: after the blow. */
  | 'lost'
  /** The bison springs from its standstill, at the start. */
  | 'bisonStart'
  /** The bison pulls up: a round voided while it runs. */
  | 'bisonBrake'
  /** The runner falls and rolls, in the take of the end, after the blow. */
  | 'fall';

export type LoopName = Extract<SoundName, 'music' | 'night' | 'tension' | 'gallop' | 'steps'>;

/**
 * The sounds the game actually plays, for now. Owner, 2026-12-04: « supprimer tous les sons et
 * musiques et garder uniquement musique-ambiance.mp3 pour l'instant ». Every other sound stays
 * described here, wired and tested, but is neither fetched nor played (no synthesized stand-in
 * either); bringing one back is adding its name to this set. Owner, later the same day: the
 * impact sound (`crash-impact.mp3`, here `caught`) plays too, on the frame of the blow; and the
 * start (`depart-ding-hotesse.mp3`, here `start`), when the countdown ends and the race begins.
 */
export const ACTIVE_SOUNDS: ReadonlySet<SoundName> = new Set<SoundName>(['music', 'caught', 'start']);

export const LOOP_NAMES: readonly LoopName[] = ['music', 'night', 'tension', 'gallop', 'steps'];

/** The two sub-levels the player sets under the general one. */
export type Bus = 'music' | 'effects';

export interface SoundEntry {
  /** File in `public/sounds/` (made by `scripts/sound-pipeline.py`), or `null`: synthesized only. */
  readonly file: string | null;
  /** The synthesized sound standing in while there is no file or when it fails, or `null`: silence. */
  readonly synth: SynthName | null;
  readonly loop: boolean;
  readonly bus: Bus;
  /** Seconds the synthesized version lasts (a loop: its period); for a sound with a file only, its length. */
  readonly seconds: number;
  /** Level of the sound in the mix, 0 to 1 (the files are all at the same loudness: this IS the mix). */
  readonly gain: number;
  /** Seconds after the event the sound is placed at (a sound that follows another one), 0 by default. */
  readonly after?: number;
  /** Seconds a loop takes to come in when it starts (a fade), short by default. */
  readonly fadeIn?: number;
  /** What the sound is, in French, for whoever records or replaces it. */
  readonly description: string;
}

/** The reference cadence of the gallop loop, strides per second: the loop is played faster or slower by the ratio to it. */
export const GALLOP_REFERENCE_CADENCE = 2;

/**
 * A cashout is BIG — it plays `bigCashout` instead of `cashout` — from this multiplier (in
 * hundredths: 1 000 is 10x) OR from this payout (whole F CFA), whichever comes first. Settable.
 */
export const BIG_WIN = { multiplierCents: 1_000, payout: 50_000 } as const;

/** The multiplier (in hundredths) at which the tension loop is at its full level; it starts at 1x. */
export const TENSION_FULL_CENTS = 1_000;

/** How much the music steps back when the tension is at its full level (0: not at all, 1: silent). */
export const MUSIC_DUCK = 0.4;

export const SOUNDS: Readonly<Record<SoundName, SoundEntry>> = {
  music: { file: 'musique.mp3', synth: null, loop: true, bus: 'music', seconds: 32, gain: 0.7, fadeIn: 2.5, description: 'Musique de fond, en boucle (32 s, 60 battements par minute), sous les effets ; entre en fondu quand le son est activé ; recule un peu quand la tension monte.' },
  tension: { file: 'tension.mp3', synth: null, loop: true, bus: 'music', seconds: 8.5, gain: 0.6, fadeIn: 0.6, description: 'Montée de tension pendant la course (partie haute de la montée fournie, bouclée) : niveau nul à 1x, plein à 10x, sans à-coup.' },
  night: { file: 'vent.mp3', synth: 'night', loop: true, bus: 'effects', seconds: 4, gain: 0.3, fadeIn: 1.5, description: 'Ambiance de nuit sur la plaine : vent, continu (boucle).' },
  gallop: { file: 'galop.mp3', synth: 'gallop', loop: true, bus: 'effects', seconds: 1 / GALLOP_REFERENCE_CADENCE, gain: 0.7, description: 'Galop du bison, bouclé ; le jeu le joue plus vite ou plus lentement selon la cadence du bison à l’écran.' },
  steps: { file: 'pas.mp3', synth: null, loop: true, bus: 'effects', seconds: 3.33, gain: 0.3, description: 'Pas du coureur, bouclés, pendant la course ; un peu plus rapides quand il accélère.' },
  breath: { file: null, synth: 'breath', loop: false, bus: 'effects', seconds: 0.55, gain: 0.7, after: 0.35, description: 'Souffle du bison, un ébrouement bref, quand il se rapproche (paliers 2x, 10x, 100x), juste après le son du palier.' },
  tier: { file: 'palier.mp3', synth: null, loop: false, bus: 'effects', seconds: 0.64, gain: 0.7, description: 'Palier du multiplicateur franchi (2x, 10x, 100x).' },
  tick: { file: 'tic.mp3', synth: 'tick', loop: false, bus: 'effects', seconds: 0.08, gain: 0.5, description: 'Tic du compte à rebours des mises, une fois par seconde sur les 5 dernières secondes.' },
  start: { file: 'depart.mp3', synth: 'start', loop: false, bus: 'effects', seconds: 0.4, gain: 0.7, description: 'Départ de la manche (signal net).' },
  bisonStart: { file: 'bison-depart.mp3', synth: null, loop: false, bus: 'effects', seconds: 2, gain: 0.6, description: 'Le bison s’élance de l’arrêt, au départ ; le galop bouclé prend la suite.' },
  cashout: { file: 'encaisse.mp3', synth: 'cashout', loop: false, bus: 'effects', seconds: 0.75, gain: 0.85, description: 'Encaissement confirmé par le serveur.' },
  bigCashout: { file: 'gros-gain.mp3', synth: 'cashout', loop: false, bus: 'effects', seconds: 2.27, gain: 1, description: 'Gros encaissement (voir BIG_WIN : 10x ou 50 000 F), à la place du précédent.' },
  betAccepted: { file: 'mise.mp3', synth: 'betAccepted', loop: false, bus: 'effects', seconds: 0.16, gain: 0.6, description: 'Mise acceptée par le serveur.' },
  betRefused: { file: null, synth: 'betRefused', loop: false, bus: 'effects', seconds: 0.32, gain: 0.55, description: 'Mise refusée : deux notes graves descendantes, neutres, pas agressives.' },
  click: { file: 'clic.mp3', synth: null, loop: false, bus: 'effects', seconds: 0.06, gain: 0.4, description: 'Clic sur un bouton de la page.' },
  caught: { file: 'impact.mp3', synth: 'caught', loop: false, bus: 'effects', seconds: 1, gain: 0.5, description: 'Choc du bison sur le coureur, sur l’image du contact.' },
  fall: { file: 'chute.mp3', synth: null, loop: false, bus: 'effects', seconds: 1.4, gain: 0.5, after: 0.45, description: 'Le coureur retombe et roule, après le choc (coupé à 1,4 s : fini quand il s’assoit).' },
  lost: { file: 'perdu.mp3', synth: null, loop: false, bus: 'effects', seconds: 1.49, gain: 0.75, after: 1.3, description: 'Manche perdue pour le joueur qui avait une mise en cours : après le choc, quand le coureur s’assoit.' },
  bisonBrake: { file: 'bison-freinage.mp3', synth: null, loop: false, bus: 'effects', seconds: 2, gain: 0.6, description: 'Le bison freine et s’arrête : manche annulée pendant la course.' },
  voided: { file: null, synth: 'voided', loop: false, bus: 'effects', seconds: 0.5, gain: 0.45, description: 'Manche annulée : deux notes égales, neutres.' },
};

export const SOUND_NAMES: readonly SoundName[] = Object.keys(SOUNDS) as SoundName[];

/** Where the files of the table are served from, relative to the page. */
export const SOUNDS_BASE = 'sounds/';
