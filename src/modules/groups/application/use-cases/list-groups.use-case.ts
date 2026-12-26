import { AccessPolicy } from '../../domain/access-policy.js'
import type { Group } from '../../domain/group.entity.js'
import type {
  GroupMemberCount,
  GroupMemberRepository,
} from '../../domain/group-member.repository.js'
import type { GroupRepository } from '../../domain/group.repository.js'
import { type ActingUser, actorOf } from '../actor.js'

export interface ListGroupsInput {
  actor: ActingUser
}

export type ListGroupsOutput = ({ group: Group } & GroupMemberCount)[]

const NO_ONE: GroupMemberCount = { ownerCount: 0, memberCount: 0 }

/**
 * The Super admin sees every Group; a User sees the Groups they are a Group
 * member of. By name. Each with how many Owners and Group members it has, the
 * same people ListGroupMembersUseCase lists: Owners and Viewers, Pending users
 * included. Until its first Owner a Group has none (ADR-0017).
 */
export class ListGroupsUseCase {
  constructor(
    private readonly groups: GroupRepository,
    private readonly members: GroupMemberRepository,
  ) {}

  async execute(input: ListGroupsInput): Promise<ListGroupsOutput> {
    const groups = await this.visibleTo(input.actor)
    const counts = await this.members.countByGroups(groups.map((g) => g.id))
    return groups.map((group) => ({ group, ...(counts.get(group.id) ?? NO_ONE) }))
  }

  private async visibleTo(user: ActingUser): Promise<Group[]> {
    const actor = await actorOf(user, this.members)
    if (AccessPolicy.can(actor, { type: 'listAllGroups' })) return this.groups.findAll()

    const groups = await this.groups.findManyByIds([...actor.membership.keys()])
    // Always true today; the AccessPolicy stays the only owner of who sees what (ADR-0019).
    return groups.filter((g) => AccessPolicy.can(actor, { type: 'viewGroup', groupId: g.id }))
  }
}
