import { expect, test } from 'vite-plus/test'
import { childBirthYearSet, personVeto } from '@filmes/engine'
import type { Discovery } from '@filmes/finder/discovery'
import type { TitleCard } from '@filmes/finder/title-card'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { pairedDevice } from '../../test/finder'
import { galleryPage } from './people'

// The list of a title's Parecidos past the tab's first ones, with Explorar's filters (#3841): `explorar` with `within`
// for the app, `readGallery` with it for the site. The 100, the order and the Vetos of every page are the engine's
// (`similar-list.test.ts`).

const WRITING_LETTERS = 'tt9006701'
const SUNDAY_TABLE = 'tt9006711'
const WITHIN = { kind: 'similar', id: WRITING_LETTERS } as const

const ids = ({ films }: { films: readonly { id: string }[] }) =>
  films.map(({ id }) => id)

async function phone(fixture: ReturnType<typeof useFixture>) {
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  const ask = (body: object) => api('explorar', deviceToken, body)
  const open = async (filters: object = {}, person = 'bruno') => {
    const response = await ask({ person, within: WITHIN, filters })
    expect(response.status).toBe(200)
    return (await response.json()) as Discovery
  }
  const opening = async (person = 'bruno') =>
    (
      (await (
        await api('titulo', deviceToken, {
          person,
          film: WRITING_LETTERS,
          part: 'similar',
        })
      ).json()) as { titles: TitleCard[] }
    ).titles.map(({ id }) => id)
  return { engine, ask, open, opening }
}

test('the app and the site list the titles of the tab, in its order, under any filter', async () => {
  const { engine, open, opening } = await phone(useFixture())
  expect(ids(await open())).toEqual(await opening())
  for (const search of [{}, { ordem: 'nota' }, { sem: 'Family' }] as const) {
    const app = await open(search)
    const site = await galleryPage(engine, 'bruno', search, { within: WITHIN })
    expect(ids(app)).toEqual(ids(site!))
    expect(app.total).toBe(site!.total)
  }
  expect(await open({ genero: 'Western' })).toMatchObject({
    films: [],
    total: 0,
  })
})

test('it offers Explorar’s filters, but no kind, no order and no group', async () => {
  const { chrome, groups } = await (await phone(useFixture())).open()
  expect(chrome).toMatchObject({ kinds: [], highlights: [], shelves: [] })
  expect(chrome!.sort).toBeUndefined()
  expect(chrome!.quick.length).toBeGreaterThan(0)
  const keys = groups.map(({ key }) => key)
  expect(keys).toContain('genero')
  for (const key of ['tipo', 'ordem', 'grupo']) expect(keys).not.toContain(key)
})

test('what she vetoed is not on it, and a visitor of the site reads it', async () => {
  const { engine, open, opening } = await phone(useFixture())
  const veto = personVeto({
    person: 'bruno',
    text: 'nunca mais',
    target: SUNDAY_TABLE,
    author: { name: 'Dono', email: 'dono@example.org' },
  })
  expect((await engine.run(veto)).exitCode).toBe(0)
  const hers = ids(await open())
  expect(hers).toEqual(await opening())
  expect(hers).not.toContain(SUNDAY_TABLE)
  expect(ids(await open({ sem: 'Comedy' }))).not.toContain(SUNDAY_TABLE)
  const visitor = await galleryPage(engine, null, {}, { within: WITHIN })
  expect(ids(visitor!)).toContain(SUNDAY_TABLE)
})

test('a child reads, counts and is offered only what her age allows', async () => {
  const { engine, open, ask } = await phone(useFixture())
  const set = childBirthYearSet({ person: 'teo', birthYear: 2016 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  // None of the titles like it has an age rating.
  expect(await open({}, 'teo')).toMatchObject({ films: [], total: 0 })
  expect(await open({ classificacao: '18' }, 'teo')).toMatchObject({
    films: [],
  })
  const tags = await ask({
    person: 'teo',
    within: WITHIN,
    filters: {},
    field: 'tag',
  })
  expect(await tags.json()).toMatchObject({ tags: { total: 0 } })
})

test('an id that is no title’s is refused', async () => {
  const { ask } = await phone(useFixture())
  const wrong = await ask({
    person: 'bruno',
    within: { kind: 'similar', id: 'Q1' },
    filters: {},
  })
  expect(wrong.status).toBe(400)
})
