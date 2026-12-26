import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { TEAM_NAME_MAX_LENGTH } from '../../domain/team-name.vo.js'

/** The domain checks it again (TeamName); here it is for the 400 and the docs. */
const teamNameSchema = z.string().trim().min(1).max(TEAM_NAME_MAX_LENGTH).meta({ example: 'Banda' })

/** Public shape of a Team. */
const TeamJsonSchema = z.object({
  id: z.number().int().meta({ example: 1 }),
  groupId: z.number().int().meta({ example: 1 }),
  name: z.string().meta({ example: 'Banda' }),
  members: z.array(z.object({ userId: z.number().int().meta({ example: 2 }) })).meta({
    description:
      'Quem está no Team, na ordem em que entrou nele. Só o id: nome, telefone e papel vêm de GET /groups/{id}/members.',
  }),
  createdAt: z.iso.datetime(),
})

export type TeamJson = z.infer<typeof TeamJsonSchema>

export class CreateTeamDto extends createZodDto(z.strictObject({ name: teamNameSchema })) {}

export class RenameTeamDto extends createZodDto(z.strictObject({ name: teamNameSchema })) {}

export class TeamResponseDto extends createZodDto(z.object({ data: TeamJsonSchema })) {}

export class TeamListResponseDto extends createZodDto(
  z.object({ data: z.array(TeamJsonSchema) }),
) {}
