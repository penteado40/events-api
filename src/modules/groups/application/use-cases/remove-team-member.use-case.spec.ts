import { beforeEach, describe, expect, it } from 'vitest'
import { InMemoryUnitOfWork } from '../../../../shared/application/testing/in-memory-unit-of-work.js'
import { AppError } from '../../../../shared/domain/app-error.js'
import { GroupName } from '../../domain/group-name.vo.js'
import { TeamName } from '../../domain/team-name.vo.js'
import { ANA, SCRIPT_STAMP, SUPER_ADMIN } from '../testing/groups-fixtures.js'
import { InMemoryGroupMemberRepository } from '../testing/in-memory-group-member.repository.js'
import { InMemoryGroupRepository } from '../testing/in-memory-group.repository.js'
import { InMemoryTeamRepository } from '../testing/in-memory-team.repository.js'
import { RemoveTeamMemberUseCase } from './remove-team-member.use-case.js'

const JOAO = 5

describe('RemoveTeamMemberUseCase', () => {
  let members: InMemoryGroupMemberRepository
  let teams: InMemoryTeamRepository
  let removeTeamMember: RemoveTeamMemberUseCase

  beforeEach(async () => {
    const groups = new InMemoryGroupRepository()
    members = new InMemoryGroupMemberRepository()
    teams = new InMemoryTeamRepository()
    removeTeamMember = new RemoveTeamMemberUseCase(groups, members, teams, new InMemoryUnitOfWork())
    await groups.create({ name: GroupName.create('Vocal Livre') }, SCRIPT_STAMP)
    await groups.create({ name: GroupName.create('Outro') }, SCRIPT_STAMP)
    const banda = await teams.create({ groupId: 1, name: TeamName.create('Banda') }, SCRIPT_STAMP)
    const cantores = await teams.create(
      { groupId: 2, name: TeamName.create('Cantores') },
      SCRIPT_STAMP,
    )
    members.add({ groupId: 1, userId: ANA.id, role: 'OWNER' })
    for (const team of [banda, cantores]) {
      members.add({ groupId: team.groupId, userId: JOAO, role: 'VIEWER' })
      await teams.addMember(team, JOAO, SCRIPT_STAMP)
    }
  })

  it('lets an Owner take a person out of the Team, who stays in the Group', async () => {
    await removeTeamMember.execute({ actor: ANA, groupId: 1, teamId: 1, userId: JOAO })

    expect((await teams.findInGroup(1, 1))?.memberIds).toEqual([])
    expect(members.ofGroup(1)).toHaveLength(2)
  })

  it('answers NOT_FOUND for who is not in the Team, and for a Team of another Group', async () => {
    for (const actor of [ANA, SUPER_ADMIN]) {
      await expect(
        removeTeamMember.execute({ actor, groupId: 1, teamId: 1, userId: ANA.id }),
      ).rejects.toEqual(new AppError('NOT_FOUND'))
      await expect(
        removeTeamMember.execute({ actor, groupId: 1, teamId: 2, userId: JOAO }),
      ).rejects.toEqual(new AppError('NOT_FOUND'))
    }
    expect((await teams.findInGroup(2, 2))?.memberIds).toEqual([JOAO])
  })

  it('refuses a Viewer with FORBIDDEN, even for themselves', async () => {
    const viewer = { id: JOAO, isSuperAdmin: false }
    await expect(
      removeTeamMember.execute({ actor: viewer, groupId: 1, teamId: 1, userId: JOAO }),
    ).rejects.toEqual(new AppError('FORBIDDEN'))
    expect((await teams.findInGroup(1, 1))?.memberIds).toEqual([JOAO])
  })
})
