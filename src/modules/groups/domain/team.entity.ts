import type { TeamName } from './team-name.vo.js'

/**
 * A named shortcut of a Group, kept by its Owners (Cantores, Banda, Técnica).
 * Only a name and who is in it. The name is unique in the Group and everyone in
 * it is a Group member of that Group: the database holds both, so it is a plain
 * type, not a rich entity (docs/arquitetura.md §6).
 */
export interface Team {
  id: number
  groupId: number
  name: string
  /** User ids of the Group members in the Team, in the order they were put in it. */
  memberIds: number[]
  createdAt: Date
  updatedAt: Date
  createdById: number | null
  updatedById: number | null
}

export interface NewTeamProps {
  groupId: number
  name: TeamName
}
