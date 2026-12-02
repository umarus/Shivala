/**
 * THE source of every `requestId` (D-062, EC-49): a version 4 UUID drawn from the browser's
 * cryptographic generator. Never a counter, a clock or `Math.random`: a `requestId` is unique
 * for the whole game and must not be guessable by another player.
 */
export function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // `randomUUID` needs a secure context; `getRandomValues` does not (page opened over plain HTTP on a LAN).
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
