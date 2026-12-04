#!/usr/bin/env python3
"""Sound pipeline of the game client: from the owner's MP3 files in `art-source/audio/` to the
light files the game loads from `public/sounds/`, and a generated description of them
(`src/audio/sounds.generated.ts`: exact length, loop length, level).

    python3 -I apps/game-client/scripts/sound-pipeline.py            # from the repository root
    python3 -I apps/game-client/scripts/sound-pipeline.py --report   # analyse only, writes nothing

Needs ffmpeg (with libmp3lame), numpy and scipy. Deterministic: the same sources give the
same files. The sources are DATA: they are decoded by ffmpeg, nothing in them is executed.

What it does, file by file (settings in `FILES` below)
  1. decodes the source (44,1 kHz) and keeps a segment of it when the settings say so;
  2. mono for everything but the music (the effects are placed in the middle of the scene);
  3. one-shots: cuts the silence before the sound (below -50 dBFS, 3 ms kept before the
     attack) and after it (below -60 dBFS), then a short fade-out (15 ms) so the end never
     clicks; a 2 ms fade-in when the start was cut;
  4. loops: the end is cross-faded into the start over a few milliseconds to a second and a
     half (equal power, the segment after the loop point overlaps its beginning): the loop
     plays end -> start with no step and no click. A loop already seamless keeps its length;
  5. level: every file is brought to the same loudness (-16 LUFS, ITU-R BS.1770 K-weighting):
     the loops on their mean loudness, the one-shots on their loudest 400 ms (or their whole
     length when shorter), with a ceiling on the peak (-1,5 dBFS, kept after encoding). The
     MIX is not in the files: the level of each sound against the others is the `gain` of its
     line in `src/audio/catalogue.ts`, and the player's three sliders (general, music,
     effects) act on top;
  6. encodes MP3 (libmp3lame, constant rate: 96 kb/s stereo for the music, 64 kb/s mono for
     the effects, 48 kb/s for the wind): every browser decodes it, Safari included;
  7. decodes the result again and checks it (length, peak, level, the seam of the loops).

Files supplied but NOT used are listed in `SKIPPED`, with the reason (a duplicate of another
file, for instance: the pipeline compares the decoded sound, not the bytes).
"""
import argparse
import json
import os
import subprocess
import sys

import numpy as np
from scipy.signal import butter, lfilter, sosfiltfilt

HERE = os.path.dirname(os.path.abspath(__file__))
CLIENT = os.path.dirname(HERE)
SOURCE = os.path.join(CLIENT, 'art-source', 'audio')
OUT = os.path.join(CLIENT, 'public', 'sounds')
GENERATED = os.path.join(CLIENT, 'src', 'audio', 'sounds.generated.ts')

RATE = 44_100
TARGET_LUFS = -16.0
PEAK_CEILING_DB = -1.5
LEAD_THRESHOLD_DB = -50.0
TAIL_THRESHOLD_DB = -60.0
PRE_ROLL_S = 0.003
FADE_IN_S = 0.002
FADE_OUT_S = 0.015

# source -> output. `segment`: seconds kept [start, end] (None: all). `xfade`: seconds of the
# loop cross-fade (0: the loop is already seamless). `fade_out`: a longer fade at the end of a
# one-shot cut short on purpose. `kbps` / `channels`: encoding.
FILES = {
    # Background music: 60 beats per minute, 32 beats; its end already runs into its start.
    'musique-ambiance.mp3': {'out': 'musique.mp3', 'loop': True, 'xfade': 0.0, 'channels': 2, 'kbps': 96},
    # A 16 s build-up from silence: the loop is its upper part (6 to 16 s) faded into itself;
    # the game raises its level with the multiplier.
    'tension-montee.mp3': {'out': 'tension.mp3', 'loop': True, 'segment': (6.0, 16.0), 'xfade': 1.5, 'channels': 1, 'kbps': 64},
    # Wind: wide stereo noise; mono, its end faded into its start (it stepped at the seam).
    'vent-nuit-boucle.mp3': {'out': 'vent.mp3', 'loop': True, 'xfade': 0.5, 'channels': 1, 'kbps': 48},
    # Gallop: the first two seconds hold a lull (0,6 to 1,6 s, 12 dB lower) that would sound
    # like the bison faltering every four seconds: the loop is the steady part, 1,65 to 4 s.
    'taureau-galop-boucle.mp3': {'out': 'galop.mp3', 'loop': True, 'segment': (1.65, 4.0), 'xfade': 0.12, 'channels': 1, 'kbps': 64},
    # The runner's steps: the first half-second is quieter; the loop is 0,55 to 4 s.
    'coureur-course-boucle.mp3': {'out': 'pas.mp3', 'loop': True, 'segment': (0.55, 4.0), 'xfade': 0.12, 'channels': 1, 'kbps': 64},
    # The blow, softened at the owner's request (2026-12-04, « assez violent ») : the sharp top is
    # filtered out (`lowpass`, Hz) and the attack rounded (`fade_in`, s); its level in the mix
    # is lowered in catalogue.ts.
    'crash-impact.mp3': {'out': 'impact.mp3', 'loop': False, 'channels': 1, 'kbps': 64, 'lowpass': 1800, 'fade_in': 0.035},
    'crash-perdu.mp3': {'out': 'perdu.mp3', 'loop': False, 'channels': 1, 'kbps': 64},
    'cashout-gain.mp3': {'out': 'encaisse.mp3', 'loop': False, 'channels': 1, 'kbps': 64},
    'cashout-gros-gain.mp3': {'out': 'gros-gain.mp3', 'loop': False, 'channels': 1, 'kbps': 64},
    # The start, after the countdown: the owner's « ding » (2026-12-04), in place of depart-manche.mp3.
    'depart-ding-hotesse.mp3': {'out': 'depart.mp3', 'loop': False, 'channels': 1, 'kbps': 64},
    'mise-validee.mp3': {'out': 'mise.mp3', 'loop': False, 'channels': 1, 'kbps': 64},
    'compte-a-rebours-tic.mp3': {'out': 'tic.mp3', 'loop': False, 'channels': 1, 'kbps': 64},
    'palier-multiplicateur.mp3': {'out': 'palier.mp3', 'loop': False, 'channels': 1, 'kbps': 64},
    'clic-ui.mp3': {'out': 'clic.mp3', 'loop': False, 'channels': 1, 'kbps': 64},
    # The bison springs from its standstill: played at the start, the gallop loop takes over.
    'taureau-depart.mp3': {'out': 'bison-depart.mp3', 'loop': False, 'channels': 1, 'kbps': 64},
    # The bison pulls up: played when a round is voided while it runs.
    'taureau-freinage.mp3': {'out': 'bison-freinage.mp3', 'loop': False, 'channels': 1, 'kbps': 64},
    # The runner falls and rolls: placed after the blow, cut to 1,4 s so that it is over when
    # he sits (the end of the take) and the « lost » sting does not land on it.
    'coureur-chute.mp3': {'out': 'chute.mp3', 'loop': False, 'segment': (0.0, 1.4), 'fade_out': 0.35, 'channels': 1, 'kbps': 64},
}

# Files of the delivery left out on purpose, with the reason (empty: all are used).
SKIPPED = {
    'depart-manche.mp3': 'replaced by depart-ding-hotesse.mp3 (owner, 2026-12-04)',
    'depart-ding-dong-ascenseur.mp3': 'delivered beside the ding; the owner chose depart-ding-hotesse.mp3',
}

# Two files are the same sound when their decoded signals correlate this much (any shift).
DUPLICATE_CORRELATION = 0.9


def decode(path):
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(RATE), '-'],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)


def db(value):
    return 20.0 * np.log10(max(float(value), 1e-12))


def k_weighting(x):
    """ITU-R BS.1770 pre-filter at RATE: a +4 dB high shelf (1,5 kHz) then a high pass (38 Hz),
    as RBJ biquads (the analogue response of the standard, re-designed for 44,1 kHz)."""
    def shelf(gain_db, q, fc):
        big_a = 10 ** (gain_db / 40)
        w0 = 2 * np.pi * fc / RATE
        alpha = np.sin(w0) / (2 * q)
        cos = np.cos(w0)
        root = 2 * np.sqrt(big_a) * alpha
        b = [big_a * ((big_a + 1) + (big_a - 1) * cos + root), -2 * big_a * ((big_a - 1) + (big_a + 1) * cos), big_a * ((big_a + 1) + (big_a - 1) * cos - root)]
        a = [(big_a + 1) - (big_a - 1) * cos + root, 2 * ((big_a - 1) - (big_a + 1) * cos), (big_a + 1) - (big_a - 1) * cos - root]
        return b, a

    def high_pass(q, fc):
        w0 = 2 * np.pi * fc / RATE
        alpha = np.sin(w0) / (2 * q)
        cos = np.cos(w0)
        b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
        a = [1 + alpha, -2 * cos, 1 - alpha]
        return b, a

    out = np.asarray(x, dtype=np.float64)
    for b, a in (shelf(4.0, 1 / np.sqrt(2), 1500.0), high_pass(0.5, 38.0)):
        out = lfilter(b, a, out, axis=0)
    return out


def block_loudness(x, block_s, hop_s):
    """Loudness (LUFS) of each block of the K-weighted signal, channels summed (BS.1770)."""
    weighted = k_weighting(x)
    power = (weighted ** 2).sum(axis=1)
    n = len(power)
    block = max(1, min(n, int(round(block_s * RATE))))
    hop = max(1, int(round(hop_s * RATE)))
    cumulative = np.concatenate([[0.0], np.cumsum(power)])
    starts = np.arange(0, max(1, n - block + 1), hop)
    means = (cumulative[starts + block] - cumulative[starts]) / block
    return -0.691 + 10 * np.log10(np.maximum(means, 1e-20))


def integrated_loudness(x):
    """Gated mean loudness over 400 ms blocks (absolute gate -70, relative gate -10)."""
    blocks = block_loudness(x, 0.4, 0.1)
    kept = blocks[blocks > -70]
    if len(kept) == 0:
        return -70.0
    mean = -0.691 + 10 * np.log10(np.mean(10 ** ((kept + 0.691) / 10)))
    kept = kept[kept > mean - 10]
    return float(-0.691 + 10 * np.log10(np.mean(10 ** ((kept + 0.691) / 10))))


def peak_loudness(x):
    """Loudness of the loudest 400 ms (the whole sound when shorter)."""
    return float(block_loudness(x, 0.4, 0.01).max())


def loudness(x, loop):
    return integrated_loudness(x) if loop else peak_loudness(x)


def trim(x, fade_out_s):
    level = np.abs(x).max(axis=1)
    lead_at = np.argmax(level > 10 ** (LEAD_THRESHOLD_DB / 20))
    start = max(0, lead_at - int(PRE_ROLL_S * RATE))
    above = np.where(level > 10 ** (TAIL_THRESHOLD_DB / 20))[0]
    end = int(above[-1]) + 1 if len(above) else len(x)
    out = x[start:end].copy()
    if start > 0:
        fade = int(FADE_IN_S * RATE)
        out[:fade] *= np.linspace(0, 1, fade, endpoint=False)[:, None]
    fade = min(len(out), int(fade_out_s * RATE))
    out[len(out) - fade :] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fade)))[:, None]
    return out, start / RATE, (len(x) - end) / RATE


def make_loop(x, xfade_s):
    """The end of `x` faded into its start: `len(x) - xfade` samples that loop with no seam."""
    n = int(round(xfade_s * RATE))
    if n == 0:
        return x.copy()
    length = len(x) - n
    out = x[:length].copy()
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    # Equal power: the material is noise-like (uncorrelated across the seam).
    out[:n] = x[:n] * np.sin(t * np.pi / 2) + x[length:] * np.cos(t * np.pi / 2)
    return out


def seam_step(x):
    """Jump at the loop point compared with the usual step between two samples (1: ordinary)."""
    m = x.mean(axis=1)
    usual = np.percentile(np.abs(np.diff(m)), 99) + 1e-9
    return float(abs(m[0] - m[-1]) / usual)


def encode(x, path, kbps):
    channels = x.shape[1]
    pcm = np.clip(x, -1, 1).astype(np.float32).tobytes()
    subprocess.run(
        ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', str(channels), '-i', '-',
         '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-ac', str(channels), '-map_metadata', '-1', '-id3v2_version', '0',
         '-write_xing', '1', path],
        input=pcm,
        check=True,
    )


def find_duplicates(sources):
    """Pairs of sources whose decoded sound is the same (normalised cross-correlation)."""
    signals = {name: decode(os.path.join(SOURCE, name)).mean(axis=1) for name in sources}
    pairs = []
    names = sorted(signals)
    for i, a in enumerate(names):
        for b in names[i + 1 :]:
            x, y = signals[a], signals[b]
            if abs(len(x) - len(y)) > 0.05 * max(len(x), len(y)):
                continue
            n = len(x) + len(y)
            c = np.fft.irfft(np.fft.rfft(x, n) * np.conj(np.fft.rfft(y, n)), n)
            score = float(np.abs(c).max() / np.sqrt((x ** 2).sum() * (y ** 2).sum() + 1e-20))
            pairs.append((a, b, score))
    return pairs


def process(name, spec, write):
    x = decode(os.path.join(SOURCE, name))
    source_seconds = len(x) / RATE
    if 'segment' in spec:
        start, end = spec['segment']
        x = x[int(start * RATE) : int(end * RATE)]
    if spec['channels'] == 1:
        x = x.mean(axis=1, keepdims=True)
    if 'lowpass' in spec:
        sos = butter(4, spec['lowpass'], btype='low', fs=RATE, output='sos')
        x = sosfiltfilt(sos, x, axis=0)
    cut_lead = cut_tail = 0.0
    if spec['loop']:
        x = make_loop(x, spec['xfade'])
    else:
        x, cut_lead, cut_tail = trim(x, spec.get('fade_out', FADE_OUT_S))
        if 'fade_in' in spec:
            n = min(len(x), int(spec['fade_in'] * RATE))
            x = x.copy()
            x[:n] *= np.linspace(0.0, 1.0, n, endpoint=False)[:, None]
    before = loudness(x, spec['loop'])
    gain_db = TARGET_LUFS - before
    peak_db = db(np.abs(x).max())
    limited = peak_db + gain_db > PEAK_CEILING_DB
    if limited:
        gain_db = PEAK_CEILING_DB - peak_db
    x = x * 10 ** (gain_db / 20)
    result = {'source': name, 'file': spec['out'], 'loop': spec['loop'], 'channels': spec['channels'], 'kbps': spec['kbps'],
              'sourceSeconds': round(source_seconds, 3), 'seconds': round(len(x) / RATE, 4), 'samples': len(x),
              'cutLead': round(cut_lead, 3), 'cutTail': round(cut_tail, 3), 'gainDb': round(gain_db, 1), 'limited': bool(limited),
              'lufs': round(loudness(x, spec['loop']), 1), 'peakDb': round(db(np.abs(x).max()), 1)}
    if spec['loop']:
        result['seam'] = round(seam_step(x), 2)
    if write:
        path = os.path.join(OUT, spec['out'])
        encode(x, path, spec['kbps'])
        y = decode(path)
        if spec['channels'] == 1:
            y = y.mean(axis=1, keepdims=True)
        result['bytes'] = os.path.getsize(path)
        result['encodedSeconds'] = round(len(y) / RATE, 4)
        result['encodedPeakDb'] = round(db(np.abs(y).max()), 1)
        result['encodedLufs'] = round(loudness(y, spec['loop']), 1)
        if result['encodedPeakDb'] > -0.3:
            raise SystemExit(f'{spec["out"]}: peak {result["encodedPeakDb"]} dBFS after encoding')
    return result


def write_generated(results):
    entries = {r['file']: {'seconds': r['seconds'], 'loop': r['loop'], 'channels': r['channels'], 'lufs': r['lufs']} for r in results}
    text = (
        '// Generated by scripts/sound-pipeline.py from the files of art-source/audio/ — do not edit.\n'
        '// Each processed file of public/sounds/: its exact length in seconds (a loop: its period, which\n'
        '// the game uses as loop points whatever padding the MP3 decoder adds), and its loudness.\n'
        '\n'
        'export interface SoundFileSpec {\n'
        '  readonly seconds: number;\n'
        '  readonly loop: boolean;\n'
        '  readonly channels: 1 | 2;\n'
        '  readonly lufs: number;\n'
        '}\n'
        '\n'
        '/** The loudness every file was brought to; a file below it (its peak capped the gain) is raised by the game. */\n'
        f'export const REFERENCE_LUFS = {TARGET_LUFS:g};\n'
        '\n'
        f'export const SOUND_FILES: Readonly<Record<string, SoundFileSpec>> = {json.dumps(entries, indent=2)};\n'
    )
    with open(GENERATED, 'w', encoding='utf-8') as handle:
        handle.write(text)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--report', action='store_true', help='analyse only: write neither files nor the generated module')
    args = parser.parse_args()
    if not os.path.isdir(SOURCE):
        raise SystemExit(f'no source folder {SOURCE}')
    sources = sorted(name for name in os.listdir(SOURCE) if name.endswith('.mp3'))
    unknown = [name for name in sources if name not in FILES and name not in SKIPPED]
    if unknown:
        raise SystemExit(f'files with no setting: {", ".join(unknown)}')
    for a, b, score in find_duplicates(sources):
        if score >= DUPLICATE_CORRELATION and a in FILES and b in FILES:
            raise SystemExit(f'{a} and {b} are the same sound (correlation {score:.2f}): use one, list the other in SKIPPED')
        if score >= 0.5:
            print(f'note: {a} and {b} correlate at {score:.2f}')
    write = not args.report
    if write:
        os.makedirs(OUT, exist_ok=True)
        for stale in os.listdir(OUT):
            if stale.endswith('.mp3') and stale not in {spec['out'] for spec in FILES.values()}:
                os.remove(os.path.join(OUT, stale))
    results = [process(name, FILES[name], write) for name in sources if name in FILES]
    total = 0
    for r in results:
        total += r.get('bytes', 0)
        seam = f' seam {r["seam"]:.2f}' if 'seam' in r else ''
        print(f'{r["source"]:28s} -> {r["file"]:20s} {r["seconds"]:6.2f} s  cut {r["cutLead"]:.3f}/{r["cutTail"]:.3f}  '
              f'gain {r["gainDb"]:+5.1f} dB{" (peak-limited)" if r["limited"] else ""}  {r["lufs"]:6.1f} LUFS  peak {r["peakDb"]:5.1f}'
              f'{seam}  {r.get("bytes", 0) / 1024:6.1f} KiB')
    for name, why in SKIPPED.items():
        print(f'{name:28s} -- skipped: {why}')
    if write:
        write_generated(results)
        print(f'total {total} B ({total / 1024:.0f} KiB) in {os.path.relpath(OUT, CLIENT)}')


if __name__ == '__main__':
    sys.exit(main())
