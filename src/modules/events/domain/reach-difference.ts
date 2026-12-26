import type { ChangeStep } from './change.js'
import type { EventItemAudienceValues } from './event-item-audience.vo.js'
import type { EventItemSnapshot } from './event-item.entity.js'
import { eventItemReaches, type EventStanding, type ReachEvent } from './event-item-reach.js'
import type { CancellableEventState, EventState } from './event.entity.js'
import type { EventPeriodValues } from './event-period.vo.js'
import type { KeptField } from './field-changes.js'
import { type FieldSnapshot, peopleInFields } from './field.entity.js'
import type { NetDifferencePerson } from './net-difference.js'
import { firstParticipantChange } from './participant-changes.js'

/** An Event as plain data, as it stands: what the read port of the schedule loads. */
export interface EventPicture extends ReachEvent {
  /** The Event's default zone. */
  timezone: string
  items: readonly EventItemSnapshot[]
  fields: readonly FieldSnapshot[]
}

/** The Changes of an Event around the Last seen of a person, each list in the order they were made. */
export interface ChangesAroundLastSeen {
  /** Every Change after it. */
  since: readonly ChangeStep[]
  /**
   * The ones up to it that tell how the Event items with any after it stood:
   * of their Audience, their Fields and the order of these, and the entries
   * into the Participants and exits.
   */
  earlier: readonly ChangeStep[]
}

export interface ReachDifference {
  /** The ids of the Event items that reach the person now and did not at the Last seen. */
  started: ReadonlySet<number>
  /**
   * The Event items that reached the person at the Last seen and no longer do,
   * deleted ones included, with their Fields, all as they stood at the Last
   * seen, and the default zone the Event had. The position of a deleted item,
   * and whatever is in Highlight, are not known, and say nothing here.
   */
  stopped: { timezone: string; items: EventItemSnapshot[]; fields: FieldSnapshot[] }
}

/**
 * The net difference of the reach (CONTEXT.md, Last seen; ADR-0019): the Event
 * items that started reaching a person since their Last seen, and those that
 * stopped, only with what they had seen. It takes the Event as it stands back
 * to the Last seen, undoing the Changes since, and asks the one reach rule
 * (eventItemReaches) of both. So an entry into the Participants, or the
 * publication of the Event, that moves the reach of items with no Change of
 * their own, counts too, and an item that came and went, or left and came
 * back, is none. Nothing changed since the Last seen is in a ghost: neither
 * after the person lost the item nor before.
 *
 * For whose role in the Group changed in between there is no telling what they
 * saw with the other one, so nothing is given, as in netDifference. Pure.
 */
export function reachDifference(
  now: EventPicture,
  { since, earlier }: ChangesAroundLastSeen,
  person: EventStanding & Pick<NetDifferencePerson, 'roleChanged'>,
): ReachDifference {
  const started = new Set<number>()
  const stopped: ReachDifference['stopped'] = {
    timezone: timezoneThen(now, since),
    items: [],
    fields: [],
  }
  if (person.roleChanged) return { started, stopped }
  const eventThen = reachEventThen(now, since)
  const standingThen = { ...person, participant: participantThen(person, since) }
  const sinceByItem = byItem(since)
  const earlierByItem = byItem(earlier)
  const audienceThen = (id: number) => audienceFrom(id, earlier)
  const fieldsNow = byItem(now.fields)
  const itemsNow = new Map(now.items.map((item) => [item.id, item]))
  for (const id of new Set([...itemsNow.keys(), ...sinceByItem.keys()])) {
    const itemNow = itemsNow.get(id)
    const fields = fieldsNow.get(id) ?? []
    const then = itemThen(
      id,
      itemNow && { item: itemNow, fields },
      { since: sinceByItem.get(id) ?? [], earlier: earlierByItem.get(id) ?? [] },
      audienceThen,
    )
    const reaches =
      itemNow !== undefined && eventItemReaches(itemNow, now, person, peopleInFields(fields))
    const reached =
      then !== null &&
      eventItemReaches(then.item, eventThen, standingThen, peopleInFields(then.fields))
    if (reaches && !reached) started.add(id)
    if (reached && !reaches) {
      stopped.items.push(then.item)
      stopped.fields.push(...then.fields)
    }
  }
  return { started, stopped }
}

interface ItemPicture {
  item: EventItemSnapshot
  fields: FieldSnapshot[]
}

/** An Event item as it stood at the Last seen; null when it did not exist yet. */
function itemThen(
  id: number,
  /** undefined for one deleted since. */
  now: ItemPicture | undefined,
  { since, earlier }: ChangesAroundLastSeen,
  audienceThen: (id: number) => EventItemAudienceValues,
): ItemPicture | null {
  if (since.some((change) => change.attribute === 'item' && change.before === null)) return null
  const item = now?.item ?? deletedItem(id, since, audienceThen)
  if (item === null) return null
  // The first Change of each attribute since has the value it had then.
  const undone = Object.fromEntries(
    since
      .filter((change) => (ITEM_ATTRIBUTES as readonly string[]).includes(change.attribute))
      .reverse()
      .map((change) => [change.attribute, change.before]),
  ) as Partial<EventItemSnapshot>
  const fieldsMoved = since.some((c) => c.attribute === 'field' || c.attribute === 'fieldOrder')
  return {
    item: { ...item, ...undone },
    fields: now && !fieldsMoved ? now.fields : fieldsFrom(id, earlier),
  }
}

const ITEM_ATTRIBUTES = [
  'name',
  'date',
  'time',
  'place',
  'state',
  'audience',
] as const satisfies (keyof EventItemSnapshot)[]

/** A deleted item, from its removal, which keeps all of it but the Audience, told apart. */
function deletedItem(
  id: number,
  since: readonly ChangeStep[],
  audienceThen: (id: number) => EventItemAudienceValues,
): EventItemSnapshot | null {
  const removal = since.find((change) => change.attribute === 'item')
  if (!removal) return null
  const kept = removal.before as Pick<
    EventItemSnapshot,
    'name' | 'date' | 'time' | 'place' | 'state'
  >
  return {
    ...kept,
    id,
    position: 0,
    highlight: false,
    audience: audienceThen(id),
  }
}

/**
 * The Audience of an item after these Changes of its Event: "Todos", as it is
 * born, or what its last Change says, less whoever left the Participants
 * since. Until PROJ-258 an exit took the person off the Audiences chosen with
 * no Change of the items, and coming back does not put them on again. A list
 * of no one is "Todos" (PROJ-260), those the migration put back included.
 */
function audienceFrom(
  eventItemId: number,
  changes: readonly ChangeStep[],
): EventItemAudienceValues {
  let chosen: number[] = []
  for (const { eventItemId: id, attribute, before, after } of changes) {
    if (id === eventItemId && attribute === 'audience') {
      const audience = after as EventItemAudienceValues
      chosen = audience.kind === 'SELECTED' ? audience.userIds : []
    }
    if (attribute === 'participant' && after === null) {
      chosen = chosen.filter((userId) => userId !== before)
    }
  }
  return chosen.length === 0 ? { kind: 'ALL' } : { kind: 'SELECTED', userIds: chosen }
}

/** The Fields of an item, in the order of the production, from its Changes since it was created. */
function fieldsFrom(eventItemId: number, changes: readonly ChangeStep[]): FieldSnapshot[] {
  let fields: Omit<FieldSnapshot, 'position'>[] = []
  for (const { attribute, before, after } of changes) {
    if (attribute === 'fieldOrder') {
      const order = after as number[]
      fields.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    }
    if (attribute !== 'field') continue
    const was = before as KeptField | null
    const field = after === null ? null : fieldOf(eventItemId, after as KeptField)
    if (was === null) fields.push(field!)
    else if (field === null) fields = fields.filter(({ id }) => id !== was.fieldId)
    else fields = fields.map((one) => (one.id === field.id ? field : one))
  }
  return fields.map((field, position) => ({ ...field, position }))
}

function fieldOf(eventItemId: number, kept: KeptField): Omit<FieldSnapshot, 'position'> {
  return {
    id: kept.fieldId,
    eventItemId,
    name: kept.name,
    value:
      kept.kind === 'TEXT'
        ? { kind: 'TEXT', text: kept.value }
        : { kind: 'PEOPLE', people: kept.value },
    highlight: false,
  }
}

/** What is given, by its Event item, in the same order; what is of the Event itself left out. */
function byItem<T extends { eventItemId: number | null }>(all: readonly T[]): Map<number, T[]> {
  const grouped = new Map<number, T[]>()
  for (const one of all) {
    if (one.eventItemId === null) continue
    const list = grouped.get(one.eventItemId)
    if (list) list.push(one)
    else grouped.set(one.eventItemId, [one])
  }
  return grouped
}

function firstOfEvent(
  changes: readonly ChangeStep[],
  attribute: 'state' | 'period',
): ChangeStep | undefined {
  return changes.find((change) => change.eventItemId === null && change.attribute === attribute)
}

function reachEventThen(now: ReachEvent, since: readonly ChangeStep[]): ReachEvent {
  const moved = firstOfEvent(since, 'state')
  if (!moved) return { state: now.state, cancelledFrom: now.cancelledFrom }
  const state = moved.before as EventState
  // Uncancelling gives back the state from before the cancel.
  const cancelledFrom = state === 'CANCELLED' ? (moved.after as CancellableEventState) : null
  return { state, cancelledFrom }
}

function timezoneThen(now: EventPicture, since: readonly ChangeStep[]): string {
  const moved = firstOfEvent(since, 'period')
  return moved ? (moved.before as unknown as EventPeriodValues).timezone : now.timezone
}

/** Whether the person was a Participant: who came in first was not, who left first was. */
function participantThen(person: EventStanding, since: readonly ChangeStep[]): boolean {
  const first = firstParticipantChange(since, person.userId)
  return first ? first.before === person.userId : person.participant
}
