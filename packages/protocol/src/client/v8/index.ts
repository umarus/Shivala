/**
 * Protocol VERSION 8 (J6-Y1): the client <-> server protocol of the multi-operator platform.
 * Exported from the root of the package as the namespace `protocolV8`, next to version 7 (the
 * root names), which the game client speaks until J6-I7. docs/PROTOCOL.md §9.
 */
export * from './catalog.js';
export * from './examples.js';
export * from './messages.js';
export * from './parse.js';
