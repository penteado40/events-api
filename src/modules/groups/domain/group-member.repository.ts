import type { GroupMember } from './group-member.js'

/** How many Group members a Group has, by role and in all, Pending users included. */
export interface GroupMemberCount {
  ownerCount: number
  /** Everyone in the Group: Owners and Viewers. */
  memberCount: number
}

/** Reads a User's Group members, for their Membership. The writes go through the GroupRoster. */
export abstract class GroupMemberRepository {
  /** Every Group member of the User, one per Group. */
  abstract findByUser(userId: number): Promise<GroupMember[]>
  /** Every Group member of the Group, in the order they joined. */
  abstract findByGroup(groupId: number): Promise<GroupMember[]>
  /** How many Group members each of these Groups has, by Group id; one with none is left out. */
  abstract countByGroups(groupIds: number[]): Promise<Map<number, GroupMemberCount>>
  /**
   * Since when the User has the role they have in the Group: when it last
   * changed, or else when they joined, again included. Null when they are not
   * a Group member of it.
   */
  abstract roleSince(groupId: number, userId: number): Promise<Date | null>
  /**
   * Every Group member of the Group, in the order they joined, read under the
   * Group's lock (ADR-0014), the same one a roster write takes, held until the
   * running UnitOfWork ends: whoever else takes it waits, in arrival order.
   * Only inside a UnitOfWork, where the lock holds.
   */
  abstract lockByGroup(groupId: number): Promise<GroupMember[]>
}
