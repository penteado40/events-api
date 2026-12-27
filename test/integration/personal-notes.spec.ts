import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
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

const LOOSE = 'Seu Raimundo'

/**
 * The Personal notes of a people Field (CONTEXT.md): private, each is only of
 * its person and of the production, whatever the way to read them.
 */
describe('Personal notes', () => {
  let t: TestApp
  let ownerToken: string
  let matias: { id: number; token: string }
  let jacque: { id: number; token: string }
  let eventId: number
  let itemId: number
  let carId: number

  beforeAll(async () => {
    t = await createTestApp()
  })
  afterAll(() => t.close())

  beforeEach(async () => {
    const groupId = (await createGroup({ name: 'Vocal Livre' })).id
    const join = async (name: string, role: 'OWNER' | 'VIEWER') => {
      const user = await createUser({ name })
      await createGroupMember({ groupId, userId: user.id, role })
      return { id: user.id, token: sessionTokenFor(user) }
    }
    ownerToken = (await join('Ana', 'OWNER')).token
    matias = await join('Matias', 'VIEWER')
    jacque = await join('Jacque', 'VIEWER')
    eventId = (await createEvent({ groupId })).id
    for (const { id } of [matias, jacque]) await createParticipant({ eventId, userId: id })
    itemId = (await asOwner('post', '/items', { name: 'Translado' })).id as number
    await asOwner('post', '/publish')
    const car = await asOwner('post', `/items/${itemId}/fields`, {
      kind: 'PEOPLE',
      name: 'Carro 1',
      highlight: true,
      people: people('nota-matias', 'nota-jacque', 'nota-solta'),
    })
    carId = car.id as number
  })

  const people = (ofMatias: string | null, ofJacque: string | null, loose: string | null) => [
    { userId: matias.id, personalNote: ofMatias },
    { userId: jacque.id, personalNote: ofJacque },
    { name: LOOSE, personalNote: loose },
  ]
  const asOwner = async (method: 'post' | 'patch' | 'delete', path: string, body = {}) => {
    const res = await t
      .http()
      [method](`/api/v1/events/${eventId}${path}`)
      .auth(ownerToken, { type: 'bearer' })
      .send(body)
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300)
    return (res.body?.data ?? {}) as Record<string, unknown>
  }
  const editCar = (body: object) => asOwner('patch', `/items/${itemId}/fields/${carId}`, body)
  const read = async (token: string) => {
    const res = await t
      .http()
      .get(`/api/v1/events/${eventId}/schedule`)
      .auth(token, { type: 'bearer' })
    expect(res.status).toBe(200)
    return res.body.data
  }
  const open = async (token: string) => {
    const { seenUpTo } = await read(token)
    await t
      .http()
      .post(`/api/v1/events/${eventId}/last-seen`)
      .auth(token, { type: 'bearer' })
      .send({ seenUpTo })
      .expect(200)
  }
  /** Every note anywhere in what the person reads, once each. */
  const notesReadBy = async (token: string) => [
    ...new Set(JSON.stringify(await read(token)).match(/(nota|nova)-[a-z]+/g) ?? []),
  ]
  const notesOf = (field: { value: { personalNote: string | null }[] }) =>
    field.value.map((person) => person.personalNote)

  it('gives a Viewer only their own in the item and in the Summary, and the Owner all', async () => {
    const seen = await read(matias.token)
    for (const list of [seen.generalInfo, seen.summary]) {
      expect(list[0].fields[0].personalNotesVisibility).toBe('PRIVATE')
      expect(notesOf(list[0].fields[0])).toEqual(['nota-matias', null, null])
    }
    expect(await notesReadBy(matias.token)).toEqual(['nota-matias'])
    expect((await notesReadBy(ownerToken)).sort()).toEqual([
      'nota-jacque',
      'nota-matias',
      'nota-solta',
    ])
  })

  it('gives everyone the item reaches all of them with ALL', async () => {
    await editCar({ personalNotesVisibility: 'ALL' })

    const [item] = (await read(matias.token)).generalInfo
    expect(item.fields[0].personalNotesVisibility).toBe('ALL')
    expect(notesOf(item.fields[0])).toEqual(['nota-matias', 'nota-jacque', 'nota-solta'])
  })

  it('marks nothing for a Viewer when a private note of someone else changes, and marks their own', async () => {
    await open(matias.token)
    await editCar({ people: people('nota-matias', 'nova-jacque', 'nova-solta') })
    expect((await read(matias.token)).generalInfo[0]).toMatchObject({ marks: [], isNew: false })
    expect(await notesReadBy(matias.token)).toEqual(['nota-matias'])

    await editCar({ people: people('nova-matias', 'nova-jacque', null) })

    const [mark] = (await read(matias.token)).generalInfo[0].marks
    expect(notesOf(mark.before)).toEqual(['nota-matias', null, null])
    expect(notesOf(mark.after)).toEqual(['nova-matias', null, null])
  })

  it('stops giving the old notes, struck through or in a removed item, once the Field goes private', async () => {
    await editCar({ personalNotesVisibility: 'ALL' })
    await open(matias.token)
    await editCar({
      personalNotesVisibility: 'PRIVATE',
      name: 'Carro 2',
      people: people('nota-matias', 'nova-jacque', 'nova-solta'),
    })
    expect((await read(matias.token)).generalInfo[0].marks).toHaveLength(1)
    expect(await notesReadBy(matias.token)).toEqual(['nota-matias'])

    await asOwner('delete', `/items/${itemId}`)

    const { removed } = await read(matias.token)
    expect(notesOf(removed[0].fields[0])).toEqual(['nota-matias', null, null])
    expect(await notesReadBy(matias.token)).toEqual(['nota-matias'])
  })

  it('keeps the notes when the whole list comes with none, as the app already published sends it', async () => {
    const field = await editCar({
      people: [{ name: LOOSE }, { userId: jacque.id }, { userId: matias.id }],
    })

    expect(notesOf(field as never)).toEqual(['nota-solta', 'nota-jacque', 'nota-matias'])
  })

  it('writes a note where there was none and takes one away, leaving the row of who did not change', async () => {
    const rows = () =>
      testPrisma().eventItemFieldPerson.findMany({
        where: { fieldId: carId },
        orderBy: { position: 'asc' },
      })
    await editCar({ people: people(null, 'nota-jacque', 'nota-solta') })
    const before = await rows()
    expect(before.map((row) => row.personalNote)).toEqual([null, 'nota-jacque', 'nota-solta'])

    await editCar({ people: people('nova-matias', 'nota-jacque', 'nota-solta') })

    const after = await rows()
    expect(after[0]).toMatchObject({ id: before[0]!.id, personalNote: 'nova-matias' })
    expect(after.slice(1)).toEqual(before.slice(1))
  })

  it('takes the note of a loose name to the User linked, who then sees it, and no one else', async () => {
    await editCar({ people: people(null, null, 'nota-solta').slice(1) })

    await asOwner('post', '/loose-names/link', { name: LOOSE, userId: matias.id })

    expect(await notesReadBy(matias.token)).toEqual(['nota-solta'])
    expect(await notesReadBy(jacque.token)).toEqual([])
  })

  it('links nothing in any Field when two notes of one do not fit together', async () => {
    const van = { kind: 'PEOPLE', name: 'Van', people: [{ name: LOOSE, personalNote: 'nova-van' }] }
    await asOwner('post', `/items/${itemId}/fields`, van)
    const long = { userId: matias.id, personalNote: 'x'.repeat(495) }
    const last = await asOwner('post', `/items/${itemId}/fields`, {
      ...van,
      people: [long, { name: LOOSE, personalNote: 'nova-solta' }],
    })
    expect(last.id).toEqual(expect.any(Number))

    const res = await t
      .http()
      .post(`/api/v1/events/${eventId}/loose-names/link`)
      .auth(ownerToken, { type: 'bearer' })
      .send({ name: LOOSE, userId: matias.id })

    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('PERSONAL_NOTES_TOO_LONG')
    const left = await testPrisma().eventItemFieldPerson.count({
      where: { name: LOOSE, field: { eventItemId: itemId } },
    })
    expect(left).toBe(3)
  })

  it('refuses a note over 500 characters naming it, and who sees the notes of a text Field', async () => {
    const create = (body: object) =>
      t
        .http()
        .post(`/api/v1/events/${eventId}/items/${itemId}/fields`)
        .auth(ownerToken, { type: 'bearer' })
        .send({ name: 'Carro 2', ...body })
    const long = [{ userId: matias.id, personalNote: 'x'.repeat(501) }]

    const res = await create({ kind: 'PEOPLE', people: long })

    expect(res.status).toBe(400)
    expect(JSON.stringify(res.body.error)).toContain('people.0.personalNote')
    const text = { kind: 'TEXT', value: 'x', personalNotesVisibility: 'ALL' }
    expect((await create(text)).status).toBe(400)
  })
})
