import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FixedClock } from '../../../../shared/application/testing/fixed-clock.js'
import { InMemoryUnitOfWork } from '../../../../shared/application/testing/in-memory-unit-of-work.js'
import type { GroupMemberRemoved } from '../../../groups/index.js'
import type { GroupRole } from '../../domain/event-access-policy.js'
import { EventItemAudience } from '../../domain/event-item-audience.vo.js'
import { EventItemName } from '../../domain/event-item-name.vo.js'
import { EventItemStart } from '../../domain/event-item-start.vo.js'
import { EventName } from '../../domain/event-name.vo.js'
import { EventPeriod } from '../../domain/event-period.vo.js'
import { EventPlace } from '../../domain/event-place.vo.js'
import { ANA } from '../testing/events-fixtures.js'
import { FakeGroupDirectory } from '../testing/fake-group-directory.js'
import { InMemoryChangeRepository } from '../testing/in-memory-change.repository.js'
import { InMemoryEventItemRepository } from '../testing/in-memory-event-item.repository.js'
import { InMemoryEventRepository } from '../testing/in-memory-event.repository.js'
import { InMemoryFieldRepository } from '../testing/in-memory-field.repository.js'
import { InMemoryParticipantRepository } from '../testing/in-memory-participant.repository.js'
import { OnGroupMemberRemovedHandler } from './on-group-member-removed.handler.js'

const CREATED = { by: ANA.id, at: new Date('2026-10-01T12:00:00.000Z') }
const NOW = new Date('2026-11-14T12:00:00.000Z')
const BIA = 3
const DUDA = 4

describe('OnGroupMemberRemovedHandler (events)', () => {
  let directory: FakeGroupDirectory
  let events: InMemoryEventRepository
  let items: InMemoryEventItemRepository
  let participants: InMemoryParticipantRepository
  let changes: InMemoryChangeRepository
  let handler: OnGroupMemberRemovedHandler

  // The Vocal Livre once Bia is out of it: Ana is an Owner, Duda a Viewer.
  beforeEach(() => {
    directory = new FakeGroupDirectory()
      .addMember(1, ANA.id, 'OWNER')
      .addMember(1, DUDA, 'VIEWER')
      .addMember(2, BIA, 'VIEWER')
    events = new InMemoryEventRepository()
    items = new InMemoryEventItemRepository()
    participants = new InMemoryParticipantRepository(events)
    changes = new InMemoryChangeRepository()
    handler = new OnGroupMemberRemovedHandler({
      directory,
      events,
      items,
      fields: new InMemoryFieldRepository(items),
      participants,
      changeLog: changes,
      unitOfWork: new InMemoryUnitOfWork(),
      clock: new FixedClock(NOW),
    })
  })

  /** A published Event, with Ana, Bia and Duda as Participants. */
  async function eventOn(startDate: string, endDate: string, groupId = 1) {
    const event = await events.create(
      {
        groupId,
        name: EventName.create('Show'),
        place: EventPlace.create('Manaus'),
        period: EventPeriod.create({ startDate, endDate, timezone: 'America/Manaus' }),
      },
      CREATED,
    )
    event.publish(CREATED)
    await events.save(event)
    await participants.create(event.id, [ANA.id, BIA, DUDA], CREATED)
    return event
  }

  async function itemFor(eventId: number, state: 'DRAFT' | 'PUBLISHED', ...chosen: number[]) {
    const item = await items.create(
      {
        eventId,
        name: EventItemName.create('Van'),
        start: EventItemStart.create({ date: null, time: null }),
        place: null,
        state,
        position: 1,
      },
      CREATED,
    )
    item.edit({ audience: EventItemAudience.selected(chosen) }, CREATED)
    await items.save(item)
    return item.id
  }

  const biaLeft = (role: GroupRole = 'VIEWER'): GroupMemberRemoved => ({
    type: 'GroupMemberRemoved',
    groupId: 1,
    userId: BIA,
    role,
    occurredAt: NOW,
  })

  it('takes them off the ongoing and future Events of the Group, not the Finished ones nor those of another Group', async () => {
    const finished = await eventOn('2026-11-01', '2026-11-13')
    const locked = vi.spyOn(events, 'lockById')
    const ongoing = await eventOn('2026-11-13', '2026-11-14')
    const future = await eventOn('2026-12-01', '2026-12-02')
    const elsewhere = await eventOn('2026-12-01', '2026-12-02', 2)

    await handler.handle(biaLeft())

    expect(await participants.findByEvent(finished.id)).toEqual([ANA.id, BIA, DUDA])
    expect(await participants.findByEvent(ongoing.id)).toEqual([ANA.id, DUDA])
    expect(await participants.findByEvent(future.id)).toEqual([ANA.id, DUDA])
    expect(await participants.findByEvent(elsewhere.id)).toEqual([ANA.id, BIA, DUDA])
    expect(locked.mock.calls).toEqual([[ongoing.id], [future.id]])
  })

  it('leaves a list of no one where they were the last one chosen, with the Changes only the production sees and no Author', async () => {
    const event = await eventOn('2026-12-01', '2026-12-02')
    const itemId = await itemFor(event.id, 'PUBLISHED', BIA)

    await handler.handle(biaLeft())

    const item = await items.findInEvent(event.id, itemId)
    expect(item!.audience.toValues()).toEqual({ kind: 'SELECTED', userIds: [] })
    expect([item!.updatedById, item!.updatedAt]).toEqual([null, NOW])
    expect(changes.ofEvent(event.id)).toEqual([
      expect.objectContaining({
        eventItemId: null,
        attribute: 'participant',
        before: BIA,
        after: null,
        productionOnly: true,
        reachBefore: [ANA.id, DUDA, BIA],
        reachAfter: [ANA.id, DUDA],
        by: null,
        at: NOW,
      }),
      expect.objectContaining({
        eventItemId: itemId,
        attribute: 'audience',
        before: { kind: 'SELECTED', userIds: [BIA] },
        after: { kind: 'SELECTED', userIds: [] },
        productionOnly: true,
        reachBefore: [ANA.id, BIA],
        reachAfter: [ANA.id],
        by: null,
        at: NOW,
      }),
    ])
  })

  it('weighs the reach of before with the role they had: an Owner was reached by a Draft', async () => {
    const event = await eventOn('2026-12-01', '2026-12-02')
    await itemFor(event.id, 'DRAFT', BIA)

    await handler.handle(biaLeft('OWNER'))

    expect(changes.ofEvent(event.id).find((c) => c.attribute === 'audience')).toMatchObject({
      reachBefore: [ANA.id, BIA],
      reachAfter: [ANA.id],
    })
  })

  it('takes them off a Cancelled Event that is not over, which stays Cancelled', async () => {
    const event = await eventOn('2026-12-01', '2026-12-02')
    event.cancel(CREATED)
    await events.save(event)

    await handler.handle(biaLeft())

    expect(await participants.findByEvent(event.id)).toEqual([ANA.id, DUDA])
    expect((await events.findById(event.id))!.state).toBe('CANCELLED')
  })

  it('goes on to the other Events when one fails, and lets the failure reach the publisher', async () => {
    const failing = await eventOn('2026-12-01', '2026-12-02')
    const next = await eventOn('2026-12-03', '2026-12-04')
    vi.spyOn(events, 'lockById').mockRejectedValueOnce(new Error('lock timeout'))

    await expect(handler.handle(biaLeft())).rejects.toMatchObject({
      message: `User ${BIA} left Group 1 but may still be a Participant of Event ${failing.id}: lock timeout`,
      errors: [new Error('lock timeout')],
    })

    expect(await participants.findByEvent(failing.id)).toContain(BIA)
    expect(await participants.findByEvent(next.id)).toEqual([ANA.id, DUDA])
  })

  it('changes nothing the second time', async () => {
    const event = await eventOn('2026-12-01', '2026-12-02')
    await itemFor(event.id, 'PUBLISHED', BIA)
    await handler.handle(biaLeft())
    const once = changes.ofEvent(event.id)

    await handler.handle(biaLeft())

    expect(changes.ofEvent(event.id)).toEqual(once)
  })

  it('leaves alone who is back in the Group by the time it runs', async () => {
    const event = await eventOn('2026-12-01', '2026-12-02')
    directory.addMember(1, BIA, 'VIEWER')

    await handler.handle(biaLeft())

    expect(await participants.findByEvent(event.id)).toEqual([ANA.id, BIA, DUDA])
    expect(changes.ofEvent(event.id)).toEqual([])
  })
})
