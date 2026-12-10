// A child's age on her Pessoa (#1116, map #1070): who cares for her sets
// the year she was born, and the `child` Restrição turns on by itself
// whenever she is a Presente, for the youngest such Presente, unless the
// request sets `child` itself (`false` turns it off for the night). The
// fixture's Hoje is 2026-11-20, and Teo and Iara are no Donos.

import { describe, expect, test } from 'vite-plus/test'
import {
  childBirthYearSet,
  editSessionAttendees,
  parseYaml,
  personCreate,
  personView,
  ratingProgress,
  recommendSession,
  sessionRedoRequest,
  yamlToJson,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const OWNER = { owner: 'bruno' }

/** The frontmatter of a document, as JSON. */
const front = (fixture: Fixture, path: string): Record<string, unknown> => {
  const text = fixture.docs.read(path)
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, unknown>
}

const born = (fixture: Fixture, person: string, birthYear: number | null) =>
  fixture.ok(childBirthYearSet({ person, birthYear }))

/** The `child` the Session's current version asks again. */
const childOf = async (fixture: Fixture, id: string) =>
  (await fixture.ok(sessionRedoRequest(id))).child

describe('childBirthYearSet', () => {
  test('keeps the year on her file and gives the age she surely turned', async () => {
    const fixture = useFixture()
    const set = await born(fixture, 'teo', 2016)
    expect(set).toEqual({ person: 'teo', birthYear: 2016, age: 9, new: true })
    expect(front(fixture, 'people/teo.md')['birth_year']).toBe(2016)
    expect(await born(fixture, 'teo', 2016)).toMatchObject({ new: false })
    expect(await fixture.ok(personView('teo'))).toMatchObject({
      birthYear: 2016,
      childAge: 9,
    })
    expect(await fixture.ok(personView('iara'))).not.toHaveProperty('birthYear')

    await born(fixture, 'teo', null)
    expect(front(fixture, 'people/teo.md')).not.toHaveProperty('birth_year')
    expect(await fixture.ok(personView('teo'))).not.toHaveProperty('childAge')
  })

  test('refuses a Dono and a year that is no child age', async () => {
    const fixture = useFixture()
    const dono = await fixture.run(
      childBirthYearSet({ person: 'bruno', birthYear: 2016 }),
    )
    expect(dono.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'owner_child' },
    })
    for (const year of [2027, 2007, 2016.5]) {
      const refused = await fixture.run(
        childBirthYearSet({ person: 'teo', birthYear: year }),
      )
      expect(refused.output).toMatchObject({
        error: { code: 'invalid_usage', reason: 'birth_year' },
      })
    }
    // 2008 still gives 17 today.
    expect(await born(fixture, 'teo', 2008)).toMatchObject({ age: 17 })
  })
})

describe('a child among the Presentes', () => {
  test('turns `child` on for the youngest one', async () => {
    const fixture = useFixture()
    await born(fixture, 'teo', 2016)
    await born(fixture, 'iara', 2012)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara', 'teo'], count: 3 }),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, opened.session.id)).toBe(9)
    expect(opened.constraints['child']).toMatchObject({ age: 9 })
  })

  test('gives way to the `child` the request sets', async () => {
    const fixture = useFixture()
    await born(fixture, 'teo', 2016)
    const older = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 3, child: 12 }),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, older.session.id)).toBe(12)
  })

  test('stays off for the night when the Dono turns it off, redo after redo', async () => {
    const fixture = useFixture()
    await born(fixture, 'teo', 2016)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 3, child: false }),
      undefined,
      OWNER,
    )
    const id = opened.session.id
    expect(await childOf(fixture, id)).toBe(false)
    await fixture.ok(
      recommendSession({ session: id, attendees: ['bruno', 'teo'] }),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, id)).toBe(false)
  })

  test('a Session with no child stays without the Restrição', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 3 }),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, opened.session.id)).toBeUndefined()
  })

  test('Editar Presentes adding her turns it on, or brings the age down', async () => {
    const fixture = useFixture()
    await born(fixture, 'teo', 2016)
    const alone = await fixture.ok(
      recommendSession({ attendees: ['bruno'], count: 3 }),
      undefined,
      OWNER,
    )
    await fixture.ok(
      editSessionAttendees(alone.session.id, ['bruno', 'teo']),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, alone.session.id)).toBe(9)

    const older = await fixture.ok(
      recommendSession({ attendees: ['bruno'], count: 3, child: 14 }),
      undefined,
      OWNER,
    )
    await fixture.ok(
      editSessionAttendees(older.session.id, ['bruno', 'teo']),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, older.session.id)).toBe(9)
  })
})

describe('personCreate with a birth year', () => {
  test('keeps the year on the new file, checked as on her page', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Luna', birthYear: 2017 }))
    expect(front(fixture, 'people/luna.md')['birth_year']).toBe(2017)
    expect(await fixture.ok(personView('luna'))).toMatchObject({ childAge: 8 })
    // What Avaliar pela Galeria reads to start at her age, or ask it.
    expect(await fixture.ok(ratingProgress({ person: 'luna' }))).toMatchObject({
      birthYear: 2017,
      childAge: 8,
    })
    for (const [input, reason] of [
      [{ name: 'Rui', birthYear: 2027 }, 'birth_year'],
      [
        { name: 'Rui', birthYear: 2017, owner: true, email: 'rui@x.com' },
        'owner_child',
      ],
    ] as const) {
      const refused = await fixture.run(personCreate(input))
      expect(refused.output).toMatchObject({ error: { reason } })
    }
    expect(fixture.docs.exists('people/rui.md')).toBe(false)
  })
})
