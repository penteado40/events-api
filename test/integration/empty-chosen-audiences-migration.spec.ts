import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { testPrisma } from './support/database.js'
import { createEvent, createGroup, createUser } from './support/factories.js'

const MIGRATION = readFileSync(
  'prisma/migrations/20261224120000_empty_chosen_audiences/migration.sql',
  'utf8',
)
const WRITTEN_AT = new Date('2026-11-20T12:00:00.000Z')

// The migration ran on an empty database before the suite: it is run again
// here, over the rows it is for.
describe('The migration of the Audiences chosen left empty', () => {
  let eventId: number
  let authorId: number

  beforeEach(async () => {
    await testPrisma().event.deleteMany()
    authorId = (await createUser()).id
    const groupId = (await createGroup({ name: 'Vocal Livre' })).id
    eventId = (await createEvent({ groupId })).id
  })

  async function itemWith(audienceKind: 'ALL' | 'SELECTED', chosen: number[] = []) {
    const item = await testPrisma().eventItem.create({
      data: {
        eventId,
        name: 'Van',
        position: 1,
        audienceKind,
        createdAt: WRITTEN_AT,
        updatedAt: WRITTEN_AT,
        createdById: authorId,
        updatedById: authorId,
        audienceMembers: { create: chosen.map((userId) => ({ userId })) },
      },
    })
    return item.id
  }
  const rows = () =>
    testPrisma().eventItem.findMany({
      where: { eventId },
      orderBy: { id: 'asc' },
      include: { audienceMembers: { select: { userId: true } } },
    })

  it('puts an empty one back at "Todos", with no Author, and leaves the others as they are', async () => {
    const empty = await itemWith('SELECTED')
    const chosen = await itemWith('SELECTED', [authorId])
    const all = await itemWith('ALL')
    const startedAt = Date.now()

    await testPrisma().$executeRawUnsafe(MIGRATION)

    const [first, ...others] = await rows()
    expect(first).toMatchObject({
      id: empty,
      audienceKind: 'ALL',
      createdById: authorId,
      updatedById: null,
    })
    // A minute of slack between the clocks of the test and of the database.
    expect(Math.abs(first!.updatedAt.getTime() - startedAt)).toBeLessThan(60_000)
    expect(others).toEqual([
      expect.objectContaining({
        id: chosen,
        audienceKind: 'SELECTED',
        audienceMembers: [{ userId: authorId }],
        updatedAt: WRITTEN_AT,
        updatedById: authorId,
      }),
      expect.objectContaining({
        id: all,
        audienceKind: 'ALL',
        updatedAt: WRITTEN_AT,
        updatedById: authorId,
      }),
    ])
  })

  it('changes nothing when run again', async () => {
    await itemWith('SELECTED')
    await testPrisma().$executeRawUnsafe(MIGRATION)
    const once = await rows()

    expect(await testPrisma().$executeRawUnsafe(MIGRATION)).toBe(0)
    expect(await rows()).toEqual(once)
  })
})
