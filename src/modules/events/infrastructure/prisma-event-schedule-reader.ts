import { Injectable } from '@nestjs/common'
import type { Change as ChangeRow } from '../../../generated/prisma/client.js'
import { PrismaUnitOfWork } from '../../../shared/infrastructure/prisma-unit-of-work.js'
import {
  EARLIER_ITEM_ATTRIBUTES,
  type EventScheduleData,
  EventScheduleReader,
} from '../application/ports/event-schedule-reader.js'
import type { Change, ChangeStep, ChangeValue } from '../domain/change.js'
import { snapshotOf, WITH_AUDIENCE } from './prisma-event-item.repository.js'
import { cancelledFromOf } from './prisma-event.repository.js'
import { FIELD_ORDER, fieldSnapshotOf, WITH_PEOPLE } from './prisma-field.repository.js'

/** Loads one Event with all its Event items, their Audiences and Fields, and its Participants in one query, and the Changes since the Last seen of who reads it, as plain data (ADR-0019). */
@Injectable()
export class PrismaEventScheduleReader extends EventScheduleReader {
  constructor(private readonly unitOfWork: PrismaUnitOfWork) {
    super()
  }

  async load(eventId: number, userId: number): Promise<EventScheduleData | null> {
    // One snapshot: the marks and seenUpTo tell of the very items read.
    return this.unitOfWork.readSnapshot(() => this.loadWhole(eventId, userId))
  }

  private async loadWhole(eventId: number, userId: number): Promise<EventScheduleData | null> {
    const { lastSeen, seenUpTo } = await this.loadChanges(eventId, userId)
    const row = await this.unitOfWork.client.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        groupId: true,
        createdAt: true,
        timezone: true,
        state: true,
        cancelledFrom: true,
        participants: { select: { userId: true }, orderBy: { id: 'asc' } },
        // In the order of the production; the assembly sorts again, so this is only for a stable read.
        items: {
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
          include: {
            ...WITH_AUDIENCE,
            fields: { orderBy: [...FIELD_ORDER], include: WITH_PEOPLE },
          },
        },
      },
    })
    if (!row) return null
    return {
      eventId: row.id,
      groupId: row.groupId,
      timezone: row.timezone,
      state: row.state,
      cancelledFrom: cancelledFromOf(row.cancelledFrom),
      participants: row.participants.map((p) => p.userId),
      items: row.items.map(snapshotOf),
      fields: row.items.flatMap((item) => item.fields.map(fieldSnapshotOf)),
      lastSeen,
      seenUpTo: seenUpTo ?? row.createdAt,
    }
  }

  /** seenUpTo is null for an Event with no Change and no Last seen of the User. */
  private async loadChanges(
    eventId: number,
    userId: number,
  ): Promise<Pick<EventScheduleData, 'lastSeen'> & { seenUpTo: Date | null }> {
    const { lastSeen, change } = this.unitOfWork.client
    const seen = await lastSeen.findUnique({
      where: { eventId_userId: { eventId, userId } },
      select: { seenUpTo: true, seenAt: true },
    })
    if (!seen) {
      const { _max } = await change.aggregate({ where: { eventId }, _max: { createdAt: true } })
      return { lastSeen: null, seenUpTo: _max.createdAt }
    }
    const rows = await change.findMany({
      where: { eventId, createdAt: { gt: seen.seenUpTo } },
      orderBy: { id: 'asc' }, // The order they were written.
    })
    const last = Math.max(seen.seenUpTo.getTime(), ...rows.map((row) => row.createdAt.getTime()))
    const changedItems = [...new Set(rows.flatMap((row) => row.eventItemId ?? []))]
    const earlier =
      changedItems.length === 0
        ? []
        : await change.findMany({
            where: {
              eventId,
              createdAt: { lte: seen.seenUpTo },
              OR: [
                {
                  eventItemId: { in: changedItems },
                  attribute: { in: [...EARLIER_ITEM_ATTRIBUTES] },
                },
                { eventItemId: null, attribute: 'participant' },
              ],
            },
            orderBy: { id: 'asc' },
            select: { eventItemId: true, attribute: true, before: true, after: true },
          })
    return {
      lastSeen: {
        seenAt: seen.seenAt,
        changesSince: rows.map(changeOf),
        earlierChanges: earlier.map(stepOf),
      },
      seenUpTo: new Date(last),
    }
  }
}

function changeOf(row: ChangeRow): Change {
  return {
    id: row.id,
    eventId: row.eventId,
    ...stepOf(row),
    productionOnly: row.productionOnly,
    reachBefore: row.reachBefore,
    reachAfter: row.reachAfter,
    by: row.createdById,
    at: row.createdAt,
  }
}

function stepOf(row: Pick<ChangeRow, keyof ChangeStep>): ChangeStep {
  return {
    eventItemId: row.eventItemId,
    attribute: row.attribute,
    before: valueOf(row.attribute, row.before as ChangeValue),
    after: valueOf(row.attribute, row.after as ChangeValue),
  }
}

/**
 * The value a Change keeps, as they are written now: until PROJ-203 the people
 * of a Field were kept only by id (`[2, 3]`), and a Change is never edited.
 */
function valueOf(attribute: string, value: ChangeValue): ChangeValue {
  if (attribute !== 'field' || value === null) return value
  const field = value as { [key: string]: ChangeValue }
  if (!Array.isArray(field.value)) return value
  return {
    ...field,
    value: field.value.map((one) => (typeof one === 'number' ? { userId: one } : one)),
  }
}
