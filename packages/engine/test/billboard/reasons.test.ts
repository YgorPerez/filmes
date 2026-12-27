import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  billboardModel,
  readSession,
  recommendSession,
  writeSession,
  type Billboard,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { linkedFilms } from '../recommendation/support.ts'
import { RECORDED, recordingsCopy } from '../sources/support.ts'

// Each Presente's reasons on the Cartaz, with her own numbers (#3826).

const NINA = ['Q9382501', 'Nina Sol'] as const
/** Bruno rated three titles with Nina Sol, 10, 9 and 8; Iara one of them, 6. */
const NINAS = 'tt9000104'
const RATED = ['tt9000101', 'tt9000102', 'tt9000103']

const night = async (
  fixture: Fixture,
  predicate: 'elenco' | 'serie' = 'elenco',
  sources: Readonly<Record<string, string>> = {},
) => {
  const linked = await linkedFilms(fixture, predicate, NINA, [NINAS, ...RATED])
  const vars = { ...linked, ...sources }
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'], count: 30 }),
    vars,
    { owner: 'bruno' },
  )
  const seenBy = (owner: string, viewers?: string[]) =>
    fixture.ok(
      billboardModel({ session: session.id, ...(viewers && { viewers }) }),
      vars,
      { owner },
    )
  return { id: session.id, seenBy }
}

const filmOf = (model: Billboard) => model.films.find((f) => f.id === NINAS)!

const textsOf = (model: Billboard) =>
  filmOf(model).reasons?.map(({ person, reasons }) => [
    person,
    reasons.map((r) => r.text),
  ])

const HERS = {
  toBruno:
    'Você deu nota a 3 filmes com Nina Sol: média 9,0, 1,5 acima da sua média.',
  ofBruno:
    'Deu nota a 3 filmes com Nina Sol: média 9,0, 1,5 acima da própria média.',
  toIara: 'Você deu 6 a O Farol de Areia (2012), também com Nina Sol.',
  ofIara: 'Deu 6 a O Farol de Areia (2012), também com Nina Sol.',
}

test('each Presente has her own reasons, told to whoever looks', async () => {
  const { seenBy } = await night(useFixture())

  expect(textsOf(await seenBy('bruno'))).toEqual([
    ['bruno', [HERS.toBruno]],
    ['iara', [HERS.ofIara]],
  ])
  expect(textsOf(await seenBy('iara'))).toEqual([
    ['bruno', [HERS.ofBruno]],
    ['iara', [HERS.toIara]],
  ])
})

test('for one Presente alone, nothing in the films comes from another’s Notas', async () => {
  const { seenBy } = await night(useFixture())

  const model = await seenBy('iara', ['iara'])

  expect(textsOf(model)).toEqual([['iara', [HERS.toIara]]])
  for (const film of model.films) {
    expect(film.reasons?.map((r) => r.person) ?? []).not.toContain('bruno')
    expect(film.lines.flatMap((line) => line.people)).not.toContain('bruno')
  }
  expect(JSON.stringify(model.films)).not.toMatch(/média 9,0|[Dd]eu 10 /u)
})

/** TMDB with a poster of each title, `/<id>.jpg`, and Nina Sol's face. */
const withPictures = (fixture: Fixture) => {
  const recordings = recordingsCopy(fixture)
  const record = (id: string, answer: object) =>
    writeFileSync(
      join(recordings, 'tmdb', `find-${id}-pt-BR.json`),
      JSON.stringify(answer),
    )
  for (const id of RATED)
    record(id, { movie_results: [{ id: 1, poster_path: `/${id}.jpg` }] })
  record(NINA[0], { person_results: [{ id: 2, profile_path: '/nina.jpg' }] })
  return { ...RECORDED, FILMES_GRAVACOES: recordings }
}

const picturesOf = (model: Billboard) =>
  filmOf(model).reasons?.map(({ person, reasons }) => [
    person,
    reasons.map(({ picture }) =>
      picture?.kind === 'titles'
        ? picture.titles.map(({ id }) => id)
        : picture?.photo,
    ),
  ])

test('a reason through a person has her face (#4527)', async () => {
  const fixture = useFixture()
  const { seenBy } = await night(fixture, 'elenco', withPictures(fixture))

  const face = 'https://image.tmdb.org/t/p/w185/nina.jpg'
  expect(picturesOf(await seenBy('bruno'))).toEqual([
    ['bruno', [face]],
    ['iara', [face]],
  ])
})

test('the posters of a Presente are of the titles she rated, and nobody else’s go to one alone (#4527)', async () => {
  const fixture = useFixture()
  const { seenBy } = await night(fixture, 'serie', withPictures(fixture))

  expect(picturesOf(await seenBy('bruno'))).toEqual([
    ['bruno', [RATED]],
    ['iara', [['tt9000101']]],
  ])

  const alone = await seenBy('iara', ['iara'])
  expect(picturesOf(alone)).toEqual([['iara', [['tt9000101']]]])
  expect(JSON.stringify(alone.films)).not.toMatch(/tt9000102|tt9000103/u)
})

test('a Session from before the pictures opens with the same reasons (#4527)', async () => {
  const fixture = useFixture()
  const { id, seenBy } = await night(fixture, 'serie', withPictures(fixture))
  const now = await seenBy('bruno')
  await fixture.ok(
    Effect.gen(function* () {
      const { frontmatter, body } = yield* readSession(id)
      const before = body.replace(/ · (?:Retrato|Pôsteres): .*$/gmu, '')
      expect(before).not.toBe(body)
      yield* writeSession(id, frontmatter, before)
    }),
  )

  const model = await seenBy('bruno')

  expect(textsOf(model)).toEqual(textsOf(now))
  expect(picturesOf(model)).toEqual([
    ['bruno', [undefined]],
    ['iara', [undefined]],
  ])
})

test('the section’s title says the reason under it', async () => {
  const model = await (await night(useFixture())).seenBy('bruno')

  const section = model.sections.find((s) => s.films.includes(NINAS))

  expect(section?.title).toContain('Nina Sol')
  expect(filmOf(model).reasons?.[0]?.reasons[0]?.text).toContain('Nina Sol')
})

test('a Session from before the reasons shows what it recorded', async () => {
  const fixture = useFixture()
  const { id, seenBy } = await night(fixture)
  const now = await seenBy('bruno')
  await fixture.ok(
    Effect.gen(function* () {
      const { frontmatter, body } = yield* readSession(id)
      const before = body.replace(/^ {5}- Motivo: .*\n/gmu, '')
      yield* writeSession(id, frontmatter, before)
    }),
  )

  const model = await seenBy('bruno')

  for (const film of model.films) expect(film).not.toHaveProperty('reasons')
  expect(model.films.map((f) => f.lines)).toEqual(now.films.map((f) => f.lines))
})
