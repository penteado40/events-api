import type { ListGroupMembersOutput } from '../application/use-cases/list-group-members.use-case.js'
import type { ListGroupsOutput } from '../application/use-cases/list-groups.use-case.js'
import type { GroupActivationLink, GroupUser } from '../application/ports/group-user-accounts.js'
import type { GroupMember } from '../domain/group-member.js'
import type { Group } from '../domain/group.entity.js'
import type {
  ActivationLinkJson,
  GroupJson,
  GroupListItemJson,
  GroupMemberJson,
  GroupMemberListItemJson,
  GroupRoleJson,
} from './dto/group.dto.js'

export const GroupPresenter = {
  toJson(group: Group): GroupJson {
    return { id: group.id, name: group.name, createdAt: group.createdAt.toISOString() }
  },

  toListJson(entries: ListGroupsOutput): GroupListItemJson[] {
    return entries.map(({ group, ownerCount, memberCount }) => ({
      ...GroupPresenter.toJson(group),
      ownerCount,
      memberCount,
    }))
  },

  toMemberJson(member: GroupMember, user: GroupUser): GroupMemberJson {
    return {
      groupId: member.groupId,
      role: member.role,
      user: { id: user.id, name: user.name, email: user.email, isPending: user.isPending },
    }
  },

  toMemberListJson(entries: ListGroupMembersOutput): GroupMemberListItemJson[] {
    return entries.map(({ member, user }) => ({
      userId: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: member.role,
      isPending: user.isPending,
    }))
  },

  toRoleJson(member: GroupMember): GroupRoleJson {
    return { groupId: member.groupId, userId: member.userId, role: member.role }
  },

  toActivationLinkJson(link: GroupActivationLink): ActivationLinkJson {
    return { url: link.url, expiresAt: link.expiresAt.toISOString() }
  },
}
