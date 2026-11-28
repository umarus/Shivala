/** Package version marker. Real exports are added by the workspace owner (see README.md). */
export const VERSION = '0.0.0';

// J1-A1 (Awa, D-016): cross-cutting types and internal contracts.
export * from './shared/index.js';
export * from './internal/index.js';

// J1-Y1 (Yao): client <-> server messages of SPEC §5, see docs/PROTOCOL.md.
export * from './client/index.js';
