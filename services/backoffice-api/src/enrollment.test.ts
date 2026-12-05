import { BACKOFFICE_ADDITION_EXAMPLES, backupCodeSchema, startEnrollmentResponseSchema } from '@shivala/protocol/backoffice';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { drawBackupCodes, otpauthUri } from './enrollment.js';
import { replayableAnswer } from './server.js';

describe('enrolment (D-120), pure parts', () => {
  it('never keeps the invitation token in the replay store, and keeps every other answer as it is', () => {
    const answer = BACKOFFICE_ADDITION_EXAMPLES.issueInvitation.response;
    expect(replayableAnswer('issueInvitation', answer)).toEqual({ ...answer, invitationToken: null });
    const other = { userId: 'u-1', invitationExpiresAtMs: 1 };
    expect(replayableAnswer('createUser', other)).toBe(other);
  });

  it('writes the otpauth URI the contract and the authenticator applications read', () => {
    const example = BACKOFFICE_ADDITION_EXAMPLES.startEnrollment.response;
    expect(otpauthUri(example.email, example.totpSecret)).toBe(example.otpauthUri);
    expect(v.is(startEnrollmentResponseSchema, { ...example, otpauthUri: otpauthUri(example.email, example.totpSecret) })).toBe(true);
  });

  it('draws ten different backup codes of the contract', () => {
    const codes = drawBackupCodes();
    expect(new Set(codes).size).toBe(10);
    expect(codes.every((code) => v.is(backupCodeSchema, code))).toBe(true);
  });
});
