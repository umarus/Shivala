/**
 * The strip of the last rounds shows only the chips it holds WHOLE (EC-70): a chip cut by the
 * edge of the strip lay under the buttons beside it (sound, fairness) — a finger aiming at it
 * hit them. The others are hidden (`hidden`), the newest first kept; every round stays reachable
 * through « Vérifier l’équité ».
 */

/** How many chips, laid left to right with `gap` between them, fit whole in `available` pixels. */
export function chipsThatFit(widths: readonly number[], gap: number, available: number): number {
  let used = 0;
  for (let index = 0; index < widths.length; index += 1) {
    used += (index === 0 ? 0 : gap) + (widths[index] ?? 0);
    // Half a pixel of rounding is not a cut.
    if (used > available + 0.5) return index;
  }
  return widths.length;
}

/** Shows the chips of `strip` that fit, hides the rest. */
export function fitHistory(strip: HTMLElement): void {
  const chips = [...strip.children].filter((node): node is HTMLElement => node instanceof HTMLElement);
  for (const chip of chips) chip.hidden = false;
  const gap = Number.parseFloat(getComputedStyle(strip).columnGap) || 0;
  const count = chipsThatFit(
    chips.map((chip) => chip.getBoundingClientRect().width),
    gap,
    strip.clientWidth,
  );
  chips.forEach((chip, index) => {
    chip.hidden = index >= count;
  });
}
