/** Package version marker. Real exports are added by the workspace owner (see README.md). */
export const VERSION = '0.0.0';

// J1-A1 (Awa, D-016): cross-cutting types and internal contracts.
// Client <-> server messages of SPEC §5 (J1-Y1, Yao) are exported from './client/index.js'.
export * from './shared/index.js';
export * from './internal/index.js';
