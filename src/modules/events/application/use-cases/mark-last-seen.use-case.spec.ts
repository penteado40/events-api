import { beforeEach, describe, expect, it } from 'vitest'
import { FixedClock } from '../../../../shared/application/testing/fixed-clock.js'
import { AppError } from '../../../../shared/domain/app-error.js'
import { EventName } from '../../domain/event-name.vo.js'
import { EventPeriod } from '../../domain/event-period.vo.js'
import { EventPlace } from '../../domain/event-place.vo.js'
import { ANA, MANAUS_PERIOD, SUPER_ADMIN } from '../testing/events-fixtures.js'
import { FakeGroupDirectory } from '../testing/fake-group-directory.js'
import { InMemoryChangeRepository } from '../testing/in-memory-change.repository.js'
import { InMemoryEventRepository } from '../testing/in-memory-event.repository.js'
import { InMemoryLastSeenRepository } from '../testing/in-memory-last-seen.repository.js'
import { MarkLastSeenUseCase } from './mark-last-seen.use-case.js'

const NOW = new Date('2026-11-10T12:00:00.000Z')
const EARLIER = new Date('2026-11-10T09:00:00.000Z')
const LATER = new Date('2026-11-10T11:00:00.000Z')

describe('MarkLastSeenUseCase', () => {
  let directory: FakeGroupDirectory
  let lastSeen: InMemoryLastSeenRepository
  let changeLog: InMemoryChangeRepository
  let markLastSeen: MarkLastSeenUseCase
  let eventId: number

  beforeEach(async () => {
    directory = new FakeGroupDirectory().addGroup(1)
    const events = new InMemoryEventRepository()
    lastSeen = new InMemoryLastSeenRepository()
    changeLog = new InMemoryChangeRepository()
    markLastSeen = new MarkLastSeenUseCase(
      directory,
      events,
      changeLog,
      lastSeen,
      new FixedClock(NOW),
    )
    const event = await events.create(
      {
        groupId: 1,
        name: EventName.create('Show em Manaus'),
        place: EventPlace.create('Manaus'),
        period: EventPeriod.create(MANAUS_PERIOD),
      },
      { by: null, at: EARLIER },
    )
    eventId = event.id
    const renamed = {
      eventItemId: null,
      attribute: 'name',
      before: 'Show',
      after: 'Show em Manaus',
      productionOnly: false,
      reachBefore: [],
      reachAfter: [],
    }
    await changeLog.create(eventId, [renamed], { by: null, at: LATER })
  })

  it('takes the Last seen of who asks up to the reading, and of no one else', async () => {
    directory.addMember(1, ANA.id, 'VIEWER')

    const marked = await markLastSeen.execute({ actor: ANA, eventId, seenUpTo: LATER })

    expect(marked).toEqual({ seenUpTo: LATER })
    expect(lastSeen.of(eventId, ANA.id)).toEqual(LATER)
    expect(lastSeen.of(eventId, SUPER_ADMIN.id)).toBeNull()
  })

  it('never goes back', async () => {
    await markLastSeen.execute({ actor: SUPER_ADMIN, eventId, seenUpTo: LATER })

    const marked = await markLastSeen.execute({ actor: SUPER_ADMIN, eventId, seenUpTo: EARLIER })

    expect(marked).toEqual({ seenUpTo: LATER })
  })

  it('takes an instant past the last Change as that Change', async () => {
    const seenUpTo = new Date('2027-01-01T00:00:00.000Z')

    expect(await markLastSeen.execute({ actor: SUPER_ADMIN, eventId, seenUpTo })).toEqual({
      seenUpTo: LATER,
    })
  })

  it('answers NOT_FOUND to who is not a Group member, and for an Event that does not exist', async () => {
    await expect(markLastSeen.execute({ actor: ANA, eventId, seenUpTo: LATER })).rejects.toEqual(
      new AppError('NOT_FOUND'),
    )
    await expect(
      markLastSeen.execute({ actor: SUPER_ADMIN, eventId: 42, seenUpTo: LATER }),
    ).rejects.toEqual(new AppError('NOT_FOUND'))
  })
})
