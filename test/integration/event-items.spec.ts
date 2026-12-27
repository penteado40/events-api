import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PrismaUnitOfWork } from '../../src/shared/infrastructure/prisma-unit-of-work.js'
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

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

describe('Event items and the schedule', () => {
  let t: TestApp
  let adminToken: string
  let ownerId: number
  let ownerToken: string
  let viewerId: number
  let viewerToken: string
  let outsiderToken: string
  let eventId: number
  let otherEventId: number

  beforeAll(async () => {
    t = await createTestApp()
    const admin = await createUser({ email: 'admin.items@example.com', role: 'SUPER_ADMIN' })
    adminToken = sessionTokenFor(admin)
  })

  beforeEach(async () => {
    await testPrisma().event.deleteMany()
    await testPrisma().groupMember.deleteMany()
    await testPrisma().group.deleteMany()
    const groupId = (await createGroup({ name: 'Vocal Livre' })).id
    const otherGroupId = (await createGroup({ name: 'Outro' })).id
    const owner = await createUser()
    const viewer = await createUser()
    const outsider = await createUser()
    ownerId = owner.id
    viewerId = viewer.id
    await createGroupMember({ groupId, userId: owner.id, role: 'OWNER' })
    await createGroupMember({ groupId, userId: viewer.id, role: 'VIEWER' })
    await createGroupMember({ groupId: otherGroupId, userId: outsider.id, role: 'OWNER' })
    ownerToken = sessionTokenFor(owner)
    viewerToken = sessionTokenFor(viewer)
    outsiderToken = sessionTokenFor(outsider)
    // The Manaus trip, 13 to 16 of November, in the zone of Manaus.
    eventId = (
      await createEvent({
        groupId,
        name: 'Shows em Manaus',
        startDate: '2026-11-13',
        endDate: '2026-11-16',
        timezone: 'America/Manaus',
      })
    ).id
    otherEventId = (await createEvent({ groupId })).id
  })

  afterAll(() => t.close())

  const itemsUrl = (id = eventId) => `/api/v1/events/${id}/items`
  const itemUrl = (itemId: number, id = eventId) => `/api/v1/events/${id}/items/${itemId}`
  const scheduleUrl = (id = eventId) => `/api/v1/events/${id}/schedule`

  async function createItem(body: Record<string, unknown>, token = ownerToken) {
    return t.http().post(itemsUrl()).auth(token, { type: 'bearer' }).send(body)
  }

  describe('POST /api/v1/events/:id/items', () => {
    it('lets an Owner create a published Event item, with date and time as written, as its Author', async () => {
      const res = await createItem({
        name: ' Passagem de som ',
        date: '2026-11-14',
        time: '15:00',
        place: { name: 'Teatro Amazonas', address: 'Largo de São Sebastião, s/n' },
      })

      expect(res.status).toBe(201)
      expect(res.body).toEqual({
        data: {
          id: expect.any(Number),
          eventId,
          name: 'Passagem de som',
          when: { date: '2026-11-14', time: '15:00', timezone: 'America/Manaus' },
          place: {
            name: 'Teatro Amazonas',
            address: 'Largo de São Sebastião, s/n',
            timezone: null,
          },
          state: 'PUBLISHED',
          highlight: false,
          audience: { kind: 'ALL' },
          createdAt: expect.stringMatching(ISO_UTC),
          updatedAt: expect.stringMatching(ISO_UTC),
        },
      })
      const row = await testPrisma().eventItem.findUniqueOrThrow({
        where: { id: res.body.data.id },
      })
      expect(row).toMatchObject({ createdById: ownerId, updatedById: ownerId, time: '15:00' })
    })

    it('keeps the zone of the place, never converting the time', async () => {
      const res = await createItem({
        name: 'Técnica viaja para Manaus',
        date: '2026-11-12',
        time: '08:00',
        place: { name: 'Aeroporto de Guarulhos', timezone: 'America/Sao_Paulo' },
      })

      expect(res.status).toBe(201)
      expect(res.body.data.when).toEqual({
        date: '2026-11-12',
        time: '08:00',
        timezone: 'America/Sao_Paulo',
      })
    })

    it('creates an item of the General info, with no date', async () => {
      const res = await createItem({ name: 'O que levar' })

      expect(res.status).toBe(201)
      expect(res.body.data).toMatchObject({ when: null, place: null })
    })

    it('answers 400 EVENT_ITEM_TIME_WITHOUT_DATE to a time with no date', async () => {
      const res = await createItem({ name: 'Show', time: '19:00' })

      expect(res.status).toBe(400)
      expect(res.body).toEqual(errorOf('EVENT_ITEM_TIME_WITHOUT_DATE'))
      expect(await testPrisma().eventItem.count()).toBe(0)
    })

    it('answers 400 VALIDATION_ERROR to a time out of HH:mm, a bad zone or an empty place', async () => {
      for (const body of [
        { name: 'Show', date: '2026-11-14', time: '7:00' },
        { name: 'Show', place: { timezone: 'Manaus' } },
        { name: 'Show', place: { name: '  ' } },
      ]) {
        const res = await createItem(body)
        expect(res.status).toBe(400)
        expect(res.body.error.code).toBe('VALIDATION_ERROR')
      }
    })

    it('lets the Super admin create an Event item', async () => {
      const res = await createItem({ name: 'O que levar' }, adminToken)

      expect(res.status).toBe(201)
    })

    it('answers 403 to a Viewer and 404 to who is not a Group member, or for an unknown Event', async () => {
      expect((await createItem({ name: 'Show' }, viewerToken)).status).toBe(403)
      expect((await createItem({ name: 'Show' }, outsiderToken)).status).toBe(404)
      const unknown = await t
        .http()
        .post(itemsUrl(999_999))
        .auth(adminToken, { type: 'bearer' })
        .send({ name: 'Show' })
      expect(unknown.status).toBe(404)
    })

    it('answers 401 with no token', async () => {
      const res = await t.http().post(itemsUrl()).send({ name: 'Show' })

      expect(res.status).toBe(401)
    })
  })

  describe('PATCH /api/v1/events/:id/items/:itemId', () => {
    let itemId: number

    beforeEach(async () => {
      itemId = (await createItem({ name: 'Passagem de som', date: '2026-11-14', time: '15:00' }))
        .body.data.id
    })

    function patch(body: Record<string, unknown>, token = ownerToken, url = itemUrl(itemId)) {
      return t.http().patch(url).auth(token, { type: 'bearer' }).send(body)
    }

    it('lets an Owner change what is sent, keeping the rest', async () => {
      const res = await patch({ time: '16:00', place: { timezone: 'America/Manaus' } })

      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({
        name: 'Passagem de som',
        when: { date: '2026-11-14', time: '16:00', timezone: 'America/Manaus' },
        place: { name: null, address: null, timezone: 'America/Manaus' },
      })
    })

    it('clears date and time together, moving the item to the General info', async () => {
      const res = await patch({ date: null, time: null })

      expect(res.status).toBe(200)
      expect(res.body.data.when).toBeNull()
    })

    it('answers 400 EVENT_ITEM_TIME_WITHOUT_DATE when only the date is cleared', async () => {
      const res = await patch({ date: null })

      expect(res.status).toBe(400)
      expect(res.body).toEqual(errorOf('EVENT_ITEM_TIME_WITHOUT_DATE'))
    })

    it('answers 400 VALIDATION_ERROR to an empty body', async () => {
      expect((await patch({})).status).toBe(400)
    })

    it('answers 403 to a Viewer, and 404 for an item of another Event or to who is not a Group member', async () => {
      expect((await patch({ name: 'Som' }, viewerToken)).status).toBe(403)
      expect((await patch({ name: 'Som' }, outsiderToken)).status).toBe(404)
      expect((await patch({ name: 'Som' }, ownerToken, itemUrl(itemId, otherEventId))).status).toBe(
        404,
      )
    })
  })

  describe('the Audience chosen', () => {
    let itemId: number
    let otherViewerId: number
    let otherViewerToken: string

    /** A published Event where the Owner and both Viewers are Participants, with a published item. */
    beforeEach(async () => {
      const groupId = (await testPrisma().event.findUniqueOrThrow({ where: { id: eventId } }))
        .groupId
      const other = await createUser()
      otherViewerId = other.id
      otherViewerToken = sessionTokenFor(other)
      await createGroupMember({ groupId, userId: other.id, role: 'VIEWER' })
      for (const userId of [ownerId, viewerId, otherViewerId]) {
        await createParticipant({ eventId, userId })
      }
      itemId = (await createItem({ name: 'Van 1', date: '2026-11-14', time: '10:00' })).body.data.id
      const published = await t
        .http()
        .post(`/api/v1/events/${eventId}/publish`)
        .auth(ownerToken, { type: 'bearer' })
      expect(published.status).toBe(200)
    })

    function patch(body: Record<string, unknown>, token = ownerToken) {
      return t.http().patch(itemUrl(itemId)).auth(token, { type: 'bearer' }).send(body)
    }
    const itemsSeenBy = async (token: string) => {
      const res = await t.http().get(scheduleUrl()).auth(token, { type: 'bearer' })
      expect(res.status).toBe(200)
      return res.body.data.timeline.flatMap((day: { items: { id: number }[] }) =>
        day.items.map((i) => i.id),
      )
    }

    it('lets an Owner choose the people among the Participants: a Viewer on the list sees the item, one off it does not', async () => {
      const res = await patch({ audience: { kind: 'SELECTED', userIds: [otherViewerId] } })

      expect(res.status).toBe(200)
      expect(res.body.data.audience).toEqual({ kind: 'SELECTED', userIds: [otherViewerId] })
      expect(await itemsSeenBy(otherViewerToken)).toEqual([itemId])
      expect(await itemsSeenBy(viewerToken)).toEqual([])
      expect(await itemsSeenBy(ownerToken)).toEqual([itemId])
    })

    describe('in the schedule', () => {
      const as = (token: string) => ({
        get: async () => {
          const res = await t.http().get(scheduleUrl()).auth(token, { type: 'bearer' })
          expect(res.status).toBe(200)
          return res.body.data
        },
        post: async (path: string, body = {}) => {
          const res = await t
            .http()
            .post(`/api/v1/events/${eventId}${path}`)
            .auth(token, { type: 'bearer' })
            .send(body)
          expect(res.status, JSON.stringify(res.body)).toBeLessThan(300)
          return res.body.data
        },
      })
      const chosen = () => ({ kind: 'SELECTED', userIds: [viewerId, otherViewerId] })

      /** The Van 1 chosen for both Viewers and in Highlight, beside one for "Todos" with no date. */
      beforeEach(async () => {
        expect((await patch({ audience: chosen(), highlight: true })).status).toBe(200)
        const { id } = await as(ownerToken).post('/items', { name: 'O que levar' })
        await as(ownerToken).post(`/items/${id}/publish`)
      })

      it('gives the Owner and the Super admin the Audience of each item, as the PATCH does', async () => {
        for (const token of [ownerToken, adminToken]) {
          const { generalInfo, timeline, summary } = await as(token).get()
          expect(generalInfo[0].audience).toEqual({ kind: 'ALL' })
          expect(timeline[0].items[0].audience).toEqual(chosen())
          expect(summary[0].audience).toEqual(chosen())
        }
      })

      it('gives it in the schedule the reorder answers, only the production reorders', async () => {
        const { generalInfo } = await as(ownerToken).get()
        const res = await t
          .http()
          .put(`${itemsUrl()}/order`)
          .auth(ownerToken, { type: 'bearer' })
          .send({ itemIds: generalInfo.map((i: { id: number }) => i.id) })

        expect(res.status).toBe(200)
        expect(res.body.data.timeline[0].items[0].audience).toEqual(chosen())
      })

      it('never gives a Viewer the Audience: not in the items, the Summary, the marks nor the removed', async () => {
        const { seenUpTo } = await as(viewerToken).get()
        await as(viewerToken).post('/last-seen', { seenUpTo })
        // Still reached, with a mark of the time; the Audience changed too.
        expect(
          (await patch({ time: '11:00', audience: { kind: 'SELECTED', userIds: [viewerId] } }))
            .status,
        ).toBe(200)

        const reached = await as(viewerToken).get()
        expect(reached.generalInfo).toHaveLength(1)
        expect(reached.timeline[0].items[0].marks).toHaveLength(1)
        expect(reached.summary).toHaveLength(1)
        expect(JSON.stringify(reached)).not.toMatch(/audience|userId/i)

        await patch({ audience: { kind: 'SELECTED', userIds: [otherViewerId] } })
        const left = await as(viewerToken).get()
        expect(left.removed).toHaveLength(1)
        expect(JSON.stringify(left)).not.toMatch(/audience|userId/i)
      })
    })

    it('records the change of the Audience as a Change only the production sees, with the reach of before and of after', async () => {
      await patch({ audience: { kind: 'SELECTED', userIds: [otherViewerId] } })
      await patch({ audience: { kind: 'ALL' } })

      const changes = await testPrisma().change.findMany({
        where: { eventId, attribute: 'audience' },
        orderBy: { id: 'asc' },
      })
      const everyone = [ownerId, viewerId, otherViewerId]
      expect(changes).toEqual([
        expect.objectContaining({
          eventItemId: itemId,
          before: { kind: 'ALL' },
          after: { kind: 'SELECTED', userIds: [otherViewerId] },
          productionOnly: true,
          reachBefore: everyone,
          reachAfter: [ownerId, otherViewerId],
          createdById: ownerId,
        }),
        expect.objectContaining({
          before: { kind: 'SELECTED', userIds: [otherViewerId] },
          after: { kind: 'ALL' },
          productionOnly: true,
          reachBefore: [ownerId, otherViewerId],
          reachAfter: everyone,
        }),
      ])
      expect(await itemsSeenBy(viewerToken)).toEqual([itemId])
      expect(await testPrisma().eventItemAudienceMember.count()).toBe(0)
    })

    it('answers 409 NOT_A_PARTICIPANT to choosing who is not a Participant, writing nothing', async () => {
      await testPrisma().participant.deleteMany({ where: { eventId, userId: viewerId } })

      const res = await patch({
        name: 'Van 2',
        audience: { kind: 'SELECTED', userIds: [viewerId] },
      })

      expect(res.status).toBe(409)
      expect(res.body).toEqual(errorOf('NOT_A_PARTICIPANT'))
      const row = await testPrisma().eventItem.findUniqueOrThrow({ where: { id: itemId } })
      expect(row).toMatchObject({ name: 'Van 1', audienceKind: 'ALL' })
      expect(await testPrisma().change.count({ where: { attribute: 'audience' } })).toBe(0)
    })

    it('takes who leaves the Participants off the Audiences chosen of the Event', async () => {
      await patch({ audience: { kind: 'SELECTED', userIds: [viewerId, otherViewerId] } })

      const removed = await t
        .http()
        .delete(`/api/v1/events/${eventId}/participants/${otherViewerId}`)
        .auth(ownerToken, { type: 'bearer' })

      expect(removed.status).toBe(204)
      const members = await testPrisma().eventItemAudienceMember.findMany({
        where: { eventItemId: itemId },
        select: { userId: true },
      })
      expect(members).toEqual([{ userId: viewerId }])
      expect(await itemsSeenBy(otherViewerToken)).toEqual([])
      expect(await itemsSeenBy(viewerToken)).toEqual([itemId])
    })

    describe('once the last one chosen left the Participants', () => {
      const EMPTY = { kind: 'SELECTED', userIds: [] }

      beforeEach(async () => {
        await patch({ audience: { kind: 'SELECTED', userIds: [otherViewerId] } })
        const removed = await t
          .http()
          .delete(`/api/v1/events/${eventId}/participants/${otherViewerId}`)
          .auth(ownerToken, { type: 'bearer' })
        expect(removed.status).toBe(204)
      })

      it('reaches no Viewer, never going back to "Todos"', async () => {
        expect(await itemsSeenBy(viewerToken)).toEqual([])
        expect(await itemsSeenBy(otherViewerToken)).toEqual([])
      })

      it('gives the Owner and the Super admin the item, with a list of no one', async () => {
        for (const token of [ownerToken, adminToken]) {
          const res = await t.http().get(scheduleUrl()).auth(token, { type: 'bearer' })
          expect(res.body.data.timeline[0].items).toEqual([
            expect.objectContaining({ id: itemId, audience: EMPTY }),
          ])
        }
      })

      it('keeps the list of no one through an edit of anything else, still refusing to choose it', async () => {
        const renamed = await patch({ name: 'Van 2' })
        expect(renamed.status).toBe(200)
        expect(renamed.body.data.audience).toEqual(EMPTY)

        expect((await patch({ audience: EMPTY })).status).toBe(400)
      })

      it('reaches the people the Owner chooses again', async () => {
        const chosen = await patch({ audience: { kind: 'SELECTED', userIds: [viewerId] } })
        expect(chosen.status).toBe(200)
        expect(await itemsSeenBy(viewerToken)).toEqual([itemId])
      })

      it('reaches the Participants when the Owner puts it back at "Todos"', async () => {
        expect((await patch({ audience: { kind: 'ALL' } })).status).toBe(200)
        expect(await itemsSeenBy(viewerToken)).toEqual([itemId])
      })
    })

    it('records a Change of the Audience on each item that loses who leaves, stamping the item', async () => {
      const second = await createItem({ name: 'Van 2', date: '2026-11-14' })
      const secondId: number = second.body.data.id
      // Born in Draft, as the Event is published: released, so it reaches the Viewers.
      await t
        .http()
        .post(`${itemUrl(secondId)}/publish`)
        .auth(ownerToken, { type: 'bearer' })
      const untouched = await createItem({ name: 'Show', date: '2026-11-14' })
      await patch({ audience: { kind: 'SELECTED', userIds: [viewerId, otherViewerId] } })
      await t
        .http()
        .patch(itemUrl(secondId))
        .auth(ownerToken, { type: 'bearer' })
        .send({ audience: { kind: 'SELECTED', userIds: [otherViewerId] } })
      // Frozen for the edits of the production, a Cancelled item still loses who leaves.
      const cancelled = await t
        .http()
        .post(`${itemUrl(secondId)}/cancel`)
        .auth(ownerToken, { type: 'bearer' })
      expect(cancelled.status).toBe(200)
      await testPrisma().change.deleteMany({ where: { eventId } })
      await testPrisma().eventItem.updateMany({ where: { eventId }, data: { updatedById: null } })

      const removed = await t
        .http()
        .delete(`/api/v1/events/${eventId}/participants/${otherViewerId}`)
        .auth(ownerToken, { type: 'bearer' })

      expect(removed.status).toBe(204)
      const changes = await testPrisma().change.findMany({
        where: { eventId, attribute: 'audience' },
        orderBy: { id: 'asc' },
      })
      expect(changes).toEqual([
        expect.objectContaining({
          eventItemId: itemId,
          before: { kind: 'SELECTED', userIds: [viewerId, otherViewerId] },
          after: { kind: 'SELECTED', userIds: [viewerId] },
          productionOnly: true,
          reachBefore: [ownerId, viewerId, otherViewerId],
          reachAfter: [ownerId, viewerId],
          createdById: ownerId,
        }),
        expect.objectContaining({
          eventItemId: secondId,
          before: { kind: 'SELECTED', userIds: [otherViewerId] },
          after: { kind: 'SELECTED', userIds: [] },
          productionOnly: true,
          reachBefore: [ownerId, otherViewerId],
          reachAfter: [ownerId],
          createdById: ownerId,
        }),
      ])
      const rows = await testPrisma().eventItem.findMany({
        where: { eventId },
        select: { id: true, state: true, updatedById: true },
        orderBy: { id: 'asc' },
      })
      expect(rows).toEqual([
        { id: itemId, state: 'PUBLISHED', updatedById: ownerId },
        { id: secondId, state: 'CANCELLED', updatedById: ownerId },
        { id: untouched.body.data.id, state: 'DRAFT', updatedById: null },
      ])
    })

    describe('while someone leaves the Participants', () => {
      type Write = () => PromiseLike<{ status: number }>

      /** How many sessions of this database wait on a lock now. */
      async function waitingOnLocks(): Promise<number> {
        const [row] = await testPrisma().$queryRaw<{ count: number }[]>`
          SELECT count(*)::int AS count FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`
        return row!.count
      }

      type Tx = ReturnType<PrismaUnitOfWork['transaction']>

      /**
       * Holds the Event's row, with the write given in progress on it, while
       * the writes after it queue up on the locks, in that order, each seen
       * waiting before the next starts; then commits and lets them go.
       */
      async function queueBehindTheEvent(
        writes: Write[],
        inProgress: (tx: Tx) => Promise<unknown> = async () => undefined,
      ): Promise<number[]> {
        const unitOfWork = t.app.get(PrismaUnitOfWork)
        let release!: () => void
        const released = new Promise<void>((resolve) => (release = resolve))
        let locked!: () => void
        const hasLocked = new Promise<void>((resolve) => (locked = resolve))
        const holding = unitOfWork.run(async () => {
          const tx = unitOfWork.transaction()
          await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId} FOR UPDATE`
          await inProgress(tx)
          locked()
          await released
        })
        await Promise.race([hasLocked, holding])
        const queued: Promise<{ status: number }>[] = []
        try {
          for (const write of writes) {
            queued.push(Promise.resolve(write()))
            await expect.poll(waitingOnLocks, { timeout: 3_000 }).toBe(queued.length)
          }
        } finally {
          release()
          await holding
        }
        return (await Promise.all(queued)).map((res) => res.status)
      }

      const leave: Write = () =>
        t
          .http()
          .delete(`/api/v1/events/${eventId}/participants/${otherViewerId}`)
          .auth(ownerToken, { type: 'bearer' })

      const changesOf = (attribute: string) =>
        testPrisma().change.findMany({ where: { eventId, eventItemId: itemId, attribute } })

      const chosen = async () =>
        (
          await testPrisma().eventItemAudienceMember.findMany({
            where: { eventItemId: itemId },
            orderBy: { userId: 'asc' },
          })
        ).map((member) => member.userId)

      // The write in progress holds only the Event, not the Group: these two fail
      // if the exit, or the edit, reads the item before it holds the Event.
      it('takes who leaves off the item as an edit in progress leaves it', async () => {
        await patch({ audience: { kind: 'SELECTED', userIds: [viewerId, otherViewerId] } })
        await testPrisma().change.deleteMany({ where: { eventId } })

        const statuses = await queueBehindTheEvent([leave], async (tx) => {
          await tx.eventItem.update({ where: { id: itemId }, data: { name: 'Van 9' } })
          await tx.eventItemAudienceMember.create({
            data: { eventItemId: itemId, userId: ownerId },
          })
        })

        expect(statuses).toEqual([204])
        const row = await testPrisma().eventItem.findUniqueOrThrow({ where: { id: itemId } })
        expect(row).toMatchObject({ name: 'Van 9', audienceKind: 'SELECTED' })
        expect(await chosen()).toEqual([ownerId, viewerId])
        expect(await changesOf('audience')).toEqual([
          expect.objectContaining({
            before: { kind: 'SELECTED', userIds: [ownerId, viewerId, otherViewerId] },
            after: { kind: 'SELECTED', userIds: [ownerId, viewerId] },
          }),
        ])
      })

      it('edits the item as an exit in progress leaves it, never bringing back who left', async () => {
        await patch({ audience: { kind: 'SELECTED', userIds: [viewerId, otherViewerId] } })
        await testPrisma().change.deleteMany({ where: { eventId } })

        const statuses = await queueBehindTheEvent([() => patch({ name: 'Van 9' })], async (tx) => {
          await tx.participant.deleteMany({ where: { eventId, userId: otherViewerId } })
          await tx.eventItemAudienceMember.deleteMany({
            where: { eventItemId: itemId, userId: otherViewerId },
          })
        })

        expect(statuses).toEqual([200])
        expect(await chosen()).toEqual([viewerId])
        expect(await changesOf('name')).toEqual([
          expect.objectContaining({ after: 'Van 9', reachBefore: [ownerId, viewerId] }),
        ])
        expect(await changesOf('audience')).toEqual([])
      })

      it.each(['edit', 'exit'])(
        'loses neither the edit of the item nor the exit, with the %s first',
        async (first) => {
          await patch({ audience: { kind: 'SELECTED', userIds: [viewerId, otherViewerId] } })
          await testPrisma().change.deleteMany({ where: { eventId } })
          const edit: Write = () => patch({ name: 'Van 9' })

          const statuses =
            first === 'edit'
              ? await queueBehindTheEvent([edit, leave])
              : await queueBehindTheEvent([leave, edit])

          expect(statuses).toEqual(first === 'edit' ? [200, 204] : [204, 200])
          const row = await testPrisma().eventItem.findUniqueOrThrow({ where: { id: itemId } })
          expect(row).toMatchObject({ name: 'Van 9', audienceKind: 'SELECTED' })
          expect(await chosen()).toEqual([viewerId])
          expect(await changesOf('audience')).toEqual([
            expect.objectContaining({
              before: { kind: 'SELECTED', userIds: [viewerId, otherViewerId] },
              after: { kind: 'SELECTED', userIds: [viewerId] },
              reachBefore: [ownerId, viewerId, otherViewerId],
              reachAfter: [ownerId, viewerId],
            }),
          ])
          // Who left is reached by the edit only when it came before the exit.
          const reach = first === 'edit' ? [ownerId, viewerId, otherViewerId] : [ownerId, viewerId]
          expect(await changesOf('name')).toEqual([
            expect.objectContaining({
              before: 'Van 1',
              after: 'Van 9',
              reachBefore: reach,
              reachAfter: reach,
            }),
          ])
        },
      )

      it.each(['Field', 'exit'])(
        'loses neither a new people Field of the item nor the exit, with the %s first',
        async (first) => {
          await patch({ audience: { kind: 'SELECTED', userIds: [ownerId, otherViewerId] } })
          await testPrisma().change.deleteMany({ where: { eventId } })
          const addField: Write = () =>
            t
              .http()
              .post(`${itemUrl(itemId)}/fields`)
              .auth(ownerToken, { type: 'bearer' })
              .send({ kind: 'PEOPLE', name: 'Carro 1', people: [{ userId: viewerId }] })

          const statuses =
            first === 'Field'
              ? await queueBehindTheEvent([addField, leave])
              : await queueBehindTheEvent([leave, addField])

          expect(statuses).toEqual(first === 'Field' ? [201, 204] : [204, 201])
          const people = await testPrisma().eventItemFieldPerson.findMany({
            where: { field: { eventItemId: itemId } },
          })
          expect(people.map((person) => person.userId)).toEqual([viewerId])
          expect(await chosen()).toEqual([ownerId])
          // The Viewer in the Field weighs in the reach of the exit only when the Field came first.
          expect(await changesOf('audience')).toEqual([
            expect.objectContaining({
              before: { kind: 'SELECTED', userIds: [ownerId, otherViewerId] },
              after: { kind: 'SELECTED', userIds: [ownerId] },
              reachBefore:
                first === 'Field' ? [ownerId, viewerId, otherViewerId] : [ownerId, otherViewerId],
              reachAfter: first === 'Field' ? [ownerId, viewerId] : [ownerId],
            }),
          ])
          expect(await changesOf('field')).toHaveLength(1)
        },
      )
    })

    it('answers 400 to an Audience chosen with an empty list, writing nothing', async () => {
      const res = await patch({ audience: { kind: 'SELECTED', userIds: [] } })

      expect(res.status).toBe(400)
      // The published app reads this path to point at "Quem vê".
      expect(res.body.error.details).toEqual([
        expect.objectContaining({ path: 'audience.userIds' }),
      ])
      const row = await testPrisma().eventItem.findUniqueOrThrow({ where: { id: itemId } })
      expect(row.audienceKind).toBe('ALL')
    })

    it('answers 400 VALIDATION_ERROR to an Audience of an unknown kind or with no people', async () => {
      expect((await patch({ audience: { kind: 'TEAMS' } })).status).toBe(400)
      expect((await patch({ audience: { kind: 'SELECTED' } })).status).toBe(400)
      expect((await patch({ audience: { kind: 'ALL', userIds: [viewerId] } })).status).toBe(400)
    })

    describe('from Teams', () => {
      let groupId: number
      let outsiderId: number

      /** A Group member who does not go to the Event. */
      beforeEach(async () => {
        const event = await testPrisma().event.findUniqueOrThrow({ where: { id: eventId } })
        groupId = event.groupId
        outsiderId = (await createUser()).id
        await createGroupMember({ groupId, userId: outsiderId, role: 'VIEWER' })
      })

      async function team(name: string, ...userIds: number[]) {
        const { id } = await createTeam({ groupId, name })
        for (const userId of userIds) await createTeamMember({ groupId, teamId: id, userId })
        return id
      }

      it('keeps only the people, those of the Teams who go and those chosen, whatever the Team becomes later', async () => {
        const cantores = await team('Cantores', otherViewerId, outsiderId)

        const res = await patch({
          audience: { kind: 'SELECTED', teamIds: [cantores], userIds: [ownerId] },
        })
        await createTeamMember({ groupId, teamId: cantores, userId: viewerId })
        await testPrisma().teamMember.deleteMany({
          where: { teamId: cantores, userId: otherViewerId },
        })

        expect(res.status).toBe(200)
        expect(res.body.data.audience).toEqual({
          kind: 'SELECTED',
          userIds: [ownerId, otherViewerId].sort((a, b) => a - b),
        })
        expect(await itemsSeenBy(otherViewerToken)).toEqual([itemId])
        expect(await itemsSeenBy(viewerToken)).toEqual([])
      })

      it('answers 400 AUDIENCE_EMPTY to Teams nobody of whom goes, keeping the Audience', async () => {
        await patch({ audience: { kind: 'SELECTED', userIds: [otherViewerId] } })
        const reservas = await team('Reservas', outsiderId)

        const res = await patch({
          audience: { kind: 'SELECTED', teamIds: [reservas], userIds: [] },
        })

        expect(res.status).toBe(400)
        expect(res.body).toEqual(errorOf('AUDIENCE_EMPTY'))
        expect(await itemsSeenBy(viewerToken)).toEqual([])
        expect(await itemsSeenBy(otherViewerToken)).toEqual([itemId])
      })

      it('answers 404 to a Team of another Group, writing nothing', async () => {
        const foreign = await createTeam({ groupId: (await createGroup()).id })

        const res = await patch({
          name: 'Van 2',
          audience: { kind: 'SELECTED', teamIds: [foreign.id], userIds: [viewerId] },
        })

        expect(res.status).toBe(404)
        const row = await testPrisma().eventItem.findUniqueOrThrow({ where: { id: itemId } })
        expect(row).toMatchObject({ name: 'Van 1', audienceKind: 'ALL' })
      })
    })

    it('answers 403 to a Viewer choosing the Audience', async () => {
      expect((await patch({ audience: { kind: 'ALL' } }, viewerToken)).status).toBe(403)
    })
  })

  describe('DELETE /api/v1/events/:id/items/:itemId', () => {
    let itemId: number

    beforeEach(async () => {
      itemId = (await createItem({ name: 'O que levar' })).body.data.id
    })

    it('lets an Owner delete an Event item', async () => {
      const res = await t.http().delete(itemUrl(itemId)).auth(ownerToken, { type: 'bearer' })

      expect(res.status).toBe(204)
      expect(await testPrisma().eventItem.count()).toBe(0)
    })

    it('answers 403 to a Viewer, keeping the item', async () => {
      const res = await t.http().delete(itemUrl(itemId)).auth(viewerToken, { type: 'bearer' })

      expect(res.status).toBe(403)
      expect(res.body).toEqual(errorOf('FORBIDDEN'))
      expect(await testPrisma().eventItem.count()).toBe(1)
    })

    it('answers 404 for an item of another Event', async () => {
      const res = await t
        .http()
        .delete(itemUrl(itemId, otherEventId))
        .auth(ownerToken, { type: 'bearer' })

      expect(res.status).toBe(404)
    })

    // Each write locks the item's row: the ones that come after find it gone.
    it('answers 404, never 500, to concurrent deletes of the same item', async () => {
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          t.http().delete(itemUrl(itemId)).auth(ownerToken, { type: 'bearer' }),
        ),
      )

      expect(results.map((r) => r.status).sort()).toEqual([204, 404, 404, 404, 404])
      expect(await testPrisma().eventItem.count()).toBe(0)
    })

    // A delete in progress holds the row: the writes queued on it find it gone, not a 500.
    it('answers 404 to a delete and an edit that wait on a delete in progress of the same item', async () => {
      const unitOfWork = t.app.get(PrismaUnitOfWork)
      let release!: () => void
      const released = new Promise<void>((resolve) => (release = resolve))
      let deleted!: () => void
      const hasDeleted = new Promise<void>((resolve) => (deleted = resolve))

      const deleting = unitOfWork.run(async () => {
        await unitOfWork.transaction().eventItem.delete({ where: { id: itemId } })
        deleted()
        await released
      })
      await hasDeleted
      const queued = Promise.all([
        t.http().delete(itemUrl(itemId)).auth(ownerToken, { type: 'bearer' }),
        t.http().patch(itemUrl(itemId)).auth(ownerToken, { type: 'bearer' }).send({ name: 'x' }),
      ])
      // Long enough for both to reach the row and wait on its lock.
      await new Promise((resolve) => setTimeout(resolve, 300))
      release()
      await deleting
      const [deleteRes, patchRes] = await queued

      expect(deleteRes.status).toBe(404)
      expect(deleteRes.body).toEqual(errorOf('NOT_FOUND'))
      expect(patchRes.status).toBe(404)
      expect(patchRes.body).toEqual(errorOf('NOT_FOUND'))
    })
  })

  describe('with the Event Cancelled', () => {
    const cancelUrl = (action: 'cancel' | 'uncancel') => `/api/v1/events/${eventId}/${action}`

    it('freezes creating, editing and deleting its items with 409 EVENT_CANCELLED, until it is uncancelled', async () => {
      const itemId = (await createItem({ name: 'O que levar' })).body.data.id as number
      await t.http().post(cancelUrl('cancel')).auth(ownerToken, { type: 'bearer' }).expect(200)

      const refused409 = await createItem({ name: 'Bis' })
      expect(refused409.status).toBe(409)
      expect(refused409.body).toEqual(errorOf('EVENT_CANCELLED'))
      await t
        .http()
        .patch(itemUrl(itemId))
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Outro nome' })
        .expect(409)
        .expect((res) => expect(res.body).toEqual(errorOf('EVENT_CANCELLED')))
      await t
        .http()
        .delete(itemUrl(itemId))
        .auth(adminToken, { type: 'bearer' })
        .expect(409)
        .expect((res) => expect(res.body).toEqual(errorOf('EVENT_CANCELLED')))
      const kept = await testPrisma().eventItem.findMany({ where: { eventId } })
      expect(kept.map((i) => i.name)).toEqual(['O que levar'])

      await t.http().post(cancelUrl('uncancel')).auth(ownerToken, { type: 'bearer' }).expect(200)
      await t
        .http()
        .patch(itemUrl(itemId))
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Outro nome' })
        .expect(200)
    })

    it('answers a Viewer with 403 before the 409, as for an Event that is not Cancelled', async () => {
      await t.http().post(cancelUrl('cancel')).auth(ownerToken, { type: 'bearer' }).expect(200)

      const refused403 = await createItem({ name: 'Bis' }, viewerToken)
      expect(refused403.status).toBe(403)
      expect(refused403.body).toEqual(errorOf('FORBIDDEN'))
    })
  })

  describe('the Draft of the Event item', () => {
    const publishUrl = (itemId: number, id = eventId) => `${itemUrl(itemId, id)}/publish`

    async function publishEvent(): Promise<void> {
      await t
        .http()
        .post(`/api/v1/events/${eventId}/publish`)
        .auth(ownerToken, { type: 'bearer' })
        .expect(200)
    }

    async function draftItem(name = 'Bis'): Promise<number> {
      const res = await createItem({ name, date: '2026-11-14', time: '22:00' })
      expect(res.status).toBe(201)
      return res.body.data.id as number
    }

    it('creates the item published in an Event in Draft, and in Draft in a published Event', async () => {
      const published = await createItem({ name: 'Passagem de som' })
      await publishEvent()
      const draft = await createItem({ name: 'Bis' })

      expect(published.body.data.state).toBe('PUBLISHED')
      expect(draft.status).toBe(201)
      expect(draft.body.data.state).toBe('DRAFT')
      const row = await testPrisma().eventItem.findUniqueOrThrow({
        where: { id: draft.body.data.id },
      })
      expect(row.state).toBe('DRAFT')
    })

    it('lets an Owner publish an item in Draft, as its Author, with the Change of the state', async () => {
      await publishEvent()
      const itemId = await draftItem()

      const res = await t.http().post(publishUrl(itemId)).auth(ownerToken, { type: 'bearer' })

      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({
        id: itemId,
        eventId,
        name: 'Bis',
        when: { date: '2026-11-14', time: '22:00', timezone: 'America/Manaus' },
        state: 'PUBLISHED',
      })
      const row = await testPrisma().eventItem.findUniqueOrThrow({ where: { id: itemId } })
      expect(row).toMatchObject({ state: 'PUBLISHED', updatedById: ownerId })
      const changes = await testPrisma().change.findMany({
        where: { eventItemId: itemId, attribute: 'state' },
      })
      expect(changes).toEqual([
        expect.objectContaining({
          before: 'DRAFT',
          after: 'PUBLISHED',
          productionOnly: false,
          reachBefore: [ownerId],
          reachAfter: [ownerId],
          createdById: ownerId,
        }),
      ])
    })

    it('answers 409 EVENT_ITEM_NOT_DRAFT to publishing a published item, writing nothing', async () => {
      const itemId = await draftItem()
      const changesBefore = await testPrisma().change.count()

      const res = await t.http().post(publishUrl(itemId)).auth(adminToken, { type: 'bearer' })

      expect(res.status).toBe(409)
      expect(res.body).toEqual(errorOf('EVENT_ITEM_NOT_DRAFT'))
      expect(await testPrisma().change.count()).toBe(changesBefore)
    })

    it('answers 403 to a Viewer, 404 for an item of another Event or to who is not a Group member, 401 with no token', async () => {
      await publishEvent()
      const itemId = await draftItem()

      const viewer = await t.http().post(publishUrl(itemId)).auth(viewerToken, { type: 'bearer' })
      expect(viewer.status).toBe(403)
      expect(viewer.body).toEqual(errorOf('FORBIDDEN'))
      expect(
        (await t.http().post(publishUrl(itemId, otherEventId)).auth(ownerToken, { type: 'bearer' }))
          .status,
      ).toBe(404)
      expect(
        (await t.http().post(publishUrl(itemId)).auth(outsiderToken, { type: 'bearer' })).status,
      ).toBe(404)
      expect((await t.http().post(publishUrl(itemId))).status).toBe(401)
      const row = await testPrisma().eventItem.findUniqueOrThrow({ where: { id: itemId } })
      expect(row.state).toBe('DRAFT')
    })

    it('answers 409 EVENT_CANCELLED to publishing an item of a Cancelled Event', async () => {
      await publishEvent()
      const itemId = await draftItem()
      await t
        .http()
        .post(`/api/v1/events/${eventId}/cancel`)
        .auth(ownerToken, { type: 'bearer' })
        .expect(200)

      const res = await t.http().post(publishUrl(itemId)).auth(ownerToken, { type: 'bearer' })

      expect(res.status).toBe(409)
      expect(res.body).toEqual(errorOf('EVENT_CANCELLED'))
    })

    // Each publish locks the item's row: the ones that come after find it published.
    it('publishes once, answering 409 to the others, under concurrent publishes of the same item', async () => {
      await publishEvent()
      const itemId = await draftItem()

      const results = await Promise.all(
        Array.from({ length: 3 }, () =>
          t.http().post(publishUrl(itemId)).auth(ownerToken, { type: 'bearer' }),
        ),
      )

      expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409])
      expect(
        await testPrisma().change.count({ where: { eventItemId: itemId, attribute: 'state' } }),
      ).toBe(1)
    })

    it('deletes an item in Draft', async () => {
      await publishEvent()
      const itemId = await draftItem()

      const res = await t.http().delete(itemUrl(itemId)).auth(ownerToken, { type: 'bearer' })

      expect(res.status).toBe(204)
      expect(await testPrisma().eventItem.count({ where: { id: itemId } })).toBe(0)
    })

    it('shows the Owner the state of each item in the schedule', async () => {
      const publishedId = (await createItem({ name: 'Passagem de som', date: '2026-11-14' })).body
        .data.id
      await publishEvent()
      const draftId = await draftItem()

      const res = await t.http().get(scheduleUrl()).auth(ownerToken, { type: 'bearer' })

      expect(res.status).toBe(200)
      expect(
        res.body.data.timeline[0].items.map((i: { id: number; state: string }) => [i.id, i.state]),
      ).toEqual([
        [publishedId, 'PUBLISHED'],
        [draftId, 'DRAFT'],
      ])
    })
  })

  describe('the cancel of the Event item', () => {
    const actionUrl = (action: 'cancel' | 'uncancel' | 'publish', itemId: number, id = eventId) =>
      `${itemUrl(itemId, id)}/${action}`

    async function post(url: string, token = ownerToken) {
      return t.http().post(url).auth(token, { type: 'bearer' })
    }

    async function publishedItem(name = 'Bis'): Promise<number> {
      const res = await createItem({ name, date: '2026-11-14', time: '22:00' })
      expect(res.body.data.state).toBe('PUBLISHED')
      return res.body.data.id as number
    }

    it('lets an Owner cancel a published item, which stays in the schedule as CANCELLED, with the Change of the state', async () => {
      const itemId = await publishedItem()

      const res = await post(actionUrl('cancel', itemId))

      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({ id: itemId, eventId, name: 'Bis', state: 'CANCELLED' })
      const row = await testPrisma().eventItem.findUniqueOrThrow({ where: { id: itemId } })
      expect(row).toMatchObject({ state: 'CANCELLED', updatedById: ownerId })
      expect(
        await testPrisma().change.findMany({ where: { eventItemId: itemId, attribute: 'state' } }),
      ).toEqual([
        expect.objectContaining({
          before: 'PUBLISHED',
          after: 'CANCELLED',
          productionOnly: false,
          reachBefore: [ownerId],
          reachAfter: [ownerId],
          createdById: ownerId,
        }),
      ])
      const schedule = await t.http().get(scheduleUrl()).auth(ownerToken, { type: 'bearer' })
      expect(
        schedule.body.data.timeline[0].items.map((i: { id: number; state: string }) => [
          i.id,
          i.state,
        ]),
      ).toEqual([[itemId, 'CANCELLED']])
    })

    it('freezes editing and deleting a Cancelled item with 409 EVENT_ITEM_CANCELLED, until it is uncancelled back to published', async () => {
      const itemId = await publishedItem()
      await post(actionUrl('cancel', itemId)).then((r) => expect(r.status).toBe(200))

      const edit = await t
        .http()
        .patch(itemUrl(itemId))
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Outro nome' })
      expect(edit.status).toBe(409)
      expect(edit.body).toEqual(errorOf('EVENT_ITEM_CANCELLED'))
      const remove = await t.http().delete(itemUrl(itemId)).auth(adminToken, { type: 'bearer' })
      expect(remove.status).toBe(409)
      expect(remove.body).toEqual(errorOf('EVENT_ITEM_CANCELLED'))

      const uncancel = await post(actionUrl('uncancel', itemId), adminToken)
      expect(uncancel.status).toBe(200)
      expect(uncancel.body.data.state).toBe('PUBLISHED')
      const changes = await testPrisma().change.findMany({
        where: { eventItemId: itemId, attribute: 'state' },
        orderBy: { id: 'asc' },
      })
      expect(changes.map((c) => [c.before, c.after])).toEqual([
        ['PUBLISHED', 'CANCELLED'],
        ['CANCELLED', 'PUBLISHED'],
      ])
      await t
        .http()
        .patch(itemUrl(itemId))
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Outro nome' })
        .expect(200)
    })

    it('answers 409 EVENT_ITEM_NOT_PUBLISHED to cancelling an item in Draft, writing nothing', async () => {
      await post(`/api/v1/events/${eventId}/publish`).then((r) => expect(r.status).toBe(200))
      const draftId = (await createItem({ name: 'Bis' })).body.data.id as number
      const changesBefore = await testPrisma().change.count()

      const res = await post(actionUrl('cancel', draftId))

      expect(res.status).toBe(409)
      expect(res.body).toEqual(errorOf('EVENT_ITEM_NOT_PUBLISHED'))
      expect(await testPrisma().change.count()).toBe(changesBefore)
    })

    it('answers 409 EVENT_ITEM_CANCELLED to cancelling twice, EVENT_ITEM_NOT_CANCELLED to uncancelling an item not Cancelled, EVENT_ITEM_NOT_DRAFT to publishing a Cancelled one', async () => {
      const itemId = await publishedItem()

      const uncancel = await post(actionUrl('uncancel', itemId))
      expect(uncancel.status).toBe(409)
      expect(uncancel.body).toEqual(errorOf('EVENT_ITEM_NOT_CANCELLED'))
      await post(actionUrl('cancel', itemId)).then((r) => expect(r.status).toBe(200))
      const again = await post(actionUrl('cancel', itemId))
      expect(again.status).toBe(409)
      expect(again.body).toEqual(errorOf('EVENT_ITEM_CANCELLED'))
      const publish = await post(actionUrl('publish', itemId))
      expect(publish.status).toBe(409)
      expect(publish.body).toEqual(errorOf('EVENT_ITEM_NOT_DRAFT'))
    })

    it('answers 403 to a Viewer, 404 for an item of another Event or to who is not a Group member, 401 with no token', async () => {
      const itemId = await publishedItem()

      for (const action of ['cancel', 'uncancel'] as const) {
        const viewer = await post(actionUrl(action, itemId), viewerToken)
        expect(viewer.status).toBe(403)
        expect(viewer.body).toEqual(errorOf('FORBIDDEN'))
        expect((await post(actionUrl(action, itemId, otherEventId))).status).toBe(404)
        expect((await post(actionUrl(action, itemId), outsiderToken)).status).toBe(404)
        expect((await t.http().post(actionUrl(action, itemId))).status).toBe(401)
      }
      const row = await testPrisma().eventItem.findUniqueOrThrow({ where: { id: itemId } })
      expect(row.state).toBe('PUBLISHED')
    })

    it('answers 409 EVENT_CANCELLED to cancelling or uncancelling an item of a Cancelled Event', async () => {
      const publishedId = await publishedItem()
      const cancelledId = await publishedItem('Passagem de som')
      await post(actionUrl('cancel', cancelledId)).then((r) => expect(r.status).toBe(200))
      await post(`/api/v1/events/${eventId}/cancel`).then((r) => expect(r.status).toBe(200))

      const cancel = await post(actionUrl('cancel', publishedId))
      expect(cancel.status).toBe(409)
      expect(cancel.body).toEqual(errorOf('EVENT_CANCELLED'))
      const uncancel = await post(actionUrl('uncancel', cancelledId))
      expect(uncancel.status).toBe(409)
      expect(uncancel.body).toEqual(errorOf('EVENT_CANCELLED'))
    })

    // Each cancel locks the item's row: the ones that come after find it Cancelled.
    it('cancels once, answering 409 to the others, under concurrent cancels of the same item', async () => {
      const itemId = await publishedItem()

      const results = await Promise.all(
        Array.from({ length: 3 }, () => post(actionUrl('cancel', itemId))),
      )

      expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409])
      expect(
        await testPrisma().change.count({ where: { eventItemId: itemId, attribute: 'state' } }),
      ).toBe(1)
    })
  })

  describe('GET /api/v1/events/:id/schedule', () => {
    beforeEach(async () => {
      // Created out of order, as the production would.
      for (const body of [
        { name: 'O que levar' },
        { name: 'Show no Teatro Amazonas', date: '2026-11-14', time: '19:00' },
        { name: 'Translado para o hotel', date: '2026-11-15', time: '00:40' },
        { name: 'Passagem de som', date: '2026-11-14', time: '15:00' },
        { name: 'Almoço (horário a confirmar)', date: '2026-11-14' },
        {
          name: 'Técnica viaja para Manaus',
          date: '2026-11-12',
          time: '08:00',
          place: { name: 'Aeroporto de Guarulhos', timezone: 'America/Sao_Paulo' },
        },
        { name: 'Contatos da produção' },
      ]) {
        expect((await createItem(body)).status).toBe(201)
      }
    })

    it('gives an Owner the General info and the Timeline, by calendar day, untimed first', async () => {
      const res = await t.http().get(scheduleUrl()).auth(ownerToken, { type: 'bearer' })

      expect(res.status).toBe(200)
      const { generalInfo, timeline } = res.body.data
      expect(generalInfo.map((i: { name: string }) => i.name)).toEqual([
        'O que levar',
        'Contatos da produção',
      ])
      expect(
        timeline.map((day: { date: string; items: { name: string }[] }) => [
          day.date,
          day.items.map((i) => i.name),
        ]),
      ).toEqual([
        // The eve of the period: on the eve.
        ['2026-11-12', ['Técnica viaja para Manaus']],
        [
          '2026-11-14',
          ['Almoço (horário a confirmar)', 'Passagem de som', 'Show no Teatro Amazonas'],
        ],
        // The 00:40 transfer after Saturday's show: on Sunday.
        ['2026-11-15', ['Translado para o hotel']],
      ])
      expect(timeline[0].items[0]).toEqual({
        id: expect.any(Number),
        name: 'Técnica viaja para Manaus',
        when: { date: '2026-11-12', time: '08:00', timezone: 'America/Sao_Paulo' },
        place: { name: 'Aeroporto de Guarulhos', address: null, timezone: 'America/Sao_Paulo' },
        state: 'PUBLISHED',
        highlight: false,
        audience: { kind: 'ALL' },
        fields: [],
        marks: [],
        isNew: false,
      })
    })

    it('labels the items with no zone of their own with the Event zone, following an edit of the Event', async () => {
      await t
        .http()
        .patch(`/api/v1/events/${eventId}`)
        .auth(ownerToken, { type: 'bearer' })
        .send({
          period: { startDate: '2026-11-13', endDate: '2026-11-16', timezone: 'America/Sao_Paulo' },
        })

      const res = await t.http().get(scheduleUrl()).auth(ownerToken, { type: 'bearer' })

      expect(res.body.data.timeline[1].items[1].when).toEqual({
        date: '2026-11-14',
        time: '15:00',
        timezone: 'America/Sao_Paulo',
      })
    })

    it('gives an empty schedule for an Event with no items', async () => {
      const res = await t.http().get(scheduleUrl(otherEventId)).auth(adminToken, { type: 'bearer' })

      expect(res.status).toBe(200)
      expect(res.body).toEqual({
        data: {
          generalInfo: [],
          timeline: [],
          summary: [],
          removed: [],
          marks: [],
          seenUpTo: expect.any(String),
        },
      })
    })

    const asViewer = () => t.http().get(scheduleUrl()).auth(viewerToken, { type: 'bearer' })
    const namesIn = (data: {
      generalInfo: { name: string }[]
      timeline: { items: { name: string }[] }[]
    }) => [
      ...data.generalInfo.map((i) => i.name),
      ...data.timeline.flatMap((day) => day.items.map((i) => i.name)),
    ]

    /** Publishes the Event, then adds an item (born in Draft) and cancels the Passagem de som. */
    async function publishWithDraftAndCancelled(): Promise<void> {
      const post = (url: string) => t.http().post(url).auth(ownerToken, { type: 'bearer' })
      expect((await post(`/api/v1/events/${eventId}/publish`)).status).toBe(200)
      const draft = await createItem({ name: 'Bis', date: '2026-11-14', time: '22:00' })
      expect(draft.body.data.state).toBe('DRAFT')
      const owner = await t.http().get(scheduleUrl()).auth(ownerToken, { type: 'bearer' })
      const soundcheck = owner.body.data.timeline[1].items[1]
      expect(soundcheck.name).toBe('Passagem de som')
      expect((await post(`${itemUrl(soundcheck.id)}/cancel`)).status).toBe(200)
    }

    it('gives a Viewer Participant of a published Event only the published and the Cancelled items', async () => {
      await createParticipant({ eventId, userId: viewerId })
      await publishWithDraftAndCancelled()

      const res = await asViewer()

      expect(res.status).toBe(200)
      expect(namesIn(res.body.data)).toEqual([
        'O que levar',
        'Contatos da produção',
        'Técnica viaja para Manaus',
        'Almoço (horário a confirmar)',
        'Passagem de som',
        'Show no Teatro Amazonas',
        'Translado para o hotel',
      ])
      expect(res.body.data.timeline[1].items[1]).toMatchObject({
        name: 'Passagem de som',
        state: 'CANCELLED',
      })
      const owner = await t.http().get(scheduleUrl()).auth(ownerToken, { type: 'bearer' })
      expect(namesIn(owner.body.data)).toContain('Bis')
    })

    it('gives a Viewer Participant of an Event in Draft an empty schedule', async () => {
      await createParticipant({ eventId, userId: viewerId })

      const res = await asViewer()

      expect(res.status).toBe(200)
      expect(res.body).toEqual({
        data: {
          generalInfo: [],
          timeline: [],
          summary: [],
          removed: [],
          marks: [],
          seenUpTo: expect.any(String),
        },
      })
    })

    it('gives a Viewer who is not a Participant an empty schedule, even of a published Event', async () => {
      await publishWithDraftAndCancelled()

      const res = await asViewer()

      expect(res.status).toBe(200)
      expect(res.body).toEqual({
        data: {
          generalInfo: [],
          timeline: [],
          summary: [],
          removed: [],
          marks: [],
          seenUpTo: expect.any(String),
        },
      })
    })

    it('records in the Changes of an item the reach of the reach rule, the Viewer Participant included once published', async () => {
      await createParticipant({ eventId, userId: viewerId })
      await publishWithDraftAndCancelled()

      const changes = await testPrisma().change.findMany({
        where: { eventId, eventItemId: { not: null } },
        orderBy: { id: 'asc' },
        select: { attribute: true, after: true, reachBefore: true, reachAfter: true },
      })

      // The items created in the Event in Draft reached only the Owner.
      expect(changes[0]).toMatchObject({
        attribute: 'item',
        reachBefore: [],
        reachAfter: [ownerId],
      })
      // Born in Draft in the published Event: only the Owner.
      expect(changes.at(-2)).toMatchObject({ attribute: 'item', reachAfter: [ownerId] })
      // The cancel of a published item: the Participant before and after.
      expect(changes.at(-1)).toMatchObject({
        attribute: 'state',
        after: 'CANCELLED',
        reachBefore: [ownerId, viewerId],
        reachAfter: [ownerId, viewerId],
      })
    })

    it('answers 404 to who is not a Group member', async () => {
      expect(
        (await t.http().get(scheduleUrl()).auth(outsiderToken, { type: 'bearer' })).status,
      ).toBe(404)
    })
  })
})
