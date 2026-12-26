import type { Stamp } from '../../../shared/domain/stamp.js'
import type { Field, NewFieldProps } from './field.entity.js'

/**
 * The Fields of the Event items, for the writes. Every write of a Field holds
 * its Event's row first (EventRepository.lockById), so the Fields read after
 * it are the ones that stand when the write lands. The item's row alone does
 * not hold them: linking a loose name writes them under the Event's only.
 */
export abstract class FieldRepository {
  /** The Fields of the item, in the order of the production. */
  abstract findAllInItem(eventItemId: number): Promise<Field[]>
  /** The Fields of every Event item of the Event, in any order. */
  abstract findAllInEvent(eventId: number): Promise<Field[]>
  abstract create(props: NewFieldProps, stamp: Stamp): Promise<Field>
  abstract save(field: Field): Promise<void>
  abstract delete(fieldId: number): Promise<void>
}
