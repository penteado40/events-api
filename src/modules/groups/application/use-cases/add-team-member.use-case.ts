import type { Clock } from '../../../../shared/application/clock.js'
import type { UnitOfWork } from '../../../../shared/application/unit-of-work.js'
import { AppError } from '../../../../shared/domain/app-error.js'
import type { GroupMemberRepository } from '../../domain/group-member.repository.js'
import type { GroupRepository } from '../../domain/group.repository.js'
import type { TeamRepository } from '../../domain/team.repository.js'
import type { ActingUser } from '../actor.js'
import { requireTeamsManager } from '../team-access.js'

export interface AddTeamMemberInput {
  actor: ActingUser
  groupId: number
  teamId: number
  /** The Group member to put in the Team. */
  userId: number
}

/**
 * An Owner of the Group, or the Super admin, puts a Group member of that Group
 * (Owner or Viewer) in one of its Teams; a person who is not a Group member of
 * it is NOT_FOUND. Who is already in the Team stays as they are. Under the Group's lock (ADR-0014): someone
 * leaving the Group meanwhile is not put in the Team.
 */
export class AddTeamMemberUseCase {
  constructor(
    private readonly groups: GroupRepository,
    private readonly members: GroupMemberRepository,
    private readonly teams: TeamRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: Clock,
  ) {}

  async execute(input: AddTeamMemberInput): Promise<void> {
    const { groupId, teamId, userId } = input
    await requireTeamsManager(input.actor, groupId, { groups: this.groups, members: this.members })
    const stamp = { by: input.actor.id, at: this.clock.now() }

    await this.unitOfWork.run(async () => {
      const groupMembers = await this.members.lockByGroup(groupId)
      const team = await this.teams.findInGroup(groupId, teamId)
      if (!team || !groupMembers.some((m) => m.userId === userId)) throw new AppError('NOT_FOUND')
      if (team.memberIds.includes(userId)) return
      await this.teams.addMember(team, userId, stamp)
    })
  }
}
