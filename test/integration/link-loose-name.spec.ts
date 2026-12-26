import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChangeRepository } from '../../src/modules/events/domain/change.repository.js'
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

const NAME = 'Seu Raimundo'

/**
 * Linking a loose name puts a Participant in its place in every people Field
 * of the Event, all in one transaction, and they start seeing those items,
 * and only those (CONTEXT.md, Field and Audience).
 */
describe('POST /events/:id/loose-names/link', () => {
  let t: TestApp
  let eventId: number
  let ownerToken: string
  let otherOwnerToken: string
  let raimundo: { id: number; token: string }
  let matias: { id: number; token: string }

  beforeAll(async () => {
    t = await createTestApp()
  })

  beforeEach(async () => {
    const groupId = (await createGroup({ name: 'Vocal Livre' })).id
    const join = async (name: string, role: 'OWNER' | 'VIEWER') => {
      const user = await createUser({ name })
      await createGroupMember({ groupId, userId: user.id, role })
      return { id: user.id, token: sessionTokenFor(user) }
    }
    ownerToken = (await join('Ana', 'OWNER')).token
    otherOwnerToken = (await join('Bia', 'OWNER')).token
    raimundo = await join('Raimundo Silva', 'VIEWER')
    matias = await join('Matias', 'VIEWER')
    eventId = (await createEvent({ groupId, state: 'PUBLISHED' })).id
    for (const { id } of [raimundo, matias]) await createParticipant({ eventId, userId: id })
  })

  afterEach(() => vi.restoreAllMocks())
  afterAll(() => t.close())

  /** An item only for Matias, with a people Field of the entries given; gives back its id. */
  async function itemFor(name: string, people: object[], state: 'DRAFT' | 'PUBLISHED') {
    const item = await testPrisma().eventItem.create({
      data: {
        eventId,
        name,
        state,
        position: 1,
        audienceKind: 'SELECTED',
        audienceMembers: { create: { userId: matias.id } },
        fields: {
          create: {
            kind: 'PEOPLE',
            name: 'Motorista',
            position: 1,
            people: { create: people.map((entry, i) => ({ ...entry, position: i + 1 })) },
          },
        },
      },
    })
    return item.id
  }
  const link = (body: object, token = ownerToken) =>
    t
      .http()
      .post(`/api/v1/events/${eventId}/loose-names/link`)
      .auth(token, { type: 'bearer' })
      .send(body)
  const itemsSeenBy = async (token: string): Promise<number[]> => {
    const res = await t
      .http()
      .get(`/api/v1/events/${eventId}/schedule`)
      .auth(token, { type: 'bearer' })
    expect(res.status).toBe(200)
    return res.body.data.generalInfo.map((item: { id: number }) => item.id)
  }
  const looseNamesLeft = () =>
    testPrisma().eventItemFieldPerson.count({
      where: { name: NAME, field: { eventItem: { eventId } } },
    })
  const changes = () => testPrisma().change.findMany({ where: { eventId }, orderBy: { id: 'asc' } })

  it('shows the User the items they were in by name, and nothing else to anyone', async () => {
    const out = await itemFor('Ida', [{ userId: matias.id }, { name: NAME }], 'PUBLISHED')
    const back = await itemFor('Volta', [{ name: NAME }, { userId: raimundo.id }], 'PUBLISHED')
    const other = await itemFor('Van', [{ name: 'seu raimundo' }], 'PUBLISHED')
    const draft = await itemFor('Extra', [{ name: NAME }], 'DRAFT')
    expect(await itemsSeenBy(raimundo.token)).toEqual([back])

    const res = await link({ name: NAME, userId: raimundo.id })

    expect(res.status).toBe(200)
    const asUser = { userId: raimundo.id, name: 'Raimundo Silva' }
    expect(res.body.data).toMatchObject([
      { eventItemId: out, value: [{ userId: matias.id, name: 'Matias' }, asUser] },
      { eventItemId: back, value: [asUser] },
      { eventItemId: draft, value: [asUser] },
    ])
    expect((await itemsSeenBy(raimundo.token)).sort()).toEqual([out, back].sort())
    expect((await itemsSeenBy(matias.token)).sort()).toEqual([out, back, other].sort())
    expect(await looseNamesLeft()).toBe(0)
    const written = await changes()
    expect(written.map((c) => c.eventItemId)).toEqual([out, back, draft])
    expect(written.map((c) => c.reachBefore.includes(raimundo.id))).toEqual([false, true, false])
    expect(written.map((c) => c.reachAfter.includes(raimundo.id))).toEqual([true, true, false])
  })

  it('leaves everything as it was when it fails halfway', async () => {
    await itemFor('Ida', [{ name: NAME }], 'PUBLISHED')
    await itemFor('Volta', [{ name: NAME }], 'PUBLISHED')
    // The Fields are already written by then: the Changes are the last write.
    vi.spyOn(t.app.get(ChangeRepository), 'create').mockRejectedValueOnce(new Error('halfway'))

    expect((await link({ name: NAME, userId: raimundo.id })).status).toBe(500)

    expect(await looseNamesLeft()).toBe(2)
    expect(await changes()).toEqual([])
    expect(await itemsSeenBy(raimundo.token)).toEqual([])
  })

  it('lets only one of two Owners linking the same name at once win, the other finding it gone', async () => {
    const itemId = await itemFor('Ida', [{ name: NAME }], 'PUBLISHED')

    const results = await Promise.all([
      link({ name: NAME, userId: raimundo.id }),
      link({ name: NAME, userId: matias.id }, otherOwnerToken),
    ])

    expect(results.map((r) => r.status).sort()).toEqual([200, 404])
    const people = await testPrisma().eventItemFieldPerson.findMany({
      where: { field: { eventItemId: itemId } },
    })
    const winner = results[0]!.status === 200 ? raimundo.id : matias.id
    expect(people.map((p) => [p.userId, p.name])).toEqual([[winner, null]])
    expect(await changes()).toHaveLength(1)
  })
})
