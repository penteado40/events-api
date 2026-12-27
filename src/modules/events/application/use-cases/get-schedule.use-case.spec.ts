import { beforeEach, describe, expect, it } from 'vitest'
import { AppError } from '../../../../shared/domain/app-error.js'
import { EventItemName } from '../../domain/event-item-name.vo.js'
import { positionAfter } from '../../domain/event-item-order.js'
import { EventItemStart } from '../../domain/event-item-start.vo.js'
import { EventName } from '../../domain/event-name.vo.js'
import { EventPeriod } from '../../domain/event-period.vo.js'
import { EventPlace } from '../../domain/event-place.vo.js'
import { EventItemAudience } from '../../domain/event-item-audience.vo.js'
import { FieldName } from '../../domain/field.entity.js'
import { ANA, MANAUS_PERIOD, SUPER_ADMIN } from '../testing/events-fixtures.js'
import { FakeGroupDirectory } from '../testing/fake-group-directory.js'
import { FakeUserDirectory } from '../testing/fake-user-directory.js'
import { InMemoryChangeRepository } from '../testing/in-memory-change.repository.js'
import { InMemoryEventItemRepository } from '../testing/in-memory-event-item.repository.js'
import { InMemoryEventScheduleReader } from '../testing/in-memory-event-schedule-reader.js'
import { InMemoryEventRepository } from '../testing/in-memory-event.repository.js'
import { InMemoryFieldRepository } from '../testing/in-memory-field.repository.js'
import { InMemoryLastSeenRepository } from '../testing/in-memory-last-seen.repository.js'
import { InMemoryParticipantRepository } from '../testing/in-memory-participant.repository.js'
import { type GetScheduleOutput, GetScheduleUseCase } from './get-schedule.use-case.js'

const AT = new Date('2026-10-01T12:00:00.000Z')

describe('GetScheduleUseCase', () => {
  let directory: FakeGroupDirectory
  let events: InMemoryEventRepository
  let items: InMemoryEventItemRepository
  let participants: InMemoryParticipantRepository
  let fields: InMemoryFieldRepository
  let changeLog: InMemoryChangeRepository
  let lastSeen: InMemoryLastSeenRepository
  let getSchedule: GetScheduleUseCase
  let eventId: number

  beforeEach(async () => {
    directory = new FakeGroupDirectory().addGroup(1)
    events = new InMemoryEventRepository()
    items = new InMemoryEventItemRepository()
    participants = new InMemoryParticipantRepository(events)
    fields = new InMemoryFieldRepository(items)
    changeLog = new InMemoryChangeRepository()
    lastSeen = new InMemoryLastSeenRepository()
    getSchedule = new GetScheduleUseCase(
      directory,
      new InMemoryEventScheduleReader(events, items, participants, fields, changeLog, lastSeen),
      new FakeUserDirectory()
        .add({ id: ANA.id, name: 'Ana', phone: '+5511999990001' })
        .add({ id: 3, name: 'Matias', phone: '+5511999990003' }),
    )
    eventId = (
      await events.create(
        {
          groupId: 1,
          name: EventName.create('Show em Manaus'),
          place: EventPlace.create('Manaus'),
          period: EventPeriod.create(MANAUS_PERIOD),
        },
        { by: null, at: AT },
      )
    ).id
    for (const [name, date, time, state] of [
      ['O que levar', null, null, 'PUBLISHED'],
      ['Show', '2026-11-14', '19:00', 'PUBLISHED'],
      ['Bis', '2026-11-14', '22:00', 'DRAFT'],
      ['Passeio de barco', '2026-11-15', '09:00', 'CANCELLED'],
    ] as const) {
      await items.create(
        {
          eventId,
          name: EventItemName.create(name),
          start: EventItemStart.create({ date, time }),
          place: null,
          position: positionAfter(items.ofEvent(eventId)),
          state,
        },
        { by: null, at: AT },
      )
    }
  })

  async function publishEvent(): Promise<void> {
    const event = await events.findById(eventId)
    event!.publish({ by: null, at: AT })
    await events.save(event!)
  }

  /** The names of the items of the schedule, General info first, then the Timeline day by day. */
  function namesIn(schedule: GetScheduleOutput['schedule']): string[] {
    return [
      ...schedule.generalInfo.map((i) => i.name),
      ...schedule.timeline.flatMap((day) => day.items.map((i) => i.name)),
    ]
  }

  it('gives an Owner the General info and the Timeline of the Event, Draft and Cancelled included', async () => {
    directory.addMember(1, ANA.id, 'OWNER')

    const { schedule } = await getSchedule.execute({ actor: ANA, eventId })

    expect(schedule.generalInfo).toEqual([
      {
        id: 1,
        name: 'O que levar',
        when: null,
        place: null,
        state: 'PUBLISHED',
        highlight: false,
        audience: { kind: 'ALL' },
        fields: [],
        marks: [],
        isNew: false,
      },
    ])
    expect(schedule.timeline[0]).toEqual({
      date: '2026-11-14',
      items: [
        {
          id: 2,
          name: 'Show',
          when: { date: '2026-11-14', time: '19:00', timezone: 'America/Manaus' },
          place: null,
          state: 'PUBLISHED',
          highlight: false,
          audience: { kind: 'ALL' },
          fields: [],
          marks: [],
          isNew: false,
        },
        {
          id: 3,
          name: 'Bis',
          when: { date: '2026-11-14', time: '22:00', timezone: 'America/Manaus' },
          place: null,
          state: 'DRAFT',
          highlight: false,
          audience: { kind: 'ALL' },
          fields: [],
          marks: [],
          isNew: false,
        },
      ],
    })
    expect(namesIn(schedule)).toEqual(['O que levar', 'Show', 'Bis', 'Passeio de barco'])
  })

  it('gives the Super admin the whole schedule', async () => {
    const { schedule } = await getSchedule.execute({ actor: SUPER_ADMIN, eventId })

    expect(namesIn(schedule)).toEqual(['O que levar', 'Show', 'Bis', 'Passeio de barco'])
  })

  it('gives a Viewer Participant of a published Event only the published and the Cancelled items', async () => {
    directory.addMember(1, ANA.id, 'VIEWER')
    await participants.create(eventId, [ANA.id], { by: null, at: AT })
    await publishEvent()

    const { schedule } = await getSchedule.execute({ actor: ANA, eventId })

    expect(namesIn(schedule)).toEqual(['O que levar', 'Show', 'Passeio de barco'])
    expect(schedule.timeline.map((day) => day.date)).toEqual(['2026-11-14', '2026-11-15'])
    expect(schedule.timeline[1]?.items[0]?.state).toBe('CANCELLED')
  })

  it('brings the Fields of each item in the order of the production, to the Owner and to the Viewer it reaches', async () => {
    directory.addMember(1, ANA.id, 'VIEWER').addMember(1, 3, 'OWNER')
    await participants.create(eventId, [ANA.id], { by: null, at: AT })
    await publishEvent()
    for (const [name, text, position] of [
      ['Obs', 'despachar som', 2],
      ['Voo', 'G3 1234', 1],
    ] as const) {
      await fields.create(
        {
          eventItemId: 2,
          name: FieldName.create(name),
          value: { kind: 'TEXT', text },
          position,
          highlight: false,
        },
        { by: null, at: AT },
      )
    }
    const fieldsOfTheShow = [
      { id: 2, kind: 'TEXT', name: 'Voo', value: 'G3 1234', highlight: false },
      { id: 1, kind: 'TEXT', name: 'Obs', value: 'despachar som', highlight: false },
    ]

    for (const actor of [ANA, { id: 3, isSuperAdmin: false }]) {
      const { schedule } = await getSchedule.execute({ actor, eventId })
      expect(schedule.timeline[0]?.items[0]?.fields).toEqual(fieldsOfTheShow)
      expect(schedule.generalInfo[0]?.fields).toEqual([])
    }
  })

  describe('with a people Field', () => {
    const MATIAS_ID = 3

    beforeEach(async () => {
      directory.addMember(1, ANA.id, 'VIEWER').addMember(1, MATIAS_ID, 'VIEWER')
      await participants.create(eventId, [ANA.id, MATIAS_ID], { by: null, at: AT })
      await publishEvent()
      // The Show is only for whom the production chooses: no one.
      const show = (await items.findInEvent(eventId, 2))!
      show.edit({ audience: EventItemAudience.selected([]) }, { by: null, at: AT })
      await items.save(show)
    })

    const putInCar = (userIds: number[]) =>
      fields.create(
        {
          eventItemId: 2,
          name: FieldName.create('Carro 1 - EC'),
          value: { kind: 'PEOPLE', people: userIds.map((userId) => ({ userId })) },
          position: 1,
          highlight: false,
        },
        { by: null, at: AT },
      )

    it('reaches a Viewer left off the Audience chosen who is in it, with its people by name, in order', async () => {
      await putInCar([MATIAS_ID, ANA.id])

      const { schedule } = await getSchedule.execute({ actor: ANA, eventId })

      expect(namesIn(schedule)).toEqual(['O que levar', 'Show', 'Passeio de barco'])
      expect(schedule.timeline[0]?.items[0]?.fields).toEqual([
        {
          id: 1,
          kind: 'PEOPLE',
          name: 'Carro 1 - EC',
          highlight: false,
          value: [
            { userId: MATIAS_ID, name: 'Matias', personalNote: null },
            { userId: ANA.id, name: 'Ana', personalNote: null },
          ],
          personalNotesVisibility: 'PRIVATE',
        },
      ])
    })

    it('does not reach a Viewer left off the Audience chosen and out of the Field', async () => {
      await putInCar([MATIAS_ID])

      const { schedule } = await getSchedule.execute({ actor: ANA, eventId })

      expect(namesIn(schedule)).toEqual(['O que levar', 'Passeio de barco'])
    })
  })

  describe('with a Last seen', () => {
    const SEEN = new Date('2026-10-02T12:00:00.000Z')
    const CHANGED = new Date('2026-10-03T12:00:00.000Z')

    beforeEach(async () => {
      directory.addMember(1, ANA.id, 'VIEWER')
      await participants.create(eventId, [ANA.id], { by: null, at: AT })
      await publishEvent()
    })

    /** A Change of the Show (19:00 now) from 18:00, or of the item given. */
    const changeTime = (at: Date, rest: { eventItemId?: number; reachBefore?: number[] } = {}) =>
      changeLog.create(
        eventId,
        [
          {
            eventItemId: 2,
            attribute: 'time',
            before: '18:00',
            after: '19:00',
            productionOnly: false,
            reachBefore: [ANA.id],
            reachAfter: [ANA.id],
            ...rest,
          },
        ],
        { by: null, at },
      )

    const showMarks = async () => {
      const { schedule, seenUpTo } = await getSchedule.execute({ actor: ANA, eventId })
      return { marks: schedule.timeline[0]?.items[0]?.marks, seenUpTo }
    }

    it('marks nothing on the first opening, and gives how far the reading goes', async () => {
      await changeTime(CHANGED)

      expect(await showMarks()).toEqual({ marks: [], seenUpTo: CHANGED })
    })

    it('marks what changed since, and reading alone does not take the marks away', async () => {
      await lastSeen.advance(eventId, ANA.id, SEEN, { by: ANA.id, at: SEEN })
      await changeTime(CHANGED)

      const expected = {
        marks: [{ attribute: 'time', before: '18:00', after: '19:00' }],
        seenUpTo: CHANGED,
      }
      expect(await showMarks()).toEqual(expected)
      expect(await showMarks()).toEqual(expected)
    })

    it('marks nothing of what was already seen, up to the very instant', async () => {
      await changeTime(CHANGED)
      await lastSeen.advance(eventId, ANA.id, CHANGED, { by: ANA.id, at: CHANGED })

      expect(await showMarks()).toEqual({ marks: [], seenUpTo: CHANGED })
    })

    it('marks nothing for who became an Owner after marking it, and marks again once they do', async () => {
      const promoted = new Date('2026-10-02T18:00:00.000Z')
      await lastSeen.advance(eventId, ANA.id, SEEN, { by: ANA.id, at: SEEN })
      directory.addMember(1, ANA.id, 'OWNER', promoted)
      await changeTime(CHANGED)
      expect((await showMarks()).marks).toEqual([])

      // Opened again as an Owner, with nothing new to see by then.
      const reopened = new Date('2026-10-02T19:00:00.000Z')
      await lastSeen.advance(eventId, ANA.id, SEEN, { by: ANA.id, at: reopened })
      expect((await showMarks()).marks).toHaveLength(1)
    })

    it('tells nothing to who became a Viewer after marking it, and marks again once they do', async () => {
      const demoted = new Date('2026-10-02T18:00:00.000Z')
      await lastSeen.advance(eventId, ANA.id, SEEN, { by: ANA.id, at: SEEN })
      directory.addMember(1, ANA.id, 'VIEWER', demoted)
      await changeTime(CHANGED)
      expect((await showMarks()).marks).toEqual([])

      const reopened = new Date('2026-10-02T19:00:00.000Z')
      await lastSeen.advance(eventId, ANA.id, SEEN, { by: ANA.id, at: reopened })
      expect((await showMarks()).marks).toHaveLength(1)
    })

    it('tells nothing to whose role changed at the very instant they marked it', async () => {
      await lastSeen.advance(eventId, ANA.id, SEEN, { by: ANA.id, at: SEEN })
      directory.addMember(1, ANA.id, 'VIEWER', SEEN)
      await changeTime(CHANGED)

      expect((await showMarks()).marks).toEqual([])
    })

    it('marks where and when of the Event apart from the items, even for who sees no item', async () => {
      directory.addMember(1, 3, 'VIEWER')
      await lastSeen.advance(eventId, 3, SEEN, { by: 3, at: SEEN })
      const moved = {
        eventItemId: null,
        attribute: 'place',
        before: 'Belém',
        after: 'Manaus',
        productionOnly: false,
        reachBefore: [ANA.id, 3],
        reachAfter: [ANA.id, 3],
      }
      await changeLog.create(eventId, [moved], { by: null, at: CHANGED })

      const actor = { id: 3, isSuperAdmin: false }
      expect(await getSchedule.execute({ actor, eventId })).toEqual({
        schedule: { generalInfo: [], timeline: [], summary: [], removed: [] },
        marks: [{ attribute: 'place', before: 'Belém', after: 'Manaus' }],
        seenUpTo: CHANGED,
      })
      // Ana has not opened it yet.
      expect((await getSchedule.execute({ actor: ANA, eventId })).marks).toEqual([])
    })

    it('goes up to the creation of an Event with no Change', async () => {
      expect((await showMarks()).seenUpTo).toEqual(AT)
    })
  })

  it('gives a Viewer Participant of an Event in Draft an empty schedule', async () => {
    directory.addMember(1, ANA.id, 'VIEWER')
    await participants.create(eventId, [ANA.id], { by: null, at: AT })

    expect((await getSchedule.execute({ actor: ANA, eventId })).schedule).toEqual({
      generalInfo: [],
      timeline: [],
      summary: [],
      removed: [],
    })
  })

  it('gives a Viewer who is not a Participant an empty schedule, even of a published Event', async () => {
    directory.addMember(1, ANA.id, 'VIEWER')
    await participants.create(eventId, [42], { by: null, at: AT })
    await publishEvent()

    expect((await getSchedule.execute({ actor: ANA, eventId })).schedule).toEqual({
      generalInfo: [],
      timeline: [],
      summary: [],
      removed: [],
    })
  })

  it('answers NOT_FOUND to who is not a Group member, and for an Event that does not exist', async () => {
    await expect(getSchedule.execute({ actor: ANA, eventId })).rejects.toEqual(
      new AppError('NOT_FOUND'),
    )
    await expect(getSchedule.execute({ actor: SUPER_ADMIN, eventId: 42 })).rejects.toEqual(
      new AppError('NOT_FOUND'),
    )
  })
})
