import type { Clock } from '../../../../shared/application/clock.js'
import type { EventPublisher } from '../../../../shared/application/ports/event-publisher.js'
import type { UnitOfWork } from '../../../../shared/application/unit-of-work.js'
import { AppError } from '../../../../shared/domain/app-error.js'
import type { DomainEvent } from '../../../../shared/domain/domain-event.js'
import { AccessPolicy } from '../../domain/access-policy.js'
import type { GroupMemberRepository } from '../../domain/group-member.repository.js'
import type { GroupRosterRepository } from '../../domain/group-roster.repository.js'
import { type ActingUser, actorOf } from '../actor.js'

export interface RemoveOwnerInput {
  actor: ActingUser
  groupId: number
  /** The Owner to take out of the Group. */
  userId: number
}

/**
 * The Super admin takes an Owner out of the Group, never the last one
 * (ADR-0017). The Roster is read under the Group's lock, so two writes never
 * judge the same stale Roster (ADR-0014). After the commit, GroupMemberRemoved
 * goes out, as for a Viewer (best effort, ADR-0010). Who cannot see the Group
 * gets NOT_FOUND; a Group member gets FORBIDDEN.
 */
export class RemoveOwnerUseCase {
  constructor(
    private readonly rosters: GroupRosterRepository,
    private readonly members: GroupMemberRepository,
    private readonly events: EventPublisher,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: Clock,
  ) {}

  async execute(input: RemoveOwnerInput): Promise<void> {
    const actor = await actorOf(input.actor, this.members)
    const { groupId } = input
    if (!AccessPolicy.can(actor, { type: 'viewGroup', groupId })) throw new AppError('NOT_FOUND')
    if (!AccessPolicy.can(actor, { type: 'manageOwners', groupId })) {
      throw new AppError('FORBIDDEN')
    }

    const events = await this.unitOfWork.run<DomainEvent[]>(async () => {
      const roster = await this.rosters.lockByGroup(groupId)
      if (!roster) throw new AppError('NOT_FOUND')
      roster.removeOwner(input.userId, this.clock.now())
      await this.rosters.save(roster)
      return roster.pullEvents()
    })
    this.events.publish(events)
  }
}
