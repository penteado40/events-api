import {
  EARLIER_ITEM_ATTRIBUTES,
  type EventScheduleData,
  EventScheduleReader,
} from '../ports/event-schedule-reader.js'
import { InMemoryChangeRepository } from './in-memory-change.repository.js'
import type { InMemoryEventItemRepository } from './in-memory-event-item.repository.js'
import type { InMemoryEventRepository } from './in-memory-event.repository.js'
import { InMemoryFieldRepository } from './in-memory-field.repository.js'
import { InMemoryLastSeenRepository } from './in-memory-last-seen.repository.js'
import type { InMemoryParticipantRepository } from './in-memory-participant.repository.js'

/** The read port over the in-memory Events, Event items, their Fields, Participants, Changes and Last seen. */
export class InMemoryEventScheduleReader extends EventScheduleReader {
  constructor(
    private readonly events: InMemoryEventRepository,
    private readonly items: InMemoryEventItemRepository,
    private readonly participants: InMemoryParticipantRepository,
    private readonly fields: InMemoryFieldRepository = new InMemoryFieldRepository(items),
    private readonly changeLog: InMemoryChangeRepository = new InMemoryChangeRepository(),
    private readonly lastSeen: InMemoryLastSeenRepository = new InMemoryLastSeenRepository(),
  ) {
    super()
  }

  async load(eventId: number, userId: number): Promise<EventScheduleData | null> {
    const event = await this.events.findById(eventId)
    if (!event) return null
    const changes = this.changeLog.ofEvent(eventId)
    const seen = this.lastSeen.rowOf(eventId, userId)
    const since = changes.filter((change) => seen && change.at > seen.seenUpTo)
    const changedItems = new Set(since.map((change) => change.eventItemId))
    const last = Math.max(
      (seen?.seenUpTo ?? event.createdAt).getTime(),
      ...changes.map((change) => change.at.getTime()),
    )
    return {
      eventId: event.id,
      groupId: event.groupId,
      timezone: event.period.timezone.value,
      state: event.state,
      cancelledFrom: event.cancelledFrom,
      participants: await this.participants.findByEvent(eventId),
      items: this.items.ofEvent(eventId).map((item) => item.snapshot()),
      fields: (await this.fields.findAllInEvent(eventId)).map((field) => field.snapshot()),
      lastSeen: seen && {
        seenAt: seen.seenAt,
        changesSince: since,
        earlierChanges: changes.filter(
          (change) =>
            change.at <= seen.seenUpTo &&
            (change.attribute === 'participant' ||
              (changedItems.has(change.eventItemId) &&
                (EARLIER_ITEM_ATTRIBUTES as readonly string[]).includes(change.attribute))),
        ),
      },
      seenUpTo: new Date(last),
    }
  }
}
