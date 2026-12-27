import { AppError } from '../../../../shared/domain/app-error.js'
import { positionAfter } from '../../domain/event-item-order.js'
import { fieldChanges } from '../../domain/field-changes.js'
import {
  type FieldKind,
  FieldName,
  FieldPeople,
  type PersonalNotesVisibility,
  type PersonInput,
  FieldText,
  type FieldValue,
  peopleValue,
  textValue,
} from '../../domain/field.entity.js'
import type { ActingUser } from '../actor.js'
import type { EventItemWriteDeps } from '../event-item-write-deps.js'
import { type FieldView, viewField } from '../field-view.js'
import { writeFieldsOf } from '../field-write.js'

export interface CreateFieldInput {
  actor: ActingUser
  eventId: number
  itemId: number
  /** The type the Field is born with, for good: a Field never mixes types. */
  kind: FieldKind
  name: string
  /** The text of a TEXT Field; it may be empty. Only for TEXT. */
  value?: string
  /**
   * The people of a PEOPLE Field, Users and loose names, in order; it may be
   * empty, each with a Personal note or none. Only for PEOPLE.
   */
  people?: PersonInput[]
  /** Who sees the Personal notes; PRIVATE when left out. Only for PEOPLE. */
  personalNotesVisibility?: PersonalNotesVisibility
  /** Whether the Field is born in Highlight, so in the Summary; out of it when left out. */
  highlight?: boolean
}

export type CreateFieldOutput = FieldView

/**
 * An Owner of its Group, or the Super admin, adds a Field to an Event item,
 * last among its Fields: of text ("Obs: despachar som", "Voo G3 1234"; a
 * list, a phone and a link are text too) or of people ("Carro 1 - EC:
 * Matias, Jacque", in the order given). Only Participants of the Event go in
 * a people Field as Users (NOT_A_PARTICIPANT), read under the Event's lock;
 * whoever is in it is in the item's Audience while there. A loose name of
 * someone with no login goes in too, never becoming a User nor reaching
 * anyone. It may be born in Highlight, so in the Summary; out of it when
 * not said. Frozen in a Cancelled Event or item (writeFieldsOf). The new
 * Field is one Change of the item that the people it reaches see, with the
 * reach before and after and its Highlight in the after (fieldChanges),
 * written in the same unit of work (amendment of ADR-0010); never a Change
 * of the Highlight apart, which only an edit writes.
 */
export class CreateFieldUseCase {
  constructor(private readonly deps: EventItemWriteDeps) {}

  async execute(input: CreateFieldInput): Promise<CreateFieldOutput> {
    const name = FieldName.create(input.name)
    const { value, people } = newValue(input)
    const stamp = { by: input.actor.id, at: this.deps.clock.now() }
    const field = await writeFieldsOf(
      this.deps,
      input.actor,
      input,
      async ({ item, fields, reach }) => {
        // The Participants are held with the Event: one taken off meanwhile does not go in.
        people?.assertWithin(reach.participants, [])
        const field = await this.deps.fields.create(
          {
            eventItemId: item.id,
            name,
            value,
            position: positionAfter(fields),
            highlight: input.highlight ?? false,
          },
          stamp,
        )
        await this.deps.changeLog.create(
          item.eventId,
          fieldChanges(
            null,
            field.snapshot(),
            item.snapshot(),
            fields.map((f) => f.snapshot()),
            reach,
          ),
          stamp,
        )
        return field
      },
    )
    return viewField(field, this.deps.users)
  }
}

/** The value of the new Field, of its own type only: the other type's value is VALIDATION_ERROR. */
function newValue(input: CreateFieldInput): { value: FieldValue; people: FieldPeople | null } {
  if (input.kind === 'TEXT') {
    if (
      input.value === undefined ||
      input.people !== undefined ||
      input.personalNotesVisibility !== undefined
    ) {
      throw new AppError('VALIDATION_ERROR')
    }
    return { value: textValue(FieldText.create(input.value)), people: null }
  }
  if (input.people === undefined || input.value !== undefined) {
    throw new AppError('VALIDATION_ERROR')
  }
  const people = FieldPeople.create(input.people)
  return { value: peopleValue(people, input.personalNotesVisibility), people }
}
