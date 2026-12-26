import type { LocalDate } from '../../../shared/domain/local-date.vo.js'
import type { LocalTime } from '../../../shared/domain/local-time.vo.js'
import { AppError } from '../../../shared/domain/app-error.js'
import type { Stamp } from '../../../shared/domain/stamp.js'
import type { EventItemAudience, EventItemAudienceValues } from './event-item-audience.vo.js'
import type { EventItemName } from './event-item-name.vo.js'
import type { EventItemPlace, EventItemPlaceValues } from './event-item-place.vo.js'
import { EventItemStart } from './event-item-start.vo.js'
import type { EventState } from './event.entity.js'

/**
 * The state the production moves an Event item through (CONTEXT.md, Draft,
 * Cancelled). In an Event in Draft it is born published; in a published Event,
 * in Draft, and `publish()` releases it. A published item is cancelled by
 * `cancel()`, frozen until `uncancel()` gives it back to published. Back to
 * Draft comes later.
 */
export const EVENT_ITEM_STATES = ['DRAFT', 'PUBLISHED', 'CANCELLED'] as const
export type EventItemState = (typeof EVENT_ITEM_STATES)[number]

export interface EventItemProps {
  id: number
  eventId: number
  name: string
  start: EventItemStart
  place: EventItemPlace | null
  state: EventItemState
  /** Its place in the order of the production, which only breaks the ties of the time (CONTEXT.md, Event item). */
  position: number
  /** Whom it reaches (CONTEXT.md, Audience); born "Todos". */
  audience: EventItemAudience
  /** The item itself in the Summary (CONTEXT.md, Highlight), apart from its Fields'. */
  highlight: boolean
  createdAt: Date
  updatedAt: Date
  createdById: number | null
  updatedById: number | null
}

export interface NewEventItemProps {
  eventId: number
  name: EventItemName
  start: EventItemStart
  place: EventItemPlace | null
  /** The state it is born in (EventItem.bornIn). */
  state: EventItemState
  /** Its place in the order of the production (positionAfter). */
  position: number
  /** Whether it is born in Highlight; off when left out. */
  highlight?: boolean
}

/** What an edit may change; a field left out stays as it is, null clears it. */
export interface EventItemEdit {
  name?: EventItemName
  date?: LocalDate | null
  time?: LocalTime | null
  place?: EventItemPlace | null
  /** The whole Audience, replaced at once. */
  audience?: EventItemAudience
  /** The item in or out of the Summary. */
  highlight?: boolean
}

/**
 * An Event item as plain data (ADR-0019): taken from the entity on a write and
 * loaded as is by the read port of the schedule. No behavior.
 */
export interface EventItemSnapshot {
  id: number
  name: string
  /** `YYYY-MM-DD`; null for an item of the General info. */
  date: string | null
  /** `HH:mm`, only with a date. */
  time: string | null
  /** The place as written; its zone null when the Event's applies. */
  place: EventItemPlaceValues | null
  state: EventItemState
  /** The manual position in the order of the production; ties go by id, the order of creation. */
  position: number
  /** Whom it reaches: "Todos", or the people chosen. */
  audience: EventItemAudienceValues
  /** Whether the item itself is in the Summary. */
  highlight: boolean
}

/**
 * One piece of the schedule of an Event (CONTEXT.md, Event item): something
 * with a date and time, only a date, or no date (General info). The time is
 * only the start's, always the place's, never converted (ADR-0016).
 */
export class EventItem {
  private constructor(private readonly props: EventItemProps) {}

  static restore(props: EventItemProps): EventItem {
    return new EventItem({ ...props })
  }

  /**
   * The state a new Event item is born in, by the state of its Event: in an
   * Event in Draft, nothing of it shows yet, so the item is born published;
   * once the Event is published, it is born in Draft, for the production to
   * add it without showing it before its time.
   */
  static bornIn(eventState: EventState): EventItemState {
    return eventState === 'DRAFT' ? 'PUBLISHED' : 'DRAFT'
  }

  get id(): number {
    return this.props.id
  }
  get eventId(): number {
    return this.props.eventId
  }
  get name(): string {
    return this.props.name
  }
  get start(): EventItemStart {
    return this.props.start
  }
  get place(): EventItemPlace | null {
    return this.props.place
  }
  get state(): EventItemState {
    return this.props.state
  }
  get position(): number {
    return this.props.position
  }
  get audience(): EventItemAudience {
    return this.props.audience
  }
  get highlight(): boolean {
    return this.props.highlight
  }
  get createdAt(): Date {
    return this.props.createdAt
  }
  get updatedAt(): Date {
    return this.props.updatedAt
  }
  get createdById(): number | null {
    return this.props.createdById
  }
  get updatedById(): number | null {
    return this.props.updatedById
  }

  /**
   * Changes the name, the date, the time, the place, the Audience or the Highlight. The time stays only
   * with a date: what is left after the edit must hold that, or it is
   * EVENT_ITEM_TIME_WITHOUT_DATE and nothing changes. An edit that changes
   * nothing keeps the last Author. A Cancelled item is EVENT_ITEM_CANCELLED,
   * even for an edit that changes nothing.
   */
  edit(edit: EventItemEdit, stamp: Stamp): void {
    this.assertWritable()
    const start = EventItemStart.of(
      edit.date === undefined ? this.props.start.date : edit.date,
      edit.time === undefined ? this.props.start.time : edit.time,
    )
    const name = edit.name?.value ?? this.props.name
    const place = edit.place === undefined ? this.props.place : edit.place
    const audience = edit.audience ?? this.props.audience
    const highlight = edit.highlight ?? this.props.highlight
    const changed =
      name !== this.props.name ||
      !start.equals(this.props.start) ||
      !samePlace(place, this.props.place) ||
      !audience.equals(this.props.audience) ||
      highlight !== this.props.highlight
    // An edit that changes nothing is no write: the item keeps its last Author.
    if (!changed) return
    this.props.name = name
    this.props.start = start
    this.props.place = place
    this.props.audience = audience
    this.props.highlight = highlight
    this.touch(stamp)
  }

  /**
   * Takes a new place in the order of the production (reorderEventItems). A
   * write on the row like any other, so its Author is who reordered (ADR-0013);
   * the Change it makes is the Event's. A Cancelled item still moves: the
   * order is the Event's, and freezing it would lock the tie it sits in.
   */
  moveTo(position: number, stamp: Stamp): void {
    if (position === this.props.position) return
    this.props.position = position
    this.touch(stamp)
  }

  /**
   * Takes who left the Participants off the Audience chosen; nothing changes
   * when they were not on it. A Cancelled item loses them too: the freeze
   * holds the edits of the production, not what follows from the exit, and
   * the people chosen are always Participants.
   */
  dropFromAudience(userId: number, stamp: Stamp): void {
    const audience = this.props.audience.without(userId)
    if (audience.equals(this.props.audience)) return
    this.props.audience = audience
    this.touch(stamp)
  }

  /**
   * Releases an Event item in Draft: it starts to reach whom it reaches. Only
   * a Draft is published: a published item is EVENT_ITEM_NOT_DRAFT, and
   * nothing changes.
   */
  publish(stamp: Stamp): void {
    if (this.props.state !== 'DRAFT') throw new AppError('EVENT_ITEM_NOT_DRAFT')
    this.props.state = 'PUBLISHED'
    this.touch(stamp)
  }

  /**
   * Cancels a published Event item: it stays in the schedule, Cancelled, and
   * frozen until uncancelled. A Draft is not cancelled, it is deleted:
   * EVENT_ITEM_NOT_PUBLISHED; one already Cancelled is EVENT_ITEM_CANCELLED.
   */
  cancel(stamp: Stamp): void {
    this.assertWritable()
    if (this.props.state !== 'PUBLISHED') throw new AppError('EVENT_ITEM_NOT_PUBLISHED')
    this.props.state = 'CANCELLED'
    this.touch(stamp)
  }

  /**
   * Gives a Cancelled Event item back to published, the only state it is
   * cancelled from, and it takes writes again. One that is not Cancelled is
   * EVENT_ITEM_NOT_CANCELLED.
   */
  uncancel(stamp: Stamp): void {
    if (this.props.state !== 'CANCELLED') throw new AppError('EVENT_ITEM_NOT_CANCELLED')
    this.props.state = 'PUBLISHED'
    this.touch(stamp)
  }

  /**
   * Refuses any write in a Cancelled Event item (EVENT_ITEM_CANCELLED): it is
   * frozen until uncancelled. Besides `uncancel()`, only what is not an edit
   * of the item writes in a Cancelled one: `moveTo()` and `dropFromAudience()`.
   * Its Fields are frozen with it, but for a loose name linked in the whole
   * Event (LinkLooseNameUseCase).
   */
  assertWritable(): void {
    if (this.props.state === 'CANCELLED') throw new AppError('EVENT_ITEM_CANCELLED')
  }

  /** Marks a write on the row: its Author and when (ADR-0013). */
  private touch(stamp: Stamp): void {
    this.props.updatedAt = stamp.at
    this.props.updatedById = stamp.by
  }

  /** The Event item as plain data at this moment. */
  snapshot(): EventItemSnapshot {
    return {
      id: this.props.id,
      name: this.props.name,
      date: this.props.start.date?.value ?? null,
      time: this.props.start.time?.value ?? null,
      place: this.props.place?.toValues() ?? null,
      state: this.props.state,
      position: this.props.position,
      audience: this.props.audience.toValues(),
      highlight: this.props.highlight,
    }
  }
}

function samePlace(a: EventItemPlace | null, b: EventItemPlace | null): boolean {
  if (a === null || b === null) return a === b
  return a.equals(b)
}
