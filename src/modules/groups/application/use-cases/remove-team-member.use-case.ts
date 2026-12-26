import type { UnitOfWork } from '../../../../shared/application/unit-of-work.js'
import { AppError } from '../../../../shared/domain/app-error.js'
import type { GroupMemberRepository } from '../../domain/group-member.repository.js'
import type { GroupRepository } from '../../domain/group.repository.js'
import type { TeamRepository } from '../../domain/team.repository.js'
import type { ActingUser } from '../actor.js'
import { requireTeamsManager } from '../team-access.js'

export interface RemoveTeamMemberInput {
  actor: ActingUser
  groupId: number
  teamId: number
  /** The person to take out of the Team. */
  userId: number
}

/**
 * An Owner of the Group, or the Super admin, takes a person out of a Team; they
 * stay in the Group. Who is not in the Team is NOT_FOUND. Under the Group's
 * lock (ADR-0014), as putting them in it.
 */
export class RemoveTeamMemberUseCase {
  constructor(
    private readonly groups: GroupRepository,
    private readonly members: GroupMemberRepository,
    private readonly teams: TeamRepository,
    private readonly unitOfWork: UnitOfWork,
  ) {}

  async execute(input: RemoveTeamMemberInput): Promise<void> {
    const { groupId, teamId, userId } = input
    await requireTeamsManager(input.actor, groupId, { groups: this.groups, members: this.members })

    await this.unitOfWork.run(async () => {
      await this.members.lockByGroup(groupId)
      const team = await this.teams.findInGroup(groupId, teamId)
      if (!team?.memberIds.includes(userId)) throw new AppError('NOT_FOUND')
      // Hard delete: the tie leaves no row to carry the Author (as GroupRoster.removeOwner).
      await this.teams.removeMember(team, userId)
    })
  }
}
