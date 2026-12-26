import { Injectable } from '@nestjs/common'
import type { Prisma } from '../../../generated/prisma/client.js'
import { AppError } from '../../../shared/domain/app-error.js'
import { createdWith, type Stamp } from '../../../shared/domain/stamp.js'
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../../../shared/infrastructure/prisma-errors.js'
import { PrismaUnitOfWork } from '../../../shared/infrastructure/prisma-unit-of-work.js'
import type { NewTeamProps, Team } from '../domain/team.entity.js'
import { TeamRepository } from '../domain/team.repository.js'

const BY_NAME = [{ name: 'asc' as const }, { id: 'asc' as const }]
const WITH_MEMBERS = {
  members: { select: { userId: true }, orderBy: { id: 'asc' as const } },
} satisfies Prisma.TeamInclude

type TeamRow = Prisma.TeamGetPayload<{ include: typeof WITH_MEMBERS }>

@Injectable()
export class PrismaTeamRepository extends TeamRepository {
  constructor(private readonly unitOfWork: PrismaUnitOfWork) {
    super()
  }

  async findInGroup(groupId: number, id: number): Promise<Team | null> {
    const row = await this.unitOfWork.client.team.findFirst({
      where: { id, groupId },
      include: WITH_MEMBERS,
    })
    return row ? toDomain(row) : null
  }

  async findByGroup(groupId: number): Promise<Team[]> {
    const rows = await this.unitOfWork.client.team.findMany({
      where: { groupId },
      orderBy: BY_NAME,
      include: WITH_MEMBERS,
    })
    return rows.map(toDomain)
  }

  async create(props: NewTeamProps, stamp: Stamp): Promise<Team> {
    try {
      const row = await this.unitOfWork.client.team.create({
        data: { groupId: props.groupId, name: props.name.value, ...createdWith(stamp) },
        include: WITH_MEMBERS,
      })
      return toDomain(row)
    } catch (error) {
      // The only unique index a new Team can collide on is (groupId, lower(name)).
      if (isUniqueViolation(error)) throw new AppError('TEAM_NAME_TAKEN')
      throw error
    }
  }

  async save(team: Team): Promise<void> {
    try {
      await this.unitOfWork.client.team.update({
        where: { id: team.id },
        data: { name: team.name, updatedAt: team.updatedAt, updatedById: team.updatedById },
      })
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError('TEAM_NAME_TAKEN')
      throw error
    }
  }

  async delete(id: number): Promise<void> {
    // deleteMany: a concurrent delete of the same Team is not an error.
    await this.unitOfWork.client.team.deleteMany({ where: { id } })
  }

  async addMember(team: Team, userId: number, stamp: Stamp): Promise<void> {
    try {
      await this.unitOfWork.client.teamMember.create({
        data: { teamId: team.id, groupId: team.groupId, userId, ...createdWith(stamp) },
      })
    } catch (error) {
      // A safety net: under the Group's lock, no use case deletes the Team between the read and this write.
      if (isForeignKeyViolation(error)) throw new AppError('NOT_FOUND')
      throw error
    }
  }

  async removeMember(team: Team, userId: number): Promise<void> {
    await this.unitOfWork.client.teamMember.deleteMany({ where: { teamId: team.id, userId } })
  }
}

function toDomain(row: TeamRow): Team {
  return {
    id: row.id,
    groupId: row.groupId,
    name: row.name,
    memberIds: row.members.map((m) => m.userId),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdById: row.createdById,
    updatedById: row.updatedById,
  }
}
