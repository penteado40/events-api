import { AppError } from '../../../shared/domain/app-error.js'
import type { Stamp } from '../../../shared/domain/stamp.js'

/**
 * The types of a Field (CONTEXT.md, Field): text, which covers a list, a
 * phone and a link too, and people. Photos come later, with their own value,
 * so a new type never touches the Fields there are.
 */
export const FIELD_KINDS = ['TEXT', 'PEOPLE'] as const
export type FieldKind = (typeof FIELD_KINDS)[number]

export const FIELD_NAME_MAX_LENGTH = 100
export const FIELD_TEXT_MAX_LENGTH = 5000
export const FIELD_PEOPLE_MAX = 100
export const FIELD_PERSON_NAME_MAX_LENGTH = 100
export const PERSONAL_NOTE_MAX_LENGTH = 500

/**
 * Who sees the Personal notes of a people Field (CONTEXT.md, Personal note):
 * PRIVATE, only the person each is of and the production, and so the note of
 * a loose name only the production; ALL, everyone the item reaches.
 */
export const PERSONAL_NOTES_VISIBILITIES = ['PRIVATE', 'ALL'] as const
export type PersonalNotesVisibility = (typeof PERSONAL_NOTES_VISIBILITIES)[number]

/** The name of a Field ("Obs", "Voo"), trimmed, from 1 to 100 characters. */
export class FieldName {
  private constructor(readonly value: string) {}

  static create(raw: string): FieldName {
    const value = raw.trim()
    if (value.length === 0 || value.length > FIELD_NAME_MAX_LENGTH) {
      throw new AppError('VALIDATION_ERROR')
    }
    return new FieldName(value)
  }
}

/**
 * The value of a text Field, as written, up to 5000 characters. It may be
 * empty: an Item template brings Fields with or without a value.
 */
export class FieldText {
  private constructor(readonly value: string) {}

  static create(raw: string): FieldText {
    if (raw.length > FIELD_TEXT_MAX_LENGTH) throw new AppError('VALIDATION_ERROR')
    return new FieldText(raw)
  }
}

/**
 * One entry of a people Field: a User, by id, or a loose name of someone with
 * no login (the local driver), who only shows there (CONTEXT.md, Field). A
 * loose name never becomes a User by itself and never reaches anyone. Either
 * may have a Personal note ("dirigindo"); with none, the key is not there, so
 * the entries the Changes kept before there were notes read the same.
 */
export type PersonEntry = ({ userId: number } | { name: string }) & { personalNote?: string }

/**
 * An entry as a write gives it: null, or a blank note, takes the Personal note
 * away; a note left out says nothing of it, and who is already in the Field
 * keeps theirs, so who does not know the notes never erases them.
 */
export type PersonInput = ({ userId: number } | { name: string }) & {
  personalNote?: string | null
}

/** Whether the entry is a User rather than a loose name. */
export function isUserEntry<T extends PersonInput>(entry: T): entry is T & { userId: number } {
  return 'userId' in entry
}

/**
 * The people of a people Field ("Carro 1 - EC: Matias, Jacque, Seu
 * Raimundo"), Users and loose names in one list, in the order the production
 * gives, up to 100. Each User once; a loose name is trimmed, from 1 to 100
 * characters, each once in the Field, ignoring case ("Raimundo" and
 * "raimundo" are the same name). It may be empty: an Item template
 * brings Fields with or without a value. Only Participants of the Event go in
 * as Users (assertWithin), checked by who writes them, under the Event's lock.
 */
export class FieldPeople {
  private constructor(readonly entries: readonly PersonInput[]) {}

  static create(raw: readonly PersonInput[]): FieldPeople {
    if (raw.length > FIELD_PEOPLE_MAX) throw new AppError('VALIDATION_ERROR')
    const entries = raw.map(entryOf)
    const userIds = entries.filter(isUserEntry).map((entry) => entry.userId)
    const names = entries.flatMap((entry) => (isUserEntry(entry) ? [] : [looseNameKey(entry.name)]))
    if (new Set(userIds).size !== userIds.length || new Set(names).size !== names.length) {
      throw new AppError('VALIDATION_ERROR')
    }
    return new FieldPeople(entries)
  }

  /**
   * Refuses any User put in who is not a Participant of the Event
   * (NOT_A_PARTICIPANT); a loose name is no one's to check. Who was already
   * in the Field stays even after leaving the Event, until the production
   * reorganizes it (CONTEXT.md, Participant), so only the Users coming in are
   * checked.
   */
  assertWithin(participants: readonly number[], alreadyIn: readonly number[]): void {
    const comingIn = usersIn(this.entries).filter((id) => !alreadyIn.includes(id))
    if (comingIn.some((id) => !participants.includes(id))) {
      throw new AppError('NOT_A_PARTICIPANT')
    }
  }
}

/**
 * One entry as given, checked: a positive User id, or a loose name trimmed,
 * from 1 to 100 characters, with its Personal note as given (personalNote).
 */
function entryOf(entry: PersonInput): PersonInput {
  const note =
    entry.personalNote === undefined ? {} : { personalNote: personalNote(entry.personalNote) }
  if (isUserEntry(entry)) {
    if (!Number.isInteger(entry.userId) || entry.userId <= 0) throw new AppError('VALIDATION_ERROR')
    return { userId: entry.userId, ...note }
  }
  return { name: looseName(entry.name), ...note }
}

/** A Personal note as a Field keeps it: trimmed, up to 500 characters; a blank one is none. */
function personalNote(raw: string | null): string | null {
  const note = raw?.trim() ?? ''
  if (note.length > PERSONAL_NOTE_MAX_LENGTH) throw new AppError('VALIDATION_ERROR')
  return note === '' ? null : note
}

/** A loose name as a Field keeps it: trimmed, from 1 to 100 characters. */
export function looseName(raw: string): string {
  const name = raw.trim()
  if (name.length === 0 || name.length > FIELD_PERSON_NAME_MAX_LENGTH) {
    throw new AppError('VALIDATION_ERROR')
  }
  return name
}

/**
 * What makes two loose names the same in a Field: the name ignoring case, as
 * the unique index on (fieldId, lower(name)) does.
 */
function looseNameKey(name: string): string {
  return name.toLowerCase()
}

/** The User ids among the entries, in their order; the loose names left out. */
export function usersIn(entries: readonly PersonInput[]): number[] {
  return entries.filter(isUserEntry).map((entry) => entry.userId)
}

/** The value of a Field, by its type; a new type adds its own here. */
export type FieldValue =
  | { kind: 'TEXT'; text: string }
  | {
      kind: 'PEOPLE'
      people: PersonEntry[]
      /** Absent is PRIVATE (visibilityOf): what does not say it never shows a note to all. */
      personalNotesVisibility?: PersonalNotesVisibility
    }

/** Who sees the Personal notes of what is given: PRIVATE unless it says ALL. */
export function visibilityOf(value: {
  personalNotesVisibility?: unknown
}): PersonalNotesVisibility {
  return value.personalNotesVisibility === 'ALL' ? 'ALL' : 'PRIVATE'
}

/** The value of a new text Field. */
export function textValue(text: FieldText): FieldValue {
  return { kind: 'TEXT', text: text.value }
}

/**
 * The value of a people Field with these people. A Personal note left out is
 * the one the person has in the Field now (the same User, or the same loose
 * name ignoring case), and none for who comes in.
 */
export function peopleValue(
  people: FieldPeople,
  visibility: PersonalNotesVisibility = 'PRIVATE',
  current: readonly PersonEntry[] = [],
): FieldValue {
  const notes = new Map(current.map((entry) => [entryKey(entry), entry.personalNote]))
  return valueOfPeople(
    people.entries.map(({ personalNote, ...entry }) =>
      withNote(entry, personalNote === undefined ? notes.get(entryKey(entry)) : personalNote),
    ),
    visibility,
  )
}

/** The value, saying the visibility only when it is ALL: absent is PRIVATE. */
function valueOfPeople(people: PersonEntry[], visibility: PersonalNotesVisibility): FieldValue {
  return {
    kind: 'PEOPLE',
    people,
    ...(visibility === 'ALL' && { personalNotesVisibility: visibility }),
  }
}

/** The entry with this Personal note alone, or with none. */
export function withNote(entry: PersonInput, note: string | null | undefined): PersonEntry {
  const who = isUserEntry(entry) ? { userId: entry.userId } : { name: entry.name }
  return note ? { ...who, personalNote: note } : who
}

/**
 * The Personal note of a User who takes the place of a loose name in a Field
 * they were already in: theirs and, on another line, the one of the name; one
 * alone when only one exists or theirs already has the other, line by line.
 * Longer than a note may be, it is PERSONAL_NOTES_TOO_LONG: no note is ever
 * lost or cut in silence.
 */
function joinNotes(own: string | undefined, loose: string | undefined): string | undefined {
  if (!own || !loose) return own ?? loose
  if (`\n${own}\n`.includes(`\n${loose}\n`)) return own
  const joined = `${own}\n${loose}`
  if (joined.length > PERSONAL_NOTE_MAX_LENGTH) throw new AppError('PERSONAL_NOTES_TOO_LONG')
  return joined
}

/** Who the entry is in its Field, where each is once. */
function entryKey(entry: PersonInput): string {
  return isUserEntry(entry) ? `user:${entry.userId}` : `name:${looseNameKey(entry.name)}`
}

/**
 * The Users in the people Fields given, once each, in the order they first
 * appear: whom the reach rule adds to the Audience of their item. A loose
 * name is no one's, so it reaches no one.
 */
export function peopleInFields(fields: readonly { value: FieldValue }[]): number[] {
  const people = new Set<number>()
  for (const field of fields) {
    if (field.value.kind === 'PEOPLE') for (const id of usersIn(field.value.people)) people.add(id)
  }
  return [...people]
}

function copyOfEntry(entry: PersonEntry): PersonEntry {
  return withNote(entry, entry.personalNote)
}

function sameEntry(a: PersonEntry, b: PersonEntry): boolean {
  if (a.personalNote !== b.personalNote) return false
  if (isUserEntry(a) || isUserEntry(b)) {
    return isUserEntry(a) && isUserEntry(b) && a.userId === b.userId
  }
  return a.name === b.name
}

function copyOf(value: FieldValue): FieldValue {
  return value.kind === 'TEXT'
    ? { ...value }
    : valueOfPeople(value.people.map(copyOfEntry), visibilityOf(value))
}

function sameValue(a: FieldValue, b: FieldValue): boolean {
  if (a.kind === 'TEXT' || b.kind === 'TEXT') {
    return a.kind === 'TEXT' && b.kind === 'TEXT' && a.text === b.text
  }
  return (
    visibilityOf(a) === visibilityOf(b) &&
    a.people.length === b.people.length &&
    a.people.every((p, i) => sameEntry(p, b.people[i]!))
  )
}

export interface FieldProps {
  id: number
  eventItemId: number
  name: string
  value: FieldValue
  /** Its place in the order of the production among the Fields of the item. */
  position: number
  /** The mark that takes it to the Summary (CONTEXT.md, Highlight). */
  highlight: boolean
  createdAt: Date
  updatedAt: Date
  createdById: number | null
  updatedById: number | null
}

export interface NewFieldProps {
  eventItemId: number
  name: FieldName
  value: FieldValue
  /** Last among the Fields of the item (positionAfter). */
  position: number
  /** Whether it is born in Highlight, so in the Summary. */
  highlight: boolean
}

/**
 * What an edit of a Field may change: the name, and the value of its own
 * type, the text of a text Field or the people of a people Field (a new list
 * of Users and loose names, in its order; renaming a loose name is a new list
 * too), who sees the Personal notes of a people Field, and the Highlight;
 * what is left out stays as it is, the Personal notes included (PersonInput).
 */
export interface FieldEdit {
  name?: FieldName
  text?: FieldText
  people?: FieldPeople
  personalNotesVisibility?: PersonalNotesVisibility
  highlight?: boolean
}

/** A Field as plain data (ADR-0019): what the schedule shows and the Changes keep. */
export interface FieldSnapshot {
  id: number
  eventItemId: number
  name: string
  value: FieldValue
  position: number
  highlight: boolean
}

/**
 * A free piece of information inside an Event item (CONTEXT.md, Field), with
 * a name and a value of one type only. The item it is in guards it: a write
 * on a Field of a Cancelled item or Event is refused before it gets here, but
 * for a loose name linked in the whole Event, Cancelled items included.
 */
export class Field {
  private constructor(private readonly props: FieldProps) {}

  static restore(props: FieldProps): Field {
    return new Field({ ...props, value: copyOf(props.value) })
  }

  get id(): number {
    return this.props.id
  }
  get eventItemId(): number {
    return this.props.eventItemId
  }
  get name(): string {
    return this.props.name
  }
  get value(): FieldValue {
    return this.props.value
  }
  get position(): number {
    return this.props.position
  }
  get highlight(): boolean {
    return this.props.highlight
  }
  get createdAt(): Date {
    return this.props.createdAt
  }
  get updatedAt(): Date {
    return this.props.updatedAt
  }
  get createdById(): number | null {
    return this.props.createdById
  }
  get updatedById(): number | null {
    return this.props.updatedById
  }

  /**
   * Changes the name, the value or the Highlight. The type never changes: a
   * Field never mixes types, so a value of the other type is
   * VALIDATION_ERROR, before anything changes. Answers whether anything
   * changed: an edit that changes nothing keeps the last Author and is no
   * write.
   */
  edit(edit: FieldEdit, stamp: Stamp): boolean {
    const name = edit.name?.value ?? this.props.name
    const value = this.valueAfter(edit)
    const highlight = edit.highlight ?? this.props.highlight
    if (
      name === this.props.name &&
      sameValue(value, this.props.value) &&
      highlight === this.props.highlight
    ) {
      return false
    }
    this.props.name = name
    this.props.value = value
    this.props.highlight = highlight
    this.touch(stamp)
    return true
  }

  /** The value an edit leaves, of the Field's own type. */
  private valueAfter(edit: FieldEdit): FieldValue {
    const current = this.props.value
    if (current.kind === 'TEXT') {
      if (edit.people || edit.personalNotesVisibility) throw new AppError('VALIDATION_ERROR')
      return edit.text ? textValue(edit.text) : copyOf(current)
    }
    if (edit.text) throw new AppError('VALIDATION_ERROR')
    const visibility = edit.personalNotesVisibility ?? visibilityOf(current)
    return edit.people
      ? peopleValue(edit.people, visibility, current.people)
      : valueOfPeople(current.people.map(copyOfEntry), visibility)
  }

  /**
   * Puts the User in the place of a loose name (CONTEXT.md, Field), the exact
   * one: another case is another name here. A User already in the Field keeps
   * their place and the name just leaves, since each User is in it once. The
   * Personal note of the name goes to the User, joined to theirs when they
   * had one in this Field too (joinNotes); who sees the notes does not change.
   * Answers whether the name was there; without it, nothing changes.
   */
  linkLooseName(name: string, userId: number, stamp: Stamp): boolean {
    const { value } = this.props
    if (value.kind !== 'PEOPLE') return false
    const isTheName = (entry: PersonEntry) => !isUserEntry(entry) && entry.name === name
    const loose = value.people.find(isTheName)
    if (!loose) return false
    const isTheUser = (entry: PersonEntry) => isUserEntry(entry) && entry.userId === userId
    const already = value.people.find(isTheUser)
    const linked = withNote({ userId }, joinNotes(already?.personalNote, loose.personalNote))
    const people = already
      ? value.people
          .filter((entry) => !isTheName(entry))
          .map((entry) => (isTheUser(entry) ? linked : entry))
      : value.people.map((entry) => (isTheName(entry) ? linked : entry))
    this.props.value = valueOfPeople(people, visibilityOf(value))
    this.touch(stamp)
    return true
  }

  /** Takes a new place among the Fields of the item; its Author is who reordered (ADR-0013). */
  moveTo(position: number, stamp: Stamp): void {
    if (position === this.props.position) return
    this.props.position = position
    this.touch(stamp)
  }

  private touch(stamp: Stamp): void {
    this.props.updatedAt = stamp.at
    this.props.updatedById = stamp.by
  }

  snapshot(): FieldSnapshot {
    return {
      id: this.props.id,
      eventItemId: this.props.eventItemId,
      name: this.props.name,
      value: copyOf(this.props.value),
      position: this.props.position,
      highlight: this.props.highlight,
    }
  }
}
