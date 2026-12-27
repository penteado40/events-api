import { describe, expect, it } from 'vitest'
import type { NewChange } from './change.js'
import { eventNetDifference, netDifference } from './net-difference.js'

const VIEWER = { userId: 2, production: false, isSuperAdmin: false, roleChanged: false }
const OWNER = { userId: 1, production: true, isSuperAdmin: false, roleChanged: false }
const SUPER_ADMIN = { userId: 99, production: true, isSuperAdmin: true, roleChanged: false }
const EVERYONE = [1, 2]
const SHOW = 10

/** A Change of the Show that everyone saw, unless told otherwise. */
function change(
  attribute: string,
  before: NewChange['before'],
  after: NewChange['after'],
  rest: Partial<NewChange> = {},
): NewChange {
  return {
    eventItemId: SHOW,
    attribute,
    before,
    after,
    productionOnly: false,
    reachBefore: EVERYONE,
    reachAfter: EVERYONE,
    ...rest,
  }
}

const field = (fieldId: number, name: string, value: string) => ({
  fieldId,
  kind: 'TEXT',
  name,
  value,
})

describe('netDifference', () => {
  it('gives the value the person last saw and the current one of a simple change', () => {
    expect(netDifference([change('time', '15:00', '16:00')], VIEWER)).toEqual([
      { eventItemId: SHOW, attribute: 'time', fieldId: null, before: '15:00', after: '16:00' },
    ])
  })

  it('cancels out a change that was undone', () => {
    const changes = [change('time', '15:00', '16:00'), change('time', '16:00', '15:00')]

    expect(netDifference(changes, VIEWER)).toEqual([])
  })

  it('joins several changes in a row into one, with no step in between', () => {
    const changes = [
      change('time', '15:00', '16:00'),
      change('time', '16:00', '17:00'),
      change('time', '17:00', '18:30'),
    ]

    expect(netDifference(changes, VIEWER)).toEqual([
      { eventItemId: SHOW, attribute: 'time', fieldId: null, before: '15:00', after: '18:30' },
    ])
  })

  it('tells the attributes and the Event items apart', () => {
    const changes = [
      change('time', '15:00', '16:00'),
      change('name', 'Show', 'Show de abertura'),
      change('time', null, '12:00', { eventItemId: 11 }),
      change('time', '16:00', '15:00'),
    ]

    expect(netDifference(changes, VIEWER)).toEqual([
      {
        eventItemId: SHOW,
        attribute: 'name',
        fieldId: null,
        before: 'Show',
        after: 'Show de abertura',
      },
      { eventItemId: 11, attribute: 'time', fieldId: null, before: null, after: '12:00' },
    ])
  })

  it('compares a place by its value, whatever the order of its keys', () => {
    const changes = [
      change('place', { name: 'Teatro', address: null, timezone: null }, null),
      change('place', null, { timezone: null, name: 'Teatro', address: null }),
    ]

    expect(netDifference(changes, VIEWER)).toEqual([])
  })

  it('follows each Field apart, by its id', () => {
    const changes = [
      change('field', field(1, 'Obs', 'som'), field(1, 'Obs', 'som e luz')),
      change('field', field(2, 'Voo', 'G3 1'), field(2, 'Voo', 'G3 2')),
      change('field', field(2, 'Voo', 'G3 2'), field(2, 'Voo', 'G3 1')),
    ]

    expect(netDifference(changes, VIEWER)).toEqual([
      {
        eventItemId: SHOW,
        attribute: 'field',
        fieldId: 1,
        before: field(1, 'Obs', 'som'),
        after: field(1, 'Obs', 'som e luz'),
      },
    ])
  })

  it('gives a Field created with nothing before, one removed with nothing after, and neither for one that came and went', () => {
    const changes = [
      change('field', null, { ...field(1, 'Obs', 'som'), highlight: true }),
      change('field', field(2, 'Voo', 'G3 1'), field(2, 'Voo', 'G3 2')),
      change('field', field(2, 'Voo', 'G3 2'), null),
      change('field', null, { ...field(3, 'Carro', '1'), highlight: false }),
      change('field', field(3, 'Carro', '1'), null),
    ]

    expect(
      netDifference(changes, VIEWER).map(({ fieldId, before, after }) => [
        fieldId,
        before !== null,
        after !== null,
      ]),
    ).toEqual([
      [1, false, true],
      [2, true, false],
    ])
  })

  it('leaves out what only the production sees, for the production too', () => {
    const changes = [
      change(
        'audience',
        { kind: 'ALL' },
        { kind: 'SELECTED', userIds: [2] },
        { productionOnly: true },
      ),
      change('highlight', false, true, { productionOnly: true }),
      change('fieldOrder', [1, 2], [2, 1], { productionOnly: true }),
      change('itemOrder', [10, 11], [11, 10], { productionOnly: true, eventItemId: null }),
      change('participant', null, 7, { productionOnly: true, eventItemId: null }),
    ]

    expect(netDifference(changes, VIEWER)).toEqual([])
    expect(netDifference(changes, OWNER)).toEqual([])
  })

  it('leaves out the Changes of the Event itself', () => {
    const changes = [change('name', 'Manaus', 'Belém', { eventItemId: null })]

    expect(netDifference(changes, VIEWER)).toEqual([])
  })

  it('never shows a value of an item that did not reach the person yet', () => {
    const changes = [
      change('time', '15:00', '16:00', { reachBefore: [1], reachAfter: [1] }),
      change(
        'audience',
        { kind: 'SELECTED', userIds: [] },
        { kind: 'ALL' },
        {
          productionOnly: true,
          reachBefore: [1],
        },
      ),
      change('time', '16:00', '17:00'),
    ]

    expect(netDifference(changes, VIEWER)).toEqual([])
  })

  it('keeps what the person last saw of an item that stopped reaching them and came back', () => {
    const changes = [
      change(
        'audience',
        { kind: 'ALL' },
        { kind: 'SELECTED', userIds: [1] },
        {
          productionOnly: true,
          reachAfter: [1],
        },
      ),
      change('time', '15:00', '16:00', { reachBefore: [1], reachAfter: [1] }),
      change(
        'audience',
        { kind: 'SELECTED', userIds: [1] },
        { kind: 'ALL' },
        {
          productionOnly: true,
          reachBefore: [1],
        },
      ),
    ]

    expect(netDifference(changes, VIEWER)).toMatchObject([{ before: '15:00', after: '16:00' }])
  })

  it('gives nothing for an item created in between, nor for its removal', () => {
    const item = { name: 'Bis', date: null, time: null, place: null, state: 'PUBLISHED' }
    const created = [
      change('item', null, item, { reachBefore: [] }),
      change('name', 'Bis', 'Bis 2'),
    ]

    expect(netDifference(created, VIEWER)).toEqual([])
    expect(netDifference(created, OWNER)).toEqual([])
    expect(netDifference([change('item', item, null, { reachAfter: [] })], VIEWER)).toEqual([])
  })

  it('gives the Super admin, who is in no reach, the changes of any item', () => {
    const changes = [change('time', '15:00', '16:00', { reachBefore: [1], reachAfter: [1] })]

    expect(netDifference(changes, SUPER_ADMIN)).toHaveLength(1)
  })

  it('gives an Owner nothing of a Draft edited while they were still a Viewer', () => {
    const changes = [change('time', '15:00', '16:00', { reachBefore: [3], reachAfter: [3] })]

    expect(netDifference(changes, OWNER)).toEqual([])
  })

  it('gives nothing to whose role changed in between, either way, whatever reached them then', () => {
    const changes = [change('time', '15:00', '16:00')]

    for (const person of [OWNER, VIEWER]) {
      expect(netDifference(changes, { ...person, roleChanged: true })).toEqual([])
    }
  })

  describe('with a Draft', () => {
    const ofEvent = (before: string, after: string) =>
      change('state', before, after, { eventItemId: null })
    const inDraft = { reachBefore: [1], reachAfter: [1] }
    const moved = change('time', '15:00', '16:00')

    it('gives nothing of an item in Draft, edited before and after it is published, but to the production', () => {
      const changes = [
        change('time', '15:00', '16:00', inDraft),
        change('time', '16:00', '17:00', inDraft),
        change('state', 'DRAFT', 'PUBLISHED', { reachBefore: [1] }),
        change('time', '17:00', '18:00'),
      ]

      expect(netDifference(changes, VIEWER)).toEqual([])
      expect(netDifference(changes, OWNER)).toMatchObject([
        { attribute: 'time', before: '15:00', after: '18:00' },
        { attribute: 'state', before: 'DRAFT', after: 'PUBLISHED' },
      ])
    })

    it('gives nothing of the items of an Event published in between, but to the production', () => {
      const published = [ofEvent('DRAFT', 'PUBLISHED'), moved]
      const cancelledInDraft = [ofEvent('CANCELLED', 'DRAFT'), ofEvent('DRAFT', 'PUBLISHED'), moved]

      for (const changes of [published, cancelledInDraft]) {
        expect(netDifference(changes, VIEWER)).toEqual([])
        expect(netDifference(changes, OWNER)).toHaveLength(1)
      }
    })

    it('still gives the change of an item of an Event cancelled once published, and uncancelled', () => {
      const uncancelled = [ofEvent('CANCELLED', 'PUBLISHED'), moved]

      expect(netDifference(uncancelled, VIEWER)).toHaveLength(1)
    })
  })

  describe('with the person entering or leaving the Participants', () => {
    const joined = (userId: number) =>
      change('participant', null, userId, { eventItemId: null, productionOnly: true })
    const left = (userId: number) =>
      change('participant', userId, null, { eventItemId: null, productionOnly: true })
    const moved = change('time', '15:00', '16:00')

    it('gives nothing to who was not one yet: they saw no item', () => {
      expect(netDifference([joined(2), moved], VIEWER)).toEqual([])
      expect(netDifference([joined(2), left(2), joined(2), moved], VIEWER)).toEqual([])
    })

    it('gives the change to who already was one, whoever else joins', () => {
      expect(netDifference([joined(7), moved], VIEWER)).toHaveLength(1)
      expect(netDifference([left(2), joined(2), moved], VIEWER)).toHaveLength(1)
    })

    it('gives the change to the production, that sees every item without being one', () => {
      expect(netDifference([joined(1), moved], OWNER)).toHaveLength(1)
    })
  })
})

describe('eventNetDifference', () => {
  const PERIOD = { startDate: '2026-11-13', endDate: '2026-11-16', timezone: 'America/Manaus' }
  const LONGER = { ...PERIOD, endDate: '2026-11-17' }
  const ofEvent = (
    attribute: string,
    before: NewChange['before'],
    after: NewChange['after'],
    rest: Partial<NewChange> = {},
  ) => change(attribute, before, after, { eventItemId: null, ...rest })
  const moved = ofEvent('place', 'Manaus', 'Belém')

  it('gives where and when as last seen and now, with no step in between', () => {
    const changes = [
      ofEvent('period', PERIOD, LONGER),
      moved,
      ofEvent('place', 'Belém', 'Santarém'),
    ]

    for (const person of [VIEWER, OWNER, SUPER_ADMIN]) {
      expect(eventNetDifference(changes, person)).toEqual([
        { attribute: 'place', before: 'Manaus', after: 'Santarém' },
        { attribute: 'period', before: PERIOD, after: LONGER },
      ])
    }
  })

  it('cancels out a change that was undone, whatever the order of the keys', () => {
    const { startDate, endDate, timezone } = PERIOD
    const changes = [
      moved,
      ofEvent('place', 'Belém', 'Manaus'),
      ofEvent('period', PERIOD, LONGER),
      ofEvent('period', LONGER, { timezone, endDate, startDate }),
    ]

    expect(eventNetDifference(changes, VIEWER)).toEqual([])
  })

  it('gives nothing else of the Event, nor of its items', () => {
    const changes = [
      ofEvent('name', 'Show', 'Turnê'),
      ofEvent('state', 'DRAFT', 'PUBLISHED'),
      ofEvent('itemOrder', [1, 2], [2, 1], { productionOnly: true }),
      change('place', null, { name: 'Teatro', address: null, timezone: null }),
    ]

    expect(eventNetDifference(changes, OWNER)).toEqual([])
    expect(netDifference([moved], OWNER)).toEqual([])
  })

  it('gives it to who became a Participant in between: where and when never depended on it', () => {
    const joined = ofEvent('participant', null, 2, { productionOnly: true })

    expect(eventNetDifference([joined, moved], VIEWER)).toHaveLength(1)
  })

  it('gives nothing to whose role changed in between, either way, nor to who was out of the Group', () => {
    for (const person of [OWNER, VIEWER]) {
      expect(eventNetDifference([moved], { ...person, roleChanged: true })).toEqual([])
    }
    const without = ofEvent('place', 'Manaus', 'Belém', { reachBefore: [1] })
    expect(eventNetDifference([without], VIEWER)).toEqual([])
  })
})

describe('netDifference of the Personal notes', () => {
  /** Carro 1 with the Viewer, someone else and a loose name, and the notes given to them. */
  const car = (notes: { own?: string; other?: string; loose?: string }, forAll = false) => ({
    fieldId: 5,
    kind: 'PEOPLE',
    name: 'Carro 1',
    value: [
      { userId: VIEWER.userId, ...(notes.own && { personalNote: notes.own }) },
      { userId: 3, ...(notes.other && { personalNote: notes.other }) },
      { name: 'Seu Raimundo', ...(notes.loose && { personalNote: notes.loose }) },
    ],
    ...(forAll && { personalNotesVisibility: 'ALL' }),
  })
  const seenBy = (person: typeof VIEWER, ...steps: NewChange['before'][]) =>
    netDifference(
      steps.slice(1).map((after, i) => change('field', steps[i]!, after)),
      person,
    ).map(({ before, after }) => [before, after])

  it('tells a Viewer nothing of a private note of someone else or of a loose name, and the Owner all', () => {
    const steps = [car({ other: 'A', loose: 'B' }), car({ other: 'C' })]

    expect(seenBy(VIEWER, ...steps)).toEqual([])
    expect(seenBy(OWNER, ...steps)).toEqual([steps])
  })

  it('tells a Viewer of their own private note, without the others changed with it', () => {
    expect(seenBy(VIEWER, car({ own: 'A', other: 'B' }), car({ own: 'C', other: 'D' }))).toEqual([
      [car({ own: 'A' }), car({ own: 'C' })],
    ])
  })

  it('tells everyone of a note that was and is for all', () => {
    expect(seenBy(VIEWER, car({ other: 'A' }, true), car({ other: 'B' }, true))).toEqual([
      [car({ other: 'A' }), car({ other: 'B' })],
    ])
  })

  it('no longer gives an old note to who lost the right to see it, the Field removed after included', () => {
    const forAll = car({ other: 'A' }, true)
    const text = { ...car({ other: 'A' }), name: 'Carro 2' }

    expect(seenBy(VIEWER, forAll, car({ other: 'A' }))).toEqual([])
    expect(seenBy(VIEWER, forAll, text)).toEqual([[car({}), { ...car({}), name: 'Carro 2' }]])
    expect(seenBy(VIEWER, forAll, car({ other: 'A' }), null)).toEqual([[car({}), null]])
  })

  it('never strikes a note that was private when it is for all now', () => {
    expect(seenBy(VIEWER, car({ other: 'A' }), car({ other: 'B' }, true))).toEqual([
      [car({}), car({ other: 'B' })],
    ])
  })
})
