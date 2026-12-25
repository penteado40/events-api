import { Injectable } from '@nestjs/common'
import { createdWith, type Stamp } from '../../../shared/domain/stamp.js'
import { PrismaUnitOfWork } from '../../../shared/infrastructure/prisma-unit-of-work.js'
import { LastSeenRepository } from '../domain/last-seen.repository.js'

@Injectable()
export class PrismaLastSeenRepository extends LastSeenRepository {
  constructor(private readonly unitOfWork: PrismaUnitOfWork) {
    super()
  }

  async advance(eventId: number, userId: number, seenUpTo: Date, stamp: Stamp): Promise<Date> {
    const { lastSeen } = this.unitOfWork.client
    // Two first openings at once: the second finds the row and falls to the update.
    await lastSeen.createMany({
      data: [{ eventId, userId, seenUpTo, seenAt: stamp.at, ...createdWith(stamp) }],
      skipDuplicates: true,
    })
    // The conditions are the database's, so of two at once the further one stays. Only its own columns (ADR-0013).
    await lastSeen.updateMany({
      where: { eventId, userId, seenUpTo: { lt: seenUpTo } },
      data: { seenUpTo },
    })
    // Skipped by an older reading, and by one another has passed meanwhile, which writes its own.
    await lastSeen.updateMany({
      where: { eventId, userId, seenUpTo, seenAt: { lt: stamp.at } },
      data: { seenAt: stamp.at },
    })
    const row = await lastSeen.findUniqueOrThrow({
      where: { eventId_userId: { eventId, userId } },
      select: { seenUpTo: true },
    })
    return row.seenUpTo
  }
}
