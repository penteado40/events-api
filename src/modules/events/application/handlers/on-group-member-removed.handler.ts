import type { GroupMemberRemoved } from '../../../groups/index.js'
import { takeOffParticipants } from '../participant-exit.js'
import type { ParticipantWriteDeps } from '../participant-list-change.js'

/**
 * Who left the Group, or was taken out of it, stops being a Participant of its
 * Events that are not over yet (CONTEXT.md, Participant), a Cancelled one
 * included: the freeze holds the edits of the production, not what follows
 * from the exit. In the Finished events they stay. The Audiences chosen lose
 * them as in any exit (takeOffParticipants), and the Changes have no Author:
 * no User made the write.
 *
 * Runs after the response, best effort (ADR-0010): each Event in a unit of
 * work of its own, the exit with its Changes, so a lost delivery loses both,
 * never one of them. One that fails does not hold the others: the failures go
 * to the publisher at the end, which logs them. Running again changes nothing. Under the Group's lock,
 * who is back in the Group by then is left alone: the production may already
 * have put them on the list again.
 */
export class OnGroupMemberRemovedHandler {
  constructor(private readonly deps: ParticipantWriteDeps) {}

  async handle(removed: GroupMemberRemoved): Promise<void> {
    const goesTo = await this.deps.participants.findByUser(removed.userId)
    const failures: unknown[] = []
    for (const { groupId, eventId } of goesTo) {
      if (groupId !== removed.groupId) continue
      try {
        await this.leave(eventId, removed)
      } catch (error) {
        failures.push(error)
      }
    }
    if (failures.length > 0) {
      throw new AggregateError(failures, 'Some Events kept who left the Group as a Participant')
    }
  }

  private async leave(
    eventId: number,
    { groupId, userId, role }: GroupMemberRemoved,
  ): Promise<void> {
    const { directory, events, participants, changeLog, unitOfWork, clock } = this.deps
    const stamp = { by: null, at: clock.now() }
    await unitOfWork.run(async () => {
      const members = await directory.lockMembers(groupId)
      if (members.some((member) => member.userId === userId)) return
      const event = await events.lockById(eventId)
      if (!event || event.isFinished(stamp.at)) return
      if (!(await participants.isParticipant(eventId, userId))) return
      const changes = await takeOffParticipants(this.deps, {
        event,
        userId,
        membersBefore: [...members, { userId, role }],
        membersAfter: members,
        stamp,
      })
      await changeLog.create(eventId, changes, stamp)
    })
  }
}
