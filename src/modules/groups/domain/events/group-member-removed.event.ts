import type { DomainEvent } from '../../../../shared/domain/domain-event.js'
import type { GroupRole } from '../group-member.js'

/** Someone stopped being a Group member: a Viewer or an Owner taken out, or an Owner who left on their own. */
export interface GroupMemberRemoved extends DomainEvent {
  readonly type: 'GroupMemberRemoved'
  readonly groupId: number
  readonly userId: number
  /** The role they had in the Group. */
  readonly role: GroupRole
}

export function groupMemberRemoved(
  groupId: number,
  userId: number,
  role: GroupRole,
  occurredAt: Date,
): GroupMemberRemoved {
  return { type: 'GroupMemberRemoved', groupId, userId, role, occurredAt }
}
