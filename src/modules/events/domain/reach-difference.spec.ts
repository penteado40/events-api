import { describe, expect, it } from 'vitest'
import type { NewChange } from './change.js'
import type { EventItemSnapshot } from './event-item.entity.js'
import type { FieldSnapshot } from './field.entity.js'
import { type EventPicture, reachDifference } from './reach-difference.js'

const ANA = 2
const BIA = 3
const VIEWER = {
  userId: ANA,
  production: false,
  participant: true,
  isSuperAdmin: false,
  roleChanged: false,
}
const OWNER = { ...VIEWER, userId: 1, production: true }
const SHOW = 10
const ALL = { kind: 'ALL' as const }
const chosen = (...userIds: number[]) => ({ kind: 'SELECTED' as const, userIds })

function item(rest: Partial<EventItemSnapshot> = {}): EventItemSnapshot {
  return {
    id: SHOW,
    name: 'Show',
    date: '2026-11-14',
    time: '19:00',
    place: null,
    state: 'PUBLISHED',
    position: 1,
    audience: ALL,
    highlight: false,
    ...rest,
  }
}

function event(rest: Partial<EventPicture> = {}): EventPicture {
  return {
    timezone: 'America/Manaus',
    state: 'PUBLISHED',
    cancelledFrom: null,
    items: [item()],
    fields: [],
    ...rest,
  }
}

function change(
  attribute: string,
  before: NewChange['before'],
  after: NewChange['after'],
  eventItemId: number | null = SHOW,
): NewChange {
  // The reach kept in a Change is not what tells the reach at the Last seen.
  return {
    eventItemId,
    attribute,
    before,
    after,
    productionOnly: false,
    reachBefore: [],
    reachAfter: [],
  }
}

/** The Show as the Change of its creation or removal keeps it. */
const KEPT = {
  name: 'Show',
  date: '2026-11-14',
  time: '19:00',
  place: null,
  state: 'PUBLISHED',
}

/** The ids of the new items and of the ghosts. */
function idsOf(
  now: EventPicture,
  since: NewChange[],
  person: Parameters<typeof reachDifference>[2] = VIEWER,
  earlier: NewChange[] = [],
) {
  const { started, stopped } = reachDifference(now, { since, earlier }, person)
  return { new: [...started], ghosts: stopped.items.map((i) => i.id) }
}

describe('reachDifference', () => {
  describe('of an item that started reaching the person', () => {
    it('is nothing when nothing changed', () => {
      expect(idsOf(event(), [])).toEqual({ new: [], ghosts: [] })
    })

    it('tells one created and published since', () => {
      const since = [
        change('item', null, { ...KEPT, state: 'DRAFT' }),
        change('state', 'DRAFT', 'PUBLISHED'),
      ]

      expect(idsOf(event(), since)).toEqual({ new: [SHOW], ghosts: [] })
    })

    it('tells one published since, that was in Draft', () => {
      expect(idsOf(event(), [change('state', 'DRAFT', 'PUBLISHED')])).toEqual({
        new: [SHOW],
        ghosts: [],
      })
    })

    it('tells one whose Audience came to include them', () => {
      expect(idsOf(event(), [change('audience', chosen(BIA), ALL)]).new).toEqual([SHOW])
    })

    it('tells one they were put in a people Field of', () => {
      const car = (...ids: number[]) => ({
        fieldId: 1,
        kind: 'PEOPLE',
        name: 'Carro',
        value: ids.map((userId) => ({ userId })),
      })
      const now = event({
        items: [item({ audience: chosen(BIA) })],
        fields: [peopleField(1, [BIA, ANA])],
      })
      const earlier = [change('field', null, car(BIA))]

      expect(idsOf(now, [change('field', car(BIA), car(BIA, ANA))], VIEWER, earlier).new).toEqual([
        SHOW,
      ])
    })

    it('tells every item of an Event they became a Participant of, or that was published', () => {
      const joined = change('participant', null, ANA, null)
      const published = change('state', 'DRAFT', 'PUBLISHED', null)

      expect(idsOf(event(), [joined]).new).toEqual([SHOW])
      expect(idsOf(event(), [published]).new).toEqual([SHOW])
    })

    it('says nothing of one that left and came back, nor of one only edited', () => {
      const since = [
        change('audience', ALL, chosen(BIA)),
        change('time', '18:00', '19:00'),
        change('audience', chosen(BIA), ALL),
      ]

      expect(idsOf(event(), since)).toEqual({ new: [], ghosts: [] })
    })

    it('gives the production what was created since, Draft included, and not what was published', () => {
      const now = event({ items: [item({ state: 'DRAFT' })] })

      expect(idsOf(now, [change('item', null, KEPT)], OWNER).new).toEqual([SHOW])
      expect(idsOf(event(), [change('state', 'DRAFT', 'PUBLISHED')], OWNER).new).toEqual([])
    })

    it('says nothing to whose role changed in between, either way', () => {
      for (const role of [OWNER, VIEWER]) {
        const person = { ...role, roleChanged: true }
        expect(idsOf(event(), [change('item', null, KEPT)], person)).toEqual({
          new: [],
          ghosts: [],
        })
      }
    })
  })

  describe('of an item that stopped reaching the person', () => {
    const NO_ITEMS = event({ items: [] })
    const text = (fieldId: number, name: string, value: string) => ({
      fieldId,
      kind: 'TEXT',
      name,
      value,
    })
    const ghostsOf = (now: EventPicture, since: NewChange[], earlier: NewChange[] = []) =>
      reachDifference(now, { since, earlier }, VIEWER).stopped

    it('tells one whose Audience left them out, and one deleted', () => {
      const now = event({ items: [item({ audience: chosen(BIA) })] })

      expect(idsOf(now, [change('audience', ALL, chosen(BIA))])).toEqual({
        new: [],
        ghosts: [SHOW],
      })
      expect(idsOf(NO_ITEMS, [change('item', KEPT, null)])).toEqual({ new: [], ghosts: [SHOW] })
    })

    it('tells one they were taken out of the people Field of', () => {
      const car = (...ids: number[]) => ({
        fieldId: 1,
        kind: 'PEOPLE',
        name: 'Carro',
        value: ids.map((userId) => ({ userId })),
      })
      const now = event({
        items: [item({ audience: chosen(BIA) })],
        fields: [peopleField(1, [BIA])],
      })
      const earlier = [change('field', null, car(ANA, BIA))]
      const ghosts = ghostsOf(now, [change('field', car(ANA, BIA), car(BIA))], earlier)

      expect(ghosts.items.map((i) => i.id)).toEqual([SHOW])
      expect(ghosts.fields[0]?.value).toEqual({
        kind: 'PEOPLE',
        people: [{ userId: ANA }, { userId: BIA }],
        personalNotesVisibility: 'PRIVATE',
      })
    })

    it('gives in it only the Personal notes they saw and may still see', () => {
      const car = (visibility: 'PRIVATE' | 'ALL') => ({
        fieldId: 1,
        kind: 'PEOPLE',
        name: 'Carro',
        value: [
          { userId: ANA, personalNote: 'dela' },
          { userId: BIA, personalNote: 'de outra' },
        ],
        ...(visibility === 'ALL' && { personalNotesVisibility: 'ALL' }),
      })
      const removed = change('item', KEPT, null)
      const notesIn = (since: NewChange[], then: 'PRIVATE' | 'ALL') =>
        ghostsOf(NO_ITEMS, since, [change('field', null, car(then))]).fields.map(({ value }) =>
          value.kind === 'PEOPLE' ? value.people.map((entry) => entry.personalNote) : null,
        )
      const madePrivate = change('field', car('ALL'), car('PRIVATE'))

      expect(notesIn([removed], 'PRIVATE')).toEqual([['dela', undefined]])
      expect(notesIn([removed], 'ALL')).toEqual([['dela', 'de outra']])
      expect(notesIn([madePrivate, removed], 'ALL')).toEqual([['dela', undefined]])
    })

    it('tells every item they saw when they leave the Participants, "Todos" or in a Field alone', () => {
      const inField = item({ id: 11, audience: chosen(BIA) })
      const notTheirs = item({ id: 12, audience: chosen(BIA) })
      const now = event({
        items: [item(), inField, notTheirs],
        fields: [{ ...peopleField(1, [ANA]), eventItemId: 11 }],
      })
      const left = change('participant', ANA, null, null)
      const out = { ...VIEWER, participant: false }

      expect(idsOf(now, [left], out)).toEqual({ new: [], ghosts: [SHOW, 11] })
    })

    it('shows it as it was at the Last seen, with nothing changed since, before or after they lost it', () => {
      const place = { name: 'Teatro', address: null, timezone: null }
      const now = event({
        timezone: 'America/Belem',
        items: [item({ name: 'Secreto', time: '21:00', audience: chosen(BIA) })],
        fields: [{ ...peopleField(5, []), value: { kind: 'TEXT', text: 'novo' }, name: 'Senha' }],
      })
      const since = [
        change('time', '18:00', '20:00'),
        change('audience', ALL, chosen(BIA)),
        change('time', '20:00', '21:00'),
        change('name', 'Show', 'Secreto'),
        change('place', place, null),
        change('field', null, text(5, 'Senha', 'novo')),
        change(
          'period',
          { startDate: '2026-11-13', endDate: '2026-11-16', timezone: 'America/Manaus' },
          { startDate: '2026-11-13', endDate: '2026-11-16', timezone: 'America/Belem' },
          null,
        ),
      ]

      const ghosts = ghostsOf(now, since)

      expect(ghosts).toMatchObject({
        timezone: 'America/Manaus',
        items: [{ id: SHOW, name: 'Show', date: '2026-11-14', time: '18:00', place }],
        fields: [],
      })
    })

    it('gives a deleted item its Fields as last seen, in the order of the production then', () => {
      const earlier = [
        change('item', null, KEPT),
        change('field', null, { ...text(1, 'Obs', 'som'), highlight: true }),
        change('field', null, text(2, 'Voo', 'G3 1')),
        change('field', null, text(3, 'Carro', '1')),
        change('field', text(1, 'Obs', 'som'), text(1, 'Obs', 'som e luz')),
        change('fieldOrder', [1, 2, 3], [3, 2, 1]),
        change('field', text(2, 'Voo', 'G3 1'), null),
      ]
      const since = [
        change('field', text(1, 'Obs', 'som e luz'), text(1, 'Obs', 'nada')),
        change('field', text(3, 'Carro', '1'), null),
        change('item', KEPT, null),
      ]

      expect(
        ghostsOf(NO_ITEMS, since, earlier).fields.map(({ id, name, value }) => [id, name, value]),
      ).toEqual([
        [3, 'Carro', { kind: 'TEXT', text: '1' }],
        [1, 'Obs', { kind: 'TEXT', text: 'som e luz' }],
      ])
    })

    it('says nothing of a deleted item the person did not see: another Audience, or a Draft', () => {
      const removed = change('item', KEPT, null)
      const forBia = change('audience', ALL, chosen(BIA))

      expect(idsOf(NO_ITEMS, [removed], VIEWER, [forBia]).ghosts).toEqual([])
      expect(idsOf(NO_ITEMS, [change('item', { ...KEPT, state: 'DRAFT' }, null)]).ghosts).toEqual(
        [],
      )
      // The Owner sees the Draft, so its removal is told.
      expect(
        idsOf(NO_ITEMS, [change('item', { ...KEPT, state: 'DRAFT' }, null)], OWNER).ghosts,
      ).toEqual([SHOW])
    })

    it('takes the Audience a deleted item had at the Last seen, not the one it was deleted with', () => {
      const since = [change('audience', chosen(BIA), ALL), change('item', KEPT, null)]
      const lost = [change('audience', ALL, chosen(BIA)), change('item', KEPT, null)]

      expect(idsOf(NO_ITEMS, since).ghosts).toEqual([])
      expect(idsOf(NO_ITEMS, lost).ghosts).toEqual([SHOW])
    })

    it('says nothing of a deleted item whose list had lost its last one, but to the production', () => {
      const earlier = [
        change('audience', ALL, chosen(BIA)),
        change('participant', BIA, null, null),
        change('audience', chosen(BIA), chosen()),
      ]
      const removed = [change('item', KEPT, null)]

      expect(idsOf(NO_ITEMS, removed, VIEWER, earlier).ghosts).toEqual([])
      expect(idsOf(NO_ITEMS, removed, OWNER, earlier).ghosts).toEqual([SHOW])
    })

    it('takes off the Audience of a deleted item who had left the Participants, back in the Event or not', () => {
      // Until PROJ-258, who left the Participants left the Audiences with no Change of the item.
      const earlier = [
        change('audience', ALL, chosen(ANA, BIA)),
        change('participant', ANA, null, null),
      ]
      const removed = [change('item', KEPT, null)]

      expect(idsOf(NO_ITEMS, removed, VIEWER, earlier).ghosts).toEqual([])
      const back = [...earlier, change('participant', null, ANA, null)]
      expect(idsOf(NO_ITEMS, removed, VIEWER, back).ghosts).toEqual([])
      const chosenAgain = [...back, change('audience', chosen(BIA), chosen(ANA, BIA))]
      expect(idsOf(NO_ITEMS, removed, VIEWER, chosenAgain).ghosts).toEqual([SHOW])
    })

    it('keeps a list everyone on left as a list of no one, never "Todos"', () => {
      const earlier = [change('audience', ALL, chosen(BIA)), change('participant', BIA, null, null)]

      expect(idsOf(NO_ITEMS, [change('item', KEPT, null)], VIEWER, earlier).ghosts).toEqual([])
    })

    it('says nothing of an item only cancelled: it still reaches them', () => {
      const now = event({ items: [item({ state: 'CANCELLED' })] })

      expect(idsOf(now, [change('state', 'PUBLISHED', 'CANCELLED')])).toEqual({
        new: [],
        ghosts: [],
      })
    })

    it('says nothing of one that came and went in between', () => {
      const created = [change('item', null, KEPT), change('item', KEPT, null)]
      const now = event({ items: [item({ audience: chosen(BIA) })] })
      const chosenIn = [change('audience', chosen(BIA), ALL), change('audience', ALL, chosen(BIA))]

      expect(idsOf(NO_ITEMS, created)).toEqual({ new: [], ghosts: [] })
      expect(idsOf(now, chosenIn)).toEqual({ new: [], ghosts: [] })
    })

    it('keeps the reach of an Event cancelled and uncancelled as it was before the cancel', () => {
      const uncancelled = change('state', 'CANCELLED', 'PUBLISHED', null)
      const cancelled = change('state', 'PUBLISHED', 'CANCELLED', null)
      const nowCancelled = event({ state: 'CANCELLED', cancelledFrom: 'PUBLISHED' })

      expect(idsOf(event(), [uncancelled])).toEqual({ new: [], ghosts: [] })
      expect(idsOf(nowCancelled, [cancelled])).toEqual({ new: [], ghosts: [] })
    })

    it('says nothing to whose role changed in between, either way', () => {
      for (const role of [OWNER, VIEWER]) {
        const person = { ...role, roleChanged: true }
        expect(idsOf(NO_ITEMS, [change('item', KEPT, null)], person).ghosts).toEqual([])
      }
    })
  })
})

function peopleField(id: number, userIds: number[]): FieldSnapshot {
  return {
    id,
    eventItemId: SHOW,
    name: 'Carro',
    value: { kind: 'PEOPLE', people: userIds.map((userId) => ({ userId })) },
    position: id,
    highlight: false,
  }
}
