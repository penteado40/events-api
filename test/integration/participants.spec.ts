import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { GroupDirectory } from '../../src/modules/events/application/ports/group-directory.js'
import { UnitOfWork } from '../../src/shared/application/unit-of-work.js'
import { createTestApp, type TestApp } from './support/app.js'
import { testPrisma } from './support/database.js'
import {
  createEvent,
  createGroup,
  createGroupMember,
  createParticipant,
  createTeam,
  createTeamMember,
  createUser,
  sessionTokenFor,
} from './support/factories.js'

function errorOf(code: string) {
  return { error: { code, message: expect.any(String) } }
}

const MANAUS = {
  name: 'Shows em Manaus',
  place: 'Manaus - AM',
  period: { startDate: '2026-11-13', endDate: '2026-11-16', timezone: 'America/Manaus' },
}

describe('Participants', () => {
  let t: TestApp
  let run = 0
  let adminToken: string
  let groupId: number
  let ana: { id: number; token: string }
  let bia: { id: number; token: string }
  let caio: { id: number; token: string }
  let duda: { id: number; token: string }
  let outsiderToken: string

  beforeAll(async () => {
    t = await createTestApp()
    const admin = await createUser({ email: 'admin.participants@example.com', role: 'SUPER_ADMIN' })
    adminToken = sessionTokenFor(admin)
  })

  // The Vocal Livre: two Owners (Ana, Caio) and two Viewers (Bia, Duda), in the order they joined.
  beforeEach(async () => {
    run += 1
    await testPrisma().event.deleteMany()
    await testPrisma().groupMember.deleteMany()
    await testPrisma().group.deleteMany()
    groupId = (await createGroup({ name: 'Vocal Livre' })).id
    const otherGroupId = (await createGroup({ name: 'Outro' })).id
    async function member(name: string, phone: string, role: 'OWNER' | 'VIEWER') {
      const user = await createUser({
        name,
        phone,
        email: `${name.toLowerCase()}${run}@example.com`,
      })
      await createGroupMember({ groupId, userId: user.id, role })
      return { id: user.id, token: sessionTokenFor(user) }
    }
    ana = await member('Ana', '+5592911111111', 'OWNER')
    bia = await member('Bia', '+5592922222222', 'VIEWER')
    caio = await member('Caio', '+5592933333333', 'OWNER')
    duda = await member('Duda', '+5592944444444', 'VIEWER')
    const outsider = await createUser()
    await createGroupMember({ groupId: otherGroupId, userId: outsider.id, role: 'OWNER' })
    outsiderToken = sessionTokenFor(outsider)
  })

  afterAll(() => t.close())

  const participantsUrl = (eventId: number) => `/api/v1/events/${eventId}/participants`

  async function createManausAs(token: string): Promise<number> {
    const res = await t
      .http()
      .post(`/api/v1/groups/${groupId}/events`)
      .auth(token, { type: 'bearer' })
      .send(MANAUS)
    expect(res.status).toBe(201)
    return res.body.data.id
  }

  const VOCAL_LIVRE = () => [
    { userId: ana.id, name: 'Ana', phone: '+5592911111111', role: 'OWNER' },
    { userId: bia.id, name: 'Bia', phone: '+5592922222222', role: 'VIEWER' },
    { userId: caio.id, name: 'Caio', phone: '+5592933333333', role: 'OWNER' },
    { userId: duda.id, name: 'Duda', phone: '+5592944444444', role: 'VIEWER' },
  ]

  describe('POST /api/v1/groups/:id/events', () => {
    it('copies every Group member of the Vocal Livre, Owners and Viewers, to the Participants, as the Author', async () => {
      const eventId = await createManausAs(ana.token)

      const rows = await testPrisma().participant.findMany({
        where: { eventId },
        orderBy: { id: 'asc' },
      })
      expect(rows.map((r) => r.userId)).toEqual([ana.id, bia.id, caio.id, duda.id])
      expect(rows.every((r) => r.createdById === ana.id && r.updatedById === ana.id)).toBe(true)
    })

    it('copies nobody when the Event is refused', async () => {
      const res = await t
        .http()
        .post(`/api/v1/groups/${groupId}/events`)
        .auth(ana.token, { type: 'bearer' })
        .send({ ...MANAUS, period: { ...MANAUS.period, endDate: '2026-11-12' } })

      expect(res.status).toBe(400)
      expect(await testPrisma().participant.count()).toBe(0)
    })

    describe('with participantsFrom', () => {
      const createFrom = (participantsFrom: unknown) =>
        t
          .http()
          .post(`/api/v1/groups/${groupId}/events`)
          .auth(ana.token, { type: 'bearer' })
          .send({ ...MANAUS, participantsFrom })
      const participantIds = async (eventId: number) =>
        (
          await testPrisma().participant.findMany({ where: { eventId }, orderBy: { id: 'asc' } })
        ).map((r) => r.userId)

      async function team(name: string, ...userIds: number[]) {
        const { id } = await createTeam({ groupId, name })
        for (const userId of userIds) await createTeamMember({ groupId, teamId: id, userId })
        return id
      }

      it('copies who is in any of the Teams, once each, and keeps them when they leave the Team', async () => {
        const banda = await team('Banda', duda.id, bia.id)
        const tecnica = await team('Técnica', bia.id)

        const res = await createFrom({ teamIds: [banda, tecnica] })
        expect(res.status).toBe(201)
        const left = await t
          .http()
          .delete(`/api/v1/groups/${groupId}/teams/${banda}/members/${duda.id}`)
          .auth(ana.token, { type: 'bearer' })
        expect(left.status).toBe(204)

        expect(await participantIds(res.body.data.id)).toEqual([bia.id, duda.id])
      })

      it('answers 404 with a Team of another Group among them, creating nothing', async () => {
        const banda = await team('Banda', bia.id)
        const foreign = await createTeam({ groupId: (await createGroup()).id })

        const res = await createFrom({ teamIds: [banda, foreign.id] })

        expect(res.status).toBe(404)
        expect(res.body).toEqual(errorOf('NOT_FOUND'))
        expect(await testPrisma().event.count()).toBe(0)
      })

      it('refuses no Team at all with 400, naming participantsFrom.teamIds', async () => {
        const res = await createFrom({ teamIds: [] })

        expect(res.status).toBe(400)
        expect(res.body.error).toMatchObject({
          code: 'VALIDATION_ERROR',
          details: [expect.objectContaining({ path: 'participantsFrom.teamIds' })],
        })
      })

      it('makes the deletion of a Team wait for a copy in progress (ADR-0014)', async () => {
        const banda = await team('Banda', bia.id)
        const directory = t.app.get(GroupDirectory)
        let locked!: () => void
        const hasLock = new Promise<void>((resolve) => (locked = resolve))
        let release!: () => void
        const released = new Promise<void>((resolve) => (release = resolve))

        const copy = t.app.get(UnitOfWork).run(async () => {
          await directory.lockMembers(groupId)
          locked()
          await released
          return directory.teamMembers(groupId, [banda])
        })
        await hasLock
        // Sent from outside the unit: inside it, the app would join its transaction.
        let deleted = false
        const deletion = t
          .http()
          .delete(`/api/v1/groups/${groupId}/teams/${banda}`)
          .auth(ana.token, { type: 'bearer' })
          .then((res) => {
            deleted = true
            return res.status
          })
        await new Promise((resolve) => setTimeout(resolve, 300))
        const deletedMeanwhile = deleted
        release()

        expect(await copy).toEqual([{ userId: bia.id, role: 'VIEWER' }])
        expect(deletedMeanwhile).toBe(false)
        expect(await deletion).toBe(204)

        expect((await createFrom({ teamIds: [banda] })).status).toBe(404)
      })
    })
  })

  describe('GET /api/v1/events/:id/participants', () => {
    it('shows a Viewer the name, phone and role of each Participant, in the order of the list', async () => {
      const eventId = await createManausAs(ana.token)

      const res = await t.http().get(participantsUrl(eventId)).auth(bia.token, { type: 'bearer' })

      expect(res.status).toBe(200)
      expect(res.body).toEqual({ data: VOCAL_LIVRE() })
    })

    it('leaves out a Viewer added to the Group after the Event was created', async () => {
      const eventId = await createManausAs(caio.token)

      const added = await t
        .http()
        .post(`/api/v1/groups/${groupId}/viewers`)
        .auth(ana.token, { type: 'bearer' })
        .send({ email: `edu${run}@example.com`, name: 'Edu', phone: '+5592955555555' })
      expect(added.status).toBe(201)
      const edu = added.body.data.member.user

      const res = await t.http().get(participantsUrl(eventId)).auth(ana.token, { type: 'bearer' })
      expect(res.body.data.map((p: { userId: number }) => p.userId)).not.toContain(edu.id)
      expect(res.body).toEqual({ data: VOCAL_LIVRE() })
      // A new Event copies the Group of now, Edu included.
      const nextId = await createManausAs(ana.token)
      const next = await t.http().get(participantsUrl(nextId)).auth(ana.token, { type: 'bearer' })
      expect(next.body.data.map((p: { name: string }) => p.name)).toEqual([
        'Ana',
        'Bia',
        'Caio',
        'Duda',
        'Edu',
      ])
    })

    it('shows the list to a Group member who is not a Participant, and to the Super admin', async () => {
      const eventId = await createManausAs(ana.token)
      await testPrisma().participant.deleteMany({ where: { eventId, userId: duda.id } })

      const byDuda = await t
        .http()
        .get(participantsUrl(eventId))
        .auth(duda.token, { type: 'bearer' })
      const byAdmin = await t
        .http()
        .get(participantsUrl(eventId))
        .auth(adminToken, { type: 'bearer' })

      expect(byDuda.status).toBe(200)
      expect(byDuda.body.data.map((p: { name: string }) => p.name)).toEqual(['Ana', 'Bia', 'Caio'])
      expect(byAdmin.body).toEqual(byDuda.body)
    })

    it('answers 404 to who is not a Group member of its Group, and for an Event that does not exist', async () => {
      const eventId = await createManausAs(ana.token)

      const outsider = await t
        .http()
        .get(participantsUrl(eventId))
        .auth(outsiderToken, { type: 'bearer' })
      const missing = await t
        .http()
        .get(participantsUrl(eventId + 1000))
        .auth(adminToken, { type: 'bearer' })

      expect(outsider.status).toBe(404)
      expect(outsider.body).toEqual(errorOf('NOT_FOUND'))
      expect(missing.status).toBe(404)
    })

    it('answers 401 without a token', async () => {
      const eventId = (await createEvent({ groupId })).id

      const res = await t.http().get(participantsUrl(eventId))

      expect(res.status).toBe(401)
    })
  })

  describe('PUT and DELETE /api/v1/events/:id/participants/:userId', () => {
    const participantUrl = (eventId: number, userId: number) =>
      `${participantsUrl(eventId)}/${userId}`
    const namesIn = async (eventId: number) => {
      const res = await t.http().get(participantsUrl(eventId)).auth(ana.token, { type: 'bearer' })
      return res.body.data.map((p: { name: string }) => p.name)
    }
    const participantChanges = (eventId: number) =>
      testPrisma().change.findMany({
        where: { eventId, attribute: 'participant' },
        orderBy: { id: 'asc' },
      })

    it('lets an Owner take Duda off and add her back, each step a Change only the production sees', async () => {
      const eventId = await createManausAs(ana.token)

      const removed = await t
        .http()
        .delete(participantUrl(eventId, duda.id))
        .auth(caio.token, { type: 'bearer' })
      expect(removed.status).toBe(204)
      expect(await namesIn(eventId)).toEqual(['Ana', 'Bia', 'Caio'])

      const added = await t
        .http()
        .put(participantUrl(eventId, duda.id))
        .auth(ana.token, { type: 'bearer' })
      expect(added.status).toBe(204)
      expect(await namesIn(eventId)).toEqual(['Ana', 'Bia', 'Caio', 'Duda'])

      const everyone = [ana.id, bia.id, caio.id, duda.id]
      expect(await participantChanges(eventId)).toEqual([
        expect.objectContaining({
          eventItemId: null,
          before: duda.id,
          after: null,
          productionOnly: true,
          reachBefore: everyone,
          reachAfter: everyone,
          createdById: caio.id,
        }),
        expect.objectContaining({
          before: null,
          after: duda.id,
          productionOnly: true,
          createdById: ana.id,
        }),
      ])
      const row = await testPrisma().participant.findUnique({
        where: { eventId_userId: { eventId, userId: duda.id } },
      })
      expect(row).toMatchObject({ createdById: ana.id })
    })

    it('changes nothing when adding who is already a Participant', async () => {
      const eventId = await createManausAs(ana.token)

      const res = await t
        .http()
        .put(participantUrl(eventId, bia.id))
        .auth(ana.token, { type: 'bearer' })

      expect(res.status).toBe(204)
      expect(await namesIn(eventId)).toEqual(['Ana', 'Bia', 'Caio', 'Duda'])
      expect(await participantChanges(eventId)).toEqual([])
    })

    it('answers 404 to adding who is not a Group member, and to taking off who is not a Participant', async () => {
      const eventId = await createManausAs(ana.token)
      const stranger = await createUser()
      await t.http().delete(participantUrl(eventId, duda.id)).auth(ana.token, { type: 'bearer' })

      const add = await t
        .http()
        .put(participantUrl(eventId, stranger.id))
        .auth(ana.token, { type: 'bearer' })
      const remove = await t
        .http()
        .delete(participantUrl(eventId, duda.id))
        .auth(ana.token, { type: 'bearer' })

      expect(add.status).toBe(404)
      expect(add.body).toEqual(errorOf('NOT_FOUND'))
      expect(remove.status).toBe(404)
      expect(await participantChanges(eventId)).toHaveLength(1)
    })

    it('answers 409 EVENT_CANCELLED on a Cancelled Event, writing nothing', async () => {
      const eventId = await createManausAs(ana.token)
      const cancelled = await t
        .http()
        .post(`/api/v1/events/${eventId}/cancel`)
        .auth(ana.token, { type: 'bearer' })
      expect(cancelled.status).toBe(200)

      const remove = await t
        .http()
        .delete(participantUrl(eventId, duda.id))
        .auth(ana.token, { type: 'bearer' })
      const add = await t
        .http()
        .put(participantUrl(eventId, duda.id))
        .auth(ana.token, { type: 'bearer' })

      expect(remove.status).toBe(409)
      expect(remove.body).toEqual(errorOf('EVENT_CANCELLED'))
      expect(add.status).toBe(409)
      expect(await namesIn(eventId)).toEqual(['Ana', 'Bia', 'Caio', 'Duda'])
      expect(await participantChanges(eventId)).toEqual([])
    })

    it('answers 403 to a Viewer, 404 to who is not a Group member and 401 without a token', async () => {
      const eventId = await createManausAs(ana.token)

      const byViewer = await t
        .http()
        .delete(participantUrl(eventId, bia.id))
        .auth(bia.token, { type: 'bearer' })
      const addByViewer = await t
        .http()
        .put(participantUrl(eventId, bia.id))
        .auth(duda.token, { type: 'bearer' })
      const byOutsider = await t
        .http()
        .delete(participantUrl(eventId, bia.id))
        .auth(outsiderToken, { type: 'bearer' })
      const anonymous = await t.http().put(participantUrl(eventId, bia.id))

      expect(byViewer.status).toBe(403)
      expect(byViewer.body).toEqual(errorOf('FORBIDDEN'))
      expect(addByViewer.status).toBe(403)
      expect(byOutsider.status).toBe(404)
      expect(anonymous.status).toBe(401)
      expect(await namesIn(eventId)).toEqual(['Ana', 'Bia', 'Caio', 'Duda'])
    })

    it('lets the Super admin adjust the list', async () => {
      const eventId = await createManausAs(ana.token)

      const res = await t
        .http()
        .delete(participantUrl(eventId, ana.id))
        .auth(adminToken, { type: 'bearer' })

      expect(res.status).toBe(204)
      expect(await namesIn(eventId)).toEqual(['Bia', 'Caio', 'Duda'])
    })
  })

  describe('GET /api/v1/events/:id', () => {
    it('tells who asks whether they are a Participant, and gives the Super admin no Membership', async () => {
      // Bia goes, Duda does not: arranged straight in the tables.
      const eventId = (await createEvent({ groupId })).id
      await createParticipant({ eventId, userId: bia.id })

      const byBia = await t
        .http()
        .get(`/api/v1/events/${eventId}`)
        .auth(bia.token, { type: 'bearer' })
      const byDuda = await t
        .http()
        .get(`/api/v1/events/${eventId}`)
        .auth(duda.token, { type: 'bearer' })
      const byAdmin = await t
        .http()
        .get(`/api/v1/events/${eventId}`)
        .auth(adminToken, { type: 'bearer' })

      expect(byBia.body.data.membership).toEqual({ isParticipant: true })
      expect(byDuda.body.data.membership).toEqual({ isParticipant: false })
      expect(byAdmin.body.data.membership).toBeNull()
    })
  })

  describe('GET /api/v1/me', () => {
    const meOf = (token: string) => t.http().get('/api/v1/me').auth(token, { type: 'bearer' })

    it('says in the Membership the Events of the Group each one is a Participant of, Edu only in the one created after he joined', async () => {
      const manausId = await createManausAs(caio.token)
      const added = await t
        .http()
        .post(`/api/v1/groups/${groupId}/viewers`)
        .auth(ana.token, { type: 'bearer' })
        .send({ email: `edu.me${run}@example.com`, name: 'Edu', phone: '+5592955555555' })
      expect(added.status).toBe(201)
      const edu = added.body.data.member.user
      const nextId = await createManausAs(ana.token)

      const byEdu = await meOf(sessionTokenFor({ id: edu.id, email: edu.email }))
      const byBia = await meOf(bia.token)

      expect(byEdu.status).toBe(200)
      expect(byEdu.body.data.memberships).toEqual([
        { groupId, groupName: 'Vocal Livre', role: 'VIEWER', participantEventIds: [nextId] },
      ])
      expect(byBia.body.data.memberships).toEqual([
        {
          groupId,
          groupName: 'Vocal Livre',
          role: 'VIEWER',
          participantEventIds: [manausId, nextId],
        },
      ])
    })

    it('keeps the Super admin without Membership', async () => {
      await createManausAs(adminToken)

      const res = await meOf(adminToken)

      expect(res.body.data).toMatchObject({ isSuperAdmin: true, memberships: [] })
    })
  })

  describe('when someone is out of the Group', () => {
    const FUTURE = { startDate: '2099-11-13', endDate: '2099-11-16' }

    /** A published Event, over or not, with everyone of the Group in it and an item chosen only for one. */
    async function eventWithItemFor(userId: number, period = FUTURE) {
      const event = await createEvent({ groupId, state: 'PUBLISHED', ...period })
      for (const person of [ana, bia, caio, duda]) {
        await createParticipant({ eventId: event.id, userId: person.id })
      }
      const item = `/api/v1/events/${event.id}/items`
      const asAna = { type: 'bearer' } as const
      const created = await t.http().post(item).auth(ana.token, asAna).send({ name: 'Van' })
      const itemId: number = created.body.data.id
      await t.http().post(`${item}/${itemId}/publish`).auth(ana.token, asAna).expect(200)
      await t
        .http()
        .patch(`${item}/${itemId}`)
        .auth(ana.token, asAna)
        .send({ audience: { kind: 'SELECTED', userIds: [userId] } })
        .expect(200)
      return { eventId: event.id, itemId }
    }
    const participantsOf = async (eventId: number) =>
      (await testPrisma().participant.findMany({ where: { eventId }, orderBy: { id: 'asc' } })).map(
        (p) => p.userId,
      )
    const generalInfoFor = async (eventId: number, token: string) =>
      (await t.http().get(`/api/v1/events/${eventId}/schedule`).auth(token, { type: 'bearer' }))
        .body.data.generalInfo

    const exits = [
      {
        how: 'a Viewer taken out by an Owner',
        who: () => bia,
        leave: () =>
          t
            .http()
            .delete(`/api/v1/groups/${groupId}/viewers/${bia.id}`)
            .auth(ana.token, { type: 'bearer' }),
      },
      {
        how: 'an Owner taken out by the Super admin',
        who: () => caio,
        leave: () =>
          t
            .http()
            .delete(`/api/v1/groups/${groupId}/owners/${caio.id}`)
            .auth(adminToken, { type: 'bearer' }),
      },
      {
        how: 'an Owner who leaves',
        who: () => caio,
        leave: () =>
          t.http().post(`/api/v1/groups/${groupId}/leave`).auth(caio.token, { type: 'bearer' }),
      },
    ]

    it.each(exits)(
      'takes $how off the Events not over yet, leaving the item for the production alone',
      async ({ who, leave }) => {
        const { eventId, itemId } = await eventWithItemFor(who().id)
        const over = await eventWithItemFor(who().id, {
          startDate: '2020-01-01',
          endDate: '2020-01-02',
        })
        await testPrisma().change.deleteMany()

        const res = await leave()
        await t.settle()

        expect(res.status).toBe(204)
        const rest = [ana, bia, caio, duda].map((p) => p.id).filter((id) => id !== who().id)
        expect(await participantsOf(eventId)).toEqual(rest)
        expect(await participantsOf(over.eventId)).toContain(who().id)
        expect(await generalInfoFor(eventId, duda.token)).toEqual([])
        expect(await generalInfoFor(eventId, ana.token)).toEqual([
          expect.objectContaining({ id: itemId, audience: { kind: 'SELECTED', userIds: [] } }),
        ])
        const changes = await testPrisma().change.findMany({ orderBy: { id: 'asc' } })
        expect(changes).toEqual([
          expect.objectContaining({
            eventId,
            attribute: 'participant',
            productionOnly: true,
            createdById: null,
          }),
          expect.objectContaining({
            eventId,
            eventItemId: itemId,
            attribute: 'audience',
            before: { kind: 'SELECTED', userIds: [who().id] },
            after: { kind: 'SELECTED', userIds: [] },
            productionOnly: true,
            createdById: null,
          }),
        ])
      },
    )
  })
})
