import type { ChangeStep, NewChange } from './change.js'

/**
 * The Change of a User entering the list of Participants of the Event
 * (attribute `participant`, before null and after the User id). Only the
 * production sees it (CONTEXT.md, Change log); its reach, as on every Change
 * of the Event, is every Group member given (eventReach).
 */
export function participantJoined(userId: number, reach: readonly number[]): NewChange {
  return participantChange(null, userId, reach, reach)
}

/**
 * The Change of a User leaving the list of Participants: before the User id,
 * after null. The reach of before and of after differ only when they left the
 * Group too: they are no longer among its Group members.
 */
export function participantLeft(
  userId: number,
  reachBefore: readonly number[],
  reachAfter: readonly number[],
): NewChange {
  return participantChange(userId, null, reachBefore, reachAfter)
}

function participantChange(
  before: number | null,
  after: number | null,
  reachBefore: readonly number[],
  reachAfter: readonly number[],
): NewChange {
  return {
    eventItemId: null,
    attribute: 'participant',
    before,
    after,
    productionOnly: true,
    reachBefore: [...reachBefore],
    reachAfter: [...reachAfter],
  }
}

/** The first of these Changes, in the order they were made, that has the User come in or leave; undefined when none does. */
export function firstParticipantChange<T extends ChangeStep>(
  changes: readonly T[],
  userId: number,
): T | undefined {
  return changes.find(
    ({ attribute, before, after }) =>
      attribute === 'participant' && (before === userId || after === userId),
  )
}
