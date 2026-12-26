import type { GroupMember, GroupRole } from '../domain/group-member.js'
import type { GroupMemberRepository } from '../domain/group-member.repository.js'
import type { GroupRepository } from '../domain/group.repository.js'
import type { TeamRepository } from '../domain/team.repository.js'

/** A Group member as other contexts see them: who, and with which role. */
export interface GroupMemberRole {
  userId: number
  role: GroupRole
}

function memberRole({ userId, role }: GroupMember): GroupMemberRole {
  return { userId, role }
}

/**
 * Read-only queries the groups context offers other contexts about a Group:
 * whether it exists, the role a User has in it and who is in its Teams. events reaches it through
 * its GroupDirectory port; who may do what stays with the caller.
 */
export class GroupLookup {
  constructor(
    private readonly groups: GroupRepository,
    private readonly groupMembers: GroupMemberRepository,
    private readonly teams: TeamRepository,
  ) {}

  async exists(groupId: number): Promise<boolean> {
    return (await this.groups.findById(groupId)) !== null
  }

  /** The User's role in the Group; null when they are not a Group member of it. */
  async roleIn(groupId: number, userId: number): Promise<GroupRole | null> {
    // A User is a Group member of a handful of Groups: reading them all is cheap.
    const member = (await this.groupMembers.findByUser(userId)).find((m) => m.groupId === groupId)
    return member?.role ?? null
  }

  /** Since when the User has their role in the Group; null when they are not a Group member of it. */
  async roleSince(groupId: number, userId: number): Promise<Date | null> {
    return this.groupMembers.roleSince(groupId, userId)
  }

  /** Every Group member of the Group (Owners and Viewers), with their role, in the order they joined. */
  async members(groupId: number): Promise<GroupMemberRole[]> {
    return (await this.groupMembers.findByGroup(groupId)).map(memberRole)
  }

  /**
   * Every Group member of the Group (Owners and Viewers), with their role, in
   * the order they joined, holding the Group's lock (the one roster writes take)
   * until the running UnitOfWork ends (ADR-0014). Only inside a UnitOfWork.
   */
  async lockMembers(groupId: number): Promise<GroupMemberRole[]> {
    return (await this.groupMembers.lockByGroup(groupId)).map(memberRole)
  }

  /**
   * The Group members now in any of these Teams of the Group, each once, with
   * their role, in the order they joined the Group; null when any of the Teams
   * is not of the Group. After lockMembers, in the same UnitOfWork, nobody is
   * put in or taken out of a Team, and no Team is deleted, until it ends.
   */
  async teamMembers(groupId: number, teamIds: number[]): Promise<GroupMemberRole[] | null> {
    const wanted = new Set(teamIds)
    const teams = (await this.teams.findByGroup(groupId)).filter((t) => wanted.has(t.id))
    if (teams.length < wanted.size) return null
    const inTeams = new Set(teams.flatMap((t) => t.memberIds))
    return (await this.members(groupId)).filter((m) => inTeams.has(m.userId))
  }
}
