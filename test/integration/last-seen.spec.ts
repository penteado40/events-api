import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { LastSeenRepository } from '../../src/modules/events/domain/last-seen.repository.js'
import { createTestApp, type TestApp } from './support/app.js'
import { testPrisma } from './support/database.js'
import {
  createEvent,
  createGroup,
  createGroupMember,
  createParticipant,
  createUser,
  sessionTokenFor,
} from './support/factories.js'

interface ItemJson {
  id: number
  name: string
  fields: { id: number }[]
  marks: object[]
}

/**
 * The Last seen (CONTEXT.md): what changed since a person last opened the
 * Event is marked in their schedule, with the value they last saw beside the
 * current one, until they open it again.
 */
describe('Last seen', () => {
  let t: TestApp
  let ownerToken: string
  let viewerToken: string
  let ownerId: number
  let viewerId: number
  let eventId: number
  let itemId: number

  beforeAll(async () => {
    t = await createTestApp()
  })

  beforeEach(async () => {
    await testPrisma().event.deleteMany()
    await testPrisma().groupMember.deleteMany()
    await testPrisma().group.deleteMany()
    const groupId = (await createGroup({ name: 'Vocal Livre' })).id
    const owner = await createUser({ name: 'Olga' })
    const viewer = await createUser({ name: 'Vera' })
    ownerId = owner.id
    viewerId = viewer.id
    await createGroupMember({ groupId, userId: ownerId, role: 'OWNER' })
    await createGroupMember({ groupId, userId: viewerId, role: 'VIEWER' })
    ownerToken = sessionTokenFor(owner)
    viewerToken = sessionTokenFor(viewer)
    eventId = (await createEvent({ groupId, name: 'Shows em Manaus', endDate: '2026-11-16' })).id
    await createParticipant({ eventId, userId: ownerId })
    await createParticipant({ eventId, userId: viewerId })
    // Born published, in an Event in Draft; then the Event is published.
    const item = await asOwner('post', '/items', {
      name: 'Passagem de som',
      date: '2026-11-14',
      time: '15:00',
    })
    itemId = item.id as number
    await asOwner('post', '/publish')
  })

  afterAll(() => t.close())

  const asOwner = async (method: 'post' | 'patch' | 'put' | 'delete', path: string, body = {}) => {
    const res = await t
      .http()
      [method](`/api/v1/events/${eventId}${path}`)
      .auth(ownerToken, { type: 'bearer' })
      .send(body)
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300)
    return (res.body?.data ?? {}) as Record<string, unknown>
  }
  const read = async (token = viewerToken) => {
    const res = await t
      .http()
      .get(`/api/v1/events/${eventId}/schedule`)
      .auth(token, { type: 'bearer' })
    expect(res.status).toBe(200)
    return res.body.data as {
      generalInfo: ItemJson[]
      timeline: { items: ItemJson[] }[]
      summary: ItemJson[]
      marks: object[]
      seenUpTo: string
    }
  }
  const mark = (body: object, token = viewerToken) =>
    t.http().post(`/api/v1/events/${eventId}/last-seen`).auth(token, { type: 'bearer' }).send(body)
  /** The person opens the Event: reads it and marks what they read. */
  const open = async (token = viewerToken) => {
    const { seenUpTo } = await read(token)
    const res = await mark({ seenUpTo }, token)
    expect(res.status).toBe(200)
    return seenUpTo
  }
  const marksOf = async (token = viewerToken) =>
    (await read(token)).timeline.flatMap((day) => day.items.flatMap((item) => item.marks))
  const setTime = (time: string) => asOwner('patch', `/items/${itemId}`, { time })

  it('marks nothing on the first opening', async () => {
    await setTime('16:00')

    expect(await marksOf()).toEqual([])
  })

  it('shows 15:00 beside 16:00 after the Owner moves the time, until the person marks it again', async () => {
    await open()
    await setTime('16:00')

    const expected = [{ attribute: 'time', before: '15:00', after: '16:00' }]
    expect(await marksOf()).toEqual(expected)
    // Reading marks nothing as seen.
    expect(await marksOf()).toEqual(expected)

    await open()
    expect(await marksOf()).toEqual([])
  })

  it('marks nothing when the time goes to 16:00 and back to 15:00', async () => {
    await open()
    await setTime('16:00')
    await setTime('15:00')

    expect(await marksOf()).toEqual([])
  })

  it('takes a place changed and changed back as the same, as the database keeps it', async () => {
    const place = { name: 'Teatro Amazonas', address: 'Centro', timezone: 'America/Manaus' }
    await asOwner('patch', `/items/${itemId}`, { place })
    await open()
    await asOwner('patch', `/items/${itemId}`, { place: { ...place, name: 'Hotel' } })
    await asOwner('patch', `/items/${itemId}`, { place })

    expect(await marksOf()).toEqual([])
  })

  it('keeps marked what changed after the reading that was marked', async () => {
    const { seenUpTo } = await read()
    await setTime('16:00')
    await mark({ seenUpTo }).expect(200)

    expect(await marksOf()).toEqual([{ attribute: 'time', before: '15:00', after: '16:00' }])
  })

  it('never marks what only the production sees, not even for the Owner', async () => {
    const other = await asOwner('post', '/items', { name: 'Lanche', date: '2026-11-14' })
    await asOwner('post', `/items/${other.id as number}/publish`)
    const fieldsUrl = `/items/${itemId}/fields`
    const obs = await asOwner('post', fieldsUrl, { kind: 'TEXT', name: 'Obs', value: 'som' })
    const voo = await asOwner('post', fieldsUrl, { kind: 'TEXT', name: 'Voo', value: 'G3 1' })
    await open()
    await open(ownerToken)

    await asOwner('put', `${fieldsUrl}/order`, { fieldIds: [voo.id, obs.id] })
    await asOwner('patch', `${fieldsUrl}/${obs.id as number}`, { highlight: true })
    await asOwner('patch', `/items/${itemId}`, { highlight: true })
    await asOwner('patch', `/items/${itemId}`, {
      audience: { kind: 'SELECTED', userIds: [viewerId] },
    })
    await asOwner('delete', `/participants/${ownerId}`)
    await asOwner('put', `/participants/${ownerId}`)
    const kinds = await testPrisma().change.findMany({
      where: { eventId, productionOnly: true },
      distinct: ['attribute'],
    })

    expect(kinds.map((change) => change.attribute).sort()).toEqual([
      'audience',
      'fieldHighlight',
      'fieldOrder',
      'highlight',
      'participant',
    ])
    expect(await marksOf()).toEqual([])
    expect(await marksOf(ownerToken)).toEqual([])
  })

  it('marks a Field edited, created and removed, the people by name, and only those of the card in the Summary', async () => {
    const fieldsUrl = `/items/${itemId}/fields`
    const car = await asOwner('post', fieldsUrl, {
      kind: 'PEOPLE',
      name: 'Carro 1',
      people: [{ userId: viewerId }, { name: 'Seu Raimundo' }],
      highlight: true,
    })
    const flight = await asOwner('post', fieldsUrl, { kind: 'TEXT', name: 'Voo', value: 'G3 1' })
    await open()
    await asOwner('patch', `${fieldsUrl}/${car.id as number}`, { people: [{ userId: ownerId }] })
    await asOwner('delete', `${fieldsUrl}/${flight.id as number}`)
    const obs = await asOwner('post', fieldsUrl, { kind: 'TEXT', name: 'Obs', value: 'som' })

    const carMark = {
      attribute: 'field',
      fieldId: car.id,
      before: {
        kind: 'PEOPLE',
        name: 'Carro 1',
        value: [{ userId: viewerId, name: 'Vera' }, { name: 'Seu Raimundo' }],
      },
      after: { kind: 'PEOPLE', name: 'Carro 1', value: [{ userId: ownerId, name: 'Olga' }] },
    }
    expect(await marksOf()).toEqual([
      carMark,
      {
        attribute: 'field',
        fieldId: flight.id,
        before: { kind: 'TEXT', name: 'Voo', value: 'G3 1' },
        after: null,
      },
      {
        attribute: 'field',
        fieldId: obs.id,
        before: null,
        after: { kind: 'TEXT', name: 'Obs', value: 'som' },
      },
    ])
    expect((await read()).summary.map((card) => card.marks)).toEqual([[carMark]])
  })

  it('keeps one Last seen per person and Event, that never goes back and moves only its own columns', async () => {
    const first = await open()
    const born = await testPrisma().lastSeen.findFirstOrThrow({ where: { eventId } })
    expect(born).toMatchObject({ userId: viewerId, createdById: viewerId, updatedById: viewerId })
    await setTime('16:00')
    const second = await open()
    expect(second > first).toBe(true)

    const marked = await testPrisma().lastSeen.findFirstOrThrow({
      where: { eventId },
      select: { seenUpTo: true, seenAt: true },
    })
    expect(marked.seenUpTo).toEqual(new Date(second))
    expect(marked.seenAt > born.seenAt).toBe(true)

    const back = await mark({ seenUpTo: first })

    expect(back.status).toBe(200)
    expect(back.body).toEqual({ data: { seenUpTo: second } })
    expect(await testPrisma().lastSeen.findMany({ where: { eventId } })).toEqual([
      { ...born, ...marked },
    ])
    expect(await marksOf()).toEqual([])
  })

  it('keeps the furthest of several marked at once, the first included', async () => {
    const instants = Array.from({ length: 8 }, (_, i) => `2026-01-0${i + 1}T00:00:00.000Z`)
    // Signed in before: the first request of a User links them to Clerk, one at a time.
    await read()

    const started = new Date()
    const answers = await Promise.all(instants.map((seenUpTo) => mark({ seenUpTo })))

    expect(answers.map((res) => res.status)).toEqual(instants.map(() => 200))
    const rows = await testPrisma().lastSeen.findMany({ where: { eventId } })
    expect(rows.map((row) => row.seenUpTo.toISOString())).toEqual([instants[7]])
    expect(rows[0]!.seenAt >= started && rows[0]!.seenAt <= new Date()).toBe(true)
  })

  it('keeps the latest of several marks of the same reading at once, as when it was marked', async () => {
    const seenUpTo = await open()
    const repository = t.app.get(LastSeenRepository)
    const base = Date.now() + 1_000
    const instants = [3, 7, 1, 5, 0, 6, 2, 4].map((n) => new Date(base + n))

    await Promise.all(
      instants.map((at) =>
        repository.advance(eventId, viewerId, new Date(seenUpTo), { by: viewerId, at }),
      ),
    )
    // Late, of an older reading: neither moves.
    await repository.advance(eventId, viewerId, new Date(0), {
      by: viewerId,
      at: new Date(base + 60_000),
    })

    const row = await testPrisma().lastSeen.findFirstOrThrow({ where: { eventId } })
    expect(row).toMatchObject({ seenUpTo: new Date(seenUpTo), seenAt: new Date(base + 7) })
  })

  it('takes an instant past the last Change as that Change, so the next change is still marked', async () => {
    const res = await mark({ seenUpTo: '2999-01-01T00:00:00.000Z' })
    expect(res.status).toBe(200)
    expect(new Date(res.body.data.seenUpTo as string).getTime()).toBeLessThanOrEqual(Date.now())
    await setTime('16:00')
    expect(await marksOf()).toHaveLength(1)
  })

  it('still marks a change stamped before the last one read, or at the same instant', async () => {
    const seen = await open()
    // The clock of another instance, ahead of this one: the change after it is stamped earlier.
    const ahead = new Date(Date.now() + 60_000)
    await testPrisma().change.updateMany({
      where: { eventId, createdAt: new Date(seen) },
      data: { createdAt: ahead },
    })
    expect(await open()).toBe(ahead.toISOString())

    await setTime('16:00')

    expect(await marksOf()).toEqual([{ attribute: 'time', before: '15:00', after: '16:00' }])
    await open()
    expect(await marksOf()).toEqual([])
  })

  it('never strikes a value from before the person became a Participant', async () => {
    await asOwner('delete', `/participants/${viewerId}`)
    await open()
    await asOwner('put', `/participants/${viewerId}`)
    await setTime('16:00')

    expect(await marksOf()).toEqual([])
    await open()
    await setTime('17:00')
    expect(await marksOf()).toEqual([{ attribute: 'time', before: '16:00', after: '17:00' }])
  })

  it('refuses a body with no instant, who has no token and who is not of the Group', async () => {
    const stranger = sessionTokenFor(await createUser())
    const seenUpTo = '2026-11-10T14:03:12.345Z'

    expect((await mark({})).status).toBe(400)
    expect((await mark({ seenUpTo: '10/11/2026' })).status).toBe(400)
    const anonymous = await t.http().post(`/api/v1/events/${eventId}/last-seen`).send({ seenUpTo })
    expect(anonymous.status).toBe(401)
    const outsider = await mark({ seenUpTo }, stranger)
    expect(outsider.status).toBe(404)
    expect(outsider.body.error.code).toBe('NOT_FOUND')
  })

  it('marks the first Change of an Event that had none, even stamped before its creation', async () => {
    // The Event was created by an instance whose clock is ahead, and its item came with no Change.
    await testPrisma().change.deleteMany({ where: { eventId } })
    const createdAt = new Date(Date.now() + 60_000)
    await testPrisma().event.update({ where: { id: eventId }, data: { createdAt } })
    expect(await open()).toBe(createdAt.toISOString())

    await setTime('16:00')

    expect(await marksOf()).toEqual([{ attribute: 'time', before: '15:00', after: '16:00' }])
  })

  it('reads the items and their marks in one snapshot, whatever is written meanwhile', async () => {
    await open()
    let reading: ReturnType<typeof read> | undefined
    await testPrisma().$transaction(async (tx) => {
      // Holds the reading between the Changes, already read, and the items.
      await tx.$executeRaw`LOCK TABLE event_items IN ACCESS EXCLUSIVE MODE`
      reading = read()
      await expect
        .poll(
          async () => {
            const [row] = await tx.$queryRaw<{ waiting: number }[]>`
              SELECT count(*)::int AS waiting FROM pg_locks
              WHERE relation = 'event_items'::regclass AND NOT granted`
            return row?.waiting
          },
          { timeout: 4_000 },
        )
        .toBe(1)
      await tx.eventItem.update({ where: { id: itemId }, data: { time: '16:00' } })
      await tx.change.create({
        data: {
          eventId,
          eventItemId: itemId,
          attribute: 'time',
          before: '15:00',
          after: '16:00',
          productionOnly: false,
          reachBefore: [ownerId, viewerId],
          reachAfter: [ownerId, viewerId],
        },
      })
    })

    const [item] = (await reading!).timeline[0]!.items
    expect(item).toMatchObject({ when: { time: '15:00' }, marks: [] })
    expect(await marksOf()).toEqual([{ attribute: 'time', before: '15:00', after: '16:00' }])
  })

  it('marks for the Owner what changed in a Draft, its publication included, and nothing for the Viewer', async () => {
    const draft = await asOwner('post', '/items', {
      name: 'Bis',
      date: '2026-11-14',
      time: '22:00',
    })
    await open()
    await open(ownerToken)
    await asOwner('patch', `/items/${draft.id as number}`, { time: '23:00' })
    await asOwner('post', `/items/${draft.id as number}/publish`)

    expect(await marksOf(ownerToken)).toEqual([
      { attribute: 'time', before: '22:00', after: '23:00' },
      { attribute: 'state', before: 'DRAFT', after: 'PUBLISHED' },
    ])
    const { timeline } = await read()
    expect(timeline.flatMap((day) => day.items)).toContainEqual(
      expect.objectContaining({ id: draft.id, marks: [] }),
    )
    expect(await marksOf()).toEqual([])
  })

  it('marks for the Owner the change they made themselves, until they mark it again', async () => {
    await open(ownerToken)
    await setTime('16:00')

    expect(await marksOf(ownerToken)).toEqual([
      { attribute: 'time', before: '15:00', after: '16:00' },
    ])
    await open(ownerToken)
    expect(await marksOf(ownerToken)).toEqual([])
  })

  describe('of a Viewer made an Owner', () => {
    const promote = async () => {
      const { groupId } = await testPrisma().event.findUniqueOrThrow({ where: { id: eventId } })
      const admin = sessionTokenFor(await createUser({ role: 'SUPER_ADMIN' }))
      const res = await t
        .http()
        .post(`/api/v1/groups/${groupId}/members/${viewerId}/promote`)
        .auth(admin, { type: 'bearer' })
      expect(res.status).toBe(200)
    }

    it('never strikes a value of a Draft they did not see, edited after the promotion', async () => {
      const draft = await asOwner('post', '/items', {
        name: 'Bis',
        date: '2026-11-14',
        time: '22:00',
      })
      await open()
      await promote()
      await asOwner('patch', `/items/${draft.id as number}`, { time: '23:00' })

      expect(await marksOf()).toEqual([])
    })

    it('never strikes a value from before they became a Participant, promoted later', async () => {
      await asOwner('delete', `/participants/${viewerId}`)
      await open()
      await asOwner('put', `/participants/${viewerId}`)
      await setTime('16:00')
      await promote()

      expect(await marksOf()).toEqual([])
    })

    it('marks a change made after they opened the Event as an Owner, with no Change in between', async () => {
      const asViewer = await open()
      await promote()
      expect(await open()).toBe(asViewer)

      await setTime('16:00')

      expect(await marksOf()).toEqual([{ attribute: 'time', before: '15:00', after: '16:00' }])
    })

    it('follows the same rule in the header: nothing until they open the Event as an Owner', async () => {
      await open()
      await promote()
      await asOwner('patch', '', { place: 'Belém - PA' })
      expect((await read()).marks).toEqual([])

      await open()
      await asOwner('patch', '', { place: 'Santarém - PA' })
      expect((await read()).marks).toEqual([
        { attribute: 'place', before: 'Belém - PA', after: 'Santarém - PA' },
      ])
    })

    it('does not take a late mark of an older reading as having opened it as an Owner', async () => {
      const older = await open()
      await setTime('16:00')
      await open()
      await promote()
      await mark({ seenUpTo: older }).expect(200)
      await setTime('17:00')

      expect(await marksOf()).toEqual([])
    })
  })

  describe.each(['Owner', 'Viewer'])('in the header of the Event, for the %s', (role) => {
    const PERIOD = { startDate: '2026-11-13', endDate: '2026-11-16', timezone: 'America/Manaus' }
    const token = () => (role === 'Owner' ? ownerToken : viewerToken)
    const edit = (body: object) => asOwner('patch', '', body)
    const headerMarks = async () => (await read(token())).marks

    it('marks nothing on the first opening', async () => {
      await edit({ place: 'Belém - PA' })

      expect(await headerMarks()).toEqual([])
    })

    it('shows where and when as last seen beside the current ones, until they mark it again', async () => {
      await open(token())
      const period = { ...PERIOD, startDate: '2026-11-12' }
      await edit({ period })
      await edit({ place: 'Belém - PA' })
      await edit({ place: 'Santarém - PA' })

      const expected = [
        { attribute: 'place', before: 'Manaus - AM', after: 'Santarém - PA' },
        { attribute: 'period', before: PERIOD, after: period },
      ]
      expect(await headerMarks()).toEqual(expected)
      // Reading marks nothing as seen.
      expect(await headerMarks()).toEqual(expected)

      await open(token())
      expect(await headerMarks()).toEqual([])
    })

    it('marks nothing when where and when go back to what they were', async () => {
      await open(token())
      await edit({ place: 'Belém - PA', period: { ...PERIOD, timezone: 'America/Belem' } })
      await edit({ place: 'Manaus - AM', period: PERIOD })

      expect(await headerMarks()).toEqual([])
    })

    it('keeps marked what changed after the reading that was marked', async () => {
      const { seenUpTo } = await read(token())
      await edit({ place: 'Belém - PA' })
      await mark({ seenUpTo }, token()).expect(200)

      expect(await headerMarks()).toHaveLength(1)
    })

    it('marks neither the name, the state nor what changed in the items', async () => {
      await open(token())
      await edit({ name: 'Turnê' })
      await setTime('16:00')
      await asOwner('post', '/cancel')

      expect(await headerMarks()).toEqual([])
    })
  })

  it('marks the header for a Viewer who is not a Participant, in Draft too: they see where and when', async () => {
    await asOwner('delete', `/participants/${viewerId}`)
    await testPrisma().event.update({ where: { id: eventId }, data: { state: 'DRAFT' } })
    await open()
    await asOwner('patch', '', { place: 'Belém - PA' })

    expect(await read()).toMatchObject({
      timeline: [],
      marks: [{ attribute: 'place', before: 'Manaus - AM', after: 'Belém - PA' }],
    })
  })
})
