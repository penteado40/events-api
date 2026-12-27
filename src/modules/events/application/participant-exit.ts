import type { Stamp } from '../../../shared/domain/stamp.js'
import type { NewChange } from '../domain/change.js'
import type { GroupMemberRole } from '../domain/event-access-policy.js'
import { eventItemChanges } from '../domain/event-item-changes.js'
import type { ItemReachContext } from '../domain/event-item-reach.js'
import { eventReach } from '../domain/event-reach.js'
import type { Event } from '../domain/event.entity.js'
import { peopleInFields } from '../domain/field.entity.js'
import { participantLeft } from '../domain/participant-changes.js'
import { itemReachContext } from './item-reach-context.js'
import type { ParticipantWriteDeps } from './participant-list-change.js'

type ExitDeps = Pick<ParticipantWriteDeps, 'participants' | 'items' | 'fields'>

export interface ParticipantExit {
  /** The Event, under its lock. */
  event: Event
  /** Who leaves: a Participant of it. */
  userId: number
  /** The Group members with who leaves among them, if they were one. */
  membersBefore: readonly GroupMemberRole[]
  /** The Group members once they left: the same ones, unless they left the Group too. */
  membersAfter: readonly GroupMemberRole[]
  stamp: Stamp
}

/**
 * Takes a User off the Participants of an Event, giving back the Changes, all
 * only for the production, for the caller to write in the same unit of work.
 * Every way out goes through here (taken off the list, or out of the Group).
 *
 * Who leaves stops being reached by the Event items with the Audience
 * "Todos", since the reach rule reads the Participants, and leaves the
 * Audiences chosen of the Event's items: the people chosen are always
 * Participants. Each item whose Audience loses them, a Cancelled one included,
 * is stamped and gets its own Change of the Audience: the last one chosen
 * leaving leaves a list of no one, never "Todos", so the item opens to
 * nobody. The Fields of people are not touched: who leaves stays in them
 * (CONTEXT.md, Participant).
 */
export async function takeOffParticipants(
  deps: ExitDeps,
  { event, userId, membersBefore, membersAfter, stamp }: ParticipantExit,
): Promise<NewChange[]> {
  const before = await itemReachContext(event, membersBefore, deps.participants)
  await deps.participants.remove(event.id, userId)
  const after = await itemReachContext(event, membersAfter, deps.participants)
  return [
    participantLeft(userId, eventReach(membersBefore), eventReach(membersAfter)),
    ...(await leaveAudiences(deps, event.id, userId, { before, after }, stamp)),
  ]
}

/**
 * Takes the User off the Audiences chosen of the Event's items, giving back
 * their Changes. Under the Event's lock, which every write of its items
 * takes first, so the items read are the ones that stand.
 */
async function leaveAudiences(
  deps: ExitDeps,
  eventId: number,
  userId: number,
  context: { before: ItemReachContext; after: ItemReachContext },
  stamp: Stamp,
): Promise<NewChange[]> {
  const changes: NewChange[] = []
  const items = await deps.items.findAllInEvent(eventId)
  const chosenIn = items.filter((item) => item.audience.userIds.includes(userId))
  if (chosenIn.length === 0) return changes
  const fields = await deps.fields.findAllInEvent(eventId)
  for (const item of chosenIn) {
    const itemBefore = item.snapshot()
    item.dropFromAudience(userId, stamp)
    const people = peopleInFields(fields.filter((field) => field.eventItemId === item.id))
    changes.push(
      ...eventItemChanges(itemBefore, item.snapshot(), context.before, people, context.after),
    )
    await deps.items.save(item)
  }
  return changes
}
