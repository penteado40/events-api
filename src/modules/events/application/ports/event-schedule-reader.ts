import type { Change, ChangeStep } from '../../domain/change.js'
import type { EventItemSnapshot } from '../../domain/event-item.entity.js'
import type { FieldSnapshot } from '../../domain/field.entity.js'
import type { CancellableEventState, EventState } from '../../domain/event.entity.js'

/** What the Event item itself, or its removal, does not tell of how it stood: its Audience and its Fields. */
export const EARLIER_ITEM_ATTRIBUTES = ['audience', 'field', 'fieldOrder'] as const

/** An Event loaded whole as plain data, for reading its schedule (ADR-0019). */
export interface EventScheduleData {
  eventId: number
  groupId: number
  /** The Event's default zone, for the items whose place has none. */
  timezone: string
  state: EventState
  /** The state before the cancel, while Cancelled; null otherwise. */
  cancelledFrom: CancellableEventState | null
  /** The User ids of the Participants of the Event. */
  participants: number[]
  /** Every Event item of the Event, with its manual position; the assembly orders them. */
  items: EventItemSnapshot[]
  /** The Fields of every Event item of the Event; the assembly orders them. */
  fields: FieldSnapshot[]
  /**
   * Every Change of the Event after the Last seen of the person, in the order
   * they were made, the ones they do not see included, and when they last
   * marked it; null when they have no Last seen (they never opened the Event).
   * With them, when any Event item changed since, the earlier Changes that
   * tell how those items stood at the Last seen, in order too: of their
   * attributes in EARLIER_ITEM_ATTRIBUTES, and of the Participants
   * (reachDifference).
   */
  lastSeen: { seenAt: Date; changesSince: Change[]; earlierChanges: ChangeStep[] } | null
  /**
   * How far this reading goes in the Changes of the Event: the instant of the
   * last one it holds, or the Last seen when there is none after it; the
   * creation of the Event when it has no Change at all. Never the time of the
   * reading: a change being written meanwhile, stamped before it, would be
   * taken as seen.
   */
  seenUpTo: Date
}

/**
 * The read port of the schedule (docs/arquitetura.md, Port de leitura): loads
 * one Event with all its Event items, their Fields, its Participants and the
 * Changes since the Last seen of the person who reads it, with the earlier
 * ones these need, as plain data, never hydrating entities.
 * Who sees what is decided in memory, never in the query.
 */
export abstract class EventScheduleReader {
  /** null when the Event does not exist. */
  abstract load(eventId: number, userId: number): Promise<EventScheduleData | null>
}
