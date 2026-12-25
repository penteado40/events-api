import type { Clock } from '../../../../shared/application/clock.js'
import { AppError } from '../../../../shared/domain/app-error.js'
import type { ChangeRepository } from '../../domain/change.repository.js'
import type { EventRepository } from '../../domain/event.repository.js'
import type { LastSeenRepository } from '../../domain/last-seen.repository.js'
import type { ActingUser } from '../actor.js'
import { requireEventsReader } from '../event-access.js'
import type { GroupDirectory } from '../ports/group-directory.js'

export interface MarkLastSeenInput {
  actor: ActingUser
  eventId: number
  /** The seenUpTo of the reading the person has before them (GetScheduleUseCase). */
  seenUpTo: Date
}

export interface MarkLastSeenOutput {
  /** Where the Last seen stands now: after the one given, when it was already further. */
  seenUpTo: Date
}

/**
 * A person opened the Event: their own Last seen advances up to the reading
 * they saw, never back, so a Change that came after it is still marked in the
 * next one. An instant past the last Change of the Event counts as that Change:
 * no reading gives one, and it would hide the Changes to come. Whoever reads the Event marks it (a
 * Group member or the Super admin), a Cancelled one too: it is a record of
 * use, not an edit (ADR-0013), and makes no Change.
 */
export class MarkLastSeenUseCase {
  constructor(
    private readonly directory: GroupDirectory,
    private readonly events: EventRepository,
    private readonly changeLog: ChangeRepository,
    private readonly lastSeen: LastSeenRepository,
    private readonly clock: Clock,
  ) {}

  async execute(input: MarkLastSeenInput): Promise<MarkLastSeenOutput> {
    const event = await this.events.findById(input.eventId)
    if (!event) throw new AppError('NOT_FOUND')
    await requireEventsReader(input.actor, event.groupId, this.directory)
    const last = (await this.changeLog.lastInstant(event.id)) ?? event.createdAt
    const seenUpTo = input.seenUpTo > last ? last : input.seenUpTo
    const stamp = { by: input.actor.id, at: this.clock.now() }
    return {
      seenUpTo: await this.lastSeen.advance(event.id, input.actor.id, seenUpTo, stamp),
    }
  }
}
