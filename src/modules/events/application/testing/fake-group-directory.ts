import type { GroupMemberRole, GroupRole } from '../../domain/event-access-policy.js'
import { GroupDirectory } from '../ports/group-directory.js'

/** The Groups and Group members the test arranges, standing in for the groups context. */
export class FakeGroupDirectory extends GroupDirectory {
  private readonly groups = new Set<number>()
  private readonly roles = new Map<string, GroupRole>()
  private readonly since = new Map<string, Date>()

  addGroup(groupId: number): this {
    this.groups.add(groupId)
    return this
  }

  /** `since`: when they got the role; long ago unless given. */
  addMember(groupId: number, userId: number, role: GroupRole, since = new Date(0)): this {
    this.groups.add(groupId)
    this.roles.set(`${groupId}:${userId}`, role)
    this.since.set(`${groupId}:${userId}`, since)
    return this
  }

  async exists(groupId: number): Promise<boolean> {
    return this.groups.has(groupId)
  }

  async members(groupId: number): Promise<GroupMemberRole[]> {
    const members: GroupMemberRole[] = []
    for (const [key, role] of this.roles) {
      const [group, userId] = key.split(':').map(Number)
      if (group === groupId) members.push({ userId: userId!, role })
    }
    return members
  }

  /** The in-memory unit of work already runs one unit at a time: no lock to take. */
  async lockMembers(groupId: number): Promise<GroupMemberRole[]> {
    return this.members(groupId)
  }

  async ownerSince(groupId: number, userId: number): Promise<Date | null> {
    const key = `${groupId}:${userId}`
    return this.roles.get(key) === 'OWNER' ? (this.since.get(key) ?? null) : null
  }

  async roleIn(groupId: number, userId: number): Promise<GroupRole | null> {
    return this.roles.get(`${groupId}:${userId}`) ?? null
  }
}
