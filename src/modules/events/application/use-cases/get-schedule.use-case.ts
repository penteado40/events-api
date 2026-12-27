import { AppError } from '../../../../shared/domain/app-error.js'
import { eventItemReaches, fieldAsSeenBy, standingOf } from '../../domain/event-item-reach.js'
import { type FieldSnapshot, peopleInFields } from '../../domain/field.entity.js'
import {
  type EventNetChange,
  eventNetDifference,
  netDifference,
} from '../../domain/net-difference.js'
import { reachDifference } from '../../domain/reach-difference.js'
import { assembleSchedule } from '../../domain/schedule.js'
import {
  type MarkedSchedule,
  markSchedule,
  peopleInNetChanges,
} from '../../domain/schedule-marks.js'
import type { ActingUser } from '../actor.js'
import { requireEventsReader } from '../event-access.js'
import type { EventScheduleReader } from '../ports/event-schedule-reader.js'
import type { GroupDirectory } from '../ports/group-directory.js'
import type { UserDirectory } from '../ports/user-directory.js'
import { namesOf } from '../user-names.js'

export interface GetScheduleInput {
  actor: ActingUser
  eventId: number
}

export interface GetScheduleOutput {
  schedule: MarkedSchedule
  /** What changed in where and when of the Event since the Last seen of who reads it, for its header. */
  marks: EventNetChange[]
  /** How far this reading goes in the Changes of the Event: what marking the Last seen takes. */
  seenUpTo: Date
}

/**
 * A Group member, or the Super admin, reads the schedule of an Event: the
 * General info and the Timeline, with only the Event items that reach them.
 * The Event is loaded whole as plain data by the read port, each item goes
 * through the reach rule and the schedule is assembled in memory (ADR-0019),
 * each item with its Fields, in the order of the production, the people of
 * a people Field by name (asked of identity). Whoever is in a people Field
 * of an item, and a Participant, is reached by it, whatever its Audience.
 * The production (an Owner, or the Super admin) sees every item; a Viewer,
 * only the published and Cancelled ones of a published Event they are a
 * Participant of, and so an empty schedule otherwise: where and when are the
 * Event's own. Only the production gets the Audience of each item. The reach
 * rule also says which Personal notes of the people Fields they see
 * (fieldAsSeenBy), in the marks and in what was removed too.
 *
 * Each item is marked with what changed in it since the Last seen of who
 * reads, by the net difference; with no Last seen, nothing is. One that started
 * reaching them since is sealed as new, and those that stopped come apart, as
 * they last saw them (reachDifference). Reading marks nothing as seen: that is
 * MarkLastSeenUseCase, with the seenUpTo given here.
 */
export class GetScheduleUseCase {
  constructor(
    private readonly directory: GroupDirectory,
    private readonly reader: EventScheduleReader,
    private readonly users: UserDirectory,
  ) {}

  async execute(input: GetScheduleInput): Promise<GetScheduleOutput> {
    const data = await this.reader.load(input.eventId, input.actor.id)
    if (!data) throw new AppError('NOT_FOUND')
    const actor = await requireEventsReader(input.actor, data.groupId, this.directory)
    const standing = standingOf(actor, input.actor.id, data.participants.includes(input.actor.id))
    const fieldsByItem = new Map<number, FieldSnapshot[]>()
    for (const field of data.fields) {
      fieldsByItem.set(field.eventItemId, [...(fieldsByItem.get(field.eventItemId) ?? []), field])
    }
    const items = data.items.filter((item) =>
      eventItemReaches(item, data, standing, peopleInFields(fieldsByItem.get(item.id) ?? [])),
    )
    const fields = items
      .flatMap((item) => fieldsByItem.get(item.id) ?? [])
      .map((field) => fieldAsSeenBy(field, standing))
    const shown = new Set(items.map((item) => item.id))
    const roleSince =
      data.lastSeen && (await this.directory.roleSince(data.groupId, input.actor.id))
    const changes = data.lastSeen?.changesSince ?? []
    const person = {
      ...standing,
      isSuperAdmin: input.actor.isSuperAdmin,
      roleChanged: roleSince !== null && roleSince >= data.lastSeen!.seenAt,
    }
    const net = netDifference(changes, person).filter((change) => shown.has(change.eventItemId))
    const reach = reachDifference(
      data,
      { since: changes, earlier: data.lastSeen?.earlierChanges ?? [] },
      person,
    )
    const people = new Set([
      ...peopleInFields(fields),
      ...peopleInNetChanges(net),
      ...peopleInFields(reach.stopped.fields),
    ])
    const names = await namesOf([...people], this.users)
    const schedule = assembleSchedule({
      timezone: data.timezone,
      items,
      fields,
      names,
      showAudience: standing.production,
    })
    return {
      schedule: markSchedule(schedule, net, reach, names),
      marks: eventNetDifference(changes, person),
      seenUpTo: data.seenUpTo,
    }
  }
}
