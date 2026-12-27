import { AppError } from '../../../../shared/domain/app-error.js'
import { LocalDate } from '../../../../shared/domain/local-date.vo.js'
import { LocalTime } from '../../../../shared/domain/local-time.vo.js'
import {
  EventItemAudience,
  type EventItemAudienceChoice,
} from '../../domain/event-item-audience.vo.js'
import { eventItemChanges } from '../../domain/event-item-changes.js'
import { peopleInFields } from '../../domain/field.entity.js'
import { EventItemName } from '../../domain/event-item-name.vo.js'
import { EventItemPlace, type EventItemPlaceInput } from '../../domain/event-item-place.vo.js'
import type { ActingUser } from '../actor.js'
import { lockEventItem } from '../event-item-lock.js'
import type { EventItemWriteDeps } from '../event-item-write-deps.js'
import { requireEventsEditor } from '../event-access.js'
import { type EventItemView, itemViewOf } from '../event-item-view.js'

export interface EditEventItemInput {
  actor: ActingUser
  eventId: number
  itemId: number
  name?: string
  /** null clears it (with the time, or EVENT_ITEM_TIME_WITHOUT_DATE). */
  date?: string | null
  /** null clears it. */
  time?: string | null
  /** The whole place, replaced at once; null clears it. */
  place?: EventItemPlaceInput | null
  /** The whole Audience, replaced at once: "Todos", or Teams and people chosen among the Participants. */
  audience?: EventItemAudienceChoice
  /** The item in or out of the Summary. */
  highlight?: boolean
}

export type EditEventItemOutput = EventItemView

/**
 * An Owner of its Group, or the Super admin, edits the name, the date, the
 * time, the place, the Audience or the Highlight of an Event item. A field left out stays as
 * it is, null clears it; what is left must keep the time only with a date.
 * The Audience is "Todos" or people chosen only among the Participants of the
 * Event, read under its lock: anyone else is NOT_A_PARTICIPANT. Teams of the
 * Group (else NOT_FOUND) are a shortcut: who of them is a Participant now is
 * copied, and the Teams are not kept; if that leaves no one, AUDIENCE_EMPTY. A Cancelled
 * Event is frozen: EVENT_CANCELLED; and so is a Cancelled item:
 * EVENT_ITEM_CANCELLED (EventItem.edit).
 *
 * Each attribute that changed becomes a Change, written in the same unit of
 * work as the item (amendment of ADR-0010), the one of the Audience only for
 * the production, as the Highlight's (eventItemChanges); an edit that changes nothing
 * writes nothing. The reach of before and of after comes from the reach rule
 * over the Event, its Participants and the Group members, read under the
 * Group's lock.
 */
export class EditEventItemUseCase {
  constructor(private readonly deps: EventItemWriteDeps) {}

  async execute(input: EditEventItemInput): Promise<EditEventItemOutput> {
    const event = await this.deps.events.findById(input.eventId)
    if (!event) throw new AppError('NOT_FOUND')
    const { groupId } = event
    await requireEventsEditor(input.actor, groupId, this.deps.directory)

    const edit = {
      name: input.name === undefined ? undefined : EventItemName.create(input.name),
      // undefined keeps it, null clears it, a value replaces it.
      date: keepClearOr(input.date, LocalDate.create),
      time: keepClearOr(input.time, LocalTime.create),
      place: keepClearOr(input.place, EventItemPlace.create),
      highlight: input.highlight,
    }

    const stamp = { by: input.actor.id, at: this.deps.clock.now() }

    return this.deps.unitOfWork.run(async () => {
      // Under the locks, the edit starts from what the last write left (lockEventItem).
      const { item, fields, reach } = await lockEventItem(this.deps, {
        groupId,
        eventId: event.id,
        itemId: input.itemId,
      })
      const audience =
        input.audience && (await this.chosenAudience(input.audience, groupId, reach.participants))
      const before = item.snapshot()
      item.edit({ ...edit, audience }, stamp)
      const changes = eventItemChanges(before, item.snapshot(), reach, peopleInFields(fields))
      if (changes.length > 0) {
        await this.deps.items.save(item)
        await this.deps.changeLog.create(event.id, changes, stamp)
      }
      return itemViewOf(item, event.period.timezone.value)
    })
  }

  /**
   * Under the locks of lockEventItem: the Group's holds its Teams (ADR-0014),
   * so none is changed or deleted halfway through the copy, and the Event's
   * holds the Participants, so one taken off meanwhile is not chosen.
   */
  private async chosenAudience(
    choice: EventItemAudienceChoice,
    groupId: number,
    participants: readonly number[],
  ): Promise<EventItemAudience> {
    if (choice.kind === 'ALL') return EventItemAudience.all()
    const inTeams = choice.teamIds?.length
      ? await this.deps.directory.teamMembers(groupId, choice.teamIds)
      : []
    if (!inTeams) throw new AppError('NOT_FOUND')
    const teamMemberIds = inTeams.map((m) => m.userId)
    return EventItemAudience.chosenAmong({ userIds: choice.userIds, teamMemberIds }, participants)
  }
}

function keepClearOr<Raw, Value>(
  raw: Raw | null | undefined,
  create: (raw: Raw) => Value,
): Value | null | undefined {
  if (raw === undefined) return undefined
  return raw === null ? null : create(raw)
}
