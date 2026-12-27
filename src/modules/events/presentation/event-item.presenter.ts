import type { EventItemView } from '../application/event-item-view.js'
import type { GetScheduleOutput } from '../application/use-cases/get-schedule.use-case.js'
import type { Schedule, ScheduleItem } from '../domain/schedule.js'
import type { MarkedItem, RemovedItem } from '../domain/schedule-marks.js'
import type {
  EventItemJson,
  MarkedScheduleItemJson,
  MarkedScheduleJson,
  RemovedItemJson,
  ScheduleItemJson,
  ScheduleJson,
} from './dto/event-item.dto.js'
import { FieldPresenter } from './field.presenter.js'

export const EventItemPresenter = {
  /** Date and time go out as written, never converted; technical instants in ISO 8601 UTC. */
  toJson({ item, when }: EventItemView): EventItemJson {
    return {
      id: item.id,
      eventId: item.eventId,
      name: item.name,
      when,
      place: item.place?.toValues() ?? null,
      state: item.state,
      audience: item.audience.toValues(),
      highlight: item.highlight,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    }
  },

  scheduleToJson(schedule: Schedule): ScheduleJson {
    return {
      generalInfo: schedule.generalInfo.map(scheduleItemJson),
      timeline: schedule.timeline.map((day) => ({
        date: day.date,
        items: day.items.map(scheduleItemJson),
      })),
      summary: schedule.summary.map(scheduleItemJson),
    }
  },

  /** The schedule as a person reads it: with the marks since their Last seen. */
  markedScheduleToJson({ schedule, marks, seenUpTo }: GetScheduleOutput): MarkedScheduleJson {
    return {
      generalInfo: schedule.generalInfo.map(markedItemJson),
      timeline: schedule.timeline.map((day) => ({
        date: day.date,
        items: day.items.map(markedItemJson),
      })),
      summary: schedule.summary.map(markedItemJson),
      removed: schedule.removed.map(removedItemJson),
      marks,
      seenUpTo: seenUpTo.toISOString(),
    }
  },
}

function scheduleItemJson(item: ScheduleItem): ScheduleItemJson {
  return {
    id: item.id,
    name: item.name,
    when: item.when,
    place: item.place,
    state: item.state,
    highlight: item.highlight,
    ...(item.audience && { audience: item.audience }),
    fields: item.fields.map(FieldPresenter.scheduleToJson),
  }
}

function markedItemJson(item: MarkedItem): MarkedScheduleItemJson {
  return { ...scheduleItemJson(item), marks: item.marks, isNew: item.isNew }
}

function removedItemJson(item: RemovedItem): RemovedItemJson {
  return {
    id: item.id,
    name: item.name,
    when: item.when,
    place: item.place,
    state: item.state,
    fields: item.fields.map((field) => ({
      id: field.id,
      kind: field.kind,
      name: field.name,
      value: field.value,
      ...(field.kind === 'PEOPLE' && { personalNotesVisibility: field.personalNotesVisibility }),
    })),
  }
}
