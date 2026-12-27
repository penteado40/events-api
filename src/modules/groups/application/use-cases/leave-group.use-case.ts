import type { Clock } from '../../../../shared/application/clock.js'
import type { EventPublisher } from '../../../../shared/application/ports/event-publisher.js'
import type { UnitOfWork } from '../../../../shared/application/unit-of-work.js'
import { AppError } from '../../../../shared/domain/app-error.js'
import type { DomainEvent } from '../../../../shared/domain/domain-event.js'
import { AccessPolicy } from '../../domain/access-policy.js'
import type { GroupMemberRepository } from '../../domain/group-member.repository.js'
import type { GroupRosterRepository } from '../../domain/group-roster.repository.js'
import { type ActingUser, actorOf } from '../actor.js'

export interface LeaveGroupInput {
  actor: ActingUser
  groupId: number
}

/**
 * An Owner leaves the Group, unless they are the last one (ADR-0017). Two
 * Owners leaving at once are serialized by the Group's lock (ADR-0014): the
 * second waits, reads the Roster without the first, and gets LAST_OWNER.
 * After the commit, GroupMemberRemoved goes out (best effort, ADR-0010).
 * Viewers do not leave on their own (FORBIDDEN); who cannot see the Group
 * gets NOT_FOUND.
 */
export class LeaveGroupUseCase {
  constructor(
    private readonly rosters: GroupRosterRepository,
    private readonly members: GroupMemberRepository,
    private readonly events: EventPublisher,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: Clock,
  ) {}

  async execute(input: LeaveGroupInput): Promise<void> {
    const actor = await actorOf(input.actor, this.members)
    const { groupId } = input
    if (!AccessPolicy.can(actor, { type: 'viewGroup', groupId })) throw new AppError('NOT_FOUND')
    if (!AccessPolicy.can(actor, { type: 'leaveGroup', groupId })) throw new AppError('FORBIDDEN')

    const events = await this.unitOfWork.run<DomainEvent[]>(async () => {
      const roster = await this.rosters.lockByGroup(groupId)
      if (!roster) throw new AppError('NOT_FOUND')
      roster.leave(input.actor.id, this.clock.now())
      await this.rosters.save(roster)
      return roster.pullEvents()
    })
    this.events.publish(events)
  }
}
