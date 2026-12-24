import { AppError } from '../../../../shared/domain/app-error.js'
import type { Stamp } from '../../../../shared/domain/stamp.js'
import type { NewChange } from '../../domain/change.js'
import { eventItemChanges } from '../../domain/event-item-changes.js'
import type { ItemReachContext } from '../../domain/event-item-reach.js'
import { peopleInFields } from '../../domain/field.entity.js'
import { participantLeft } from '../../domain/participant-changes.js'
import type { ActingUser } from '../actor.js'
import { itemReachContext } from '../item-reach-context.js'
import { changeParticipants, type ParticipantWriteDeps } from '../participant-list-change.js'

export interface RemoveParticipantInput {
  actor: ActingUser
  eventId: number
  userId: number
}

/**
 * An Owner of its Group, or the Super admin, takes a Participant off the list
 * of the Event, an Owner or one who is no longer a Group member included; who
 * is not a Participant is NOT_FOUND. The exit is a Change that only the
 * production sees, written with it (changeParticipants).
 *
 * Who leaves stops being reached by the Event items with the Audience
 * "Todos", since the reach rule reads the Participants, and leaves the
 * Audiences chosen of the Event's items, in the same unit of work: the people
 * chosen are always Participants. Each item whose Audience loses them, a
 * Cancelled one included, is stamped and gets its own Change of the Audience,
 * only for the production: the last one chosen leaving puts it back at
 * "Todos", which reaches people the exit says nothing about. The Fields of
 * people are not touched: who leaves stays in them (CONTEXT.md, Participant).
 */
export class RemoveParticipantUseCase {
  constructor(private readonly deps: ParticipantWriteDeps) {}

  async execute(input: RemoveParticipantInput): Promise<void> {
    const { participants } = this.deps
    const { userId } = input
    await changeParticipants(
      this.deps,
      input.actor,
      input.eventId,
      async ({ event, members, reach, stamp }) => {
        if (!(await participants.isParticipant(event.id, userId))) throw new AppError('NOT_FOUND')
        const before = await itemReachContext(event, members, participants)
        await participants.remove(event.id, userId)
        const after = await itemReachContext(event, members, participants)
        return [
          participantLeft(userId, reach),
          ...(await this.leaveAudiences(event.id, userId, { before, after }, stamp)),
        ]
      },
    )
  }

  /**
   * Takes the User off the Audiences chosen of the Event's items, giving back
   * their Changes. Under the Event's lock, which every write of its items
   * takes first, so the items read are the ones that stand.
   */
  private async leaveAudiences(
    eventId: number,
    userId: number,
    context: { before: ItemReachContext; after: ItemReachContext },
    stamp: Stamp,
  ): Promise<NewChange[]> {
    const changes: NewChange[] = []
    const items = await this.deps.items.findAllInEvent(eventId)
    const chosenIn = items.filter((item) => item.audience.userIds.includes(userId))
    if (chosenIn.length === 0) return changes
    const fields = await this.deps.fields.findAllInEvent(eventId)
    for (const item of chosenIn) {
      const itemBefore = item.snapshot()
      item.dropFromAudience(userId, stamp)
      const people = peopleInFields(fields.filter((field) => field.eventItemId === item.id))
      changes.push(
        ...eventItemChanges(itemBefore, item.snapshot(), context.before, people, context.after),
      )
      await this.deps.items.save(item)
    }
    return changes
  }
}
