import type { ChangeValue } from './change.js'
import type { EventItemPlaceValues } from './event-item-place.vo.js'
import type { EventItemState } from './event-item.entity.js'
import { type FieldKind, type PersonEntry, usersIn } from './field.entity.js'
import type { NetChange } from './net-difference.js'
import {
  type FieldPerson,
  type Schedule,
  type ScheduleItem,
  showPeople,
  type TimelineDay,
} from './schedule.js'

/** A Field as a mark shows it, before or after: its type, name and value, the people by name. */
export type MarkedField = { name: string } & (
  { kind: 'TEXT'; value: string } | { kind: 'PEOPLE'; value: FieldPerson[] }
)

/**
 * A mark on an Event item (CONTEXT.md, Last seen): an attribute, or one of its
 * Fields, that changed since the person last opened the Event, with the value
 * they last saw (struck through on the card) beside the current one. A Field
 * created since has nothing before; one removed since, nothing after.
 */
export type ItemMark =
  | { attribute: 'name'; before: string; after: string }
  | { attribute: 'date' | 'time'; before: string | null; after: string | null }
  | {
      attribute: 'place'
      before: EventItemPlaceValues | null
      after: EventItemPlaceValues | null
    }
  | { attribute: 'state'; before: EventItemState; after: EventItemState }
  | {
      attribute: 'field'
      fieldId: number
      before: MarkedField | null
      after: MarkedField | null
    }

export type MarkedItem = ScheduleItem & { marks: ItemMark[] }

export interface MarkedSchedule {
  generalInfo: MarkedItem[]
  timeline: (Omit<TimelineDay, 'items'> & { items: MarkedItem[] })[]
  summary: MarkedItem[]
}

/**
 * The schedule with the marks of the net difference on each of its Event
 * items. A card of the Summary shows only the Fields in Highlight, so it has
 * only their marks, beside those of its header: a Field removed marks the item
 * in the General info or the Timeline. What changed in an item that is not in the
 * schedule marks nothing. Pure (ADR-0019).
 */
export function markSchedule(
  schedule: Schedule,
  net: readonly NetChange[],
  /** The names of the people in the marks (peopleInNetChanges), by User id. */
  names: ReadonlyMap<number, string>,
): MarkedSchedule {
  const marksByItem = new Map<number, ItemMark[]>()
  for (const change of net) {
    const marks = marksByItem.get(change.eventItemId) ?? []
    marks.push(markOf(change, names))
    marksByItem.set(change.eventItemId, marks)
  }
  const marked = (item: ScheduleItem): MarkedItem => ({
    ...item,
    marks: marksByItem.get(item.id) ?? [],
  })
  const markedCard = (card: ScheduleItem): MarkedItem => {
    const shown = new Set(card.fields.map((field) => field.id))
    const { marks, ...rest } = marked(card)
    return {
      ...rest,
      marks: marks.filter((mark) => mark.attribute !== 'field' || shown.has(mark.fieldId)),
    }
  }
  return {
    generalInfo: schedule.generalInfo.map(marked),
    timeline: schedule.timeline.map((day) => ({ ...day, items: day.items.map(marked) })),
    summary: schedule.summary.map(markedCard),
  }
}

/** The User ids in the people Fields of the net difference, before and after, once each. */
export function peopleInNetChanges(net: readonly NetChange[]): number[] {
  const fields = net
    .filter((change) => change.attribute === 'field')
    .flatMap(({ before, after }) => [keptField(before), keptField(after)])
  return [
    ...new Set(fields.flatMap((field) => (field?.kind === 'PEOPLE' ? usersIn(field.value) : []))),
  ]
}

/** A Field as its Change keeps it (fieldChanges). */
type KeptField = { fieldId: number; name: string } & (
  | { kind: Extract<FieldKind, 'TEXT'>; value: string }
  | { kind: Extract<FieldKind, 'PEOPLE'>; value: PersonEntry[] }
)

function keptField(value: ChangeValue): KeptField | null {
  return value as KeptField | null
}

/** The net change as a mark: a Change keeps plain data, written by eventItemChanges and fieldChanges. */
function markOf(change: NetChange, names: ReadonlyMap<number, string>): ItemMark {
  const { attribute, before, after } = change
  if (attribute === 'field') {
    return {
      attribute,
      fieldId: change.fieldId!,
      before: markedField(keptField(before), names),
      after: markedField(keptField(after), names),
    }
  }
  return { attribute, before, after } as ItemMark
}

function markedField(
  field: KeptField | null,
  names: ReadonlyMap<number, string>,
): MarkedField | null {
  if (field === null) return null
  if (field.kind === 'TEXT') return { kind: 'TEXT', name: field.name, value: field.value }
  return { kind: 'PEOPLE', name: field.name, value: showPeople(field.value, names) }
}
