import type { Stamp } from '../../../shared/domain/stamp.js'
import type { NewChange } from './change.js'

/**
 * The Change log of the Events, append only: a Change is never edited. The
 * use case writes it in the same unit of work as the change it records
 * (amendment of ADR-0010), never from a domain event handler. The Stamp is
 * the change's: its Author and instant are the Changes' too.
 *
 * In an Event the instants follow the order of the writes: one that is not after the
 * last Change there, or the creation of the Event when it has none (it waited for the lock, or the clock of another instance
 * is ahead) is kept as right after it. So whoever has seen the Changes up to
 * an instant (Last seen) never misses one written later. It holds because
 * every write of Changes holds the Event's lock (EventRepository.lockById).
 */
export abstract class ChangeRepository {
  abstract create(eventId: number, changes: readonly NewChange[], stamp: Stamp): Promise<void>

  /** The instant of the last Change of the Event; null when it has none. */
  abstract lastInstant(eventId: number): Promise<Date | null>
}
