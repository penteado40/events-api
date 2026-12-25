import type { Stamp } from '../../../shared/domain/stamp.js'

/**
 * How far each person has seen the Changes of each Event (CONTEXT.md, Last
 * seen): one instant per User and Event.
 */
export abstract class LastSeenRepository {
  /**
   * Takes the Last seen of the User in the Event up to the instant given,
   * never back, two at once included, and gives back where it stands. The
   * instant of the Stamp is kept as when they marked it, never back either;
   * not when the instant given is before where it stands: a late mark of an
   * older reading tells nothing of now. It is a record of use, not an edit
   * (ADR-0013): moving it touches nothing else.
   */
  abstract advance(eventId: number, userId: number, seenUpTo: Date, stamp: Stamp): Promise<Date>
}
