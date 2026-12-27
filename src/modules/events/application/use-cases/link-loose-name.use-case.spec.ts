import { beforeEach, describe, expect, it } from 'vitest'
import { AppError } from '../../../../shared/domain/app-error.js'
import { EventItemAudience } from '../../domain/event-item-audience.vo.js'
import { EventItemName } from '../../domain/event-item-name.vo.js'
import { EventItemStart } from '../../domain/event-item-start.vo.js'
import type { EventItemState } from '../../domain/event-item.entity.js'
import { FieldName } from '../../domain/field.entity.js'
import { ANA } from '../testing/events-fixtures.js'
import { arrangeFieldWrites } from '../testing/field-writes-fixture.js'
import { LinkLooseNameUseCase } from './link-loose-name.use-case.js'

const NOW = new Date('2026-11-01T12:00:00.000Z')
const EARLIER = { by: null, at: new Date('2026-10-01T12:00:00.000Z') }
const RAIMUNDO = 7
const MATIAS = 8
const BRUNO = 9
const NAME = 'Seu Raimundo'

describe('LinkLooseNameUseCase', () => {
  let arranged: Awaited<ReturnType<typeof arrangeFieldWrites>>
  let linkLooseName: LinkLooseNameUseCase

  beforeEach(async () => {
    arranged = await arrangeFieldWrites(NOW)
    linkLooseName = new LinkLooseNameUseCase(arranged.deps)
    arranged.deps.directory.addMember(1, ANA.id, 'OWNER').addMember(1, BRUNO, 'VIEWER')
    await arranged.addParticipants(RAIMUNDO, MATIAS)
  })

  const link = (name = NAME, userId = RAIMUNDO, actor = ANA) =>
    linkLooseName.execute({ actor, eventId: arranged.eventId, name, userId })
  const changes = () => arranged.deps.changeLog.ofEvent(arranged.eventId)

  /** Another item, only for Matias, with a people Field that has the loose name. */
  async function anotherItem(state: EventItemState): Promise<number> {
    const { items, fields } = arranged.deps
    const item = await items.create(
      {
        eventId: arranged.eventId,
        name: EventItemName.create('Translado'),
        start: EventItemStart.create({ date: '2026-11-15', time: '00:40' }),
        place: null,
        position: 2,
        state: state === 'DRAFT' ? 'DRAFT' : 'PUBLISHED',
      },
      EARLIER,
    )
    item.edit({ audience: EventItemAudience.selected([MATIAS]) }, EARLIER)
    if (state === 'CANCELLED') item.cancel(EARLIER)
    await items.save(item)
    await fields.create(
      {
        eventItemId: item.id,
        name: FieldName.create('Motorista'),
        value: { kind: 'PEOPLE', people: [{ name: NAME }] },
        position: 1,
        highlight: false,
      },
      EARLIER,
    )
    return item.id
  }

  it('puts the User in the place of the exact name in every people Field, leaving the rest', async () => {
    const car = await arranged.addPeopleField('Carro 1', [MATIAS, NAME, 'Dona Lúcia'])
    await arranged.addPeopleField('Carro 2', ['seu raimundo'])
    await arranged.addField('Obs', NAME)
    const itemId = await anotherItem('PUBLISHED')

    const linked = await link(` ${NAME} `)

    expect(linked.map(({ field }) => [field.eventItemId, field.name, field.value])).toEqual([
      [
        arranged.itemId,
        'Carro 1',
        {
          kind: 'PEOPLE',
          people: [{ userId: MATIAS }, { userId: RAIMUNDO }, { name: 'Dona Lúcia' }],
        },
      ],
      [itemId, 'Motorista', { kind: 'PEOPLE', people: [{ userId: RAIMUNDO }] }],
    ])
    const fields = arranged.deps.fields.ofItem(arranged.itemId)
    expect(fields.find((f) => f.id === car)).toMatchObject({ updatedById: ANA.id, updatedAt: NOW })
    expect(fields.find((f) => f.name === 'Carro 2')).toMatchObject({
      value: { people: [{ name: 'seu raimundo' }] },
      updatedById: null,
    })
  })

  it('records one Change per Field, each from the reach the one before it left', async () => {
    await arranged.chooseAudience(MATIAS)
    await arranged.addPeopleField('Carro 1', [NAME])
    await arranged.addPeopleField('Van', [NAME])

    await link()

    expect(changes()).toEqual([
      expect.objectContaining({
        eventItemId: arranged.itemId,
        attribute: 'field',
        before: expect.objectContaining({ name: 'Carro 1', value: [{ name: NAME }] }),
        after: expect.objectContaining({ name: 'Carro 1', value: [{ userId: RAIMUNDO }] }),
        productionOnly: false,
        reachBefore: [ANA.id, MATIAS],
        reachAfter: [ANA.id, RAIMUNDO, MATIAS],
        by: ANA.id,
        at: NOW,
      }),
      expect.objectContaining({
        after: expect.objectContaining({ name: 'Van' }),
        reachBefore: [ANA.id, RAIMUNDO, MATIAS],
        reachAfter: [ANA.id, RAIMUNDO, MATIAS],
      }),
    ])
  })

  it('only takes the name out of a Field the User is already in, keeping their place', async () => {
    await arranged.addPeopleField('Carro 1', [NAME, MATIAS, RAIMUNDO])

    const [linked] = await link()

    expect(linked!.field.value).toEqual({
      kind: 'PEOPLE',
      people: [{ userId: MATIAS }, { userId: RAIMUNDO }],
    })
    expect(changes()).toHaveLength(1)
  })

  it('takes the Personal note of the name to the User, joined to theirs where they had one, and who sees it stays', async () => {
    const loose = { name: NAME, personalNote: 'chega às 6h' }
    const own = (personalNote: string) => ({ userId: RAIMUNDO, personalNote })
    await arranged.addPeopleField('Carro 1', [loose], 'ALL')
    await arranged.addPeopleField('Carro 2', [loose, RAIMUNDO])
    await arranged.addPeopleField('Carro 3', [loose, own('dirigindo')])
    await arranged.addPeopleField('Carro 4', [loose, own('chega às 6h')])
    await arranged.addPeopleField('Carro 5', [NAME, own('dirigindo')])
    await arranged.addPeopleField('Carro 6', [loose, own('dirigindo\nchega às 6h')])
    const twoLines = 'Voo 1\nAssento 3'
    await arranged.addPeopleField('Voo', [{ name: NAME, personalNote: twoLines }, own(twoLines)])

    const linked = await link()

    expect(linked.map(({ field }) => field.value)).toEqual([
      { kind: 'PEOPLE', people: [own('chega às 6h')], personalNotesVisibility: 'ALL' },
      { kind: 'PEOPLE', people: [own('chega às 6h')] },
      { kind: 'PEOPLE', people: [own('dirigindo\nchega às 6h')] },
      { kind: 'PEOPLE', people: [own('chega às 6h')] },
      { kind: 'PEOPLE', people: [own('dirigindo')] },
      { kind: 'PEOPLE', people: [own('dirigindo\nchega às 6h')] },
      { kind: 'PEOPLE', people: [own(twoLines)] },
    ])
  })

  it('links in a Draft without reaching the User, and in a Cancelled item reaching them', async () => {
    const draftId = await anotherItem('DRAFT')
    const cancelledId = await anotherItem('CANCELLED')

    await link()

    expect(changes()).toEqual([
      expect.objectContaining({
        eventItemId: draftId,
        reachBefore: [ANA.id],
        reachAfter: [ANA.id],
      }),
      expect.objectContaining({
        eventItemId: cancelledId,
        reachBefore: [ANA.id, MATIAS],
        reachAfter: [ANA.id, RAIMUNDO, MATIAS],
      }),
    ])
  })

  it('refuses who may not, who does not go, an absent name and a Cancelled Event, writing nothing', async () => {
    await arranged.addPeopleField('Carro 1', [NAME])

    await expect(link(NAME, RAIMUNDO, { id: MATIAS, isSuperAdmin: false })).rejects.toEqual(
      new AppError('FORBIDDEN'),
    )
    await expect(link(NAME, BRUNO)).rejects.toEqual(new AppError('NOT_A_PARTICIPANT'))
    await expect(link('Raimundo')).rejects.toEqual(new AppError('NOT_FOUND'))
    await arranged.cancelEvent()
    await expect(link()).rejects.toEqual(new AppError('EVENT_CANCELLED'))

    expect(changes()).toEqual([])
    expect(arranged.deps.fields.ofItem(arranged.itemId)[0]!.value).toEqual({
      kind: 'PEOPLE',
      people: [{ name: NAME }],
    })
  })
})
