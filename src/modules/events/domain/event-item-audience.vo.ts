import { AppError } from '../../../shared/domain/app-error.js'

export const EVENT_ITEM_AUDIENCE_KINDS = ['ALL', 'SELECTED'] as const
export type EventItemAudienceKind = (typeof EVENT_ITEM_AUDIENCE_KINDS)[number]

/**
 * An Audience as it travels and is stored: "Todos" (ALL), or the people
 * chosen (SELECTED), their User ids once each, in ascending order.
 */
export type EventItemAudienceValues = { kind: 'ALL' } | { kind: 'SELECTED'; userIds: number[] }

/**
 * An Audience as the production chooses it: "Todos", or people picked one by
 * one and, as a shortcut, Teams, which only copy who is in them (never kept).
 */
export type EventItemAudienceChoice =
  { kind: 'ALL' } | { kind: 'SELECTED'; teamIds?: number[]; userIds: number[] }

/**
 * Whom an Event item reaches (CONTEXT.md, Audience): "Todos", which follows
 * the list of Participants, or a list of people chosen, which never changes
 * by itself. The order of choosing does not matter: the ids are kept once
 * each, in ascending order, so two lists of the same people are equal. A new
 * choice goes through chosenAmong, against the Participants held under the
 * Event's lock; who leaves the Participants leaves the list, which only then
 * may be of no one.
 */
export class EventItemAudience {
  private constructor(private readonly values: EventItemAudienceValues) {}

  static all(): EventItemAudience {
    return new EventItemAudience({ kind: 'ALL' })
  }

  static selected(userIds: readonly number[]): EventItemAudience {
    const ids = [...new Set(userIds)].sort((a, b) => a - b)
    return new EventItemAudience({ kind: 'SELECTED', userIds: ids })
  }

  /**
   * The list chosen for an Event: the people picked, who must all be
   * Participants (else NOT_A_PARTICIPANT), and those of the Teams who are;
   * who is in a Team but does not go is left out. A list of no one is refused
   * (AUDIENCE_EMPTY), never turned into "Todos" (CONTEXT.md).
   */
  static chosenAmong(
    people: { userIds: readonly number[]; teamMemberIds: readonly number[] },
    participants: readonly number[],
  ): EventItemAudience {
    const going = people.teamMemberIds.filter((id) => participants.includes(id))
    const audience = EventItemAudience.selected([...people.userIds, ...going])
    audience.assertWithin(participants)
    if (audience.userIds.length === 0) throw new AppError('AUDIENCE_EMPTY')
    return audience
  }

  static create(values: EventItemAudienceValues): EventItemAudience {
    return values.kind === 'ALL'
      ? EventItemAudience.all()
      : EventItemAudience.selected(values.userIds)
  }

  get kind(): EventItemAudienceKind {
    return this.values.kind
  }

  /** The people chosen; none for "Todos". */
  get userIds(): readonly number[] {
    return this.values.kind === 'SELECTED' ? this.values.userIds : []
  }

  /**
   * Refuses an Audience chosen with someone who is not a Participant of the
   * Event (NOT_A_PARTICIPANT): the people chosen are always among them.
   */
  private assertWithin(participants: readonly number[]): void {
    if (this.userIds.some((id) => !participants.includes(id))) {
      throw new AppError('NOT_A_PARTICIPANT')
    }
  }

  /**
   * The Audience once the User left the Participants: "Todos" stays as it is,
   * a list loses them, and a list whose last one left is a list of no one,
   * never "Todos": only the production sees the item, and whoever is in its
   * people Fields, until an Owner chooses again (CONTEXT.md).
   */
  without(userId: number): EventItemAudience {
    if (!this.userIds.includes(userId)) return this
    return EventItemAudience.selected(this.userIds.filter((id) => id !== userId))
  }

  toValues(): EventItemAudienceValues {
    return this.values.kind === 'ALL'
      ? { kind: 'ALL' }
      : { kind: 'SELECTED', userIds: [...this.values.userIds] }
  }

  equals(other: EventItemAudience): boolean {
    return sameAudience(this.values, other.values)
  }
}

/** Whether two Audiences, as plain data, are the same: same kind and, if chosen, the same people. */
export function sameAudience(a: EventItemAudienceValues, b: EventItemAudienceValues): boolean {
  if (a.kind === 'ALL' || b.kind === 'ALL') return a.kind === b.kind
  return a.userIds.length === b.userIds.length && a.userIds.every((id, i) => id === b.userIds[i])
}
