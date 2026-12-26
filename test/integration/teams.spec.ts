import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './support/app.js'
import { UnitOfWork } from '../../src/shared/application/unit-of-work.js'
import { GroupLookup } from '../../src/modules/groups/index.js'
import { GroupRosterRepository } from '../../src/modules/groups/domain/group-roster.repository.js'
import { TeamRepository } from '../../src/modules/groups/domain/team.repository.js'
import { testPrisma } from './support/database.js'
import {
  createGroup,
  createGroupMember,
  createTeam,
  createTeamMember,
  createUser,
  sessionTokenFor,
} from './support/factories.js'

function errorOf(code: string) {
  return { error: { code, message: expect.any(String) } }
}

describe('Teams', () => {
  let t: TestApp
  let adminId: number
  let adminToken: string
  let groupId: number
  let ownerId: number
  let ownerToken: string
  let viewerId: number
  let viewerToken: string
  let outsiderToken: string

  beforeAll(async () => {
    t = await createTestApp()
    const admin = await createUser({ email: 'admin.teams@example.com', role: 'SUPER_ADMIN' })
    adminId = admin.id
    adminToken = sessionTokenFor(admin)
  })

  beforeEach(async () => {
    await testPrisma().team.deleteMany()
    await testPrisma().groupMember.deleteMany()
    await testPrisma().group.deleteMany()
    const group = await createGroup({ name: 'Vocal Livre' })
    groupId = group.id
    const owner = await createUser()
    const viewer = await createUser()
    const outsider = await createUser()
    ownerId = owner.id
    viewerId = viewer.id
    await createGroupMember({ groupId, userId: owner.id, role: 'OWNER' })
    await createGroupMember({ groupId, userId: viewer.id, role: 'VIEWER' })
    ownerToken = sessionTokenFor(owner)
    viewerToken = sessionTokenFor(viewer)
    outsiderToken = sessionTokenFor(outsider)
  })

  afterAll(() => t.close())

  const teamsUrl = () => `/api/v1/groups/${groupId}/teams`

  describe('POST /api/v1/groups/:id/teams', () => {
    it('lets an Owner create a Team, recording them as the Author', async () => {
      const res = await t
        .http()
        .post(teamsUrl())
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: '  Banda  ' })

      expect(res.status).toBe(201)
      expect(res.body).toEqual({
        data: {
          id: expect.any(Number),
          groupId,
          name: 'Banda',
          members: [],
          createdAt: expect.any(String),
        },
      })
      const row = await testPrisma().team.findUniqueOrThrow({ where: { id: res.body.data.id } })
      expect(row).toMatchObject({ createdById: ownerId, updatedById: ownerId })
    })

    it('lets the Super admin create a Team in any Group, as its Author', async () => {
      const res = await t
        .http()
        .post(teamsUrl())
        .auth(adminToken, { type: 'bearer' })
        .send({ name: 'Banda' })

      expect(res.status).toBe(201)
      const row = await testPrisma().team.findUniqueOrThrow({ where: { id: res.body.data.id } })
      expect(row).toMatchObject({ createdById: adminId, updatedById: adminId })
    })

    it('refuses a name the Group already has in another casing with 409 TEAM_NAME_TAKEN', async () => {
      await createTeam({ groupId, name: 'Banda' })

      const res = await t
        .http()
        .post(teamsUrl())
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: ' bANDA ' })

      expect(res.status).toBe(409)
      expect(res.body).toEqual(errorOf('TEAM_NAME_TAKEN'))
      expect(await testPrisma().team.count()).toBe(1)
    })

    it('enforces the case-insensitive name in the database', async () => {
      await createTeam({ groupId, name: 'Banda' })

      await expect(createTeam({ groupId, name: 'banda' })).rejects.toThrow()
    })

    it('refuses a name the Group already has with 409 TEAM_NAME_TAKEN', async () => {
      await createTeam({ groupId, name: 'Banda' })

      const res = await t
        .http()
        .post(teamsUrl())
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Banda' })

      expect(res.status).toBe(409)
      expect(res.body).toEqual(errorOf('TEAM_NAME_TAKEN'))
      expect(await testPrisma().team.count()).toBe(1)
    })

    it('allows the same name in another Group', async () => {
      const other = await createGroup()
      await createTeam({ groupId: other.id, name: 'Banda' })

      const res = await t
        .http()
        .post(teamsUrl())
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Banda' })

      expect(res.status).toBe(201)
    })

    it('refuses a Viewer with 403 FORBIDDEN', async () => {
      const res = await t
        .http()
        .post(teamsUrl())
        .auth(viewerToken, { type: 'bearer' })
        .send({ name: 'Banda' })

      expect(res.status).toBe(403)
      expect(res.body).toEqual(errorOf('FORBIDDEN'))
      expect(await testPrisma().team.count()).toBe(0)
    })

    it('answers 404 to who is not a Group member', async () => {
      const res = await t
        .http()
        .post(teamsUrl())
        .auth(outsiderToken, { type: 'bearer' })
        .send({ name: 'Banda' })

      expect(res.status).toBe(404)
      expect(res.body).toEqual(errorOf('NOT_FOUND'))
    })

    it('refuses an empty or unknown body with 400 VALIDATION_ERROR', async () => {
      const empty = await t
        .http()
        .post(teamsUrl())
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: '   ' })
      const extra = await t
        .http()
        .post(teamsUrl())
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Banda', color: 'red' })

      expect(empty.status).toBe(400)
      expect(empty.body.error.code).toBe('VALIDATION_ERROR')
      expect(extra.status).toBe(400)
    })

    it('answers 401 without a token', async () => {
      const res = await t.http().post(teamsUrl()).send({ name: 'Banda' })

      expect(res.status).toBe(401)
    })
  })

  describe('GET /api/v1/groups/:id/teams', () => {
    beforeEach(async () => {
      await createTeam({ groupId, name: 'Técnica' })
      await createTeam({ groupId, name: 'Banda' })
      const other = await createGroup()
      await createTeam({ groupId: other.id, name: 'Cantores' })
    })

    it('lists the Teams of the Group by name to a Viewer, an Owner and the Super admin', async () => {
      for (const token of [viewerToken, ownerToken, adminToken]) {
        const res = await t.http().get(teamsUrl()).auth(token, { type: 'bearer' })

        expect(res.status).toBe(200)
        expect(res.body.data.map((team: { name: string }) => team.name)).toEqual([
          'Banda',
          'Técnica',
        ])
      }
    })

    it('answers 404 to who is not a Group member', async () => {
      const res = await t.http().get(teamsUrl()).auth(outsiderToken, { type: 'bearer' })

      expect(res.status).toBe(404)
      expect(res.body).toEqual(errorOf('NOT_FOUND'))
    })

    it('answers 401 without a token', async () => {
      expect((await t.http().get(teamsUrl())).status).toBe(401)
    })
  })

  describe('PATCH /api/v1/groups/:id/teams/:teamId', () => {
    it('lets an Owner rename a Team, recording them as the editor', async () => {
      const team = await createTeam({ groupId, name: 'Banda' })

      const res = await t
        .http()
        .patch(`${teamsUrl()}/${team.id}`)
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: ' Músicos ' })

      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({ id: team.id, groupId, name: 'Músicos' })
      const row = await testPrisma().team.findUniqueOrThrow({ where: { id: team.id } })
      expect(row).toMatchObject({ name: 'Músicos', updatedById: ownerId, createdById: null })
    })

    it('answers with who is in the Team, whom the new name does not change', async () => {
      const team = await createTeam({ groupId, name: 'Banda' })
      await createTeamMember({ groupId, teamId: team.id, userId: viewerId })

      const res = await t
        .http()
        .patch(`${teamsUrl()}/${team.id}`)
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Músicos' })

      expect(res.body.data.members).toEqual([{ userId: viewerId }])
    })

    it('refuses a name another Team of the Group has with 409 TEAM_NAME_TAKEN', async () => {
      const team = await createTeam({ groupId, name: 'Banda' })
      await createTeam({ groupId, name: 'Técnica' })

      const res = await t
        .http()
        .patch(`${teamsUrl()}/${team.id}`)
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Técnica' })

      expect(res.status).toBe(409)
      expect(res.body).toEqual(errorOf('TEAM_NAME_TAKEN'))
    })

    it('refuses a name another Team has in another casing with 409 TEAM_NAME_TAKEN', async () => {
      const team = await createTeam({ groupId, name: 'Banda' })
      await createTeam({ groupId, name: 'Técnica' })

      const res = await t
        .http()
        .patch(`${teamsUrl()}/${team.id}`)
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'tÉcnica' })

      expect(res.status).toBe(409)
      expect(res.body).toEqual(errorOf('TEAM_NAME_TAKEN'))
    })

    it('lets a Team change the casing of its own name', async () => {
      const team = await createTeam({ groupId, name: 'Banda' })

      const res = await t
        .http()
        .patch(`${teamsUrl()}/${team.id}`)
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'BANDA' })

      expect(res.status).toBe(200)
      expect(res.body.data.name).toBe('BANDA')
      expect((await testPrisma().team.findUniqueOrThrow({ where: { id: team.id } })).name).toBe(
        'BANDA',
      )
    })

    it('refuses a Viewer with 403 FORBIDDEN, keeping the name', async () => {
      const team = await createTeam({ groupId, name: 'Banda' })

      const res = await t
        .http()
        .patch(`${teamsUrl()}/${team.id}`)
        .auth(viewerToken, { type: 'bearer' })
        .send({ name: 'Músicos' })

      expect(res.status).toBe(403)
      expect(res.body).toEqual(errorOf('FORBIDDEN'))
      expect((await testPrisma().team.findUniqueOrThrow({ where: { id: team.id } })).name).toBe(
        'Banda',
      )
    })

    it('answers 404 to who is not a Group member, and for a Team of another Group', async () => {
      const team = await createTeam({ groupId, name: 'Banda' })
      const other = await createGroup()
      const foreign = await createTeam({ groupId: other.id, name: 'Cantores' })

      const outsider = await t
        .http()
        .patch(`${teamsUrl()}/${team.id}`)
        .auth(outsiderToken, { type: 'bearer' })
        .send({ name: 'Músicos' })
      const wrongGroup = await t
        .http()
        .patch(`${teamsUrl()}/${foreign.id}`)
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Músicos' })

      expect(outsider.status).toBe(404)
      expect(wrongGroup.status).toBe(404)
      expect(wrongGroup.body).toEqual(errorOf('NOT_FOUND'))
    })

    it('answers 401 without a token', async () => {
      const team = await createTeam({ groupId })

      const res = await t.http().patch(`${teamsUrl()}/${team.id}`).send({ name: 'Músicos' })

      expect(res.status).toBe(401)
    })
  })

  describe('DELETE /api/v1/groups/:id/teams/:teamId', () => {
    it('lets an Owner delete a Team', async () => {
      const team = await createTeam({ groupId })

      const res = await t
        .http()
        .delete(`${teamsUrl()}/${team.id}`)
        .auth(ownerToken, { type: 'bearer' })

      expect(res.status).toBe(204)
      expect(await testPrisma().team.count()).toBe(0)
    })

    it('lets the Super admin delete a Team', async () => {
      const team = await createTeam({ groupId })

      const res = await t
        .http()
        .delete(`${teamsUrl()}/${team.id}`)
        .auth(adminToken, { type: 'bearer' })

      expect(res.status).toBe(204)
    })

    it('refuses a Viewer with 403 FORBIDDEN, keeping the Team', async () => {
      const team = await createTeam({ groupId })

      const res = await t
        .http()
        .delete(`${teamsUrl()}/${team.id}`)
        .auth(viewerToken, { type: 'bearer' })

      expect(res.status).toBe(403)
      expect(res.body).toEqual(errorOf('FORBIDDEN'))
      expect(await testPrisma().team.count()).toBe(1)
    })

    it('answers 404 to who is not a Group member, and for a Team of another Group', async () => {
      const team = await createTeam({ groupId })
      const other = await createGroup()
      const foreign = await createTeam({ groupId: other.id })

      const outsider = await t
        .http()
        .delete(`${teamsUrl()}/${team.id}`)
        .auth(outsiderToken, { type: 'bearer' })
      const wrongGroup = await t
        .http()
        .delete(`${teamsUrl()}/${foreign.id}`)
        .auth(ownerToken, { type: 'bearer' })

      expect(outsider.status).toBe(404)
      expect(wrongGroup.status).toBe(404)
      expect(await testPrisma().team.count()).toBe(2)
    })

    it('answers 401 without a token', async () => {
      const team = await createTeam({ groupId })

      expect((await t.http().delete(`${teamsUrl()}/${team.id}`)).status).toBe(401)
    })
  })

  it('deletes the Teams with their Group, and who was in them', async () => {
    const team = await createTeam({ groupId })
    await createTeamMember({ groupId, teamId: team.id, userId: viewerId })

    await testPrisma().group.delete({ where: { id: groupId } })

    expect(await testPrisma().team.count()).toBe(0)
  })

  describe('/api/v1/groups/:id/teams/:teamId/members/:userId', () => {
    let teamId: number
    let other: { groupId: number; teamId: number; userId: number }

    beforeEach(async () => {
      teamId = (await createTeam({ groupId, name: 'Banda' })).id
      const otherGroup = (await createGroup()).id
      other = {
        groupId: otherGroup,
        teamId: (await createTeam({ groupId: otherGroup })).id,
        userId: (await createUser()).id,
      }
      await createGroupMember({ groupId: otherGroup, userId: other.userId })
    })

    const memberUrl = (team: number, userId: number) => `${teamsUrl()}/${team}/members/${userId}`
    const rows = () =>
      testPrisma().teamMember.findMany({
        select: { teamId: true, userId: true },
        orderBy: { id: 'asc' },
      })

    it('lets an Owner and the Super admin put people in a Team and take them out', async () => {
      for (const [token, userId] of [
        [ownerToken, viewerId],
        [ownerToken, viewerId], // again: nothing changes
        [adminToken, ownerId],
      ] as const) {
        const res = await t.http().put(memberUrl(teamId, userId)).auth(token, { type: 'bearer' })
        expect(res.status).toBe(204)
      }
      const row = await testPrisma().teamMember.findFirstOrThrow({ where: { userId: viewerId } })
      expect(row).toMatchObject({ createdById: ownerId, updatedById: ownerId })

      const list = await t.http().get(teamsUrl()).auth(viewerToken, { type: 'bearer' })
      expect(list.body.data).toEqual([
        {
          id: teamId,
          groupId,
          name: 'Banda',
          members: [{ userId: viewerId }, { userId: ownerId }],
          createdAt: expect.any(String),
        },
      ])

      const removal = () =>
        t.http().delete(memberUrl(teamId, viewerId)).auth(ownerToken, { type: 'bearer' })
      expect((await removal()).status).toBe(204)
      expect((await removal()).status).toBe(404)
      expect(await rows()).toEqual([{ teamId, userId: ownerId }])
      expect(await testPrisma().groupMember.count({ where: { groupId } })).toBe(2)
    })

    it('refuses a Viewer with 403, who is outside the Group with 404 and no token with 401', async () => {
      await createTeamMember({ groupId, teamId, userId: viewerId })
      for (const method of ['put', 'delete'] as const) {
        const url = memberUrl(teamId, viewerId)
        const viewer = await t.http()[method](url).auth(viewerToken, { type: 'bearer' })
        const outsider = await t.http()[method](url).auth(outsiderToken, { type: 'bearer' })
        expect(viewer.status).toBe(403)
        expect(outsider.status).toBe(404)
        expect((await t.http()[method](url)).status).toBe(401)
      }
      expect(await rows()).toEqual([{ teamId, userId: viewerId }])
    })

    it('never mixes Groups: a person, a Team or a Group of another one is 404', async () => {
      await createTeamMember(other)
      const before = await rows()
      const foreign = `/api/v1/groups/${other.groupId}/teams/${other.teamId}/members/${other.userId}`
      for (const method of ['put', 'delete'] as const) {
        for (const [url, token] of [
          [memberUrl(teamId, other.userId), ownerToken],
          [memberUrl(teamId, other.userId), adminToken],
          [memberUrl(other.teamId, viewerId), ownerToken],
          [memberUrl(other.teamId, other.userId), ownerToken],
          [foreign, ownerToken],
        ] as const) {
          const res = await t.http()[method](url).auth(token, { type: 'bearer' })
          expect(res.status).toBe(404)
          expect(res.body).toEqual(errorOf('NOT_FOUND'))
        }
      }
      expect(await rows()).toEqual(before)
    })

    it('refuses in the database a Team and a person of different Groups', async () => {
      await expect(createTeamMember({ groupId, teamId, userId: other.userId })).rejects.toThrow()
      await expect(
        createTeamMember({ groupId, teamId: other.teamId, userId: viewerId }),
      ).rejects.toThrow()
    })

    it('answers NOT_FOUND when the Team is deleted before the person is written in it', async () => {
      const teams = t.app.get(TeamRepository)
      const team = (await teams.findInGroup(groupId, teamId))!
      await teams.delete(teamId)

      await expect(
        teams.addMember(team, viewerId, { by: ownerId, at: new Date() }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    })

    it('tells other contexts who is in the Teams of the Group', async () => {
      await createTeamMember({ groupId, teamId, userId: viewerId })
      await createTeamMember(other)

      expect(await t.app.get(GroupLookup).teamMembers(groupId, [teamId, other.teamId])).toEqual([
        { userId: viewerId, role: 'VIEWER' },
      ])
    })

    describe('leaving the Group', () => {
      let leaverId: number
      let leaverToken: string
      let otherTeamOfTheirs: { teamId: number; userId: number }

      /** Someone in two Teams of the Group, and in a Team of another Group, which they stay in. */
      async function arrangeLeaver(role: 'OWNER' | 'VIEWER') {
        const leaver = await createUser()
        leaverId = leaver.id
        leaverToken = sessionTokenFor(leaver)
        await createGroupMember({ groupId, userId: leaverId, role })
        await createGroupMember({ groupId: other.groupId, userId: leaverId })
        const second = await createTeam({ groupId, name: 'Técnica' })
        await createTeamMember({ groupId, teamId, userId: leaverId })
        await createTeamMember({ groupId, teamId: second.id, userId: leaverId })
        await createTeamMember({ groupId, teamId, userId: ownerId })
        otherTeamOfTheirs = { teamId: other.teamId, userId: leaverId }
        await createTeamMember({ groupId: other.groupId, ...otherTeamOfTheirs })
      }

      const groupUrl = () => `/api/v1/groups/${groupId}`

      it.each([
        [
          'a Viewer removed',
          'VIEWER',
          'delete',
          (): string => `/viewers/${leaverId}`,
          (): string => ownerToken,
        ],
        [
          'an Owner removed',
          'OWNER',
          'delete',
          (): string => `/owners/${leaverId}`,
          (): string => adminToken,
        ],
        ['an Owner who leaves', 'OWNER', 'post', (): string => '/leave', (): string => leaverToken],
      ] as const)(
        'takes %s out of every Team of the Group',
        async (_who, role, method, path, token) => {
          await arrangeLeaver(role)

          const res = await t
            .http()
            [method](groupUrl() + path())
            .auth(token(), { type: 'bearer' })

          expect(res.status).toBe(204)
          expect(await rows()).toEqual([{ teamId, userId: ownerId }, otherTeamOfTheirs])
        },
      )

      it('keeps them in the Teams when the exit is rolled back', async () => {
        await arrangeLeaver('VIEWER')
        const before = await rows()
        const rosters = t.app.get(GroupRosterRepository)

        await expect(
          t.app.get(UnitOfWork).run(async () => {
            const roster = (await rosters.lockByGroup(groupId))!
            roster.removeViewer(leaverId, new Date())
            await rosters.save(roster)
            throw new Error('fails after the write')
          }),
        ).rejects.toThrow('fails after the write')

        expect(await rows()).toEqual(before)
      })
    })
  })
})
