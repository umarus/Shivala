/**
 * Which API the page talks to (J6-I2). The real API (`/bo/v1` of the same origin, J6-Y2) is the
 * default; the DOUBLE of the API (`double.ts`, examples of the contract, no network) is a
 * development mode that has to be asked for, or that steps in only when no API answers in
 * development:
 *
 * - `VITE_BO_API=http`: the real API, always (a build for a real platform);
 * - `VITE_BO_API=double`: the double, always;
 * - otherwise (`auto`): in a production build, the real API; in development, the double when
 *   the address asks for it (`?doublure`, `?doublure=vide`, `?doublure=panne`), else the real API
 *   when it answers, else the double, with a banner that says why.
 */
export type ApiMode = { readonly kind: 'HTTP' } | { readonly kind: 'DOUBLE'; readonly reason: 'ASKED' | 'NO_API' };

export interface ModeInputs {
  /** `import.meta.env.VITE_BO_API`. */
  readonly configured: string | undefined;
  /** `import.meta.env.PROD`. */
  readonly production: boolean;
  /** `window.location.search`. */
  readonly search: string;
  /** Asks the origin whether the API answers (`probeApi`); called only when needed. */
  readonly probe: () => Promise<boolean>;
}

export async function chooseApiMode(inputs: ModeInputs): Promise<ApiMode> {
  if (inputs.configured === 'http') return { kind: 'HTTP' };
  if (inputs.configured === 'double') return { kind: 'DOUBLE', reason: 'ASKED' };
  if (inputs.production) return { kind: 'HTTP' };
  if (new URLSearchParams(inputs.search).has('doublure')) return { kind: 'DOUBLE', reason: 'ASKED' };
  return (await inputs.probe()) ? { kind: 'HTTP' } : { kind: 'DOUBLE', reason: 'NO_API' };
}
