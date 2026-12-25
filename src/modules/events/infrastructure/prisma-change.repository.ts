import { Injectable } from '@nestjs/common'
import type { Prisma } from '../../../generated/prisma/client.js'
import { createdWith, type Stamp } from '../../../shared/domain/stamp.js'
import { PrismaUnitOfWork } from '../../../shared/infrastructure/prisma-unit-of-work.js'
import type { NewChange } from '../domain/change.js'
import { ChangeRepository } from '../domain/change.repository.js'

@Injectable()
export class PrismaChangeRepository extends ChangeRepository {
  constructor(private readonly unitOfWork: PrismaUnitOfWork) {
    super()
  }

  async create(eventId: number, changes: readonly NewChange[], stamp: Stamp): Promise<void> {
    if (changes.length === 0) return
    const last = (await this.lastInstant(eventId)) ?? (await this.creationOf(eventId))
    const at = last >= stamp.at ? new Date(last.getTime() + 1) : stamp.at
    await this.unitOfWork.client.change.createMany({
      data: changes.map((change) => ({
        eventId,
        eventItemId: change.eventItemId,
        attribute: change.attribute,
        before: change.before as Prisma.InputJsonValue,
        after: change.after as Prisma.InputJsonValue,
        productionOnly: change.productionOnly,
        reachBefore: change.reachBefore,
        reachAfter: change.reachAfter,
        ...createdWith({ by: stamp.by, at }),
      })),
    })
  }

  async lastInstant(eventId: number): Promise<Date | null> {
    const { _max } = await this.unitOfWork.client.change.aggregate({
      where: { eventId },
      _max: { createdAt: true },
    })
    return _max.createdAt
  }

  private async creationOf(eventId: number): Promise<Date> {
    const event = await this.unitOfWork.client.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { createdAt: true },
    })
    return event.createdAt
  }
}
