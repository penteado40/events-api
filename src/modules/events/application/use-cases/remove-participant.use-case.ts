import { AppError } from '../../../../shared/domain/app-error.js'
import type { ActingUser } from '../actor.js'
import { takeOffParticipants } from '../participant-exit.js'
import { changeParticipants, type ParticipantWriteDeps } from '../participant-list-change.js'

export interface RemoveParticipantInput {
  actor: ActingUser
  eventId: number
  userId: number
}

/**
 * An Owner of its Group, or the Super admin, takes a Participant off the list
 * of the Event, an Owner or one who is no longer a Group member included; who
 * is not a Participant is NOT_FOUND. The exit and what follows from it
 * (takeOffParticipants) are written with their Changes (changeParticipants).
 */
export class RemoveParticipantUseCase {
  constructor(private readonly deps: ParticipantWriteDeps) {}

  async execute({ actor, eventId, userId }: RemoveParticipantInput): Promise<void> {
    await changeParticipants(this.deps, actor, eventId, async ({ event, members, stamp }) => {
      if (!(await this.deps.participants.isParticipant(event.id, userId))) {
        throw new AppError('NOT_FOUND')
      }
      return takeOffParticipants(this.deps, {
        event,
        userId,
        membersBefore: members,
        membersAfter: members,
        stamp,
      })
    })
  }
}
