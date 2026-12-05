import { describe, expect, it } from 'vitest';

import { RequestIdKeeper } from './request-id.js';

describe('requestId of a writing request (idempotence, BACKOFFICE.md §7.3)', () => {
  it('stays the same while the content stays the same, changes with it', () => {
    let next = 0;
    const keeper = new RequestIdKeeper(() => `id-${++next}`);
    expect(keeper.idFor('{"reason":"a"}')).toBe('id-1');
    // A retry (lost answer, code typed again) replays the same request: same identifier.
    expect(keeper.idFor('{"reason":"a"}')).toBe('id-1');
    // Another reason is another request: a new identifier, never a 409 REQUEST_ID_CONFLICT.
    expect(keeper.idFor('{"reason":"b"}')).toBe('id-2');
    expect(keeper.idFor('{"reason":"a"}')).toBe('id-3');
  });

  it('draws random UUIDs by default, valid for the contract', () => {
    const id = new RequestIdKeeper().idFor('x');
    expect(id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(new RequestIdKeeper().idFor('x')).not.toBe(id);
  });
});
