import type { RoomMemberInfo } from './types.ts';

export function roomStartBlocker(members: readonly RoomMemberInfo[], fillWithAi: boolean): string | null {
  if (!fillWithAi && members.length < 2) return 'Invite another driver or enable AI rivals.';
  const waiting = members.filter((member) => !member.isHost && !member.ready).length;
  if (waiting > 0) return `Waiting for ${waiting} ${waiting === 1 ? 'driver' : 'drivers'} to ready up.`;
  return null;
}
