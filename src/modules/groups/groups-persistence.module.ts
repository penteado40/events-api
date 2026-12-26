import { Module } from '@nestjs/common'
import { GroupMemberRepository } from './domain/group-member.repository.js'
import { GroupRepository } from './domain/group.repository.js'
import { TeamRepository } from './domain/team.repository.js'
import { PrismaGroupMemberRepository } from './infrastructure/prisma-group-member.repository.js'
import { PrismaGroupRepository } from './infrastructure/prisma-group.repository.js'
import { PrismaTeamRepository } from './infrastructure/prisma-team.repository.js'

/** Internal to groups (not in index.ts): binds the Group, Group member and Team repositories once. */
@Module({
  providers: [
    { provide: GroupRepository, useClass: PrismaGroupRepository },
    { provide: GroupMemberRepository, useClass: PrismaGroupMemberRepository },
    { provide: TeamRepository, useClass: PrismaTeamRepository },
  ],
  exports: [GroupRepository, GroupMemberRepository, TeamRepository],
})
export class GroupsPersistenceModule {}
