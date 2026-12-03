/**
 * How dark the night is: ONE setting (`NIGHT_GRADE`), applied to the backdrop only (sky,
 * plain, haze) — never to the runner, the bison, the amber trail, the dust or the texts.
 *
 * - `actuel`: the scene as the owner approved it (the default; nothing is changed);
 * - `sombre`: a deeper night, the backdrop veiled in black: the figures and their amber rim
 *   stand out more, the ground reads less;
 * - `lisible`: a lighter night, the backdrop lifted (screen): the stones and cracks of the
 *   ground and the clouds read better on dim phones, at the cost of some mood.
 *
 * To try a preset without rebuilding: add `?nuit=sombre` or `?nuit=lisible` to the address.
 */

export interface NightGrade {
  /** Black laid over the backdrop, 0 to 1. */
  readonly veil: number;
  /** Light added to the backdrop (screen), 0 to 1. */
  readonly lift: number;
}

export const NIGHT_GRADES = {
  actuel: { veil: 0, lift: 0 },
  sombre: { veil: 0.3, lift: 0 },
  lisible: { veil: 0, lift: 0.14 },
} as const satisfies Readonly<Record<string, NightGrade>>;

export type NightGradeName = keyof typeof NIGHT_GRADES;

/** THE setting. Unchanged: `actuel`. */
export const NIGHT_GRADE: NightGradeName = 'actuel';

/** The grade asked for in the address (`?nuit=…`), else `NIGHT_GRADE`. */
export function nightGradeOf(search: string): NightGrade {
  const asked = new URLSearchParams(search).get('nuit');
  const name = asked !== null && Object.hasOwn(NIGHT_GRADES, asked) ? (asked as NightGradeName) : NIGHT_GRADE;
  return NIGHT_GRADES[name];
}
