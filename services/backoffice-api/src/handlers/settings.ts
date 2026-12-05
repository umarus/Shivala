import { isNoticeBoundGameConfigKey } from '@shivala/protocol';
import type { GameConfigKey } from '@shivala/protocol';

import { ApiError } from '../errors.js';
import type { HandlerInput } from '../server.js';
import { toMs } from '../users.js';
import { KEYS_OF_SCOPE, allowedRanges, configAnnounced, configInForce, operatorsInScope, requireOperator } from './common.js';
import type { ConfigRow } from './common.js';

/**
 * B1: the settings in force of a scope, the announced changes, the allowed ranges of an
 * operator. `proposedBy` and `approvedBy` stay `null` until the bets service writes the change
 * request in the row it inserts (J6-M3: `applyConfigChange` carries both; to be read then).
 */
async function settingsView(input: HandlerInput, scope: { kind: 'ROOM'; roomId: string } | { kind: 'OPERATOR'; operatorId: string }) {
  const { deps, actor } = input;
  return deps.db.inScope(actor.scope, async (tx) => {
    if (scope.kind === 'OPERATOR') await requireOperator(tx, scope.operatorId);
    else if (scope.roomId !== deps.config.roomId) throw new ApiError('NOT_FOUND');
    // A user of an operator reads the room its operator plays in, no other (the platform reads every room).
    else if (actor.scope.kind === 'OPERATOR' && !(await operatorsInScope(tx, actor.scope.operatorId)).some((row) => row.room_id === scope.roomId)) throw new ApiError('NOT_FOUND');
    const keys = KEYS_OF_SCOPE[scope.kind];
    const entryOf = (row: ConfigRow) => ({ key: row.key, scope, value: row.value });
    const inForce = (await configInForce(tx, scope)).filter((row) => keys.includes(row.key));
    const announced = (await configAnnounced(tx, scope)).filter((row) => isNoticeBoundGameConfigKey(row.key as GameConfigKey));
    const [clock] = await tx.query<{ now: Date }>(`SELECT clock_timestamp() AS now`);
    return {
      scope,
      asOfMs: toMs(clock?.now ?? new Date(deps.nowMs())),
      values: inForce.map((row) => ({ entry: entryOf(row), inForceSinceMs: toMs(row.valid_from), proposedBy: null, approvedBy: null })),
      announced: announced.map((row) => ({ key: row.key, value: row.value, announcedAtMs: toMs(row.created_at), effectiveAtMs: toMs(row.valid_from) })),
      allowedRanges: scope.kind === 'OPERATOR' ? await allowedRanges(tx, scope.operatorId) : null,
    };
  });
}

export const roomSettings = (input: HandlerInput) => settingsView(input, { kind: 'ROOM', roomId: input.params['roomId'] ?? '' });
export const operatorSettings = (input: HandlerInput) => settingsView(input, { kind: 'OPERATOR', operatorId: input.params['operatorId'] ?? '' });
