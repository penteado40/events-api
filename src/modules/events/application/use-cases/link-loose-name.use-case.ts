import { AppError } from '../../../../shared/domain/app-error.js'
import type { NewChange } from '../../domain/change.js'
import { fieldChanges } from '../../domain/field-changes.js'
import { type Field, looseName } from '../../domain/field.entity.js'
import type { ActingUser } from '../actor.js'
import { requireEventsEditor } from '../event-access.js'
import type { EventItemWriteDeps } from '../event-item-write-deps.js'
import { type FieldView, viewFields } from '../field-view.js'
import { itemReachContext } from '../item-reach-context.js'

export interface LinkLooseNameInput {
  actor: ActingUser
  eventId: number
  /** The loose name, exactly as the Fields have it, the spaces around it aside. */
  name: string
  /** The Participant who takes its place. */
  userId: number
}

/** The Fields that had the loose name, as they are now. */
export type LinkLooseNameOutput = FieldView[]

/**
 * An Owner of its Group, or the Super admin, links a loose name to a User:
 * the User takes its place in every people Field of the Event that has the
 * exact name (Field.linkLooseName; CONTEXT.md, Field). Only a Participant is
 * linked (NOT_A_PARTICIPANT), and a name in no Field of the Event is
 * NOT_FOUND. A Cancelled Event is frozen: EVENT_CANCELLED. In an Event that
 * is not, a Cancelled item is linked too: the name goes in the whole Event,
 * or it would come back when the item is uncancelled. The Personal note of
 * the name goes to the User, who then sees it even when private; where both
 * had one that do not fit in one, PERSONAL_NOTES_TOO_LONG and nothing is linked.
 *
 * Every Field and its Change are written in one unit of work (amendment of
 * ADR-0010): all of them or none. Each Change has the reach before and after
 * it (fieldChanges), so the User starts being reached by the items they were
 * in by name, by the one reach rule: a Draft still reaches no Viewer.
 */
export class LinkLooseNameUseCase {
  constructor(private readonly deps: EventItemWriteDeps) {}

  async execute(input: LinkLooseNameInput): Promise<LinkLooseNameOutput> {
    const { deps } = this
    const name = looseName(input.name)
    const found = await deps.events.findById(input.eventId)
    if (!found) throw new AppError('NOT_FOUND')
    await requireEventsEditor(input.actor, found.groupId, deps.directory)
    const stamp = { by: input.actor.id, at: deps.clock.now() }

    const fields = await deps.unitOfWork.run(async () => {
      // Locks go Group, then Event, always (see lockEventItem). Every write of
      // the Event's items and Fields takes the Event's lock first, so what is
      // read under it stands until the commit, with no lock on each item.
      const members = await deps.directory.lockMembers(found.groupId)
      const event = await deps.events.lockById(found.id)
      if (!event) throw new AppError('NOT_FOUND')
      event.assertWritable()
      const reach = await itemReachContext(event, members, deps.participants)
      if (!reach.participants.includes(input.userId)) throw new AppError('NOT_A_PARTICIPANT')

      const inEvent = await deps.fields.findAllInEvent(event.id)
      const linked: Field[] = []
      const changes: NewChange[] = []
      for (const item of await deps.items.findAllInEvent(event.id)) {
        const ofItem = inEvent.filter((field) => field.eventItemId === item.id)
        for (const field of ofItem) {
          // Taken again for each Field: the Fields linked before it already moved the reach.
          const fieldsBefore = ofItem.map((f) => f.snapshot())
          const before = field.snapshot()
          if (!field.linkLooseName(name, input.userId, stamp)) continue
          await deps.fields.save(field)
          linked.push(field)
          changes.push(
            ...fieldChanges(before, field.snapshot(), item.snapshot(), fieldsBefore, reach),
          )
        }
      }
      if (linked.length === 0) throw new AppError('NOT_FOUND')
      await deps.changeLog.create(event.id, changes, stamp)
      return linked
    })
    return viewFields(fields, deps.users)
  }
}
