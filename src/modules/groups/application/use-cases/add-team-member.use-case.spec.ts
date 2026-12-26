import { beforeEach, describe, expect, it } from 'vitest'
import { FixedClock } from '../../../../shared/application/testing/fixed-clock.js'
import { InMemoryUnitOfWork } from '../../../../shared/application/testing/in-memory-unit-of-work.js'
import { AppError } from '../../../../shared/domain/app-error.js'
import { GroupName } from '../../domain/group-name.vo.js'
import { TeamName } from '../../domain/team-name.vo.js'
import { ANA, SCRIPT_STAMP, SUPER_ADMIN } from '../testing/groups-fixtures.js'
import { InMemoryGroupMemberRepository } from '../testing/in-memory-group-member.repository.js'
import { InMemoryGroupRepository } from '../testing/in-memory-group.repository.js'
import { InMemoryTeamRepository } from '../testing/in-memory-team.repository.js'
import { AddTeamMemberUseCase } from './add-team-member.use-case.js'

const NOW = new Date('2026-12-26T12:00:00.000Z')
const JOAO = 5
const OUTSIDER = 6

describe('AddTeamMemberUseCase', () => {
  let members: InMemoryGroupMemberRepository
  let teams: InMemoryTeamRepository
  let addTeamMember: AddTeamMemberUseCase

  beforeEach(async () => {
    const groups = new InMemoryGroupRepository()
    members = new InMemoryGroupMemberRepository()
    teams = new InMemoryTeamRepository()
    addTeamMember = new AddTeamMemberUseCase(
      groups,
      members,
      teams,
      new InMemoryUnitOfWork(),
      new FixedClock(NOW),
    )
    await groups.create({ name: GroupName.create('Vocal Livre') }, SCRIPT_STAMP)
    await groups.create({ name: GroupName.create('Outro') }, SCRIPT_STAMP)
    await teams.create({ groupId: 1, name: TeamName.create('Banda') }, SCRIPT_STAMP)
    await teams.create({ groupId: 1, name: TeamName.create('Técnica') }, SCRIPT_STAMP)
    await teams.create({ groupId: 2, name: TeamName.create('Cantores') }, SCRIPT_STAMP)
    members.add({ groupId: 1, userId: ANA.id, role: 'OWNER' })
    members.add({ groupId: 1, userId: JOAO, role: 'VIEWER' })
    members.add({ groupId: 2, userId: OUTSIDER, role: 'VIEWER' })
  })

  const memberIds = async (groupId: number, teamId: number) =>
    (await teams.findInGroup(groupId, teamId))?.memberIds

  it('lets an Owner put any Group member in several Teams, whatever their role', async () => {
    await addTeamMember.execute({ actor: ANA, groupId: 1, teamId: 1, userId: JOAO })
    await addTeamMember.execute({ actor: ANA, groupId: 1, teamId: 1, userId: ANA.id })
    await addTeamMember.execute({ actor: ANA, groupId: 1, teamId: 2, userId: JOAO })

    expect(await memberIds(1, 1)).toEqual([JOAO, ANA.id])
    expect(await memberIds(1, 2)).toEqual([JOAO])
  })

  it('lets the Super admin, and changes nothing for who is already in the Team', async () => {
    const input = { actor: SUPER_ADMIN, groupId: 1, teamId: 1, userId: JOAO }
    await addTeamMember.execute(input)
    await addTeamMember.execute(input)

    expect(await memberIds(1, 1)).toEqual([JOAO])
  })

  it('refuses a Viewer with FORBIDDEN, and the Owner of another Group with NOT_FOUND', async () => {
    const viewer = { id: JOAO, isSuperAdmin: false }
    await expect(
      addTeamMember.execute({ actor: viewer, groupId: 1, teamId: 1, userId: JOAO }),
    ).rejects.toEqual(new AppError('FORBIDDEN'))
    await expect(
      addTeamMember.execute({ actor: ANA, groupId: 2, teamId: 3, userId: OUTSIDER }),
    ).rejects.toEqual(new AppError('NOT_FOUND'))
  })

  it('never mixes Groups: a person or a Team of another one is NOT_FOUND', async () => {
    for (const actor of [ANA, SUPER_ADMIN]) {
      await expect(
        addTeamMember.execute({ actor, groupId: 1, teamId: 1, userId: OUTSIDER }),
      ).rejects.toEqual(new AppError('NOT_FOUND'))
      await expect(
        addTeamMember.execute({ actor, groupId: 1, teamId: 3, userId: JOAO }),
      ).rejects.toEqual(new AppError('NOT_FOUND'))
    }
    expect(await memberIds(1, 1)).toEqual([])
    expect(await memberIds(2, 3)).toEqual([])
  })
})
