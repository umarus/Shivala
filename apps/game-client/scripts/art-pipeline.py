#!/usr/bin/env python3
"""Art pipeline of the game client: from the raw files of `art-source/` (green-screen videos
and stills, one wide backdrop) and of `art-source/v2/` (second delivery: the run with whole
soles, the filmed transitions, a panorama of the ground, objects on green) to the optimised
files the game loads from `public/art/`. The third delivery (`art-source/v3/`) brings the
end of a round in one take.

    python3 -I apps/game-client/scripts/art-pipeline.py            # from the repository root
    python3 -I apps/game-client/scripts/art-pipeline.py --check /tmp/art-check

Needs ffmpeg-enabled OpenCV (`cv2`), numpy and Pillow. Deterministic: the same sources give
the same files. The raw sources are DATA: nothing in them is executed.

What it does
  1. chroma key: soft matte from the green excess, colour un-mixed from the backing, green
     spill removed, small holes of the matte closed;
  2. running loops: picks in each video the segment that loops best (runner: one cycle,
     helmet pinned on a column; bison: the period of its gallop is measured, one whole stride
     is kept, untouched since its planted hooves already go back at a constant speed), puts
     the feet on one ground line, measures the ground a planted foot covers per loop, crops
     every frame to the same box;
  3. sprite sheets (WebP with alpha) in two qualities, the three still poses at the same scale
     and on the same ground line;
  4. filmed transitions: the bison springs from a standstill (laid on the loop it joins: which
     frame of the loop, and where); the end of a round in one take (third delivery, `v3/`):
     the bison catches the runner up, butts him, he goes over and ends up sitting — both
     figures on one sheet, laid on both loops, with the ground the take passes over;
  5. the backdrop: the sky of the first picture cut in planes, the ground of the panorama
     (or, when `v2/sol-texture.png` exists, that texture seen in true perspective, which the
     game moves with a shear), and the objects shot on green (far landmarks, things close to
     the camera) on one sheet;
  6. a generated TypeScript module describing everything: `src/scene/art.generated.ts`.
"""
import argparse
import json
import os
import re
import sys

import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CLIENT = os.path.dirname(HERE)

# --------------------------------------------------------------------------------------
# Settings
# --------------------------------------------------------------------------------------

FPS = 24  # cadence of both source videos

# Matte: green excess (g - max(r, b)) as a share of the excess of the backing. Under KEY_LOW
# a pixel is opaque, over KEY_HIGH transparent. KEY_HIGH well under 1 removes the shadows cast
# on the green floor and pulls the edge in by about half a source pixel (no green halo).
KEY_LOW = 0.10
KEY_HIGH = 0.55
SPILL_RED = 0.78
SPILL_RED_RIM = 0.6
HOLE_MAX_AREA = 500  # source pixels: smaller holes inside the matte are closed
OPEN_GAP_SHARE = 0.6  # ... unless they show the backing itself (`matte`, `open_gaps`)

# Output scale of the figures: source pixels (1080p video) to sheet pixels, full quality. The
# light sheets are half that, with every other frame when the loop has an even number of them.
# The second run was shot smaller (helmet 141 px wide where the first had 206): its scale is
# the first one times 206 / 141, so the man keeps his size beside the bison.
RUNNER_SCALE = 0.36 * 206 / 141
# Sheet pixels (full quality) of one height of the scene: set once by the first footage (a
# frame of 380 px was 0.36 of the scene). Everything is drawn with it: no figure changes size
# when its footage is replaced.
UNIT = 380 / 0.36
# The bison keeps the scale of its source: 940 px at the hump for 1056 px of runner, helmet
# included — a hump at about 1,65 m beside a man of 1,85 m, a credible adult bison.
BISON_SCALE = 0.36
# Stills (2720 x 1536) to video scale. The three stills were not shot at one scale: measured
# by hand on rigid parts (width of the helmet, length of a shoe, horn and depth of the trunk),
# which do not quite agree with each other from one source to the next; values in between.
# The stills of the second delivery are at the scale of its videos (helmet measured: 138 to 146 px).
STILL_TO_VIDEO = {'coureur-arret': 1.0, 'coureur-au-sol': 1.0, 'taureau-arret': 0.67}
# Files taken from the second delivery (`v2/`) rather than from the first.
# (`coureur-chute` and `taureau-freinage`, the end of a round in two takes, gave way to the
# single take of the third delivery: see IMPACT.)
FROM_V2 = ('coureur-course', 'coureur-arret', 'coureur-au-sol', 'taureau-depart')

# Grade of each source, so that they sit together in the night scene: [gain, warmth]. The run
# of the runner is lifted (a black suit on a dark plain), his stills, shot paler and greyer,
# are brought down to it; warmth > 0 pushes red up and blue down.
GRADE = {
    'coureur-course': (1.4, 0.03),
    'taureau-galop': (0.92, 0.0),
    # Measured inside the figures (mean level): the stills of the second delivery are 1.6 and
    # 1.5 times brighter than its run, its bison clips 0.83 times as bright as the gallop.
    'coureur-arret': (0.86, 0.03),
    'coureur-au-sol': (0.95, 0.03),
    'taureau-depart': (1.1, 0.0),
    'taureau-arret': (0.92, 0.02),
}

RUNNER_LOOP_RANGE = (26, 36)  # frames: one step of the run (the silhouette of a step repeats) is looked for here

# The filmed transitions. `frames`: the source frames kept (every one while the figure moves
# fast, fewer once it settles); `res`: resolution of
# the sheet as a share of the loop's (the bison is big: a little less is enough for two
# seconds); `to_loop`: size of the figure in the loop's footage over its size in this one
# (measured by laying the silhouettes on each other); `entries`: source frames that may take
# over from the loop; `exit`: the frame the loop takes over from; `rest`: the frame where the
# figure has stopped moving over the ground; `standing`/`moving`: where its feet are on the
# ground as they are at rest, and as they are in the loop (the ground line is blended in between).
CLIPS = {
    'start': dict(file='taureau-depart', figure='bison', frames=list(range(16, 48)), exit=47, rest=16, res=0.8, to_loop=0.97, moving=(30, 47), standing=(16, 19), columns=6),
}

# The end of a round, filmed in ONE take (third delivery, `v3/impact.mp4`): the bison catches
# the runner up, butts him, lifts him with its head; he goes over, lands, rolls and ends up
# sitting, unhurt, the bison standing behind him. The camera of the take moves on its own; the
# two figures share it, so the clip is ONE sheet holding both.
FROM_V3 = ('impact',)
IMPACT = dict(
    file='impact',
    # Source pixels to sheet pixels (full quality). Measured by laying the silhouettes of the
    # first frames on the loops over a range of scales: the bison fits at 0.60 to 0.62, the
    # runner at 0.69 to 0.72 (he was shot about 13 % smaller beside the animal than the loops
    # show him). One scale for the take, in between; while the two are still apart, each figure
    # starts at the scale of its loop and comes to the shared one by the frame they touch
    # (`grow`): the cut from the loops changes the size of neither.
    scale=0.65,
    fit=dict(bison=0.61, runner=0.70),
    grow=7,
    # Resolution of the sheet as a share of that (the game draws it 1 / res bigger).
    res=0.68,
    # Every frame while they move fast; once he sits and the bison stands, a few.
    frames=list(range(0, 48)) + [51, 56, 62, 71],
    # Frames that may take over from the loops (the two figures are still apart), the frame
    # where the head of the bison meets him (the sound of the catch), and the last one.
    entries=(0, 3),
    contact=8,
    # Gains: the loops of the runner are lifted more than those of the bison (`GRADE`). While
    # the figures are apart each gets its own (runner: as his run loop, the first frames; then
    # down to the one of the bison, which both share once they touch).
    # Measured inside the figures (mean of each channel): the take is redder than the loops.
    bison_gain=1.2,
    runner_gain={0: 1.55, 1: 1.55, 2: 1.55, 3: 1.55, 4: 1.5, 5: 1.42, 6: 1.32},
    warmth=-0.03,
    columns=5,
)

SKY_WIDTH = 2048
# The ground of the panorama (8192 px wide, it already tiles) at this width in the full quality.
GROUND_WIDTH = 5120
PANORAMA_HORIZON = 792
# Objects shot on green, kept after a look at each (see the journal): name on the sheet,
# file, height on the sheet in full quality (pixels).
# Last number: share of the height cut off the bottom (the mesa stands on a flat slab).
PROPS = (('tree', 'lointain-1', 200, 0.0), ('mesa', 'lointain-2', 140, 0.08), ('rocks', 'lointain-3', 110, 0.0), ('tuft', 'premier-plan-1', 300, 0.0), ('post', 'premier-plan-3', 300, 0.0))
# The sky is cut into planes. Rows are given as shares of the height of the horizon (0: top of
# the picture, 1: the horizon). The band of the horizon fades in between the two rows of
# BAND_TOP; a cloud whose middle is above BANK_SPLIT belongs to the high, near bank.
BAND_TOP = (0.73, 0.83)
BANK_SPLIT = 0.53
# Look of the planes: exposure, gamma, saturation, warmth (see `grade`); the ground also gets
# local contrast, (radius in pixels, amount).
SKY_GRADE = (1.45, 1.1, 1.15, 0.0)
GROUND_GRADE = (1.9, 1.06, 1.12, 0.02, (10, 0.7))
PLANE_FILES = {'sky': 'sky', 'horizon': 'horizon', 'cloudsFar': 'clouds-far', 'cloudsNear': 'clouds-near'}
SEAM = 0.14  # share of the tile width cross-faded to make the plane tile

WEBP_SPRITES = dict(quality=88, alpha_quality=92, method=6)
WEBP_SPRITES_LIGHT = dict(quality=80, alpha_quality=85, method=6)
WEBP_PLANES = dict(quality=90, method=6)
WEBP_PLANES_LIGHT = dict(quality=80, method=6)
WEBP_GROUND = dict(quality=86, method=6)
WEBP_CLOUDS = dict(quality=88, alpha_quality=90, method=6)
WEBP_CLOUDS_LIGHT = dict(quality=80, alpha_quality=85, method=6)

PAD = 2  # transparent pixels around each frame of a sheet

# A frame of a loop hands over to a clip when their silhouettes, laid on each other, differ
# by less than this (mean squared difference of the alphas).
JOIN_ERROR = 0.012
WEBP_CLIPS = dict(quality=84, alpha_quality=88, method=6)
WEBP_IMPACT = dict(quality=82, alpha_quality=86, method=6)


def log(text):
    sys.stdout.write(text + '\n')


# --------------------------------------------------------------------------------------
# Chroma key
# --------------------------------------------------------------------------------------

def backing_of(bgr):
    """Colour of the green backing: median of the border of the picture (BGR, 0..1)."""
    edge = np.concatenate([bgr[:12].reshape(-1, 3), bgr[:, :12].reshape(-1, 3), bgr[:, -12:].reshape(-1, 3)])
    return np.median(edge.astype(np.float32), axis=0) / 255.0


def matte(bgr, backing=None, open_gaps=False):
    """Alpha of a green-screen picture (float32, 0..1) and the linear estimate used to un-mix.
    `open_gaps`: a small hole that shows the backing itself (between an arm and the body, between
    two figures) stays open; only the holes a green reflection opens are closed."""
    f = bgr.astype(np.float32) / 255.0
    backing = backing_of(bgr) if backing is None else backing
    excess = f[..., 1] - np.maximum(f[..., 0], f[..., 2])
    reference = max(1e-3, float(backing[1] - max(backing[0], backing[2])))
    share = excess / reference
    alpha = 1.0 - np.clip((share - KEY_LOW) / (KEY_HIGH - KEY_LOW), 0.0, 1.0)
    # Close the small holes a green reflection can open inside the figure.
    solid = (alpha > 0.5).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(1 - solid, connectivity=4)
    small = np.zeros(count, dtype=bool)
    small[1:] = stats[1:, cv2.CC_STAT_AREA] < HOLE_MAX_AREA
    if open_gaps:
        # Mean green excess of each hole: a reflection is a tint, a gap is the backing (about 0.9).
        mean_share = np.bincount(labels.ravel(), weights=share.ravel(), minlength=count) / np.maximum(1, np.bincount(labels.ravel(), minlength=count))
        small &= mean_share < OPEN_GAP_SHARE
    alpha = np.where(small[labels], 1.0, alpha).astype(np.float32)
    # Specks of the backing left alone far from the figure.
    count, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 0.05).astype(np.uint8), connectivity=8)
    keep = np.zeros(count, dtype=bool)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] >= 1500
    alpha = np.where(keep[labels], alpha, 0.0).astype(np.float32)
    linear = 1.0 - np.clip(share, 0.0, 1.0)
    return alpha, linear, backing


def key(bgr, backing=None, grade=(1.0, 0.0), open_gaps=False):
    """Keyed picture: premultiplied RGBA, float32 0..1 (R, G, B, A order). `grade`: (gain,
    warmth), the gain may be a picture of gains (one per pixel)."""
    alpha, linear, backing = matte(bgr, backing, open_gaps)
    f = bgr.astype(np.float32) / 255.0
    # Un-mix the edge pixels: observed = a * figure + (1 - a) * backing.
    a = np.maximum(linear, 0.12)[..., None]
    colour = np.clip((f - (1.0 - a) * backing[None, None, :]) / a, 0.0, 1.0)
    b, g, r = colour[..., 0], colour[..., 1], colour[..., 2]
    # Spill: green never above blue nor above SPILL_RED of the red. Greys, browns, skin and
    # the amber piping pass untouched; the olive cast of the black suit and the yellow-green
    # rim of the wool go back to black and to amber.
    # The rim of the figure took the most of the green light: a stricter limit there.
    rim = cv2.GaussianBlur(alpha, (0, 0), 2.5)
    rim = np.clip((1.0 - rim) * 2.5, 0.0, 1.0)
    limit = SPILL_RED + (SPILL_RED_RIM - SPILL_RED) * rim
    g = np.minimum(g, np.maximum(b, limit * r))
    if open_gaps:
        # The take has purple in its shadows (a far leg, the black suit: the generator's own
        # despill, already in the source pixels). Nothing in these figures is purple: where blue
        # stands above green, the colour goes to the dark brown of the loops at the same light.
        light = 0.299 * r + 0.587 * g + 0.114 * b
        purple = np.clip((b - g) / (np.maximum(r, b) + 1e-3) * 3.0, 0.0, 1.0)
        r, g, b = (c + (light * tone - c) * purple for c, tone in ((r, 1.22), (g, 0.94), (b, 0.74)))
    gain, warmth = grade
    r = np.clip(r * gain * (1.0 + warmth), 0.0, 1.0)
    g = np.clip(g * gain, 0.0, 1.0)
    b = np.clip(b * gain * (1.0 - 2.0 * warmth), 0.0, 1.0)
    out = np.stack([r * alpha, g * alpha, b * alpha, alpha], axis=-1)
    return out.astype(np.float32)


def source(src, name, extension):
    """Path of a raw file: in the second or third delivery for the files taken from them."""
    if name in FROM_V3:
        return os.path.join(src, 'v3', name + extension)
    return os.path.join(src, 'v2', name + extension) if name in FROM_V2 else os.path.join(src, name + extension)


def read_video(path):
    capture = cv2.VideoCapture(path)
    frames = []
    while True:
        ok, frame = capture.read()
        if not ok:
            break
        frames.append(frame)
    capture.release()
    if not frames:
        raise SystemExit(f'cannot read {path}')
    return frames


def shift(image, dx, dy):
    """Whole-pixel translation, transparent outside."""
    h, w = image.shape[:2]
    out = np.zeros_like(image)
    xs, xd = (0, dx) if dx >= 0 else (-dx, 0)
    ys, yd = (0, dy) if dy >= 0 else (-dy, 0)
    ww, hh = w - abs(dx), h - abs(dy)
    if ww > 0 and hh > 0:
        out[yd:yd + hh, xd:xd + ww] = image[ys:ys + hh, xs:xs + ww]
    return out


def scaled(image, scale):
    """Premultiplied RGBA resized by area averaging."""
    h, w = image.shape[:2]
    size = (max(1, round(w * scale)), max(1, round(h * scale)))
    return cv2.resize(image, size, interpolation=cv2.INTER_AREA)


def to_pil(premultiplied):
    alpha = premultiplied[..., 3:4]
    colour = np.where(alpha > 1e-4, premultiplied[..., :3] / np.maximum(alpha, 1e-4), 0.0)
    rgba = np.concatenate([np.clip(colour, 0, 1), np.clip(alpha, 0, 1)], axis=-1)
    return Image.fromarray((rgba * 255.0 + 0.5).astype(np.uint8), 'RGBA')


def circular_smooth(values, radius):
    values = np.asarray(values, dtype=np.float64)
    n = len(values)
    out = np.zeros(n)
    for i in range(n):
        window = [values[(i + k) % n] for k in range(-radius, radius + 1)]
        out[i] = float(np.mean(window))
    return out


# --------------------------------------------------------------------------------------
# Loops
# --------------------------------------------------------------------------------------

def ground_row(alpha, min_width=6):
    """Lowest row where the figure really is (at least `min_width` opaque pixels)."""
    rows = (alpha > 0.5).sum(axis=1)
    hit = np.nonzero(rows >= min_width)[0]
    return int(hit.max()) if len(hit) else alpha.shape[0] - 1


def top_row(alpha, min_width=6):
    rows = (alpha > 0.5).sum(axis=1)
    hit = np.nonzero(rows >= min_width)[0]
    return int(hit.min()) if len(hit) else 0


def best_loop(alphas, lengths):
    """Start and length of the segment whose end joins its start best: the picture after the
    last frame must look like the first one, and the one before the first like the last. A
    segment never holds a hitch of the footage (two frames in a row that differ far more than
    the others do: a generated video sometimes jumps from one pose to another)."""
    small = np.array([cv2.resize(a, (240, 135), interpolation=cv2.INTER_AREA) for a in alphas]).reshape(len(alphas), -1)
    steps = np.array([np.abs(small[i] - small[i + 1]).mean() for i in range(len(alphas) - 1)])
    hitches = [int(i) for i in np.nonzero(steps > 1.7 * np.median(steps))[0]]
    if hitches:
        log(f'footage jumps after frame(s) {hitches}: no loop is cut across them')
    best = None
    for length in range(lengths[0], lengths[1] + 1):
        for start in range(1, len(alphas) - length - 1):
            if any(start - 1 <= hitch <= start + length for hitch in hitches):
                continue
            join = np.abs(small[start] - small[start + length]).mean()
            before = np.abs(small[start - 1] - small[start + length - 1]).mean()
            after = np.abs(small[start + 1] - small[start + length + 1]).mean()
            score = join + 0.5 * (before + after)
            if best is None or score < best[0]:
                best = (score, start, length)
    return best


def stance_speed(alphas, grounds, band=28):
    """Source pixels per source frame that a foot on the ground goes back: the shift that best
    matches the occupancy of the ground band from one frame to the next (median over frames)."""
    profiles = []
    for alpha, ground in zip(alphas, grounds):
        profiles.append((alpha[max(0, ground - band):ground + 1] > 0.5).sum(axis=0).astype(np.float32))
    shifts = []
    for a, b in zip(profiles[:-1], profiles[1:]):
        if a.sum() < 40 or b.sum() < 40:
            continue
        scores = [float((a[s:] * b[:len(b) - s]).sum()) for s in range(0, 120)]
        best = int(np.argmax(scores))
        if scores[best] > 0.35 * min(float((a * a).sum()), float((b * b).sum())):
            shifts.append(best)
    return float(np.median(shifts)) if shifts else 0.0


def contacts_of(alpha, ground, band, scale, x0):
    """Where the figure touches the ground in a frame: [centre, half width] in sheet pixels."""
    columns = (alpha[max(0, ground - band):ground + 1] > 0.5).any(axis=0)
    xs = np.nonzero(columns)[0]
    spans = []
    if len(xs):
        start = prev = int(xs[0])
        for x in xs[1:]:
            x = int(x)
            if x - prev > 14:
                spans.append((start, prev))
                start = x
            prev = x
        spans.append((start, prev))
    return [[round(((a + b) / 2 - x0) * scale, 1), round(max(4, (b - a) / 2) * scale, 1)] for a, b in spans if b - a >= 6]


def build_loop(name, frames, picks, anchor_x, ground_y, scale, check, label, lows=None):
    """Keys the chosen frames, pins them (`anchor_x[i]`, `ground_y[i]` are where the body and
    the ground are in source frame i), crops them all to one box. Returns the scaled frames
    (full quality) and the geometry of the cell."""
    backing = np.median([backing_of(frames[i]) for i in picks], axis=0)
    ref_x = int(round(float(np.median([anchor_x[i] for i in picks]))))
    ref_y = int(round(float(np.max([ground_y[i] for i in picks]))))
    keyed = []
    for i in picks:
        dx = ref_x - int(round(anchor_x[i]))
        dy = ref_y - int(round(ground_y[i]))
        keyed.append(shift(key(frames[i], backing, GRADE[name]), dx, dy))
    union = np.max([k[..., 3] for k in keyed], axis=0) > 0.02
    ys, xs = np.nonzero(union)
    x0, x1, y0 = int(xs.min()) - 4, int(xs.max()) + 5, int(ys.min()) - 4
    # Down to the ground line, or lower when a near hoof lands under it.
    y1 = max(ref_y, int(ys.max())) + 1 + 4
    x0, y0 = max(0, x0), max(0, y0)
    # A ground below the picture (feet cut by the frame): pad with transparency.
    out = []
    for k in keyed:
        crop = k[y0:min(y1, k.shape[0]), x0:x1]
        if y1 > k.shape[0]:
            crop = np.concatenate([crop, np.zeros((y1 - k.shape[0], crop.shape[1], 4), np.float32)], axis=0)
        out.append(crop)
    geometry = dict(x0=x0, y0=y0, ref_x=ref_x, ref_y=ref_y, source_w=x1 - x0, source_h=y1 - y0)
    if lows is None:
        contacts = [contacts_of(k[..., 3], min(ref_y, k.shape[0] - 1), 14, scale, x0) for k in keyed]
    else:
        # `lows[i]`: the row of the foot on the ground in source frame i, or None in the air.
        contacts = [[] if lows[i] is None else contacts_of(k[..., 3], lows[i], 14, scale, x0) for i, k in zip(picks, keyed)]
    # The silhouettes as they are placed in the loop: the transitions are laid on them.
    geometry['placed'] = [(k[..., 3] * 255.0 + 0.5).astype(np.uint8) for k in keyed]
    log(f'{label}: {len(picks)} frames, source box {x1 - x0} x {y1 - y0} at ({x0}, {y0}), ground row {ref_y}, body column {ref_x}')
    return out, geometry, contacts


def sheet_of(frames, columns):
    """Lays frames (PIL RGBA, same size) on a grid with a transparent margin around each."""
    w, h = frames[0].size
    rows = (len(frames) + columns - 1) // columns
    cell_w, cell_h = w + 2 * PAD, h + 2 * PAD
    sheet = Image.new('RGBA', (columns * cell_w, rows * cell_h), (0, 0, 0, 0))
    for i, frame in enumerate(frames):
        sheet.paste(frame, ((i % columns) * cell_w + PAD, (i // columns) * cell_h + PAD))
    return sheet, cell_w, cell_h


def save_webp(image, path, options):
    image.save(path, 'WEBP', **options)
    return os.path.getsize(path)


def verify_alpha(path):
    with Image.open(path) as image:
        image.load()
        if image.mode != 'RGBA':
            raise SystemExit(f'{path}: transparency lost (mode {image.mode})')
        low, high = image.getchannel('A').getextrema()
        if low != 0 or high < 250:
            raise SystemExit(f'{path}: suspicious alpha range {low}..{high}')


def on_background(image, colour):
    base = Image.new('RGBA', image.size, colour + (255,))
    base.alpha_composite(image)
    return base.convert('RGB')


def contact_sheet(frames, columns, colour, ground=None):
    w, h = frames[0].size
    rows = (len(frames) + columns - 1) // columns
    sheet = Image.new('RGB', (columns * w, rows * h), colour)
    for i, frame in enumerate(frames):
        tile = on_background(frame, colour) if frame.mode == 'RGBA' else frame
        if ground is not None:
            pixels = np.array(tile)
            pixels[ground, ::3] = (255, 0, 255)
            tile = Image.fromarray(pixels)
        sheet.paste(tile, ((i % columns) * w, (i // columns) * h))
    return sheet


# --------------------------------------------------------------------------------------
# Figures
# --------------------------------------------------------------------------------------

def helmet_column(alpha):
    """Runner: column of the centre of the helmet (the top sixth of the figure)."""
    top = top_row(alpha)
    bottom = ground_row(alpha)
    band = alpha[top:top + max(8, (bottom - top) // 6)]
    weight = band.sum(axis=0)
    return float((weight * np.arange(len(weight))).sum() / max(1e-6, weight.sum()))


def trunk_column(alpha):
    """Bison: column of the centre of the trunk (everything above the legs)."""
    top = top_row(alpha)
    bottom = ground_row(alpha)
    band = alpha[top:top + int((bottom - top) * 0.58)]
    weight = band.sum(axis=0)
    return float((weight * np.arange(len(weight))).sum() / max(1e-6, weight.sum()))


def process_runner(src, check):
    """The run with whole soles (second delivery). One step is kept: the silhouette of a step
    repeats (the footage is slow, the game plays it at the speed of the ground). The helmet is
    pinned on a column. The camera is a little ahead of him: his planted foot lands low in the
    picture and rises as it goes back; the ground line is where it is under his body (the
    median of the stance), the landing dips a few pixels under it, as perspective asks."""
    frames = read_video(source(src, 'coureur-course', '.mp4'))
    alphas = [matte(f)[0] for f in frames]
    score, start, length = best_loop(alphas, RUNNER_LOOP_RANGE)
    small = np.array([cv2.resize(a, (240, 135), interpolation=cv2.INTER_AREA) for a in alphas]).reshape(len(alphas), -1)
    typical = float(np.median([np.abs(small[i] - small[i + 1]).mean() for i in range(len(alphas) - 1)]))
    log(f'runner: best loop starts at frame {start}, {length} frames ({length / FPS:.3f} s), join score {score:.4f} (two frames in a row score about {2 * typical:.4f})')
    picks = list(range(start, start + length))
    anchor_x = {i: helmet_column(alphas[i]) for i in range(len(frames))}
    rows = {i: ground_row(alphas[i]) for i in picks + [start + length]}
    lowest = max(rows.values())
    # A foot is on the ground while the lowest point of the figure is near the lowest it ever is.
    lows = {i: (rows[i] if rows[i] >= lowest - 48 else None) for i in rows}
    stance = [rows[i] for i in picks if lows[i] is not None]
    ground = int(round(float(np.median(stance))))
    ground_y = {i: ground for i in range(len(frames))}
    # Ground a planted foot covers: the middle of its contact, followed through each stance.
    steps = []
    centres = {}
    for i in picks + [start + length]:
        if lows[i] is None:
            continue
        columns = np.nonzero((alphas[i][lows[i] - 10:lows[i] + 1] > 0.5).any(axis=0))[0]
        centres[i] = float(columns.max())
    steps = [centres[i] - centres[i + 1] for i in picks if i in centres and i + 1 in centres and 0 < centres[i] - centres[i + 1] < 60]
    speed = float(np.median(steps))
    out, geometry, contacts = build_loop('coureur-course', frames, picks, anchor_x, ground_y, RUNNER_SCALE, check, 'runner', lows)
    log(f'runner: {len(stance)} frames of the step have a foot on the ground, between rows {min(stance)} and {max(stance)}; ground line {ground}')
    log(f'runner: a foot on the ground goes back {speed:.1f} source px per frame ({len(steps)} measures) -> {speed * length:.0f} px per loop')
    return dict(frames=out, geometry=geometry, contacts=contacts, start=start, length=length, step=1, ground_per_loop=speed * length, drift=[anchor_x[i] for i in picks])


def gait_period(small, shortest=8, longest=48):
    """Frames of one stride: the lag at which the silhouettes repeat best."""
    count = len(small)
    scores = {lag: float(np.mean([np.abs(small[i] - small[i + lag]).mean() for i in range(count - lag)])) for lag in range(shortest, min(longest, count - 2) + 1)}
    return min(scores, key=scores.get), scores


def hooves(alpha, floor, reach=52):
    """Hooves near the ground in a frame: (left, right, bottom row) of the tip of each."""
    top = floor - reach
    band = (alpha[top:floor + 9] > 0.5).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(band, connectivity=8)
    found = []
    for k in range(1, count):
        if stats[k, cv2.CC_STAT_AREA] < 150:
            continue
        ys, xs = np.nonzero(labels == k)
        bottom = int(ys.max())
        tip = xs[ys >= bottom - 5]
        found.append((int(tip.min()), int(tip.max()), bottom + top))
    return sorted(found)


def hoof_speed(alphas, floor, planted):
    """Source pixels per source frame a planted hoof goes back, one measure per hoof and per
    pair of frames: the shift that best lays the patch of the hoof on the next frame."""
    measures = []
    for i in range(len(alphas) - 1):
        after = hooves(alphas[i + 1], floor)
        for left, right, bottom in hooves(alphas[i], floor):
            if bottom < planted:
                continue
            centre = (left + right) / 2
            if not any(60 < centre - (l2 + r2) / 2 < 150 and abs(b2 - bottom) <= 4 for l2, r2, b2 in after):
                continue
            x0, y0 = int(centre) - 70, bottom - 20
            patch = alphas[i][y0:bottom + 3, x0:x0 + 140]
            errors = []
            for s in range(60, 150):
                other = alphas[i + 1][y0:bottom + 3, x0 - s:x0 - s + 140]
                errors.append(float(np.abs(patch - other).mean()) if other.shape == patch.shape else 9.0)
            k = int(np.argmin(errors))
            if errors[k] > 0.2 or k == 0 or k == len(errors) - 1:
                continue
            a, b, c = errors[k - 1], errors[k], errors[k + 1]
            measures.append(60 + k + (0.5 * (a - c) / (a - 2 * b + c) if a - 2 * b + c > 1e-9 else 0.0))
    return measures


def muzzle_of(alpha, ground):
    """Bison, head low: where its breath comes out. The foremost point of the lower half of
    the figure is its brow; the nostril is just behind and at the bottom of the head, which is
    the lowest thing in the columns right behind the brow. Source pixels (x, y)."""
    top = top_row(alpha)
    rows = slice(top + int((ground - top) * 0.5), ground - 70)
    solid = alpha[rows] > 0.5
    front = int(np.nonzero(solid.any(axis=0))[0].max())
    under = np.nonzero(solid[:, front - 150:front - 95].any(axis=1))[0]
    return front - 108, rows.start + int(under.max()) - 22


def process_bison(src, check):
    """The charge: a gallop filmed in place by a camera that follows the animal at a constant
    speed. The video holds several strides; ONE whole stride is kept, the one whose end joins
    its start best. Nothing is shifted: in the footage the planted hooves already go back at a
    constant speed (measured below), so pinning the trunk — which rocks and surges within a
    stride, as it does in a real gallop — would make them slide."""
    frames = read_video(os.path.join(src, 'taureau-galop.mp4'))
    alphas = [matte(f)[0] for f in frames]
    count = len(frames)
    small = np.array([cv2.resize(a, (240, 135), interpolation=cv2.INTER_AREA) for a in alphas]).reshape(count, -1)
    typical = float(np.median([np.abs(small[i] - small[i + 1]).mean() for i in range(count - 1)]))
    period, scores = gait_period(small)
    log(f'bison: {count} frames; one stride of the gallop is {period} frames ({period / FPS:.3f} s): silhouettes {period} frames apart differ by {scores[period]:.4f} (frame to frame {typical:.4f})')
    # Start of the loop: the best join; frames repeated by the encoder are not a start.
    best = None
    for strides in (1, 2):
        length = period * strides
        for start in range(1, count - length - 1):
            if np.abs(small[start] - small[start - 1]).mean() < 0.2 * typical or np.abs(small[start] - small[start + 1]).mean() < 0.2 * typical:
                continue
            join = np.abs(small[start] - small[start + length]).mean()
            before = np.abs(small[start - 1] - small[start + length - 1]).mean()
            after = np.abs(small[start + 1] - small[start + length + 1]).mean()
            score = float(join + 0.5 * (before + after))
            if strides == 1 and (best is None or score < best[0]):
                best = (score, start, length)
        if strides == 1:
            log(f'bison: best loop of one stride starts at frame {best[1]}, join score {best[0]:.4f} (two frames in a row score about {2 * typical:.4f})')
    _, start, length = best
    picks = list(range(start, start + length))
    # Ground: the lowest row a hoof reaches is the near fore hoof; the far legs land a little
    # higher in the picture (perspective). The ground line is the median of the planted hooves.
    floor = max(ground_row(a) for a in alphas)
    planted = floor - 36
    bottoms = [b for i in picks for _, _, b in hooves(alphas[i], floor) if b >= planted]
    ground = int(round(float(np.median(bottoms))))
    measures = hoof_speed(alphas, floor, planted)
    speed = float(np.median(measures))
    spread = float(np.mean(np.abs(np.array(measures) - speed))) / speed
    drift = trunk_column(alphas[start + length]) - trunk_column(alphas[start])
    anchor_x = {i: trunk_column(alphas[start]) for i in range(count)}
    ground_y = {i: ground for i in range(count)}
    out, geometry, _ = build_loop('taureau-galop', frames, picks, anchor_x, ground_y, BISON_SCALE, check, 'bison')
    contacts = [[[round(((l + r) / 2 - geometry['x0']) * BISON_SCALE, 1), round(max(8, (r - l) / 2) * BISON_SCALE, 1)] for l, r, b in hooves(alphas[i], floor) if b >= planted] for i in picks]
    muzzles = [muzzle_of(alphas[i], ground) for i in picks]
    muzzle = [[round((x - geometry['x0']) * BISON_SCALE, 1), round((y - geometry['y0']) * BISON_SCALE, 1)] for x, y in muzzles]
    log(f'bison: hooves planted between rows {min(bottoms)} and {max(bottoms)}, ground line {ground}; trunk {drift:+.1f} px after one stride (no drift to remove)')
    log(f'bison: a planted hoof goes back {speed:.1f} source px per frame ({len(measures)} measures, mean deviation {spread * 100:.1f} %) -> stride of {speed * length:.0f} px')
    after = None
    if check:
        backing = np.median([backing_of(frames[i]) for i in picks], axis=0)
        k = key(frames[start + length], backing, GRADE['taureau-galop'])
        after = k[geometry['y0']:geometry['y0'] + geometry['source_h'], geometry['x0']:geometry['x0'] + geometry['source_w']]
    return dict(frames=out, geometry=geometry, contacts=contacts, start=start, length=length, step=1, ground_per_loop=speed * length, drift=[drift], after=after, muzzle=muzzle)


def lay(reference, moving, reach=(240, 120), shrink=2):
    """Translation (dx, dy) of the silhouette `moving` that lays it best on `reference` (both
    alphas 0..1 of the same size), and the mean squared difference that is left."""
    a = cv2.resize(reference, None, fx=1 / shrink, fy=1 / shrink, interpolation=cv2.INTER_AREA)
    b = cv2.resize(moving, None, fx=1 / shrink, fy=1 / shrink, interpolation=cv2.INTER_AREA)
    rx, ry = reach[0] // shrink, reach[1] // shrink
    padded = cv2.copyMakeBorder(a, ry, ry, rx, rx, cv2.BORDER_CONSTANT, value=0)
    result = cv2.matchTemplate(padded, b, cv2.TM_SQDIFF)
    _, _, where, _ = cv2.minMaxLoc(result)
    return (where[0] - rx) * shrink, (where[1] - ry) * shrink, float(result.min()) / b.size


def process_clip(src, name, loop, loop_scale, check):
    """A filmed transition, tied to the loop of its figure. The camera follows the figure, as in
    the loops; nothing is moved inside the clip (all frames share one crop), so what the figure
    does in the frame — surge, skid, roll — is kept. Returned: the keyed frames at their sheet
    scale, and for the game: which frame of the loop each end joins and where it lies on it,
    the ground line, the front and the back of the figure frame by frame."""
    setting = CLIPS[name]
    video = read_video(source(src, setting['file'], '.mp4'))
    picks = list(setting['frames'])
    first = picks[0]
    alphas = {i: matte(video[i])[0] for i in picks}
    k = setting['to_loop']
    geometry = loop['geometry']
    placed = geometry['placed']

    def laid(i):
        """The silhouette at the size it has in the footage of the loop."""
        if k == 1.0:
            return alphas[i]
        small = cv2.resize(alphas[i], None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
        canvas = np.zeros_like(alphas[i])
        canvas[:small.shape[0], :small.shape[1]] = small
        return canvas

    # ---- Joins with the loop: (clip frame, loop frame, dx, dy, error).
    joins = []
    table = None
    if 'entries' in setting:
        candidates = list(range(setting['entries'][0], setting['entries'][1] + 1))
        silhouettes = {e: laid(e) for e in candidates}
        table = []
        for j in range(len(placed)):
            reference = placed[j].astype(np.float32) / 255.0
            table.append(min(((e, j) + lay(reference, silhouettes[e]) for e in candidates), key=lambda join: join[4]))
        best = min(join[4] for join in table)
        # A frame of the loop may hand over when a frame of the clip lies on it about as well
        # as the best pair does.
        joins = [join for join in table if join[4] <= max(1.3 * best, JOIN_ERROR)]
        log(f"{name}: the loop hands over on {len(joins)} of its {len(placed)} frames (errors {', '.join(f'{join[4]:.3f}' for join in table)})")
    else:
        silhouette = laid(setting['exit'])
        joins = [min(((setting['exit'], j) + lay(placed[j].astype(np.float32) / 255.0, silhouette) for j in range(len(placed))), key=lambda join: join[4])]
        log(f'{name}: its last frame is frame {joins[0][1]} of the loop (error {joins[0][4]:.4f}), shifted by ({joins[0][2]}, {joins[0][3]}) px')

    # ---- Ground line, frame by frame (rows of the clip's footage).
    def feet(i):
        if setting['figure'] == 'bison':
            floor = ground_row(alphas[i])
            bottoms = [b for _, _, b in hooves(alphas[i], floor) if b >= floor - 36]
            return float(np.median(bottoms)) if bottoms else float(floor)
        return float(ground_row(alphas[i]))

    moving_row = float(np.median([(geometry['ref_y'] - join[3]) / k for join in joins]))
    standing_row = float(np.median([feet(i) for i in picks if setting['standing'][0] <= i <= setting['standing'][1]]))
    moving, standing = setting['moving'], setting['standing']
    grounds = {}
    for i in picks:
        if moving[0] < standing[0]:
            t = (i - moving[1]) / (standing[0] - moving[1])
        else:
            t = (moving[0] - i) / (moving[0] - standing[1])
        grounds[i] = moving_row + (standing_row - moving_row) * float(smoothstep(t, 0.0, 1.0))
    log(f'{name}: {len(picks)} frames; ground line at row {moving_row:.0f} where it joins the loop, {standing_row:.0f} at rest')

    # ---- One crop for every frame.
    union = np.max([alphas[i] for i in picks], axis=0) > 0.02
    ys, xs = np.nonzero(union)
    x0, x1, y0 = max(0, int(xs.min()) - 4), int(xs.max()) + 5, max(0, int(ys.min()) - 4)
    y1 = min(union.shape[0], max(int(max(grounds.values())), int(ys.max())) + 1 + 4)
    scale = loop_scale * k * setting['res']
    backing = np.median([backing_of(video[i]) for i in picks], axis=0)
    frames, fronts, backs, contacts, muzzles = [], [], [], [], []
    for i in picks:
        frames.append(scaled(key(video[i], backing, GRADE[setting['file']])[y0:y1, x0:x1], scale))
        columns = np.nonzero((alphas[i] > 0.5).sum(axis=0) >= 4)[0]
        fronts.append(round((int(columns.max()) + 1 - x0) * scale, 1))
        backs.append(round((int(columns.min()) - x0) * scale, 1))
        low = ground_row(alphas[i])
        contacts.append(contacts_of(alphas[i], low, 16, scale, x0) if abs(low - grounds[i]) < 44 else [])
        if setting['figure'] == 'bison':
            try:
                x, y = muzzle_of(alphas[i], int(round(grounds[i])))
            except ValueError:
                x, y = int(columns.max()) - 108, int(round(grounds[i])) - 200
            muzzles.append([round((x - x0) * scale, 1), round((y - y0) * scale, 1)])
    # Where the left edge of a frame of the clip lies, from the left edge of the frame of the
    # loop it joins, in sheet pixels of the loop.
    lies = lambda join: round((x0 * k + join[2] - geometry['x0']) * loop_scale, 1)
    described = dict(
        zoom=round(1.0 / setting['res'], 4),
        ground=[round((grounds[i] - y0) * scale, 1) for i in picks],
        front=fronts,
        back=backs,
        contacts=contacts,
        rest=picks.index(setting['rest']),
        at=[round((i - first) / FPS, 4) for i in picks],
    )
    if muzzles:
        described['muzzle'] = muzzles
    if table is not None:
        accepted = {join[1]: join for join in joins}
        described['entry'] = [[picks.index(accepted[j][0]), lies(accepted[j])] if j in accepted else [-1, 0] for j in range(len(placed))]
    else:
        described['exit'] = [joins[0][1], lies(joins[0])]
    if check:
        # Each join: the frame of the loop (magenta) under the frame of the clip laid on it (green).
        for e, j, dx, dy, _ in joins[:: max(1, len(joins) // 3)]:
            reference = placed[j].astype(np.float32)
            over = np.zeros(reference.shape + (3,), np.float32)
            over[..., 0] = reference
            over[..., 2] = reference
            moved = shift(laid(e), dx, dy)[:reference.shape[0], :reference.shape[1]]
            over[:moved.shape[0], :moved.shape[1], 1] = moved * 255.0
            Image.fromarray(cv2.resize(over, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA).astype(np.uint8)).save(os.path.join(check, f'{name}-raccord-boucle-{j}.png'))
    return dict(frames=frames, described=described)


def figures_apart(alpha):
    """The two figures of a frame of the take when they are apart: (bison, runner) masks of the
    two largest blobs, left to right; `None` once they touch."""
    count, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 0.5).astype(np.uint8), connectivity=8)
    big = sorted((k for k in range(1, count) if stats[k, cv2.CC_STAT_AREA] > 20_000), key=lambda k: -stats[k, cv2.CC_STAT_AREA])[:2]
    if len(big) < 2:
        return None
    left, right = sorted(big, key=lambda k: stats[k, cv2.CC_STAT_LEFT])
    grow = np.ones((9, 9), np.uint8)
    return cv2.dilate((labels == left).astype(np.uint8), grow) > 0, cv2.dilate((labels == right).astype(np.uint8), grow) > 0


def ground_slide(alphas, floor):
    """Source pixels the ground goes back under the camera of the take between each frame and
    the next: the planted hooves (and, at the end, his hands and heels) are laid on the next
    frame. A frame with no good measure takes its neighbours'; the slide only lessens once the
    animal digs in, and is nil once everything stands."""
    count = len(alphas)
    measured = []
    for i in range(count - 1):
        found = []
        # While they are apart, the hooves only: his feet go back slower than the ground (he is
        # being caught up).
        apart = figures_apart(alphas[i])
        planted = alphas[i] if apart is None else alphas[i] * apart[0]
        for left, right, bottom in hooves(planted, floor):
            if bottom < floor - 9:
                continue
            centre = (left + right) // 2
            x0, y0 = centre - 50, bottom - 24
            patch = planted[y0:bottom + 3, x0:x0 + 100]
            errors = []
            for s in range(-4, 100):
                other = alphas[i + 1][y0:bottom + 3, x0 - s:x0 - s + 100]
                errors.append(float(np.abs(patch - other).mean()) if other.shape == patch.shape else 9.0)
            k = int(np.argmin(errors))
            if errors[k] < 0.1:
                found.append(k - 4)
        measured.append(float(np.median(found)) if found else np.nan)
    slide = np.array(measured + [0.0])
    known = ~np.isnan(slide)
    slide = np.interp(np.arange(count), np.nonzero(known)[0], slide[known])
    slide = np.convolve(np.pad(slide, 1, mode='edge'), np.ones(3) / 3, mode='valid')
    # Before the head meets him the gallop goes on as it is; after, the animal only slows.
    start = int(np.argmax(slide[:16]))
    slide[start:] = np.minimum.accumulate(slide[start:])
    slide[:start] = slide[start]
    slide[slide < 0.75] = 0.0
    slide[int(np.argmax(slide == 0.0)):] = 0.0
    return slide


def grown_apart(keyed, apart, ground, frame):
    """A frame of the take where the figures are still apart, each scaled from the scale of its
    own loop (`IMPACT['fit']`) towards the shared one, about the point of its ground line on the
    side of the other (the muzzle of the bison, the back of the runner): the gap between them is
    kept, and the sizes meet the shared scale by the frame `IMPACT['grow']`."""
    u = float(smoothstep(frame / IMPACT['grow'], 0.0, 1.0))
    bison_mask, runner_mask = apart
    # Every pixel to the nearer figure.
    to_bison = cv2.distanceTransform((~bison_mask).astype(np.uint8), cv2.DIST_L2, 3)
    to_runner = cv2.distanceTransform((~runner_mask).astype(np.uint8), cv2.DIST_L2, 3)
    near_bison = to_bison <= to_runner
    out = np.zeros_like(keyed)
    h, w = keyed.shape[:2]
    for mask, name in ((near_bison, 'bison'), (~near_bison, 'runner')):
        part = keyed * mask[..., None]
        columns = np.nonzero((part[..., 3] > 0.5).any(axis=0))[0]
        pivot = (float(columns.max()) if name == 'bison' else float(columns.min()), ground)
        f = IMPACT['fit'][name] / IMPACT['scale'] * (1 - u) + u
        matrix = np.float32([[f, 0, pivot[0] * (1 - f)], [0, f, pivot[1] * (1 - f)]])
        moved = cv2.warpAffine(part, matrix, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        # The runner over the bison (premultiplied).
        out = moved + out * (1 - moved[..., 3:4]) if name == 'runner' else moved
    return out


def process_impact(src, loops, check):
    """The end of a round in one take. Keyed with its gaps kept open (green between his arm and
    his body, between his legs and the head of the bison, stays transparent), at one scale, on
    the ground line of the loops. Returned for the game: how each loop hands over to the first
    frames (for each frame of each loop: how well it lies on the figure of the take and where),
    the ground the camera of the take passes over, frame by frame (the game moves its own ground
    by as much, so the hooves stay planted), the frame of the blow and the frame where all stands."""
    setting = IMPACT
    video = read_video(source(src, setting['file'], '.mp4'))
    picks = list(setting['frames'])
    alphas = [matte(frame, None, True)[0] for frame in video]
    floor = max(ground_row(a) for a in alphas[:48])
    # Ground line: where the planted hooves are (the near fore hoof lands a little lower, the far
    # legs a little higher, as in the loop).
    bottoms = [b for a in alphas[:48] for _, _, b in hooves(a, floor) if b >= floor - 9]
    ground = float(np.median(bottoms))
    slide = ground_slide(alphas, floor)
    rest_frame = int(np.argmax(slide == 0.0))
    log(f'impact: {len(video)} frames, ground line at row {ground:.0f}; the ground goes back {slide[0]:.0f} px a frame at first, stops after frame {rest_frame}')
    s = setting['scale']
    res = setting['res']
    union = np.max([alphas[i] for i in picks], axis=0) > 0.02
    ys, xs = np.nonzero(union)
    x0, x1, y0 = max(0, int(xs.min()) - 4), min(union.shape[1], int(xs.max()) + 5), max(0, int(ys.min()) - 4)
    y1 = min(union.shape[0], max(int(round(ground)), int(ys.max())) + 1 + 4)
    backing = np.median([backing_of(video[i]) for i in picks], axis=0)

    # ---- Keyed frames: while they are apart, each figure its own gain and its own scale.
    frames, contacts = [], []
    for i in picks:
        gain = setting['bison_gain']
        apart = figures_apart(alphas[i])
        if i in setting['runner_gain'] and apart is not None:
            mask = cv2.GaussianBlur(apart[1].astype(np.float32), (0, 0), 4)
            gain = setting['bison_gain'] + (setting['runner_gain'][i] - setting['bison_gain']) * mask
        keyed = key(video[i], backing, (gain, setting['warmth']), True)
        if i < setting['grow'] and apart is not None:
            keyed = grown_apart(keyed, apart, ground, i)
            alphas[i] = keyed[..., 3]
        frames.append(scaled(keyed[y0:y1, x0:x1], s * res))
        contacts.append(contacts_of(alphas[i], int(round(ground)), 16, s * res, x0))

    # ---- Hand-over from the loops: each figure of an early frame laid on each frame of its loop.
    def sheet_alpha(frame, scale):
        return scaled(frame, scale)[..., 3]

    tables = []
    for e in range(setting['entries'][0], setting['entries'][1] + 1):
        apart = figures_apart(alphas[e])
        if apart is None:
            raise SystemExit(f'impact: the figures touch in frame {e}, it cannot take over from the loops')
        entry = {'frame': picks.index(e)}
        for name, mask in (('bison', apart[0]), ('runner', apart[1])):
            loop, loop_scale = loops[name]
            figure = cv2.resize((alphas[e] * mask)[y0:y1, x0:x1], None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
            fy, fx = np.nonzero(figure > 0.02)
            cx0, cy0 = int(fx.min()), int(fy.min())
            cut = figure[cy0:int(fy.max()) + 1, cx0:int(fx.max()) + 1]
            clip_ground = (ground - y0) * s
            geometry = loop['geometry']
            loop_ground = (geometry['ref_y'] - geometry['y0']) * loop_scale
            rows = []
            for frame in loop['frames']:
                reference = sheet_alpha(frame, loop_scale)
                top = int(round(cy0 + loop_ground - clip_ground))
                pad_x, pad_y = cut.shape[1], cut.shape[0] + 8
                padded = cv2.copyMakeBorder(reference, pad_y, pad_y, pad_x, pad_x, cv2.BORDER_CONSTANT, value=0)
                band = padded[top + pad_y - 3:top + pad_y + cut.shape[0] + 3]
                result = cv2.matchTemplate(band, cut, cv2.TM_SQDIFF)
                value, _, where, _ = cv2.minMaxLoc(result)
                error = value / max(1.0, float(cut.sum() + reference.sum()))
                rows.append([round(error, 4), round(where[0] - pad_x - cx0, 1)])
            entry[name] = rows
        tables.append(entry)
        best = {name: min(range(len(entry[name])), key=lambda j: entry[name][j][0]) for name in ('bison', 'runner')}
        log(f"impact: frame {e} lies best on frame {best['bison']} of the gallop (error {entry['bison'][best['bison']][0]:.3f}) and frame {best['runner']} of the run (error {entry['runner'][best['runner']][0]:.3f})")

    # ---- Where the bison breathes once it stands (last frame), sheet pixels of the take.
    last = picks[-1]
    apart = figures_apart(alphas[last])
    bison_alpha = alphas[last] * apart[0] if apart is not None else alphas[last]
    mx, my = muzzle_of(bison_alpha, int(round(ground)))
    track = np.concatenate([[0.0], np.cumsum(slide[:-1])])
    described = dict(
        zoom=round(1.0 / res, 4),
        ground=round((ground - y0) * s * res, 1),
        contacts=contacts,
        at=[round(i / FPS, 4) for i in picks],
        # Ground passed under the camera of the take since its first frame, loop pixels.
        track=[round(float(track[i]) * s, 1) for i in picks],
        contact=picks.index(setting['contact']),
        rest=min(range(len(picks)), key=lambda n: abs(picks[n] - rest_frame)),
        muzzle=[round((mx - x0) * s * res, 1), round((my - y0) * s * res, 1)],
        entries=tables,
    )
    if check:
        for tag, colour in (('noir', (0, 0, 0)), ('clair', (214, 208, 196))):
            tiles = []
            for frame in frames:
                tile = np.array(on_background(to_pil(frame), colour))
                tile[min(tile.shape[0] - 1, int(round(described['ground']))), ::3] = (255, 0, 255)
                tiles.append(Image.fromarray(tile))
            contact_sheet(tiles, 7, colour).save(os.path.join(check, f'impact-sequence-{tag}.jpg'), quality=88)
        # The blow, at full size: the gaps between the two figures.
        for i in (setting['contact'], setting['contact'] + 3, 12, 16):
            full = key(video[i], backing, (setting['bison_gain'], setting['warmth']), True)[y0:y1, x0:x1]
            for tag, colour in (('noir', (0, 0, 0)), ('clair', (214, 208, 196))):
                on_background(to_pil(full), colour).save(os.path.join(check, f'impact-{i}-{tag}.jpg'), quality=90)
    return dict(frames=frames, described=described)


def process_still(src, name, to_video):
    bgr = cv2.imread(source(src, name, '.png'), cv2.IMREAD_COLOR)
    if bgr is None:
        raise SystemExit(f'cannot read {name}.png')
    keyed = key(bgr, None, GRADE[name])
    alpha = keyed[..., 3]
    ground = ground_row(alpha, 10)
    ys, xs = np.nonzero(alpha > 0.02)
    x0, x1, y0 = max(0, int(xs.min()) - 6), int(xs.max()) + 7, max(0, int(ys.min()) - 6)
    crop = keyed[y0:ground + 1 + 6, x0:x1]
    contacts = contacts_of(alpha, ground, 22, 1.0, x0)
    weight = alpha.sum(axis=0)
    centre = float((weight * np.arange(len(weight))).sum() / weight.sum()) - x0
    log(f'{name}: box {x1 - x0} x {ground + 7 - y0}, ground row {ground}')
    return dict(image=crop, to_video=to_video, ground=ground - y0, contacts=contacts, centre=centre)


# --------------------------------------------------------------------------------------
# Backdrop
# --------------------------------------------------------------------------------------

def tileable(image, seam):
    """Cross-fades the right end of the picture into its left end: the result tiles."""
    h, w = image.shape[:2]
    overlap = int(w * seam)
    ramp = np.linspace(0.0, 1.0, overlap, dtype=np.float32)
    ramp = (ramp * ramp * (3 - 2 * ramp))[None, :, None]
    out = image[:, :w - overlap].astype(np.float32).copy()
    out[:, :overlap] = image[:, :overlap] * ramp + image[:, w - overlap:] * (1 - ramp)
    return out


def find_horizon(bgr):
    """Row of the horizon: where the brightness drops the most, going down."""
    h = bgr.shape[0]
    luma = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32).mean(axis=1)
    smooth = cv2.GaussianBlur(luma[:, None], (1, 0), 6)[:, 0]
    drop = smooth[:-24] - smooth[24:]
    return int(np.argmax(drop[h // 3:h * 3 // 4]) + h // 3 + 12)


def smoothstep(x, low, high):
    t = np.clip((np.asarray(x, np.float32) - low) / (high - low), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def luminance(bgr):
    return bgr[..., 0] * 0.114 + bgr[..., 1] * 0.587 + bgr[..., 2] * 0.299


def blur_wrapped(image, sigma_x, sigma_y):
    """Gaussian blur of a picture that tiles horizontally: the blur goes around its ends."""
    pad = int(sigma_x * 3) + 1
    wide = np.concatenate([image[:, -pad:], image, image[:, :pad]], axis=1)
    return cv2.GaussianBlur(wide, (0, 0), sigmaX=max(sigma_x, 0.01), sigmaY=max(sigma_y, 0.01), borderType=cv2.BORDER_REPLICATE)[:, pad:-pad]


def grade(bgr, gain, gamma, saturation, warmth, contrast=None):
    """The look of a plane, the same for everything in it: exposure with a soft shoulder (the
    blacks open, the amber of the horizon does not burn), a little more colour, and for the
    ground some local contrast, so that stones and tufts still read on a phone in daylight.
    BGR float 0..255 in and out."""
    x = np.clip(bgr.astype(np.float32) / 255.0, 0.0, 1.0)
    if contrast is not None:
        radius, amount = contrast
        x = np.clip(x + (x - cv2.GaussianBlur(x, (0, 0), radius)) * amount, 0.0, 1.0)
    y = (1.0 - np.exp(-gain * x)) ** gamma
    grey = luminance(y)[..., None]
    y = grey + (y - grey) * saturation
    y[..., 2] *= 1.0 + warmth
    y[..., 0] *= 1.0 - 2.0 * warmth
    return np.clip(y, 0.0, 1.0) * 255.0


def open_sky(sky, blocks=16):
    """The sky as it would be with no cloud in it: a smooth field, bright towards the horizon.
    On each row of each block of columns the open sky is what is neither the dark body of a
    cloud nor its lit rim (the pixels around the 80th percentile of brightness); the rows a
    bank of clouds fills are bridged from the rows above and below."""
    h, w = sky.shape[:2]
    width = w // blocks
    light = luminance(sky)
    profile = np.zeros((h, blocks, 3), np.float32)
    rows = np.arange(h)
    for k in range(blocks):
        part = sky[:, k * width:(k + 1) * width]
        level = light[:, k * width:(k + 1) * width]
        low = np.percentile(level, 70, axis=1)[:, None]
        high = np.percentile(level, 90, axis=1)[:, None]
        chosen = ((level >= low) & (level <= high)).astype(np.float32)[..., None]
        colour = (part * chosen).sum(axis=1) / np.maximum(1.0, chosen.sum(axis=1))
        brightness = cv2.GaussianBlur(luminance(colour)[:, None], (1, 0), 4)[:, 0]
        # Going down, the open sky only gets brighter: a row darker than one above it is cloud.
        valid = brightness >= 0.97 * np.maximum.accumulate(brightness)
        for c in range(3):
            profile[:, k, c] = np.interp(rows, rows[valid], colour[valid, c])
    field = np.concatenate([profile[:, -2:], profile, profile[:, :2]], axis=1)
    field = cv2.resize(field, (width * (blocks + 4), h), interpolation=cv2.INTER_CUBIC)[:, width * 2 - width // 2:width * 2 - width // 2 + w]
    return blur_wrapped(field, width * 0.7, 10)


def split_sky(sky, horizon, check=None):
    """Cuts the sky (BGR float, already tiling, `horizon` its horizon row) into planes that can
    move apart: the open sky, the band of the horizon with its glow, and two banks of clouds —
    the high one, near, and the low one, far. Laid back over each other where they were, they
    give the picture back. Returns the open sky and three (alpha, top row, bottom row)."""
    h, w = sky.shape[:2]
    clear = open_sky(sky)
    # A cloud is whatever differs from the open sky behind it: darker (its body) or brighter
    # (its rim). Where it does not differ, it does not matter which of the two is shown.
    distance = np.sqrt(((sky - clear) ** 2).sum(axis=-1))
    cloud = smoothstep(distance / (luminance(clear) * 0.45 + 5.0), 0.14, 0.4)
    # Inside a cloud, the places that happen to have the colour of the sky are cloud too.
    closed = cv2.morphologyEx(cloud, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    cloud = np.clip(blur_wrapped(np.maximum(cloud, closed), 1.2, 1.2), 0.0, 1.0)
    rows = np.arange(h, dtype=np.float32)[:, None]
    # Under this line everything belongs to the band of the horizon.
    band = smoothstep(rows / horizon, BAND_TOP[0], BAND_TOP[1])
    cloud = cloud * (1.0 - band)
    # Which bank a cloud belongs to: whole clouds, by where their middle is.
    count, labels, stats, centroids = cv2.connectedComponentsWithStats((cloud > 0.4).astype(np.uint8), connectivity=8)
    split = BANK_SPLIT * horizon
    reach = 0.07 * horizon
    near = np.zeros((h, w), np.float32)
    known = np.zeros((h, w), np.float32)
    by_row = 1.0 - smoothstep(rows, split - reach, split + reach)
    for k in range(1, count):
        area = stats[k, cv2.CC_STAT_AREA]
        if area < 30:
            continue
        top = stats[k, cv2.CC_STAT_TOP]
        bottom = top + stats[k, cv2.CC_STAT_HEIGHT]
        inside = labels == k
        if top < split - 2 * reach and bottom > split + 2 * reach:
            # A mass that reaches from the high bank into the low one is cut along the line.
            near[inside] = np.broadcast_to(by_row, (h, w))[inside]
        else:
            near[inside] = 1.0 if centroids[k][1] < split else 0.0
        known[inside] = 1.0
    # The soft edges follow the cloud they are the edge of.
    spread = blur_wrapped(known, 5, 5)
    near = np.where(spread > 1e-3, blur_wrapped(near * known, 5, 5) / np.maximum(spread, 1e-3), np.broadcast_to(by_row, (h, w)))
    near_alpha = cloud * near
    far_alpha = cloud * (1.0 - near)
    # The band of the horizon: opaque, fading in at its top.
    band_alpha = np.broadcast_to(band, (h, w)).astype(np.float32)

    def extent(alpha):
        hit = np.nonzero((alpha > 0.002).any(axis=1))[0]
        return max(0, int(hit.min()) - 2), min(h, int(hit.max()) + 3)

    planes = {'cloudsNear': (near_alpha,) + extent(near_alpha), 'cloudsFar': (far_alpha,) + extent(far_alpha), 'horizon': (band_alpha,) + extent(band_alpha)}
    if check:
        back = clear.copy()
        for name in ('horizon', 'cloudsFar', 'cloudsNear'):
            alpha = planes[name][0][..., None]
            back = back * (1 - alpha) + sky * alpha
        error = np.abs(back - sky).mean()
        log(f'backdrop: planes laid back give the sky within {error:.2f} levels on average')
        lifted = lambda picture: np.clip(picture * 2.2, 0, 255).astype(np.uint8)
        cv2.imwrite(os.path.join(check, 'ciel-degage.jpg'), lifted(clear))
        cv2.imwrite(os.path.join(check, 'ciel-recompose.jpg'), lifted(np.vstack([sky, back])))
        for name in ('cloudsNear', 'cloudsFar', 'horizon'):
            alpha = planes[name][0][..., None]
            cv2.imwrite(os.path.join(check, f'{name}-sur-magenta.jpg'), lifted(sky * alpha + np.array([110.0, 0.0, 110.0]) / 2.2 * (1 - alpha)))
        # The banks slid apart, as the game does: nothing must be left behind in the sky.
        moved = clear.copy()
        for name, dx in (('horizon', 0), ('cloudsFar', w // 7), ('cloudsNear', w // 3)):
            alpha = np.roll(planes[name][0], dx, axis=1)[..., None]
            moved = moved * (1 - alpha) + np.roll(sky, dx, axis=1) * alpha
        cv2.imwrite(os.path.join(check, 'ciel-decale.jpg'), lifted(np.hstack([moved, moved])))
    return clear, planes


def rgba_of(bgr, alpha):
    """PIL RGBA picture from graded BGR (0..255) and an alpha (0..1)."""
    rgb = cv2.cvtColor(np.clip(bgr, 0, 255).astype(np.uint8), cv2.COLOR_BGR2RGB)
    return Image.fromarray(np.dstack([rgb, np.clip(alpha * 255.0 + 0.5, 0, 255).astype(np.uint8)]), 'RGBA')


def rgb_of(bgr):
    return Image.fromarray(cv2.cvtColor(np.clip(bgr, 0, 255).astype(np.uint8), cv2.COLOR_BGR2RGB))


# The ground seen in true perspective from the top-down texture (`v2/sol-texture.png`). The
# geometry is the game's (`art.ts`: HORIZON, TRACK; `planes.ts`: OVERSCAN), in scene heights.
GROUND_HORIZON = 0.6
GROUND_TRACK = 0.865
GROUND_OVERSCAN = 0.014
# Width of one tile of the texture on the row of the feet, in scene heights: the pattern of
# the ground comes back after that much of run (1,4 to 2,3 s). Smaller: finer stones, and the
# same stones sooner.
TEXTURE_TILE = 2.6
# Focal length of the view, in scene heights: how much the plain is foreshortened (a stone on
# the row of the feet is 2,3 times wider than high; at the bottom of the picture, 1,5 times).
TEXTURE_FOCAL = 0.6
# Rows of the stored plane (full quality), horizon to bottom of the scene plus the overscan,
# and the widest scene (width over height) it covers without a seam.
TEXTURE_ROWS = 405
TEXTURE_ASPECT = 2.6
# From the horizon down, the share of the plane that fades into the panorama's own rows
# (blurred along the run): the far ground keeps the haze and light of the panorama.
TEXTURE_FADE = 0.2
# The texture is flatter than the panorama's ground (stones lit from one side, no cast
# shadows): its contrast around the mean of each row is raised by this much, and each level of
# the mip chain keeps a little of the variance the averaging takes (the far rows keep some
# sparkle, as the panorama's do), up to this factor in all.
TEXTURE_CONTRAST = 1.5
TEXTURE_SPARKLE = (1.12, 1.6)
# Relief of the stones (`relief`): the texture is shot from above under flat light, so the
# near stones read as flat discs. Each stone (a blob that stands out from the soil, cracks
# excluded) becomes a dome lit at a grazing angle from the horizon, as the scene is: its face
# towards the camera darkens by up to RELIEF_FACE, and it casts a short shadow towards the
# camera, RELIEF_SHADOW deep and RELIEF_LENGTH texture pixels long (of 4096). 0, 0: no relief.
RELIEF_FACE = 0.4
RELIEF_SHADOW = 0.6
RELIEF_LENGTH = 48


def relief(texture, check=None):
    """Grazing light from the far side of a texture whose top row is the far side: domes on
    the stones, darker faces towards the camera, short shadows cast towards it. The soil and
    its cracks are left as they are. Tiles as the texture does (every filter wraps)."""
    if RELIEF_FACE <= 0 and RELIEF_SHADOW <= 0:
        return texture
    size = texture.shape[0]
    pad = 96
    wrapped = np.pad(texture, ((pad, pad), (pad, pad), (0, 0)), mode='wrap')
    lum = cv2.cvtColor(np.clip(wrapped, 0, 255).astype(np.uint8), cv2.COLOR_BGR2GRAY).astype(np.float32)
    # A stone stands out from the soil around it (lighter or darker) and is round: the
    # opening keeps blobs and drops the thin cracks and specks.
    deviation = np.abs(lum - cv2.GaussianBlur(lum, (0, 0), 28))
    stones = (cv2.GaussianBlur(deviation, (0, 0), 2) > 13).astype(np.uint8)
    disk = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (23, 23))
    stones = cv2.morphologyEx(stones, cv2.MORPH_OPEN, disk)
    # Dome: the distance to the edge of the stone, rounded.
    height = cv2.distanceTransform(stones, cv2.DIST_L2, 5)
    height = cv2.GaussianBlur(np.sqrt(height), (0, 0), 2.5)
    height /= max(float(height.max()), 1e-6)
    # Rows grow towards the camera: a negative slope along them is a face turned to the camera,
    # away from the light.
    slope = cv2.Sobel(height, cv2.CV_32F, 0, 1, ksize=5) / 16.0
    # Only the lower edge of the face darkens (a dark band all over the near half reads as a crater).
    face = np.clip(-slope * 9.0, 0, 1) * np.clip(1.0 - height * 1.6, 0, 1)
    lit = np.clip(slope * 9.0, 0, 1)
    # Cast shadow: a point is in the shadow of a stone up to RELIEF_LENGTH pixels before it
    # (on the far side) that stands higher than the grazing ray.
    shadow = np.zeros_like(height)
    for d in range(1, RELIEF_LENGTH + 1):
        ray = np.roll(height, d, axis=0) - height - d / RELIEF_LENGTH * 0.9
        shadow = np.maximum(shadow, np.clip(ray * 3.0, 0, 1))
    shadow = cv2.GaussianBlur(shadow, (0, 0), 2.0) * (1 - np.clip(height * 4, 0, 1))
    gain = (1 - RELIEF_FACE * face) * (1 - RELIEF_SHADOW * shadow) * (1 + 0.18 * lit)
    out = wrapped * gain[:, :, None]
    out = out[pad:pad + size, pad:pad + size]
    if check:
        crop = lambda picture: np.clip(picture[1150:1550, 900:1700] * 1.6, 0, 255).astype(np.uint8)
        cv2.imwrite(os.path.join(check, 'sol-relief-avant-apres.jpg'), np.vstack([crop(texture), crop(out)]), [cv2.IMWRITE_JPEG_QUALITY, 85])
    log(f'backdrop: relief of the stones, {float(stones[pad:-pad, pad:-pad].mean()) * 100:.1f} % of the texture')
    return out


def project_ground(texture, reference, check=None):
    """The plain as a camera low over it sees it, from a texture shot from above that tiles on
    its four edges. A point of the plain at depth Z is seen (y - horizon) = f / Z under the
    horizon and slides sideways, when the camera moves along the plain, in proportion to
    (y - horizon): each row of the result shows the texture at its depth (the depth the row
    covers is box-filtered, the width is taken from the level of a mip chain that matches the
    pixel) with a period proportional to its distance under the horizon. The game then moves
    the whole picture with a shear: row y by (run modulo period) * (y - horizon) / (feet -
    horizon). Nothing in the picture tiles sideways: it is as wide as the widest scene plus
    the period of its bottom row. The light is the panorama's: each row takes the mean colour
    of the panorama's row at the same height, and the far rows fade into the panorama itself.
    Returns the picture (BGR float), the row of the feet and the period on that row."""
    rows = TEXTURE_ROWS
    px = rows / (1.0 - GROUND_HORIZON + GROUND_OVERSCAN)  # plane pixels per scene height
    track = (GROUND_TRACK - GROUND_HORIZON) * px
    period = TEXTURE_TILE * px
    width = int(np.ceil((TEXTURE_ASPECT + 2 * GROUND_OVERSCAN) * px + period * rows / track))
    focal = TEXTURE_FOCAL * px
    # The top of the texture is its far side: the stones are lit from above in the texture,
    # and the light of the scene comes from the horizon.
    levels = [relief(texture.astype(np.float32)[::-1].copy(), check)]
    mean = levels[0].reshape(-1, 3).mean(axis=0)
    kept = 1.0
    while max(levels[-1].shape[:2]) > 1:
        last = levels[-1]
        small = cv2.resize(last, (max(1, last.shape[1] // 2), max(1, last.shape[0] // 2)), interpolation=cv2.INTER_AREA)
        gain = min(TEXTURE_SPARKLE[0], TEXTURE_SPARKLE[1] / kept)
        kept *= gain
        levels.append(np.clip(mean + (small - mean) * gain, 0, 255))
    # Sums of the rows of each level from its top: the box average over any range of depth,
    # even one longer than the texture, is a difference of two of them.
    prefixes = []
    for level in levels:
        total = np.cumsum(level.astype(np.float64), axis=0)
        prefixes.append(np.concatenate([np.zeros((1,) + level.shape[1:], np.float64), total]))

    def integral(prefix, t):
        """Integral of the level over texture rows 0..t (t in rows, any length, periodic)."""
        th = prefix.shape[0] - 1
        whole, part = np.divmod(t, th)
        i = int(part)
        frac = part - i
        return whole * prefix[th] + prefix[i] * (1 - frac) + prefix[min(i + 1, th)] * frac

    xs = np.arange(width, dtype=np.float64) + 0.5
    out = np.zeros((rows, width, 3), np.float32)
    for j in range(rows):
        y = j + 0.5
        spread = period * y / track  # tile width on this row
        level = int(np.clip(round(np.log2(levels[0].shape[1] / spread)), 0, len(levels) - 1))
        th, tw = levels[level].shape[:2]
        # Depth in tiles at the near and far edges of the row (the far edge of the top row is
        # at infinity: a long way is enough, the far rows average out anyway).
        near = focal * track / (period * (j + 1))
        far = min(focal * track / (period * max(j, 0.01)), near + 64)
        line = (integral(prefixes[level], far * th) - integral(prefixes[level], near * th)) / ((far - near) * th)
        u = (xs / spread) * tw
        u0 = np.floor(u).astype(np.int64) % tw
        t = (u - np.floor(u))[:, None]
        out[j] = (line[u0] * (1 - t) + line[(u0 + 1) % tw] * t).astype(np.float32)

    # The light of the panorama: the mean colour of its row at the same height, and its own
    # rows, blurred along the run, in the far ground.
    reference = reference.astype(np.float32)
    at = np.clip((np.arange(rows) + 0.5) * reference.shape[0] / rows, 0, reference.shape[0] - 1)
    light = cv2.GaussianBlur(reference.mean(axis=1)[:, None, :], (1, 0), 3)[:, 0, :]
    light = np.stack([np.interp(at, np.arange(reference.shape[0]), light[:, c]) for c in range(3)], axis=-1)
    smooth = cv2.resize(blur_wrapped(reference, reference.shape[1] * 0.04, 2), (width, rows), interpolation=cv2.INTER_AREA)
    fade = (1.0 - smoothstep((np.arange(rows) + 0.5) / (TEXTURE_FADE * rows), 0.0, 1.0))[:, None, None]
    gain = (light / np.maximum(mean, 1.0))[:, None, :]
    lit = light[:, None, :] + (out - mean) * gain * TEXTURE_CONTRAST
    lit = np.clip(lit, 0, 255) * (1 - fade) + smooth * fade
    if check:
        lifted = lambda picture: np.clip(picture * 2.2, 0, 255).astype(np.uint8)
        cv2.imwrite(os.path.join(check, 'sol-projete.jpg'), lifted(lit), [cv2.IMWRITE_JPEG_QUALITY, 85])
        panorama = cv2.resize(reference, (width, rows), interpolation=cv2.INTER_AREA)
        cv2.imwrite(os.path.join(check, 'sol-panorama-contre-texture.jpg'), lifted(np.vstack([panorama[:, :width // 2], lit[:, :width // 2]])), [cv2.IMWRITE_JPEG_QUALITY, 85])
    log(f'backdrop: ground projected from the texture, {width} x {rows}, feet on row {track:.1f}, period {period:.1f} px there')
    return np.clip(lit, 0, 255), track, period


# Which ground the game gets:
# 'texture': the top-down texture (`v2/sol-texture.png`) projected in true perspective
#            (`project_ground`), moved by the game with a shear; without the file, the bands;
# 'bands':   the panorama's ground as a strip that tiles, cut in bands by the game.
# Two ways of moving the panorama's own ground with the shear were tried and dropped (see the
# journal): its rows made periodic one by one (each is already a straight-ahead perspective:
# the periodic copies, whose period grows with the row, come out slanted by one step per row),
# and a top-down tile unprojected from its near rows (its stones, seen at a grazing angle,
# stretch into radial streaks: a fan of rays).
GROUND_MODE = 'texture'


def build_props(args, manifest, emit):
    """The objects shot on green, keyed and laid side by side on one sheet, each standing on
    the bottom of its box: far landmarks (dead tree, mesa, rocks) and things that pass close to
    the camera (tuft of dry grass, post). A missing file is left out: the game then draws the
    plane without it."""
    cut = []
    for name, file, height, trim in PROPS:
        path = os.path.join(args.src, 'v2', file + '.png')
        bgr = cv2.imread(path, cv2.IMREAD_COLOR) if os.path.exists(path) else None
        if bgr is None:
            log(f'props: {file}.png is missing, left out')
            continue
        keyed = key(bgr)
        ys, xs = np.nonzero(keyed[..., 3] > 0.02)
        crop = keyed[int(ys.min()):keyed.shape[0] - int((keyed.shape[0] - int(ys.min())) * trim), int(xs.min()):int(xs.max()) + 1]
        cut.append((name, scaled(crop, height / crop.shape[0])))
    if not cut:
        return
    for quality, factor, options in (('full', 1.0, WEBP_SPRITES), ('light', 0.5, WEBP_SPRITES_LIGHT)):
        pictures = [(name, to_pil(picture if factor == 1.0 else scaled(picture, factor))) for name, picture in cut]
        sheet = Image.new('RGBA', (sum(picture.size[0] + 2 * PAD for _, picture in pictures), max(picture.size[1] for _, picture in pictures) + 2 * PAD), (0, 0, 0, 0))
        items = {}
        x = 0
        for name, picture in pictures:
            sheet.paste(picture, (x + PAD, PAD))
            items[name] = [x + PAD, PAD, picture.size[0], picture.size[1]]
            x += picture.size[0] + 2 * PAD
        file = f'props-{quality}.webp'
        emit(quality, file, sheet, options)
        manifest[quality]['props'] = {'file': file, 'w': sheet.size[0], 'h': sheet.size[1], 'items': items}
        if args.check and quality == 'full':
            for tag, colour in (('noir', (0, 0, 0)), ('clair', (214, 208, 196))):
                on_background(sheet, colour).save(os.path.join(args.check, f'objets-{tag}.png'))


def build_backdrop(args, manifest, emit):
    """The game needs depth. The sky is the first picture of the owner (`decor.png`, real
    cumulus), cut into planes that move at their own speed (open sky, band of the horizon,
    two banks of clouds). The ground is the one of the panorama (`v2/decor-panorama.png`:
    four times longer before it repeats, and it tiles as it is), graded like the first; the
    game cuts it into bands that run faster towards the camera. When `v2/sol-texture.png`
    exists, the ground is that texture seen in true perspective instead (`project_ground`),
    under the light of the panorama, and the game moves it with a shear. The light quality
    keeps fewer planes: the far bank and the horizon stay in its sky."""
    bgr = cv2.imread(os.path.join(args.src, 'decor.png'), cv2.IMREAD_COLOR)
    if bgr is None:
        raise SystemExit('cannot read decor.png')
    height, width = bgr.shape[:2]
    horizon_source = find_horizon(bgr)
    log(f'backdrop: {width} x {height}, horizon at row {horizon_source} ({horizon_source / height:.3f})')
    # The sky goes a little under the horizon (the ground covers it); the ground starts on it.
    sky_source = tileable(bgr[: horizon_source + 40], SEAM)
    panorama_path = os.path.join(args.src, 'v2', 'decor-panorama.png')
    panorama = cv2.imread(panorama_path, cv2.IMREAD_COLOR) if os.path.exists(panorama_path) else None
    projected, track, period = None, 0.0, 0.0
    if panorama is None:
        log('backdrop: no panorama, the ground is cut from the first backdrop')
        ground_source = tileable(bgr[horizon_source:], SEAM)
    else:
        ground_source = panorama[PANORAMA_HORIZON:].astype(np.float32)
        log(f'backdrop: ground from the panorama, {ground_source.shape[1]} x {ground_source.shape[0]}, ends {np.abs(ground_source[:, 0] - ground_source[:, -1]).mean():.1f} levels apart (two columns in a row: {np.abs(ground_source[:, 0] - ground_source[:, 1]).mean():.1f})')
        texture_path = os.path.join(args.src, 'v2', 'sol-texture.png')
        texture = cv2.imread(texture_path, cv2.IMREAD_COLOR) if os.path.exists(texture_path) else None
        if GROUND_MODE == 'texture' and texture is not None:
            ends = np.abs(texture[:, 0].astype(np.float32) - texture[:, -1]).mean(), np.abs(texture[0].astype(np.float32) - texture[-1]).mean()
            log(f'backdrop: v2/sol-texture.png ({texture.shape[1]} x {texture.shape[0]}, edges {ends[0]:.1f} and {ends[1]:.1f} levels apart): ground projected in perspective from it')
            projected, track, period = project_ground(texture, ground_source, args.check)
        else:
            log('backdrop: the ground of the panorama is used as a strip that tiles (bands)' + ('' if GROUND_MODE == 'bands' else ', no v2/sol-texture.png'))

    sky_height = round(sky_source.shape[0] * SKY_WIDTH / sky_source.shape[1])
    sky = cv2.resize(sky_source, (SKY_WIDTH, sky_height), interpolation=cv2.INTER_AREA).astype(np.float32)
    horizon = horizon_source * SKY_WIDTH / sky_source.shape[1]
    clear, planes = split_sky(sky, horizon, args.check)
    look = lambda picture: grade(picture, *SKY_GRADE)
    sky_graded, clear_graded = look(sky), look(clear)

    if projected is None:
        ground_height = round(ground_source.shape[0] * GROUND_WIDTH / ground_source.shape[1])
        ground = grade(cv2.resize(ground_source, (GROUND_WIDTH, ground_height), interpolation=cv2.INTER_AREA).astype(np.float32), *GROUND_GRADE[:4], contrast=GROUND_GRADE[4])
    else:
        # Projected at its final size: nothing to resample, nothing tiles.
        ground = grade(projected, *GROUND_GRADE[:4], contrast=GROUND_GRADE[4])
    ground_width, ground_height = ground.shape[1], ground.shape[0]

    def layer(quality, name, picture, top, bottom, options, scale, small=1.0):
        """One plane of the sky: where it goes is given in shares of the height of the horizon."""
        crop = picture.crop((0, top, picture.size[0], bottom))
        size = (max(1, round(crop.size[0] * scale * small)), max(1, round(crop.size[1] * scale * small)))
        crop = crop.resize(size, Image.LANCZOS) if size != crop.size else crop
        file = f'{PLANE_FILES[name]}-{quality}.webp'
        emit(quality, file, crop, options, alpha=crop.mode == 'RGBA')
        manifest[quality][name] = {'file': file, 'w': size[0], 'h': size[1], 'top': round(top / horizon, 4), 'bottom': round(bottom / horizon, 4)}

    build_props(args, manifest, emit)
    for quality, factor, options, cloud_options in (('full', 1.0, WEBP_PLANES, WEBP_CLOUDS), ('light', 0.5, WEBP_PLANES_LIGHT, WEBP_CLOUDS_LIGHT)):
        near_alpha, near_top, near_bottom = planes['cloudsNear']
        far_alpha, far_top, far_bottom = planes['cloudsFar']
        band_alpha, band_top, band_bottom = planes['horizon']
        if quality == 'full':
            # The open sky is smooth: a small picture is enough.
            layer(quality, 'sky', rgb_of(clear_graded), 0, sky_height, options, factor, small=0.25)
            layer(quality, 'horizon', rgba_of(sky_graded, band_alpha), band_top, band_bottom, cloud_options, factor)
            layer(quality, 'cloudsFar', rgba_of(sky_graded, far_alpha), far_top, far_bottom, cloud_options, factor)
        else:
            behind = (1.0 - (1.0 - band_alpha) * (1.0 - far_alpha))[..., None]
            layer(quality, 'sky', rgb_of(clear_graded * (1 - behind) + sky_graded * behind), 0, sky_height, options, factor)
        layer(quality, 'cloudsNear', rgba_of(sky_graded, near_alpha), near_top, near_bottom, cloud_options, factor)
        w = round(ground_width * factor)
        h = round(ground_height * factor)
        picture = rgb_of(cv2.resize(ground, (w, h), interpolation=cv2.INTER_AREA) if factor != 1.0 else ground)
        file = f'ground-{quality}.webp'
        emit(quality, file, picture, WEBP_GROUND if quality == 'full' else options, alpha=False)
        manifest[quality]['ground'] = {'file': file, 'w': w, 'h': h}
        if projected is not None:
            # The row of the feet and the width of one tile of the texture on it (picture pixels):
            # the game shears the picture from them. Their absence means a ground that tiles.
            manifest[quality]['ground'].update({'track': round(track * factor, 2), 'period': round(period * factor, 2)})
        if args.check and quality == 'full':
            Image.fromarray(np.hstack([np.array(picture)] * (1 if projected is not None else 2))).save(os.path.join(args.check, 'ground-raccord.jpg'), quality=85)
            cv2.imwrite(os.path.join(args.check, 'ciel-etalonne.jpg'), np.clip(np.hstack([sky_graded, sky_graded]), 0, 255).astype(np.uint8))


# --------------------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--src', default=os.path.join(CLIENT, 'art-source'))
    parser.add_argument('--out', default=os.path.join(CLIENT, 'public', 'art'))
    parser.add_argument('--module', default=os.path.join(CLIENT, 'src', 'scene', 'art.generated.ts'))
    parser.add_argument('--backdrop-only', action='store_true', help='redo the planes of the backdrop only; the figures and their description are kept')
    parser.add_argument('--check', default=None, help='folder for the check sheets (matte on black and on light, loops)')
    args = parser.parse_args()
    os.makedirs(args.out, exist_ok=True)
    if args.check:
        os.makedirs(args.check, exist_ok=True)

    manifest = {'fps': FPS, 'full': {'unit': round(UNIT, 3)}, 'light': {'unit': round(UNIT * 0.5, 3)}}
    # Sheet pixels of one source pixel of the runner video: every figure of a quality is drawn
    # with the same factor, so the scale between the runner and the bison is fixed here.
    sizes = {'full': {}, 'light': {}}

    def emit(quality, file, image, options, alpha=True):
        path = os.path.join(args.out, file)
        sizes[quality][file] = save_webp(image, path, options)
        if alpha:
            verify_alpha(path)

    if args.backdrop_only:
        # The figures stay as they are: their description is read back from the module.
        with open(args.module, encoding='utf-8') as module:
            known = json.loads(module.read().split('export const ART: ArtManifest = ', 1)[1].rsplit(';', 1)[0])
        for quality in ('full', 'light'):
            for name in ('runner', 'bison'):
                manifest[quality][name] = known[quality][name]
                for part in known[quality][name].values():  # loops, stills and transitions
                    sizes[quality][part['file']] = os.path.getsize(os.path.join(args.out, part['file']))
    else:
        # ---- Figures: loops.
        figures = {'runner': (process_runner(args.src, args.check), RUNNER_SCALE, 7), 'bison': (process_bison(args.src, args.check), BISON_SCALE, 5)}
        cells = {}
        kept = {}
        for name, (loop, scale, columns) in figures.items():
            geometry = loop['geometry']
            for quality, factor, every, options in (('full', 1.0, 1, WEBP_SPRITES), ('light', 0.5, 2, WEBP_SPRITES_LIGHT)):
                s = scale * factor
                # A loop with an odd number of frames cannot drop every other one evenly: it keeps
                # them all (the light frames are four times smaller anyway).
                every = every if len(loop['frames']) % every == 0 else 1
                kept[(name, quality)] = every
                frames = [to_pil(scaled(frame, s)) for frame in loop['frames'][::every]]
                sheet, cell_w, cell_h = sheet_of(frames, columns)
                file = f'{name}-run-{quality}.webp'
                emit(quality, file, sheet, options)
                frame_w, frame_h = frames[0].size
                manifest[quality][name] = {
                    'run': {
                        'file': file,
                        'frames': len(frames),
                        'columns': sheet.size[0] // cell_w,
                        'cellW': cell_w,
                        'cellH': cell_h,
                        'pad': PAD,
                        'w': frame_w,
                        'h': frame_h,
                        # Seconds of the loop at the cadence of the source.
                        'duration': round(loop['length'] / FPS, 4),
                        # Where the body column and the ground line are in a frame.
                        'anchorX': round((geometry['ref_x'] - geometry['x0']) * s, 2),
                        'groundY': round((geometry['ref_y'] - geometry['y0']) * s, 2),
                        # Ground a foot covers over one loop, in frame pixels.
                        'groundPerLoop': round(loop['ground_per_loop'] * s, 2),
                        'contacts': [[[round(c[0] * factor, 1), round(c[1] * factor, 1)] for c in frame] for frame in loop['contacts'][::every]],
                    },
                }
                if loop.get('muzzle') is not None:
                    # Where the breath comes out, frame by frame.
                    manifest[quality][name]['run']['muzzle'] = [[round(m[0] * factor, 1), round(m[1] * factor, 1)] for m in loop['muzzle'][::every]]
                if quality == 'full':
                    cells[name] = (frames, round((geometry['ref_y'] - geometry['y0']) * s))
            if args.check:
                frames, ground = cells[name]
                for tag, colour in (('noir', (0, 0, 0)), ('clair', (214, 208, 196))):
                    contact_sheet(frames, columns, colour, ground).save(os.path.join(args.check, f'{name}-boucle-{tag}.png'))
                # First and last frame over each other, and the frame after the last (= the first).
                first, last = np.array(frames[0]).astype(np.float32), np.array(frames[-1]).astype(np.float32)
                over = np.zeros((first.shape[0], first.shape[1], 3), np.float32)
                over[..., 0] = first[..., 3]
                over[..., 1] = last[..., 3]
                over[..., 2] = first[..., 3]
                Image.fromarray(over.astype(np.uint8)).save(os.path.join(args.check, f'{name}-raccord.png'))
                if loop.get('after') is not None:
                    # The join itself: the first frame (magenta) under the frame that FOLLOWS the
                    # last one in the footage (green). White where they agree.
                    following = np.array(to_pil(scaled(loop['after'], scale))).astype(np.float32)
                    over[..., 1] = following[..., 3]
                    Image.fromarray(over.astype(np.uint8)).save(os.path.join(args.check, f'{name}-raccord-suite.png'))
                big = [to_pil(scaled(frame, 1.0)) for frame in loop['frames'][:: max(1, len(loop['frames']) // 3)]][:3]
                for tag, colour in (('noir', (0, 0, 0)), ('clair', (214, 208, 196))):
                    contact_sheet(big, 3, colour).save(os.path.join(args.check, f'{name}-detourage-{tag}.png'))

        # ---- Figures: the filmed transitions, laid on the loops.
        for clip_name, setting in CLIPS.items():
            name = setting['figure']
            loop, scale, _ = figures[name]
            clip = process_clip(args.src, clip_name, loop, scale, args.check)
            described = clip['described']
            for quality, factor, options in (('full', 1.0, WEBP_CLIPS), ('light', 0.5, WEBP_SPRITES_LIGHT)):
                frames = [to_pil(frame if factor == 1.0 else scaled(frame, factor)) for frame in clip['frames']]
                sheet, cell_w, cell_h = sheet_of(frames, setting['columns'])
                file = f'{name}-{clip_name}-{quality}.webp'
                emit(quality, file, sheet, options)
                every = kept[(name, quality)]
                size = lambda values: [round(v * factor, 1) for v in values]
                entry = {
                    'file': file,
                    'frames': len(frames),
                    'columns': sheet.size[0] // cell_w,
                    'cellW': cell_w,
                    'cellH': cell_h,
                    'pad': PAD,
                    'w': frames[0].size[0],
                    'h': frames[0].size[1],
                    # Pixels of the loop's sheet for one pixel of this one.
                    'zoom': described['zoom'],
                    # Row of the ground, front and back of the figure, frame by frame.
                    'ground': size(described['ground']),
                    'front': size(described['front']),
                    'back': size(described['back']),
                    'contacts': [[size(c) for c in frame] for frame in described['contacts']],
                    # The frame where the figure has stopped moving over the ground.
                    'rest': described['rest'],
                    # Seconds of the footage at which each frame was shot, from the first one.
                    'at': described['at'],
                }
                if 'muzzle' in described:
                    entry['muzzle'] = [size(m) for m in described['muzzle']]
                if 'entry' in described:
                    # For each frame of the loop: the frame of the clip that may follow it
                    # (-1: none) and where its left edge lies from the loop's, loop pixels.
                    entry['entry'] = [[e, round(x * factor, 1)] for e, x in described['entry'][::every]]
                else:
                    entry['exit'] = [described['exit'][0] // every, round(described['exit'][1] * factor, 1)]
                manifest[quality][name][clip_name] = entry
            if args.check:
                for tag, colour in (('noir', (0, 0, 0)), ('clair', (214, 208, 196))):
                    tiles = []
                    for frame, ground in zip(clip['frames'], described['ground']):
                        tile = np.array(on_background(to_pil(frame), colour))
                        tile[min(tile.shape[0] - 1, int(round(ground))), ::3] = (255, 0, 255)
                        tiles.append(Image.fromarray(tile))
                    contact_sheet(tiles, setting['columns'] + 2, colour).save(os.path.join(args.check, f'{clip_name}-sequence-{tag}.png'))

        # ---- The end of a round in one take, both figures on one sheet.
        impact = process_impact(args.src, {name: (figures[name][0], figures[name][1]) for name in figures}, args.check)
        described = impact['described']
        for quality, factor, options in (('full', 1.0, WEBP_IMPACT), ('light', 0.5, WEBP_SPRITES_LIGHT)):
            frames = [to_pil(frame if factor == 1.0 else scaled(frame, factor)) for frame in impact['frames']]
            sheet, cell_w, cell_h = sheet_of(frames, IMPACT['columns'])
            file = f'impact-{quality}.webp'
            emit(quality, file, sheet, options)
            size = lambda values: [round(v * factor, 1) for v in values]
            manifest[quality]['impact'] = {
                'file': file,
                'frames': len(frames),
                'columns': sheet.size[0] // cell_w,
                'cellW': cell_w,
                'cellH': cell_h,
                'pad': PAD,
                'w': frames[0].size[0],
                'h': frames[0].size[1],
                'zoom': described['zoom'],
                'ground': round(described['ground'] * factor, 1),
                'contacts': [[size(c) for c in frame] for frame in described['contacts']],
                'at': described['at'],
                'track': size(described['track']),
                'contact': described['contact'],
                'rest': described['rest'],
                'muzzle': size(described['muzzle']),
                # For each early frame that may take over: for each frame of each loop, how badly
                # the figure of the take lies on it, and where the left edge of the take then is
                # from the left edge of the loop's frame (loop pixels).
                'entries': [
                    {
                        'frame': entry['frame'],
                        'runner': [[e, round(x * factor, 1)] for e, x in entry['runner'][:: kept[('runner', quality)]]],
                        'bison': [[e, round(x * factor, 1)] for e, x in entry['bison'][:: kept[('bison', quality)]]],
                    }
                    for entry in described['entries']
                ],
            }

        # ---- Figures: stills, at the scale and on the ground line of the loops.
        stills = {'runner': {'halt': 'coureur-arret', 'down': 'coureur-au-sol'}, 'bison': {'halt': 'taureau-arret'}}
        for name, poses in stills.items():
            scale = figures[name][1]
            for pose, source in poses.items():
                still = process_still(args.src, source, STILL_TO_VIDEO[source])
                for quality, factor, options in (('full', 1.0, WEBP_SPRITES), ('light', 0.5, WEBP_SPRITES_LIGHT)):
                    s = scale * factor * still['to_video']
                    image = to_pil(scaled(still['image'], s))
                    file = f'{name}-{pose}-{quality}.webp'
                    emit(quality, file, image, options)
                    manifest[quality][name][pose] = {
                        'file': file,
                        'w': image.size[0],
                        'h': image.size[1],
                        # Column of the centre of mass of the figure, and its ground line.
                        'anchorX': round(still['centre'] * s, 2),
                        'groundY': round(still['ground'] * s, 2),
                        'contacts': [[round(c[0] * s, 1), round(c[1] * s, 1)] for c in still['contacts']],
                    }
                    if args.check and quality == 'full':
                        for tag, colour in (('noir', (0, 0, 0)), ('clair', (214, 208, 196))):
                            on_background(to_pil(scaled(still['image'], 0.5)), colour).save(os.path.join(args.check, f'{name}-{pose}-{tag}.png'))

    # ---- Backdrop.
    build_backdrop(args, manifest, emit)

    # ---- Description for the client.
    banner = '// GENERATED by scripts/art-pipeline.py from art-source/ — do not edit by hand.\n'
    body = re.sub(r'\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]', r'[\1, \2]', json.dumps(manifest, indent=2))
    body = re.sub(r'\[\s+((?:\[[^\[\]]*\],?\s*)+)\]', lambda m: '[' + re.sub(r'\s+', ' ', m.group(1)).strip() + ']', body)
    with open(args.module, 'w', encoding='utf-8') as out:
        out.write(banner + "import type { ArtManifest } from './art.js';\n\n" + f'export const ART: ArtManifest = {body};\n')
    log(f'wrote {os.path.relpath(args.module, CLIENT)}')

    # ---- Budget.
    limits = {'full': 3_500_000, 'light': 1_200_000}
    failed = False
    for quality in ('full', 'light'):
        total = sum(sizes[quality].values())
        for file, size in sorted(sizes[quality].items()):
            log(f'{size:>9} B  {file}')
        log(f'{total:>9} B  art, {quality} quality (limit {limits[quality]} B)')
        failed = failed or total > limits[quality]
    if failed:
        raise SystemExit('art over its budget')


if __name__ == '__main__':
    main()
