import { describe, expect, it } from 'vitest'
import type { NetChange } from './net-difference.js'
import type { ReachDifference } from './reach-difference.js'
import type { Schedule, ScheduleItem } from './schedule.js'
import { markSchedule } from './schedule-marks.js'

const NAMES = new Map([
  [2, 'Matias'],
  [3, 'Jacque'],
])

const obs = { id: 1, kind: 'TEXT', name: 'Obs', value: 'som', highlight: false } as const
const voo = { id: 2, kind: 'TEXT', name: 'Voo', value: 'G3 2', highlight: true } as const

const show: ScheduleItem = {
  id: 10,
  name: 'Show',
  when: { date: '2026-11-14', time: '16:00', timezone: 'America/Manaus' },
  place: null,
  state: 'PUBLISHED',
  highlight: false,
  fields: [obs, voo],
}
const bring: ScheduleItem = { ...show, id: 11, name: 'O que levar', when: null, fields: [] }

const schedule: Schedule = {
  generalInfo: [bring],
  timeline: [{ date: '2026-11-14', items: [show] }],
  summary: [{ ...show, fields: [voo] }],
}

const net = (attribute: string, before: NetChange['before'], after: NetChange['after']) => ({
  eventItemId: 10,
  attribute,
  fieldId: null,
  before,
  after,
})
const netField = (fieldId: number, before: NetChange['before'], after: NetChange['after']) => ({
  ...net('field', before, after),
  fieldId,
})
const text = (fieldId: number, name: string, value: string) => ({
  fieldId,
  kind: 'TEXT',
  name,
  value,
})

const NO_MOVE: ReachDifference = {
  started: new Set(),
  stopped: { timezone: 'America/Manaus', items: [], fields: [] },
}

describe('markSchedule', () => {
  it('puts each mark on its item, and none on the others', () => {
    const marked = markSchedule(schedule, [net('time', '15:00', '16:00')], NO_MOVE, NAMES)

    expect(marked.timeline[0]?.items[0]).toEqual({
      ...show,
      marks: [{ attribute: 'time', before: '15:00', after: '16:00' }],
      isNew: false,
    })
    expect(marked.generalInfo).toEqual([{ ...bring, marks: [], isNew: false }])
  })

  it('marks a card of the Summary with its header and only the Fields it shows', () => {
    const marked = markSchedule(
      schedule,
      [
        net('time', '15:00', '16:00'),
        netField(1, text(1, 'Obs', 'luz'), text(1, 'Obs', 'som')),
        netField(2, text(2, 'Voo', 'G3 1'), text(2, 'Voo', 'G3 2')),
        netField(9, text(9, 'Carro', '1'), null),
      ],
      NO_MOVE,
      NAMES,
    )

    expect(marked.summary[0]?.marks).toEqual([
      { attribute: 'time', before: '15:00', after: '16:00' },
      {
        attribute: 'field',
        fieldId: 2,
        before: { kind: 'TEXT', name: 'Voo', value: 'G3 1' },
        after: { kind: 'TEXT', name: 'Voo', value: 'G3 2' },
      },
    ])
    expect(marked.timeline[0]?.items[0]?.marks).toHaveLength(4)
  })

  it('shows the people of a people Field by name, a loose name as written, and null where the Field does not exist', () => {
    const car: NetChange['before'] = {
      fieldId: 5,
      kind: 'PEOPLE',
      name: 'Carro 1',
      value: [{ userId: 2 }, { userId: 3 }, { name: 'Seu Raimundo' }],
    }

    const marked = markSchedule(schedule, [netField(5, car, null)], NO_MOVE, NAMES)

    expect(marked.timeline[0]?.items[0]?.marks).toEqual([
      {
        attribute: 'field',
        fieldId: 5,
        before: {
          kind: 'PEOPLE',
          name: 'Carro 1',
          value: [
            { userId: 2, name: 'Matias', personalNote: null },
            { userId: 3, name: 'Jacque', personalNote: null },
            { name: 'Seu Raimundo', personalNote: null },
          ],
        },
        after: null,
      },
    ])
  })

  it('seals a new item in every list, the Summary included, and no other', () => {
    const marked = markSchedule(schedule, [], { ...NO_MOVE, started: new Set([10]) }, NAMES)

    expect(marked.timeline[0]?.items[0]?.isNew).toBe(true)
    expect(marked.summary[0]?.isNew).toBe(true)
    expect(marked.generalInfo[0]?.isNew).toBe(false)
  })

  it('gives the ghosts apart, by date and time, the undated first, in the zone the Event had, with no Highlight', () => {
    const ghost = (id: number, date: string | null, time: string | null) => ({
      id,
      name: `Item ${id}`,
      date,
      time,
      place: null,
      state: 'PUBLISHED' as const,
      position: 0,
      audience: { kind: 'ALL' as const },
      highlight: true,
    })
    const stopped: ReachDifference['stopped'] = {
      timezone: 'America/Belem',
      items: [
        ghost(20, '2026-11-15', '09:00'),
        ghost(21, '2026-11-14', '22:00'),
        ghost(22, '2026-11-14', null),
        ghost(23, null, null),
      ],
      fields: [
        {
          id: 7,
          eventItemId: 23,
          name: 'Carro',
          value: { kind: 'PEOPLE', people: [{ userId: 3 }] },
          position: 0,
          highlight: true,
        },
      ],
    }

    const marked = markSchedule(schedule, [], { started: new Set(), stopped }, NAMES)

    expect(marked.removed.map((item) => item.id)).toEqual([23, 22, 21, 20])
    expect(marked.removed[0]).toEqual({
      id: 23,
      name: 'Item 23',
      when: null,
      place: null,
      state: 'PUBLISHED',
      fields: [
        {
          id: 7,
          kind: 'PEOPLE',
          name: 'Carro',
          value: [{ userId: 3, name: 'Jacque', personalNote: null }],
          personalNotesVisibility: 'PRIVATE',
        },
      ],
    })
    expect(marked.removed[2]?.when?.timezone).toBe('America/Belem')
    expect(marked.timeline.flatMap((day) => day.items).map((item) => item.id)).toEqual([10])
  })
})
