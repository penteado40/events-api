import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { EVENT_ITEM_STATES } from '../../domain/event-item.entity.js'
import { EVENT_ITEM_NAME_MAX_LENGTH } from '../../domain/event-item-name.vo.js'
import { namesEachItemOnce } from '../../domain/event-item-order.js'
import {
  EVENT_ITEM_PLACE_ADDRESS_MAX_LENGTH,
  EVENT_ITEM_PLACE_NAME_MAX_LENGTH,
} from '../../domain/event-item-place.vo.js'
import { eventPeriodJsonSchema, timezoneSchema } from './event.dto.js'
import { fieldJsonSchema, markedFieldJsonSchema, removedFieldJsonSchema } from './field.dto.js'

// The domain checks them again (EventItemName, EventItemStart, EventItemPlace); here they are for the 400 and the docs.
const itemNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(EVENT_ITEM_NAME_MAX_LENGTH)
  .meta({ example: 'Passagem de som' })

const itemDateSchema = z.iso.date().nullable().meta({
  description:
    'Dia do Event item no calendário do lugar (sem hora), mesmo fora do período do Event. Sem data, o item vai para a General info.',
  example: '2026-11-14',
})

const itemTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .nullable()
  .meta({
    description:
      'Hora de início local (HH:mm), nunca convertida. Só com data: hora sem data é 400 EVENT_ITEM_TIME_WITHOUT_DATE.',
    example: '15:00',
  })

const itemPlaceSchema = z
  .strictObject({
    name: z.string().max(EVENT_ITEM_PLACE_NAME_MAX_LENGTH).nullable().optional().meta({
      example: 'Teatro Amazonas',
    }),
    address: z.string().max(EVENT_ITEM_PLACE_ADDRESS_MAX_LENGTH).nullable().optional().meta({
      example: 'Largo de São Sebastião, s/n - Centro, Manaus - AM',
    }),
    timezone: timezoneSchema.nullable().optional().meta({
      description:
        'Fuso IANA do lugar, com o nome exato (America/Manaus). Sem ele, vale o fuso padrão do Event.',
      example: 'America/Manaus',
    }),
  })
  .nullable()
  .meta({
    description:
      'Onde o Event item acontece: nome, endereço e fuso, cada um opcional, mas não todos vazios.',
  })

const AUDIENCE_DESCRIPTION =
  'Quem o Event item alcança: "Todos" (ALL), que acompanha a lista de Participants, ou uma lista de pessoas escolhidas (SELECTED), que não muda sozinha; quem deixa de ser Participant sai dela, e se era a última pessoa a lista fica vazia, nunca "Todos": além da produção, só vê o item quem está num Field de pessoas dele, até um Owner escolher de novo. A produção sempre vê o item.'

const allAudienceSchema = z.strictObject({ kind: z.literal('ALL') })

/** The Audience as it is read: only people, never the Teams they came from. */
const audienceSchema = z
  .discriminatedUnion('kind', [
    allAudienceSchema,
    z.strictObject({
      kind: z.literal('SELECTED'),
      userIds: z.array(z.number().int().positive()).meta({
        description:
          'Os User ids das pessoas escolhidas, cada uma uma vez, em ordem crescente. Vazio quando a última escolhida saiu dos Participants: ninguém foi escolhido desde então.',
        example: [2, 3],
      }),
    }),
  ])
  .meta({ description: AUDIENCE_DESCRIPTION, example: { kind: 'SELECTED', userIds: [2, 3] } })

/** The Audience as it is chosen: Teams are a shortcut, copied as people when saved. */
const audienceChoiceSchema = z
  .discriminatedUnion('kind', [
    allAudienceSchema,
    z
      .strictObject({
        kind: z.literal('SELECTED'),
        teamIds: z
          .array(z.number().int().positive())
          .optional()
          .meta({
            description:
              'Teams do Group como atalho, opcional: ao salvar, entra na lista quem deles é Participant do Event agora; quem não é fica de fora, sem erro. O Audience não guarda os Teams: mudar um Team depois não muda o Audience. A ordem e as repetições não importam; um Team que não é do Group é 404. Se ninguém deles é Participant e userIds está vazio, 400 AUDIENCE_EMPTY.',
            example: [1],
          }),
        userIds: z.array(z.number().int().positive()).meta({
          description:
            'Os User ids das pessoas escolhidas uma a uma, só entre os Participants do Event (senão 409 NOT_A_PARTICIPANT). A ordem e as repetições não importam. Pode ser vazio só com algum Team em teamIds (senão 400), e para alcançar todos use ALL.',
          example: [2, 3],
        }),
      })
      .refine((choice) => choice.userIds.length > 0 || (choice.teamIds ?? []).length > 0, {
        message: 'Escolha ao menos uma pessoa ou um Team.',
        path: ['userIds'],
      }),
  ])
  .meta({
    description: AUDIENCE_DESCRIPTION,
    example: { kind: 'SELECTED', teamIds: [1], userIds: [2, 3] },
  })

const itemHighlightSchema = z.boolean().meta({
  description:
    'O Event item em Highlight (ADR-0021): entra no Summary mesmo sem nenhum Field em Highlight, só com o cabeçalho (nome, dia, hora e lugar). Independe do Highlight dos Fields.',
  example: true,
})

const placeJsonSchema = z
  .object({
    name: z.string().nullable().meta({ example: 'Teatro Amazonas' }),
    address: z.string().nullable().meta({ example: 'Largo de São Sebastião, s/n - Centro' }),
    timezone: z.string().nullable().meta({
      description: 'O fuso do lugar como escrito; null quando vale o do Event.',
      example: 'America/Manaus',
    }),
  })
  .nullable()

/** When an item starts, as written: date, time and zone of the place, never converted (ADR-0016). */
const whenJsonSchema = z
  .object({
    date: z.iso.date().meta({ example: '2026-11-14' }),
    time: z
      .string()
      .nullable()
      .meta({ description: 'HH:mm local; null quando só o dia é conhecido.', example: '15:00' }),
    timezone: z.string().meta({
      description: 'O fuso do lugar do item ou, sem ele, o do Event. Só rotula a hora.',
      example: 'America/Manaus',
    }),
  })
  .nullable()
  .meta({ description: 'null para um item da General info (sem data).' })

/** An Event item as the schedule shows it. */
const scheduleItemJsonSchema = z.object({
  id: z.number().int().meta({ example: 1 }),
  name: z.string().meta({ example: 'Passagem de som' }),
  when: whenJsonSchema,
  place: placeJsonSchema,
  state: z.enum(EVENT_ITEM_STATES).meta({
    description:
      'DRAFT: a produção ainda não o liberou, só os Owners o veem (nasce assim num Event publicado); PUBLISHED: liberado (nasce assim num Event em Draft); CANCELLED: não vai mais acontecer, continua visível com o selo de cancelado e congelado até ser descancelado.',
    example: 'PUBLISHED',
  }),
  highlight: itemHighlightSchema,
  audience: audienceSchema.optional().meta({
    description: `Só para o Super admin e os Owners. Para um Viewer o campo não vem: ausente quer dizer "não informado", nunca "Todos". ${AUDIENCE_DESCRIPTION} Quem está num Field de pessoas do item também o vê, mesmo fora de userIds.`,
    example: { kind: 'SELECTED', userIds: [2, 3] },
  }),
  fields: z
    .array(fieldJsonSchema)
    .meta({ description: 'Os Fields do Event item, na ordem da produção.' }),
})

export type ScheduleItemJson = z.infer<typeof scheduleItemJsonSchema>

/** Public shape of an Event item, as a write returns it: its Fields come in the schedule and in their own routes. */
const eventItemJsonSchema = scheduleItemJsonSchema.omit({ fields: true }).extend({
  eventId: z.number().int().meta({ example: 1 }),
  audience: audienceSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export type EventItemJson = z.infer<typeof eventItemJsonSchema>

const scheduleJsonSchema = z.object({
  generalInfo: z.array(scheduleItemJsonSchema).meta({
    description: 'Os Event items sem data, na ordem da produção.',
  }),
  timeline: z
    .array(
      z.object({
        date: z.iso.date().meta({ example: '2026-11-14' }),
        items: z.array(scheduleItemJsonSchema),
      }),
    )
    .meta({
      description:
        'Só os dias com Event items, em ordem de data, mesmo fora do período. Em cada dia, primeiro os sem hora, na ordem da produção, depois os com hora, pela hora e, na mesma hora, na ordem da produção.',
    }),
  summary: z.array(scheduleItemJsonSchema).meta({
    description:
      'O Summary: um cartão por Event item da programação acima que esteja em Highlight ou tenha algum Field com Highlight, só com os Fields em Highlight (o item só em Highlight vem com fields vazio), na ordem da produção; primeiro os da General info, depois os da Timeline, na mesma ordem. Só entram os itens que alcançam a pessoa.',
  }),
})

export type ScheduleJson = z.infer<typeof scheduleJsonSchema>

const BEFORE = 'O valor que a pessoa viu por último: o riscado.'
const AFTER = 'O valor atual, o mesmo do item.'

const itemMarkJsonSchema = z.discriminatedUnion('attribute', [
  z.object({
    attribute: z.literal('name'),
    before: z.string().meta({ description: BEFORE, example: 'Passagem de som' }),
    after: z.string().meta({ description: AFTER, example: 'Passagem de som e luz' }),
  }),
  z.object({
    attribute: z.literal('date'),
    before: z.string().nullable().meta({ description: BEFORE, example: '2026-11-14' }),
    after: z.string().nullable().meta({ description: AFTER, example: '2026-11-15' }),
  }),
  z.object({
    attribute: z.literal('time'),
    before: z.string().nullable().meta({ description: BEFORE, example: '15:00' }),
    after: z.string().nullable().meta({ description: AFTER, example: '16:00' }),
  }),
  z.object({
    attribute: z.literal('place'),
    before: placeJsonSchema.meta({ description: BEFORE }),
    after: placeJsonSchema.meta({ description: AFTER }),
  }),
  z.object({
    attribute: z.literal('state'),
    before: z.enum(EVENT_ITEM_STATES).meta({ description: BEFORE, example: 'PUBLISHED' }),
    after: z.enum(EVENT_ITEM_STATES).meta({ description: AFTER, example: 'CANCELLED' }),
  }),
  z.object({
    attribute: z.literal('field'),
    fieldId: z.number().int().meta({ example: 1 }),
    before: markedFieldJsonSchema.nullable().meta({
      description: 'O Field como a pessoa o viu por último; null se foi criado depois.',
    }),
    after: markedFieldJsonSchema.nullable().meta({
      description: 'O Field atual; null se foi apagado, e então ele já não está em fields.',
    }),
  }),
])

/** An Event item as a person reads it, with what changed in it since their Last seen. */
const markedScheduleItemJsonSchema = scheduleItemJsonSchema.extend({
  marks: z.array(itemMarkJsonSchema).meta({
    description:
      'O que mudou no item desde o Last seen da pessoa, só a diferença líquida (mudar e desfazer não marca nada): no máximo uma marca por atributo e uma por Field, com o valor que ela viu por último (before) e o atual (after). Vazio se nada mudou ou se ela ainda não tem Last seen. O que só a produção vê (ordem, Highlight, Audience, Participants) nunca marca. Para quem não é da produção, o que estava em Draft no Last seen também não: vem só com isNew. Num cartão do Summary, entre os Fields, só os que o cartão mostra.',
  }),
  isNew: z.boolean().meta({
    description:
      'O selo de novo: o item passou a alcançar a pessoa desde o Last seen dela (publicado, criado, Audience, Field de pessoas, ou ela virou Participant). Para a produção, que já vê o Draft, novo é o item criado desde então, mesmo em Draft. Sempre false se ela ainda não tem Last seen.',
    example: false,
  }),
})

export type MarkedScheduleItemJson = z.infer<typeof markedScheduleItemJsonSchema>

/** An Event item that stopped reaching the person since their Last seen, as they last saw it. */
const removedItemJsonSchema = scheduleItemJsonSchema
  .omit({ highlight: true, audience: true })
  .extend({
    fields: z
      .array(removedFieldJsonSchema)
      .meta({ description: 'Os Fields do item como a pessoa os viu por último.' }),
  })

export type RemovedItemJson = z.infer<typeof removedItemJsonSchema>

const EVENT_AFTER = 'O valor atual, o mesmo do Event.'

/** A mark on where or when of the Event, for its header. */
const eventMarkJsonSchema = z.discriminatedUnion('attribute', [
  z.object({
    attribute: z.literal('place'),
    before: z.string().meta({ description: BEFORE, example: 'Manaus - AM' }),
    after: z.string().meta({ description: EVENT_AFTER, example: 'Belém - PA' }),
  }),
  z.object({
    attribute: z.literal('period'),
    before: eventPeriodJsonSchema.meta({ description: BEFORE }),
    after: eventPeriodJsonSchema.meta({ description: EVENT_AFTER }),
  }),
])

const markedScheduleJsonSchema = z.object({
  generalInfo: z
    .array(markedScheduleItemJsonSchema)
    .meta(scheduleJsonSchema.shape.generalInfo.meta() ?? {}),
  timeline: z
    .array(
      z.object({
        date: z.iso.date().meta({ example: '2026-11-14' }),
        items: z.array(markedScheduleItemJsonSchema),
      }),
    )
    .meta(scheduleJsonSchema.shape.timeline.meta() ?? {}),
  summary: z
    .array(markedScheduleItemJsonSchema)
    .meta(scheduleJsonSchema.shape.summary.meta() ?? {}),
  removed: z.array(removedItemJsonSchema).meta({
    description:
      'Os fantasmas: os Event items que alcançavam a pessoa no Last seen dela e deixaram de alcançá-la (o Audience mudou, ela saiu do Field de pessoas ou dos Participants, o item foi apagado), cada um como estava no Last seen: nada do que mudou depois aparece. Vêm só aqui, nunca em generalInfo, timeline ou summary, primeiro os sem data e depois por data e hora, até a pessoa marcar o Last seen de novo. Vazio se não há nenhum ou se ela ainda não tem Last seen.',
  }),
  marks: z.array(eventMarkJsonSchema).meta({
    description:
      'O que mudou em onde (place) e quando (period, inteiro) do próprio Event desde o Last seen da pessoa, para o cabeçalho, pelas mesmas regras das marcas dos itens: só a diferença líquida, no máximo uma marca de cada. Vale para todo Group member, mesmo quem não é Participant e num Event em Draft. O nome e o estado do Event não marcam. Vazio se nada mudou ou se a pessoa ainda não tem Last seen.',
  }),
  seenUpTo: z.iso.datetime().meta({
    description:
      'Até onde esta leitura vai nas Changes do Event (ISO 8601 UTC). Devolva-o como veio em POST /events/:id/last-seen quando a pessoa abrir o Event.',
    example: '2026-11-10T14:03:12.345Z',
  }),
})

export type MarkedScheduleJson = z.infer<typeof markedScheduleJsonSchema>

export class CreateEventItemDto extends createZodDto(
  z.strictObject({
    name: itemNameSchema,
    date: itemDateSchema.optional(),
    time: itemTimeSchema.optional(),
    place: itemPlaceSchema.optional(),
    highlight: itemHighlightSchema.optional(),
  }),
) {}

export class EditEventItemDto extends createZodDto(
  z
    .strictObject({
      name: itemNameSchema.optional(),
      date: itemDateSchema
        .optional()
        .meta({ description: 'null apaga a data (e exige apagar a hora).' }),
      time: itemTimeSchema.optional().meta({ description: 'null apaga a hora.' }),
      place: itemPlaceSchema.optional().meta({
        description: 'O lugar inteiro, trocado de uma vez; null apaga.',
      }),
      audience: audienceChoiceSchema.optional(),
      highlight: itemHighlightSchema.optional(),
    })
    .refine((body) => Object.keys(body).length > 0, { message: 'Envie ao menos um campo.' }),
) {}

export class ReorderEventItemsDto extends createZodDto(
  z.strictObject({
    itemIds: z
      .array(z.number().int().positive())
      .min(1)
      .refine(namesEachItemOnce, { message: 'Um Event item repetido.' })
      .meta({
        description:
          'Os ids de todos os Event items empatados, onde a hora não decide (todos sem data, todos do mesmo dia sem hora ou todos do mesmo dia e hora), na nova ordem.',
        example: [12, 10, 11],
      }),
  }),
) {}

export class EventItemResponseDto extends createZodDto(z.object({ data: eventItemJsonSchema })) {}

export class ScheduleResponseDto extends createZodDto(z.object({ data: scheduleJsonSchema })) {}

export class MarkedScheduleResponseDto extends createZodDto(
  z.object({ data: markedScheduleJsonSchema }),
) {}

export class MarkLastSeenDto extends createZodDto(
  z.strictObject({
    seenUpTo: z.iso.datetime().meta({
      description:
        'O seenUpTo da leitura da programação que a pessoa tem na tela, como veio (ISO 8601 UTC). Um instante depois da última Change do Event vale como o dela.',
      example: '2026-11-10T14:03:12.345Z',
    }),
  }),
) {}

export class LastSeenResponseDto extends createZodDto(
  z.object({
    data: z.object({
      seenUpTo: z.iso.datetime().meta({
        description:
          'Onde o Last seen da pessoa ficou: depois do enviado, se ela já tinha visto mais.',
        example: '2026-11-10T14:03:12.345Z',
      }),
    }),
  }),
) {}
