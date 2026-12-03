#!/usr/bin/env python3
"""Art pipeline of the game client: from the raw files of `art-source/` (green-screen videos
and stills, one wide backdrop) to the optimised files the game loads from `public/art/`.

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
  4. the backdrop cut in two planes (sky + horizon, ground), each made to tile horizontally;
  5. a generated TypeScript module describing everything: `src/scene/art.generated.ts`.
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

# Output scale of the figures: source pixels (1080p video) to sheet pixels, full quality. The
# light sheets are half that, with every other frame when the loop has an even number of them.
RUNNER_SCALE = 0.36
# The bison keeps the scale of its source: 940 px at the hump for 1056 px of runner, helmet
# included — a hump at about 1,65 m beside a man of 1,85 m, a credible adult bison.
BISON_SCALE = 0.36
# Stills (2720 x 1536) to video scale. The three stills were not shot at one scale: measured
# by hand on rigid parts (width of the helmet, length of a shoe, horn and depth of the trunk),
# which do not quite agree with each other from one source to the next; values in between.
STILL_TO_VIDEO = {'coureur-arret': 0.71, 'coureur-au-sol': 0.5, 'taureau-arret': 0.67}

# Grade of each source, so that they sit together in the night scene: [gain, warmth]. The run
# of the runner is lifted (a black suit on a dark plain), his stills, shot paler and greyer,
# are brought down to it; warmth > 0 pushes red up and blue down.
GRADE = {
    'coureur-course': (1.4, 0.03),
    'taureau-galop': (0.92, 0.0),
    'coureur-arret': (0.86, 0.05),
    'coureur-au-sol': (0.86, 0.05),
    'taureau-arret': (0.92, 0.02),
}

RUNNER_LOOP_RANGE = (20, 32)  # frames: one full running cycle (two steps) is looked for here

SKY_WIDTH = 2048
GROUND_WIDTH = 1792
SEAM = 0.14  # share of the tile width cross-faded to make the plane tile

WEBP_SPRITES = dict(quality=88, alpha_quality=92, method=6)
WEBP_SPRITES_LIGHT = dict(quality=80, alpha_quality=85, method=6)
WEBP_PLANES = dict(quality=90, method=6)
WEBP_PLANES_LIGHT = dict(quality=80, method=6)

PAD = 2  # transparent pixels around each frame of a sheet


def log(text):
    sys.stdout.write(text + '\n')


# --------------------------------------------------------------------------------------
# Chroma key
# --------------------------------------------------------------------------------------

def backing_of(bgr):
    """Colour of the green backing: median of the border of the picture (BGR, 0..1)."""
    edge = np.concatenate([bgr[:12].reshape(-1, 3), bgr[:, :12].reshape(-1, 3), bgr[:, -12:].reshape(-1, 3)])
    return np.median(edge.astype(np.float32), axis=0) / 255.0


def matte(bgr, backing=None):
    """Alpha of a green-screen picture (float32, 0..1) and the linear estimate used to un-mix."""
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
    alpha = np.where(small[labels], 1.0, alpha).astype(np.float32)
    # Specks of the backing left alone far from the figure.
    count, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 0.05).astype(np.uint8), connectivity=8)
    keep = np.zeros(count, dtype=bool)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] >= 1500
    alpha = np.where(keep[labels], alpha, 0.0).astype(np.float32)
    linear = 1.0 - np.clip(share, 0.0, 1.0)
    return alpha, linear, backing


def key(bgr, backing=None, grade=(1.0, 0.0)):
    """Keyed picture: premultiplied RGBA, float32 0..1 (R, G, B, A order)."""
    alpha, linear, backing = matte(bgr, backing)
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
    gain, warmth = grade
    r = np.clip(r * gain * (1.0 + warmth), 0.0, 1.0)
    g = np.clip(g * gain, 0.0, 1.0)
    b = np.clip(b * gain * (1.0 - 2.0 * warmth), 0.0, 1.0)
    out = np.stack([r * alpha, g * alpha, b * alpha, alpha], axis=-1)
    return out.astype(np.float32)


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
    last frame must look like the first one, and the one before the first like the last."""
    small = np.array([cv2.resize(a, (240, 135), interpolation=cv2.INTER_AREA) for a in alphas]).reshape(len(alphas), -1)
    best = None
    for length in range(lengths[0], lengths[1] + 1):
        for start in range(1, len(alphas) - length - 1):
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


def build_loop(name, frames, picks, anchor_x, ground_y, scale, check, label):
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
    contacts = [contacts_of(k[..., 3], min(ref_y, k.shape[0] - 1), 14, scale, x0) for k in keyed]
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
        tile = on_background(frame, colour)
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
    frames = read_video(os.path.join(src, 'coureur-course.mp4'))
    alphas = [matte(f)[0] for f in frames]
    score, start, length = best_loop(alphas, RUNNER_LOOP_RANGE)
    log(f'runner: best loop starts at frame {start}, {length} frames ({length / FPS:.3f} s), join score {score:.4f}')
    picks = list(range(start, start + length))
    # The body: the helmet stays on one column (the head hardly moves in a run). Feet: the
    # sole is cut by the bottom of the frame in every support, so the ground IS the last row.
    height = frames[0].shape[0]
    anchor_x = {i: helmet_column(alphas[i]) for i in range(len(frames))}
    ground_y = {i: height - 1 for i in range(len(frames))}
    speed = stance_speed([alphas[i] for i in picks + [start + length]], [height - 1] * (length + 1))
    out, geometry, contacts = build_loop('coureur-course', frames, picks, anchor_x, ground_y, RUNNER_SCALE, check, 'runner')
    log(f'runner: a foot on the ground goes back {speed:.1f} source px per frame -> {speed * length:.0f} px per loop')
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


def process_still(src, name, to_video):
    bgr = cv2.imread(os.path.join(src, name + '.png'), cv2.IMREAD_COLOR)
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


def process_backdrop(src):
    bgr = cv2.imread(os.path.join(src, 'decor.png'), cv2.IMREAD_COLOR)
    if bgr is None:
        raise SystemExit('cannot read decor.png')
    h, w = bgr.shape[:2]
    luma = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32).mean(axis=1)
    smooth = cv2.GaussianBlur(luma[:, None], (1, 0), 6)[:, 0]
    drop = smooth[:-24] - smooth[24:]
    horizon = int(np.argmax(drop[h // 3:h * 3 // 4]) + h // 3 + 12)
    log(f'backdrop: {w} x {h}, horizon at row {horizon} ({horizon / h:.3f})')
    return dict(image=bgr, horizon=horizon)


# --------------------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--src', default=os.path.join(CLIENT, 'art-source'))
    parser.add_argument('--out', default=os.path.join(CLIENT, 'public', 'art'))
    parser.add_argument('--module', default=os.path.join(CLIENT, 'src', 'scene', 'art.generated.ts'))
    parser.add_argument('--check', default=None, help='folder for the check sheets (matte on black and on light, loops)')
    args = parser.parse_args()
    os.makedirs(args.out, exist_ok=True)
    if args.check:
        os.makedirs(args.check, exist_ok=True)

    manifest = {'fps': FPS, 'full': {}, 'light': {}}
    # Sheet pixels of one source pixel of the runner video: every figure of a quality is drawn
    # with the same factor, so the scale between the runner and the bison is fixed here.
    sizes = {'full': {}, 'light': {}}

    def emit(quality, file, image, options, alpha=True):
        path = os.path.join(args.out, file)
        sizes[quality][file] = save_webp(image, path, options)
        if alpha:
            verify_alpha(path)

    # ---- Figures: loops.
    figures = {'runner': (process_runner(args.src, args.check), RUNNER_SCALE, 7), 'bison': (process_bison(args.src, args.check), BISON_SCALE, 5)}
    cells = {}
    for name, (loop, scale, columns) in figures.items():
        geometry = loop['geometry']
        for quality, factor, every, options in (('full', 1.0, 1, WEBP_SPRITES), ('light', 0.5, 2, WEBP_SPRITES_LIGHT)):
            s = scale * factor
            # A loop with an odd number of frames cannot drop every other one evenly: it keeps
            # them all (the light frames are four times smaller anyway).
            every = every if len(loop['frames']) % every == 0 else 1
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
    backdrop = process_backdrop(args.src)
    image, horizon = backdrop['image'], backdrop['horizon']
    height, width = image.shape[:2]
    # The sky plane goes a little under the horizon (the ground plane covers it); the ground
    # plane starts on the horizon.
    sky = tileable(image[: horizon + 40], SEAM)
    ground = tileable(image[horizon:], SEAM)
    for quality, factor, options in (('full', 1.0, WEBP_PLANES), ('light', 0.5, WEBP_PLANES_LIGHT)):
        for plane, picture, target in (('sky', sky, SKY_WIDTH), ('ground', ground, GROUND_WIDTH)):
            w = round(target * factor)
            h = round(picture.shape[0] * w / picture.shape[1])
            resized = cv2.resize(picture, (w, h), interpolation=cv2.INTER_AREA)
            rgb = Image.fromarray(cv2.cvtColor(np.clip(resized, 0, 255).astype(np.uint8), cv2.COLOR_BGR2RGB))
            file = f'{plane}-{quality}.webp'
            emit(quality, file, rgb, options, alpha=False)
            entry = {'file': file, 'w': w, 'h': h}
            if plane == 'sky':
                entry['horizonY'] = round(horizon * w / picture.shape[1], 2)
            manifest[quality][plane] = entry
            if args.check and quality == 'full':
                Image.fromarray(np.hstack([np.array(rgb)] * 2)).save(os.path.join(args.check, f'{plane}-raccord.jpg'), quality=85)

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
