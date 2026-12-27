import type { ChangeValue, NewChange } from './change.js'
import { eventStateBefore } from './event-changes.js'
import { type EventStanding, isReleased } from './event-item-reach.js'
import type { EventPeriodValues } from './event-period.vo.js'
import { keptFieldAsSeenBy, visibilityAfter } from './field-changes.js'
import { firstParticipantChange } from './participant-changes.js'

/**
 * Whose net difference it is, by their standing now. The Super admin is no
 * Group member, so no reach kept in a Change has them, and every item reaches
 * them.
 */
export interface NetDifferencePerson extends Pick<EventStanding, 'userId' | 'production'> {
  isSuperAdmin: boolean
  /**
   * Whether their role in the Group changed after the first of the two
   * instants, either way, or they joined it (again) since: what they saw until
   * then, they saw with another standing.
   */
  roleChanged: boolean
}

/** What changed for a person in one attribute of an Event item: the value they last saw and the current one. */
export interface NetChange {
  eventItemId: number
  /** As in the Change (NewChange.attribute). */
  attribute: string
  /** The Field, when the attribute is `field`; null otherwise. */
  fieldId: number | null
  before: ChangeValue
  after: ChangeValue
}

/**
 * The net difference (CONTEXT.md, Last seen; ADR-0019): from the Changes of
 * an Event between two instants, in the order they were made, what is
 * different for a person, by Event item and attribute, each Field apart. The
 * steps in between never show, and a change that was undone is none.
 *
 * What only the production sees is never here, not even for the production
 * (PROJ-115): the order, the Highlight, the Audience and the Participants. Nor
 * is an item the first of these Changes did not find reaching the person,
 * created since included: they saw no value of it to strike through. One that
 * stopped reaching them and came back is compared with what they last saw,
 * when a Change of the item itself tells it. Who was not a Participant at the
 * start saw no item at all, unless they are the production. Nor did anyone but
 * the production when the Event was in Draft then: what was in Draft is only
 * new to them, never struck through (PROJ-209). For whose role in the Group
 * changed in between (an Owner from a Viewer, or the other way) there is no
 * telling what they saw with the other one, so nothing is given: better a mark
 * missing until they open the Event again than a value they never saw.
 * Of the Personal notes, each value brings only those the person sees
 * (keptFieldAsSeenBy), before it is compared: a note of someone else, private,
 * that changed is no difference, so nothing tells that it did.
 * An item created, removed, or that starts or stops reaching the person is
 * in reachDifference; where and when of the Event are in eventNetDifference.
 */
export function netDifference(
  changes: readonly NewChange[],
  person: NetDifferencePerson,
): NetChange[] {
  if (person.roleChanged) return []
  if (!person.production && (unreleasedBefore(changes) || joinedSince(changes, person.userId))) {
    return []
  }
  const seenItems = new Map<number, boolean>()
  const net = new Map<string, NetChange>()
  for (const change of changes) {
    const { eventItemId, attribute, before, after } = change
    if (eventItemId === null) continue
    // Whether the person saw the item is settled by its first Change, one only the production sees included.
    if (!seenItems.has(eventItemId)) seenItems.set(eventItemId, reachedBefore(change, person))
    if (!seenItems.get(eventItemId) || change.productionOnly || attribute === 'item') continue
    const fieldId = attribute === 'field' ? fieldIdOf(before ?? after) : null
    const key = `${eventItemId}:${attribute}:${fieldId}`
    const first = net.get(key)
    net.set(key, { eventItemId, attribute, fieldId, before: first ? first.before : before, after })
  }
  const visibility = visibilityAfter(changes)
  return [...net.values()]
    .map((change) => {
      if (change.fieldId === null) return change
      const now = visibility.get(change.fieldId) ?? 'PRIVATE'
      return {
        ...change,
        before: keptFieldAsSeenBy(change.before, person, now),
        after: keptFieldAsSeenBy(change.after, person, now),
      }
    })
    .filter(({ before, after }) => !sameValue(before, after))
}

/** What changed for a person in where (the place) or when (the period, whole) of the Event. */
export type EventNetChange =
  | { attribute: 'place'; before: string; after: string }
  | { attribute: 'period'; before: EventPeriodValues; after: EventPeriodValues }

const WHERE_AND_WHEN = ['place', 'period'] as const satisfies EventNetChange['attribute'][]

/**
 * The net difference of the Event itself, for its header (PROJ-115): where
 * and when, by the same rules as the items (netDifference). Every Group member
 * sees them, Draft included, so being a Participant changes nothing here. The
 * other Changes of the Event (its name, its state) are not told.
 */
export function eventNetDifference(
  changes: readonly NewChange[],
  person: NetDifferencePerson,
): EventNetChange[] {
  if (person.roleChanged) return []
  const ofEvent = changes.filter((change) => change.eventItemId === null)
  if (!ofEvent[0] || !reachedBefore(ofEvent[0], person)) return []
  return WHERE_AND_WHEN.flatMap((attribute) => {
    const steps = ofEvent.filter((change) => change.attribute === attribute)
    const [first, last] = [steps[0], steps.at(-1)]
    if (!first || !last || sameValue(first.before, last.after)) return []
    // A Change keeps plain data, written by eventChanges.
    return [{ attribute, before: first.before, after: last.after } as EventNetChange]
  })
}

/**
 * Whether the Event was not released yet before these Changes, which moved it.
 * Its publication is no Change of the items, so their own do not tell it.
 */
function unreleasedBefore(changes: readonly NewChange[]): boolean {
  const then = eventStateBefore(changes)
  return then !== undefined && !isReleased(then)
}

/** Whether the first the Changes tell of the person among the Participants is that they came in (participantJoined). */
function joinedSince(changes: readonly NewChange[], userId: number): boolean {
  const first = firstParticipantChange(changes, userId)
  return first !== undefined && first.before === null
}

function reachedBefore(change: NewChange, person: NetDifferencePerson): boolean {
  const created = change.attribute === 'item' && change.before === null
  return !created && (person.isSuperAdmin || change.reachBefore.includes(person.userId))
}

/** The id of the Field in the value of a `field` Change (fieldChanges). */
function fieldIdOf(value: ChangeValue): number {
  return (value as { fieldId: number }).fieldId
}

/** Equal as data: the database does not keep the order of the keys of an object. */
function sameValue(a: ChangeValue, b: ChangeValue): boolean {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, i) => sameValue(value, b[i]!))
    )
  }
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => key in b && sameValue(a[key]!, b[key]!))
  )
}
