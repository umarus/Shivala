import { requestIdSchema, validate } from '@shivala/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { newRequestId } from './request-id.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('requestId (D-062, EC-49)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is a version 4 UUID the protocol accepts, different at each call', () => {
    const ids = Array.from({ length: 200 }, () => newRequestId());
    expect(new Set(ids).size).toBe(200);
    for (const id of ids) {
      expect(id).toMatch(UUID_V4);
      expect(validate(requestIdSchema, id).ok).toBe(true);
    }
  });

  it('still draws from the cryptographic generator where randomUUID is missing (plain HTTP)', () => {
    const real = globalThis.crypto;
    const getRandomValues = vi.fn((bytes: Uint8Array<ArrayBuffer>) => real.getRandomValues(bytes));
    vi.stubGlobal('crypto', { getRandomValues });
    const id = newRequestId();
    expect(id).toMatch(UUID_V4);
    expect(getRandomValues).toHaveBeenCalledTimes(1);
  });
});
