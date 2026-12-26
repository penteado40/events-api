import type { GroupMemberRole, GroupRole } from '../../domain/event-access-policy.js'

/** What events asks the groups context about a Group and its Group members. */
export abstract class GroupDirectory {
  abstract exists(groupId: number): Promise<boolean>
  /** The User's role in the Group; null when they are not a Group member of it, or it does not exist. */
  abstract roleIn(groupId: number, userId: number): Promise<GroupRole | null>
  /** Since when the User has their role in the Group; null when they are not a Group member of it. */
  abstract roleSince(groupId: number, userId: number): Promise<Date | null>
  /** Every Group member of the Group (Owners and Viewers), with their role, in the order they joined. */
  abstract members(groupId: number): Promise<GroupMemberRole[]>
  /**
   * Every Group member of the Group (Owners and Viewers), with their role, in
   * the order they joined, holding its roster against writes until the running
   * UnitOfWork ends (ADR-0014): a Viewer added or removed meanwhile waits, and
   * so does another holder of it, in arrival order. Only inside a UnitOfWork.
   */
  abstract lockMembers(groupId: number): Promise<GroupMemberRole[]>
  /**
   * The Group members now in any of these Teams of the Group, each once, with
   * their role, in the order they joined the Group. A Team that is not of the
   * Group adds nobody. After lockMembers, in the same UnitOfWork, nobody is put
   * in or taken out of a Team until it ends; a Team can still be deleted, which
   * does not wait for that lock.
   */
  abstract teamMembers(groupId: number, teamIds: number[]): Promise<GroupMemberRole[]>
}
