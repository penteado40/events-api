import { beforeEach, describe, expect, it } from 'vitest'
import { GroupName } from '../domain/group-name.vo.js'
import { TeamName } from '../domain/team-name.vo.js'
import { GroupLookup } from './group-lookup.js'
import { ANA, SCRIPT_STAMP } from './testing/groups-fixtures.js'
import { InMemoryGroupMemberRepository } from './testing/in-memory-group-member.repository.js'
import { InMemoryGroupRepository } from './testing/in-memory-group.repository.js'
import { InMemoryTeamRepository } from './testing/in-memory-team.repository.js'

describe('GroupLookup', () => {
  let members: InMemoryGroupMemberRepository
  let teams: InMemoryTeamRepository
  let lookup: GroupLookup

  beforeEach(async () => {
    const groups = new InMemoryGroupRepository()
    members = new InMemoryGroupMemberRepository()
    teams = new InMemoryTeamRepository()
    lookup = new GroupLookup(groups, members, teams)
    await groups.create({ name: GroupName.create('Vocal Livre') }, SCRIPT_STAMP)
    await groups.create({ name: GroupName.create('Coral') }, SCRIPT_STAMP)
  })

  it('tells whether a Group exists', async () => {
    expect(await lookup.exists(1)).toBe(true)
    expect(await lookup.exists(42)).toBe(false)
  })

  it('gives the role of the User in that Group only', async () => {
    members.add({ groupId: 1, userId: ANA.id, role: 'VIEWER' })
    members.add({ groupId: 2, userId: ANA.id, role: 'OWNER' })

    expect(await lookup.roleIn(1, ANA.id)).toBe('VIEWER')
    expect(await lookup.roleIn(2, ANA.id)).toBe('OWNER')
  })

  it('tells since when the User has their role in that Group: when they joined, or its last change, either way', async () => {
    const at = (day: string) => ({ by: null, at: new Date(`2026-11-${day}T12:00:00.000Z`) })
    members.insert({ groupId: 1, userId: ANA.id, role: 'VIEWER' }, at('01'))
    members.insert({ groupId: 2, userId: ANA.id, role: 'OWNER' }, at('02'))
    expect(await lookup.roleSince(1, ANA.id)).toEqual(at('01').at)
    expect(await lookup.roleSince(2, ANA.id)).toEqual(at('02').at)

    members.update({ groupId: 1, userId: ANA.id, role: 'OWNER' }, at('05'))
    expect(await lookup.roleSince(1, ANA.id)).toEqual(at('05').at)

    members.update({ groupId: 1, userId: ANA.id, role: 'VIEWER' }, at('09'))
    expect(await lookup.roleSince(1, ANA.id)).toEqual(at('09').at)
    expect(await lookup.roleSince(1, 42)).toBeNull()
  })

  it('gives every Group member of that Group only, with their role, in the order they joined', async () => {
    members.add({ groupId: 1, userId: 5, role: 'VIEWER' })
    members.add({ groupId: 2, userId: 6, role: 'OWNER' })
    members.add({ groupId: 1, userId: ANA.id, role: 'OWNER' })

    for (const read of [lookup.members(1), lookup.lockMembers(1)]) {
      expect(await read).toEqual([
        { userId: 5, role: 'VIEWER' },
        { userId: ANA.id, role: 'OWNER' },
      ])
    }
    expect(await lookup.members(42)).toEqual([])
    expect(await lookup.lockMembers(42)).toEqual([])
  })

  it('gives null to who is not a Group member of the Group', async () => {
    members.add({ groupId: 2, userId: ANA.id, role: 'OWNER' })

    expect(await lookup.roleIn(1, ANA.id)).toBeNull()
  })

  it('gives who is in any of the Teams once, in the order they joined, and null with a Team of another Group', async () => {
    const [banda, tecnica, outsiders] = await Promise.all([
      teams.create({ groupId: 1, name: TeamName.create('Banda') }, SCRIPT_STAMP),
      teams.create({ groupId: 1, name: TeamName.create('Técnica') }, SCRIPT_STAMP),
      teams.create({ groupId: 2, name: TeamName.create('Cantores') }, SCRIPT_STAMP),
    ])
    members.add({ groupId: 1, userId: 5, role: 'VIEWER' })
    members.add({ groupId: 1, userId: ANA.id, role: 'OWNER' })
    members.add({ groupId: 1, userId: 7, role: 'VIEWER' })
    members.add({ groupId: 2, userId: 7, role: 'VIEWER' })
    await teams.addMember(banda, ANA.id, SCRIPT_STAMP)
    await teams.addMember(tecnica, ANA.id, SCRIPT_STAMP)
    await teams.addMember(tecnica, 5, SCRIPT_STAMP)
    await teams.addMember(outsiders, 7, SCRIPT_STAMP)

    expect(await lookup.teamMembers(1, [banda.id, tecnica.id, banda.id])).toEqual([
      { userId: 5, role: 'VIEWER' },
      { userId: ANA.id, role: 'OWNER' },
    ])
    expect(await lookup.teamMembers(1, [])).toEqual([])
    expect(await lookup.teamMembers(1, [banda.id, outsiders.id])).toBeNull()
  })
})
