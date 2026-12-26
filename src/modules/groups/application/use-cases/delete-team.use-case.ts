import type { UnitOfWork } from '../../../../shared/application/unit-of-work.js'
import { AppError } from '../../../../shared/domain/app-error.js'
import type { GroupMemberRepository } from '../../domain/group-member.repository.js'
import type { GroupRepository } from '../../domain/group.repository.js'
import type { TeamRepository } from '../../domain/team.repository.js'
import type { ActingUser } from '../actor.js'
import { requireTeamsManager } from '../team-access.js'

export interface DeleteTeamInput {
  actor: ActingUser
  groupId: number
  teamId: number
}

/**
 * An Owner of the Group, or the Super admin, deletes a Team. Under the Group's
 * lock (ADR-0014): who is copying the Team to an Event finishes first.
 */
export class DeleteTeamUseCase {
  constructor(
    private readonly groups: GroupRepository,
    private readonly members: GroupMemberRepository,
    private readonly teams: TeamRepository,
    private readonly unitOfWork: UnitOfWork,
  ) {}

  async execute(input: DeleteTeamInput): Promise<void> {
    await requireTeamsManager(input.actor, input.groupId, {
      groups: this.groups,
      members: this.members,
    })
    await this.unitOfWork.run(async () => {
      await this.members.lockByGroup(input.groupId)
      const team = await this.teams.findInGroup(input.groupId, input.teamId)
      if (!team) throw new AppError('NOT_FOUND')
      // Hard delete, with no Author trace (ADR-0013: soft delete case by case). A Team is a
      // copy shortcut nothing depends on as history, and its authorship lived on the row.
      await this.teams.delete(team.id)
    })
  }
}
