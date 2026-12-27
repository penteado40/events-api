import { AppError } from '../../../shared/domain/app-error.js'
import type { ChangeStep, ChangeValue, NewChange } from './change.js'
import type { EventItemSnapshot } from './event-item.entity.js'
import {
  eventItemReach,
  type ItemReachContext,
  type NotesReader,
  peopleAsSeenBy,
  visibilityOfOld,
} from './event-item-reach.js'
import {
  byOrderOfTheProduction,
  dealPositions,
  type ManualPosition,
  namesEachItemOnce,
} from './event-item-order.js'
import {
  type FieldKind,
  type FieldSnapshot,
  peopleInFields,
  type PersonalNotesVisibility,
  type PersonEntry,
  visibilityOf,
} from './field.entity.js'

/** A Field as its Change keeps it (fieldChanges), the Highlight of a creation aside. */
export type KeptField = { fieldId: number; name: string } & (
  | { kind: Extract<FieldKind, 'TEXT'>; value: string }
  | {
      kind: Extract<FieldKind, 'PEOPLE'>
      value: PersonEntry[]
      /** Kept only when ALL; absent, as in every Change before there were Personal notes, is PRIVATE. */
      personalNotesVisibility?: PersonalNotesVisibility
    }
)

/**
 * Who sees the Personal notes of each Field after these Changes, by its id:
 * for one removed, who did when it was. A Field with no Change among them is
 * not here.
 */
export function visibilityAfter(
  changes: readonly Pick<ChangeStep, 'attribute' | 'before' | 'after'>[],
): Map<number, PersonalNotesVisibility> {
  const visibility = new Map<number, PersonalNotesVisibility>()
  for (const { attribute, before, after } of changes) {
    if (attribute !== 'field') continue
    const kept = (after ?? before) as unknown as KeptField
    visibility.set(kept.fieldId, visibilityOf(kept as { personalNotesVisibility?: unknown }))
  }
  return visibility
}

/**
 * The value of a `field` Change as a person sees it: with only the Personal
 * notes they see, and with no word of who sees them. A `field` Change keeps
 * every note, so its value never goes out but through here, or through
 * fieldAsSeenBy when a Field is put together again from it (reachDifference).
 */
export function keptFieldAsSeenBy(
  value: ChangeValue,
  reader: NotesReader,
  /** Who sees the notes of the Field now, or did when it was removed (visibilityAfter). */
  now: PersonalNotesVisibility,
): ChangeValue {
  const kept = value as KeptField | null
  if (kept?.kind !== 'PEOPLE') return value
  const { personalNotesVisibility, ...rest } = kept
  const visibility = visibilityOfOld(visibilityOf({ personalNotesVisibility }), now)
  return { ...rest, value: peopleAsSeenBy(kept.value, visibility, reader) }
}

/**
 * The Change of a Field, a Change of its Event item (CONTEXT.md, Change):
 * attribute `field`, with the Field as it was before and as it is after
 * (`{ fieldId, kind, name, value }`; a creation's after also has the
 * `highlight` the Field is born with), null on the side where it does not
 * exist, so a creation, an edit of the name or the value and a removal are
 * one Change each (an edit that changes nothing is no write: Field.edit).
 * The value of a people Field is its entries in order, `{ userId }` or a loose
 * `{ name }`, so putting, renaming and taking out a loose name are Changes too,
 * that move no reach: a loose name reaches no one. An entry has its Personal
 * note, and the value who sees the notes when it is ALL, so writing a note or
 * changing who sees them is this same Change: whoever shows it to a person
 * takes out the notes they do not see (keptFieldAsSeenBy). The people the item
 * reaches see it: its reach before is the item's with its Fields as they
 * stood, and after, with this Field as it is now, so putting someone in a
 * people Field, or taking them out, moves the reach (CONTEXT.md, Audience).
 *
 * The Highlight is not in that Change: putting a Field in Highlight or taking
 * it out is a Change of its own (attribute `fieldHighlight`, before and after
 * `{ fieldId, highlight }`) that only the production sees (CONTEXT.md,
 * Change), with the reach of the item as it is after, the same before and
 * after, as a new order of the Fields. An edit of the name and the Highlight
 * together is two Changes; an edit of the Highlight alone, only that one.
 */
export function fieldChanges(
  before: FieldSnapshot | null,
  after: FieldSnapshot | null,
  item: EventItemSnapshot,
  /** Every Field of the item as it stood before the write, this one included if it existed. */
  fieldsBefore: readonly FieldSnapshot[],
  reach: ItemReachContext,
): NewChange[] {
  const changed = after ?? before
  if (changed === null) return []
  const fieldsAfter = fieldsBefore.filter((field) => field.id !== changed.id)
  if (after !== null) fieldsAfter.push(after)
  const changes: NewChange[] = []
  const valueBefore = fieldValue(before)
  // A creation carries the Highlight the Field is born with: no Change of the Highlight apart.
  const valueAfter = fieldValue(after, before === null)
  if (JSON.stringify(valueBefore) !== JSON.stringify(valueAfter)) {
    changes.push({
      eventItemId: item.id,
      attribute: 'field',
      before: valueBefore,
      after: valueAfter,
      productionOnly: false,
      reachBefore: eventItemReach(item, reach, peopleInFields(fieldsBefore)),
      reachAfter: eventItemReach(item, reach, peopleInFields(fieldsAfter)),
    })
  }
  if (before !== null && after !== null && before.highlight !== after.highlight) {
    const reachOfItem = eventItemReach(item, reach, peopleInFields(fieldsAfter))
    changes.push({
      eventItemId: item.id,
      attribute: 'fieldHighlight',
      before: { fieldId: before.id, highlight: before.highlight },
      after: { fieldId: after.id, highlight: after.highlight },
      productionOnly: true,
      reachBefore: reachOfItem,
      reachAfter: [...reachOfItem],
    })
  }
  return changes
}

export interface FieldReorder {
  /** Only the Fields whose position changes; empty when the order is the same. */
  positions: ManualPosition[]
  /** The Change of the new order, only for the production; empty when the order is the same. */
  changes: NewChange[]
}

/**
 * An Owner puts the Fields of an Event item in a new order: the ids given are
 * every Field of the item, as it stands, in the new order. An empty order or
 * an id given twice is VALIDATION_ERROR, an id not of the item is NOT_FOUND,
 * and a Field of the item left out is FIELD_ORDER_INCOMPLETE: the order is of
 * all of them, so one created meanwhile is never ordered blind. The Fields
 * keep the positions they had, dealt again in the new order (dealPositions).
 *
 * The new order is one Change of the item (attribute `fieldOrder`, the ids
 * before and after) that only the production sees (CONTEXT.md, Change).
 */
export function reorderFields(
  fields: readonly FieldSnapshot[],
  orderedIds: readonly number[],
  item: EventItemSnapshot,
  reach: ItemReachContext,
): FieldReorder {
  if (orderedIds.length === 0 || !namesEachItemOnce(orderedIds)) {
    throw new AppError('VALIDATION_ERROR')
  }
  const byId = new Map(fields.map((field) => [field.id, field]))
  if (orderedIds.some((id) => !byId.has(id))) throw new AppError('NOT_FOUND')
  if (orderedIds.length !== fields.length) throw new AppError('FIELD_ORDER_INCOMPLETE')

  const current = [...fields].sort(byOrderOfTheProduction)
  const before = current.map((field) => field.id)
  if (before.every((id, i) => id === orderedIds[i])) return { positions: [], changes: [] }

  const positions = dealPositions(current, orderedIds)
  const reachOfItem = eventItemReach(item, reach, peopleInFields(fields))
  return {
    positions,
    changes: [
      {
        eventItemId: item.id,
        attribute: 'fieldOrder',
        before,
        after: [...orderedIds],
        productionOnly: true,
        reachBefore: reachOfItem,
        reachAfter: [...reachOfItem],
      },
    ],
  }
}

/**
 * The Field as its Change keeps it: what it was, with its id, never its
 * position; with its Highlight only when it is being created.
 */
function fieldValue(field: FieldSnapshot | null, withHighlight = false): ChangeValue {
  if (field === null) return null
  const value =
    field.value.kind === 'TEXT'
      ? field.value.text
      : field.value.people.map((entry) => ({ ...entry }))
  const kept = {
    fieldId: field.id,
    kind: field.value.kind,
    name: field.name,
    value,
    ...(field.value.kind === 'PEOPLE' &&
      visibilityOf(field.value) === 'ALL' && { personalNotesVisibility: 'ALL' }),
  }
  return withHighlight ? { ...kept, highlight: field.highlight } : kept
}
