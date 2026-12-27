import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { namesEachItemOnce } from '../../domain/event-item-order.js'
import {
  FIELD_KINDS,
  FIELD_NAME_MAX_LENGTH,
  FIELD_PEOPLE_MAX,
  FIELD_PERSON_NAME_MAX_LENGTH,
  FIELD_TEXT_MAX_LENGTH,
  isUserEntry,
  PERSONAL_NOTE_MAX_LENGTH,
  PERSONAL_NOTES_VISIBILITIES,
  type PersonInput,
} from '../../domain/field.entity.js'

// The domain checks them again (FieldName, FieldText, FieldPeople); here they are for the 400 and the docs.
const fieldNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(FIELD_NAME_MAX_LENGTH)
  .meta({ description: 'O nome do Field, escolhido pela produção.', example: 'Obs' })

const fieldTextSchema = z.string().max(FIELD_TEXT_MAX_LENGTH).meta({
  description:
    'O valor de um Field de texto, como escrito (lista, telefone e link também são texto); pode ser vazio.',
  example: 'despachar som',
})

const fieldHighlightSchema = z.boolean().meta({
  description:
    'Se o Field está em Highlight: o Highlight o leva para o Summary do Event, independente da hora do item.',
  example: true,
})

const looseNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(FIELD_PERSON_NAME_MAX_LENGTH)
  .meta({ description: 'Um nome solto, de quem não tem login.', example: 'Seu Raimundo' })

const personalNoteSchema = z.string().trim().max(PERSONAL_NOTE_MAX_LENGTH).nullable().meta({
  description:
    'A Personal note da pessoa neste Field. null ou em branco: sem nota. Ausente ao editar: quem já está no Field fica com a nota que tem.',
  example: 'dirigindo',
})

const personalNotesVisibilitySchema = z.enum(PERSONAL_NOTES_VISIBILITIES).meta({
  description:
    'Quem vê as Personal notes de um Field PEOPLE: PRIVATE (o padrão), só a própria pessoa e a produção, e a de um nome solto só a produção; ALL, todos que o item alcança.',
  example: 'PRIVATE',
})

const personEntrySchema = z.union([
  z.strictObject({
    userId: z.number().int().positive().meta({ example: 2 }),
    personalNote: personalNoteSchema.optional(),
  }),
  z.strictObject({ name: looseNameSchema, personalNote: personalNoteSchema.optional() }),
])

/** Each User once, and each loose name once, ignoring case. */
function eachPersonOnce(people: readonly PersonInput[]): boolean {
  const keys = people.map((p) => (isUserEntry(p) ? `u:${p.userId}` : `n:${p.name.toLowerCase()}`))
  return new Set(keys).size === keys.length
}

const fieldPeopleSchema = z
  .array(personEntrySchema)
  .max(FIELD_PEOPLE_MAX)
  .refine(eachPersonOnce, { message: 'Uma pessoa repetida.' })
  .meta({
    description:
      'As pessoas de um Field PEOPLE, numa só lista, na ordem em que aparecem: cada entrada é { userId }, um User, só entre os Participants do Event (senão 409 NOT_A_PARTICIPANT), ou { name }, um nome solto de quem não tem login (o motorista local), que só aparece ali. Cada uma uma vez; pode ser vazio. Quem está no Field como User está no Audience do item enquanto estiver nele; um nome solto nunca vira User e não alcança ninguém. Cada entrada aceita personalNote; ao editar, uma entrada sem personalNote mantém a nota que a pessoa já tem no Field, e null a apaga.',
    example: [
      { userId: 2, personalNote: 'dirigindo' },
      { userId: 3 },
      { name: 'Seu Raimundo', personalNote: 'chega às 6h' },
    ],
  })

const shownNoteSchema = z.string().nullable().meta({
  description:
    'A Personal note da pessoa; null se não há nenhuma ou se quem lê não a vê (o Field é PRIVATE e a nota é de outra pessoa ou de um nome solto), sem distinguir os dois casos.',
  example: 'dirigindo',
})

const fieldPersonJsonSchema = z.union([
  z.object({
    userId: z.number().int().meta({ example: 2 }),
    name: z.string().meta({ example: 'Matias' }),
    personalNote: shownNoteSchema,
  }),
  z.object({
    name: z.string().meta({
      description: 'Um nome solto: só o nome, sem telefone e sem User.',
      example: 'Seu Raimundo',
    }),
    personalNote: shownNoteSchema,
  }),
])

/** A Field as the schedule and its routes show it. */
export const fieldJsonSchema = z.object({
  id: z.number().int().meta({ example: 1 }),
  kind: z.enum(FIELD_KINDS).meta({
    description:
      'O tipo do Field, para sempre: um Field nunca mistura tipos. TEXT (lista, telefone e link também) ou PEOPLE.',
    example: 'TEXT',
  }),
  name: z.string().meta({ example: 'Obs' }),
  highlight: fieldHighlightSchema,
  value: z.union([z.string(), z.array(fieldPersonJsonSchema)]).meta({
    description:
      'O valor do Field: num TEXT, o texto como escrito; num PEOPLE, as pessoas na ordem, um User com userId e nome, um nome solto só com o nome, cada um com a Personal note que quem lê vê.',
    example: 'despachar som',
  }),
  personalNotesVisibility: personalNotesVisibilitySchema.optional().meta({
    description:
      'Só num Field PEOPLE: quem vê as Personal notes. PRIVATE, só a própria pessoa e a produção; ALL, todos que o item alcança.',
  }),
})

export type FieldJson = z.infer<typeof fieldJsonSchema>

/** A Field as a mark shows it, before or after: its type, name and value. */
export const markedFieldJsonSchema = fieldJsonSchema.omit({
  id: true,
  highlight: true,
  personalNotesVisibility: true,
})

/** A Field of an Event item that stopped reaching the person: nothing of the Highlight. */
export const removedFieldJsonSchema = fieldJsonSchema.omit({ highlight: true })

/** A Field as a write returns it. */
const fieldWriteJsonSchema = fieldJsonSchema.extend({
  eventItemId: z.number().int().meta({ example: 1 }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export type FieldWriteJson = z.infer<typeof fieldWriteJsonSchema>

export class CreateFieldDto extends createZodDto(
  z
    .strictObject({
      kind: z.enum(FIELD_KINDS).meta({
        description: 'O tipo com que o Field nasce e fica: TEXT, com value, ou PEOPLE, com people.',
        example: 'TEXT',
      }),
      name: fieldNameSchema,
      value: fieldTextSchema.optional(),
      people: fieldPeopleSchema.optional(),
      personalNotesVisibility: personalNotesVisibilitySchema.optional(),
      highlight: fieldHighlightSchema.optional().meta({
        description:
          'Se o Field nasce em Highlight, e então no Summary do Event; sem ele, nasce fora.',
      }),
    })
    .refine(
      (body) =>
        body.kind === 'TEXT'
          ? body.value !== undefined &&
            body.people === undefined &&
            body.personalNotesVisibility === undefined
          : body.people !== undefined && body.value === undefined,
      { message: 'Um Field TEXT leva value; um PEOPLE, people e personalNotesVisibility.' },
    ),
) {}

export class EditFieldDto extends createZodDto(
  z
    .strictObject({
      name: fieldNameSchema.optional(),
      value: fieldTextSchema.optional(),
      people: fieldPeopleSchema.optional(),
      personalNotesVisibility: personalNotesVisibilitySchema.optional(),
      highlight: fieldHighlightSchema.optional(),
    })
    .refine((body) => Object.keys(body).length > 0, { message: 'Envie ao menos um campo.' })
    .refine(
      (body) =>
        body.value === undefined ||
        (body.people === undefined && body.personalNotesVisibility === undefined),
      { message: 'Um Field nunca mistura tipos: value, ou people e personalNotesVisibility.' },
    ),
) {}

export class LinkLooseNameDto extends createZodDto(
  z.strictObject({
    name: looseNameSchema.meta({
      description:
        'O nome solto, exatamente como está nos Fields: maiúsculas e minúsculas contam; espaços em volta, não.',
      example: 'Seu Raimundo',
    }),
    userId: z.number().int().positive().meta({
      description: 'O Participant do Event que entra no lugar do nome.',
      example: 2,
    }),
  }),
) {}

export class ReorderFieldsDto extends createZodDto(
  z.strictObject({
    fieldIds: z
      .array(z.number().int().positive())
      .min(1)
      .refine(namesEachItemOnce, { message: 'Um Field repetido.' })
      .meta({
        description: 'Os ids de todos os Fields do Event item, na nova ordem.',
        example: [3, 1, 2],
      }),
  }),
) {}

export class FieldResponseDto extends createZodDto(z.object({ data: fieldWriteJsonSchema })) {}

export class FieldsResponseDto extends createZodDto(
  z.object({ data: z.array(fieldWriteJsonSchema) }),
) {}
