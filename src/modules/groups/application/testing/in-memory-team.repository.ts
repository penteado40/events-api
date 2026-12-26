import { AppError } from '../../../../shared/domain/app-error.js'
import { createdWith, type Stamp } from '../../../../shared/domain/stamp.js'
import type { NewTeamProps, Team } from '../../domain/team.entity.js'
import { TeamRepository } from '../../domain/team.repository.js'

/**
 * Teams by id. Leaving the Group does not empty them here: the database does it
 * with the Group member's row, so the integration tests cover it.
 */
export class InMemoryTeamRepository extends TeamRepository {
  private readonly teams = new Map<number, Team>()
  private nextId = 1

  async findInGroup(groupId: number, id: number): Promise<Team | null> {
    const team = this.teams.get(id)
    return team && team.groupId === groupId ? team : null
  }

  async findByGroup(groupId: number): Promise<Team[]> {
    return [...this.teams.values()]
      .filter((t) => t.groupId === groupId)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
  }

  async create(props: NewTeamProps, stamp: Stamp): Promise<Team> {
    this.assertNameFree(props.groupId, props.name.value, null)
    const team: Team = {
      id: this.nextId++,
      groupId: props.groupId,
      name: props.name.value,
      memberIds: [],
      ...createdWith(stamp),
    }
    this.teams.set(team.id, team)
    return team
  }

  async save(team: Team): Promise<void> {
    this.assertNameFree(team.groupId, team.name, team.id)
    const memberIds = this.teams.get(team.id)?.memberIds ?? []
    this.teams.set(team.id, { ...team, memberIds })
  }

  async delete(id: number): Promise<void> {
    this.teams.delete(id)
  }

  async addMember({ id }: Team, userId: number, _stamp: Stamp): Promise<void> {
    const team = this.teams.get(id)
    if (!team) throw new AppError('NOT_FOUND')
    this.teams.set(id, { ...team, memberIds: [...team.memberIds, userId] })
  }

  async removeMember({ id }: Team, userId: number): Promise<void> {
    const team = this.teams.get(id)
    if (!team) return
    this.teams.set(id, { ...team, memberIds: team.memberIds.filter((m) => m !== userId) })
  }

  private assertNameFree(groupId: number, name: string, exceptId: number | null): void {
    // Case-insensitive, as the database index on (groupId, lower(name)).
    const key = name.toLowerCase()
    const taken = [...this.teams.values()].some(
      (t) => t.groupId === groupId && t.name.toLowerCase() === key && t.id !== exceptId,
    )
    if (taken) throw new AppError('TEAM_NAME_TAKEN')
  }
}
