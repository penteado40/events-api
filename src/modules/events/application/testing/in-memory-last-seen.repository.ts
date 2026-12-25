import type { Stamp } from '../../../../shared/domain/stamp.js'
import { LastSeenRepository } from '../../domain/last-seen.repository.js'

export class InMemoryLastSeenRepository extends LastSeenRepository {
  private readonly seen = new Map<string, { seenUpTo: Date; seenAt: Date }>()

  async advance(eventId: number, userId: number, seenUpTo: Date, stamp: Stamp): Promise<Date> {
    const current = this.rowOf(eventId, userId)
    if (current !== null && current.seenUpTo > seenUpTo) return current.seenUpTo
    const seenAt = current !== null && current.seenAt > stamp.at ? current.seenAt : stamp.at
    this.seen.set(`${eventId}:${userId}`, { seenUpTo, seenAt })
    return seenUpTo
  }

  /** The Last seen of the User in the Event; null when they never opened it. */
  of(eventId: number, userId: number): Date | null {
    return this.rowOf(eventId, userId)?.seenUpTo ?? null
  }

  rowOf(eventId: number, userId: number): { seenUpTo: Date; seenAt: Date } | null {
    return this.seen.get(`${eventId}:${userId}`) ?? null
  }
}
