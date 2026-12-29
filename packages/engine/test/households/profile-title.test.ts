import { DatabaseSync } from 'node:sqlite'
import { beforeEach, expect, test } from 'vite-plus/test'
import {
  childBirthYearSet,
  dismissPlayback,
  setProfilePin,
  tvPosition,
  tvProfileTitle,
  tvShelves,
} from '../../src/index.ts'
import { type Fixture, useFixture } from '../fixture.ts'
import { pairTitles } from '../releases.ts'
import {
  AS_BRUNO,
  asBruno,
  errorOf,
  refuses,
  signUp,
  viewingFixture,
} from './support.ts'

// The title behind each profile of the TV's "Quem vai assistir?" (#3971).

const PICTURE = 'https://image.tmdb.org/t/p/w1280/'
let f: Fixture
let token: string

/** Every film but `without` has a wide picture, named after it. */
function illustrate(without = '') {
  using db = new DatabaseSync(f.database)
  db.exec('DELETE FROM tmdb_extras')
  db.prepare(
    `INSERT INTO tmdb_extras (filme_id, json)
     SELECT id, json_object('backdrop', ? || id || '.jpg') FROM filmes
     WHERE id <> ?`,
  ).run(PICTURE, without)
}

beforeEach(async () => {
  ;({ f, token } = await viewingFixture(useFixture()))
  illustrate()
})

const behind = (person: string) => f.ok(tvProfileTitle(token, person))
const forHer = async (person: string) => {
  const { shelves } = await f.ok(tvShelves(token, person))
  return shelves.find((row) => row.slug === 'para-voce')!.films
}
const shown = ({ id, title }: { id: string; title: string }) => ({
  title,
  backdrop: PICTURE + id + '.jpg',
})

test('a locked profile gives the picture and the title of her first Para você, and nothing else', async () => {
  const [first] = await forHer('iara')
  await signUp(f, 'bruno', 'Bruno')
  await f.ok(setProfilePin('iara', '0482'), {}, AS_BRUNO)
  // Exactly: no id, no Nota prevista, no reason.
  expect(await behind('iara')).toEqual(shown(first!))
  expect(await errorOf(f.run(tvShelves(token, 'iara')))).not.toBeNull()
})

test('what anyone of the Casa is watching is never behind a profile', async () => {
  const [first, second] = await forHer('iara')
  const play = tvPosition(token, ['bruno'], first!.id, 60_000, [0])
  await f.ok(play)
  expect(await behind('iara')).toEqual(shown(second!))
  await f.ok(dismissPlayback(token, 'bruno', first!.id))
  expect(await behind('iara')).toEqual(shown(second!))
})

test('another release playing in the Casa stays off a locked profile', async () => {
  const [first, second, alternate] = await forHer('iara')
  pairTitles(f, first!.id, alternate!.id)
  await signUp(f, 'bruno', 'Bruno')
  await f.ok(setProfilePin('iara', '0482'), {}, AS_BRUNO)
  expect(await behind('iara')).toEqual(shown(first!))
  await f.ok(tvPosition(token, ['bruno'], alternate!.id, 60_000, [0]))
  expect(await behind('iara')).toEqual(shown(second!))
})

test('a title with no wide picture leaves the profile with none', async () => {
  const [first] = await forHer('iara')
  illustrate(first!.id)
  expect(await behind('iara')).toEqual({})
})

test("a child's is a title her age allows", async () => {
  await asBruno(f, childBirthYearSet({ person: 'teo', birthYear: 2016 }))
  const [first] = await forHer('teo')
  expect(await behind('teo')).toEqual(shown(first!))
  // The one title of the fixture rated L, next to `UP_TO_12`.
  expect(first!.id).toBe('tt9000101')
})

test('only a device of the Casa asks, and only for its profiles', async () => {
  expect(await errorOf(f.run(tvProfileTitle(token, 'vera')))).toMatchObject({
    code: 'invalid_usage',
  })
  const stranger = 'casa-do-bruno.' + 'x'.repeat(43)
  await refuses(f.run(tvProfileTitle(stranger, 'iara')))
})
