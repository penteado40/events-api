import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { GROUP_ROLES } from '../../domain/event-access-policy.js'
import { EVENT_STATES } from '../../domain/event.entity.js'
import { EVENT_NAME_MAX_LENGTH } from '../../domain/event-name.vo.js'
import { EVENT_PLACE_MAX_LENGTH } from '../../domain/event-place.vo.js'

// The domain checks them again (EventName, EventPlace, EventPeriod); here they are for the 400 and the docs.
const eventNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(EVENT_NAME_MAX_LENGTH)
  .meta({ example: 'Shows em Manaus' })

const eventPlaceSchema = z.string().trim().min(1).max(EVENT_PLACE_MAX_LENGTH).meta({
  description: 'Onde, em texto livre: uma cidade ou um local.',
  example: 'Manaus - AM',
})

/** An IANA zone, kept exactly as written; the domain (Timezone) decides which names pass. */
export const timezoneSchema = z.string().min(1).max(64)

/** The period travels as written, with no conversion (ADR-0016). */
const EventPeriodSchema = z.strictObject({
  startDate: z.iso.date().meta({
    description: 'Primeiro dia do Event (data de calendário, sem hora).',
    example: '2026-11-13',
  }),
  endDate: z.iso.date().meta({
    description:
      'Último dia do Event, igual ou depois de startDate (senão 400 EVENT_PERIOD_INVALID).',
    example: '2026-11-16',
  }),
  timezone: timezoneSchema.meta({
    description:
      'Fuso IANA do lugar, com o nome exato (America/Manaus, Asia/Kolkata, UTC); abreviação, alias de país (Brazil/East, US/Eastern), Etc/, offset, outra caixa ou espaços em volta: 400 VALIDATION_ERROR. Volta como enviado, e as datas nunca são convertidas para UTC.',
    example: 'America/Manaus',
  }),
})

/** The period of an Event as a response carries it. */
export const eventPeriodJsonSchema = z.object({
  startDate: z.iso.date().meta({ example: '2026-11-13' }),
  endDate: z.iso.date().meta({ example: '2026-11-16' }),
  timezone: z.string().meta({ example: 'America/Manaus' }),
})

/** Public shape of an Event. */
const EventJsonSchema = z.object({
  id: z.number().int().meta({ example: 1 }),
  groupId: z.number().int().meta({ example: 1 }),
  name: z.string().meta({ example: 'Shows em Manaus' }),
  place: z.string().meta({ example: 'Manaus - AM' }),
  period: eventPeriodJsonSchema,
  state: z.enum(EVENT_STATES).meta({
    description:
      'DRAFT: nasce assim, e todo Group member vê onde e quando; PUBLISHED: publicado pela produção; CANCELLED: não vai mais acontecer; continua visível e congelado até ser descancelado, quando volta ao estado de antes.',
    example: 'DRAFT',
  }),
  isFinished: z.boolean().meta({
    description: 'Finished event: a data final já passou no fuso do Event. Continua editável.',
    example: false,
  }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export type EventJson = z.infer<typeof EventJsonSchema>

/** An Event as GET /groups/:id/events lists it: with what the "Hoje" shortcut needs. */
const EventListItemJsonSchema = EventJsonSchema.extend({
  isOngoing: z.boolean().meta({
    description:
      'Em andamento: hoje, no fuso do Event, cai entre a data inicial e a final (inclusive). Um Event cancelado nunca está em andamento.',
    example: true,
  }),
  isParticipant: z.boolean().meta({
    description:
      'Se quem pede é Participant do Event (vai a ele). Sempre false para o Super admin.',
    example: true,
  }),
})

export type EventListItemJson = z.infer<typeof EventListItemJsonSchema>

/** An Event as GET /events/:id shows it: with the Membership of who asks on it. */
const EventDetailJsonSchema = EventJsonSchema.extend({
  membership: z
    .object({
      isParticipant: z.boolean().meta({
        description: 'Se quem pede é Participant do Event (vai a ele).',
        example: true,
      }),
    })
    .nullable()
    .meta({
      description:
        'O vínculo de quem pede com o Event. null para o Super admin, que não tem Membership.',
    }),
})

export type EventDetailJson = z.infer<typeof EventDetailJsonSchema>

/** A Participant of an Event, as every Group member sees them. */
const ParticipantJsonSchema = z.object({
  userId: z.number().int().meta({ example: 2 }),
  name: z.string().meta({ example: 'Ana Souza' }),
  phone: z.string().meta({
    description: 'E.164, para abrir o WhatsApp.',
    example: '+5592999990002',
  }),
  role: z.enum(GROUP_ROLES).nullable().meta({
    description: 'O papel no Group agora; null para quem já não é Group member.',
    example: 'VIEWER',
  }),
})

export type ParticipantJson = z.infer<typeof ParticipantJsonSchema>

export class CreateEventDto extends createZodDto(
  z.strictObject({
    name: eventNameSchema,
    place: eventPlaceSchema,
    period: EventPeriodSchema,
    participantsFrom: z
      .strictObject({
        teamIds: z
          .array(z.number().int().positive())
          .min(1)
          .meta({
            description:
              'Os Teams do Group de onde copiar. A ordem e as repetições não importam; pelo menos um (lista vazia é 400), e um que não é do Group é 404. Se nenhum deles tem ninguém, o Event nasce sem Participants.',
            example: [1],
          }),
      })
      .optional()
      .meta({
        description:
          'De onde nasce a lista de Participants: quem está em qualquer um destes Teams agora, cada pessoa uma vez. Sem ele, todos os Group members.',
      }),
  }),
) {}

export class EditEventDto extends createZodDto(
  z
    .strictObject({
      name: eventNameSchema.optional(),
      place: eventPlaceSchema.optional(),
      period: EventPeriodSchema.optional().meta({
        description: 'O período inteiro, trocado de uma vez.',
      }),
    })
    .refine((body) => Object.keys(body).length > 0, { message: 'Envie ao menos um campo.' }),
) {}

export class EventResponseDto extends createZodDto(z.object({ data: EventJsonSchema })) {}

export class EventDetailResponseDto extends createZodDto(
  z.object({ data: EventDetailJsonSchema }),
) {}

export class ParticipantListResponseDto extends createZodDto(
  z.object({ data: z.array(ParticipantJsonSchema) }),
) {}

export class EventListResponseDto extends createZodDto(
  z.object({ data: z.array(EventListItemJsonSchema) }),
) {}
