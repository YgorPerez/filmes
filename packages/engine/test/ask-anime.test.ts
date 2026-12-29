import { expect, test } from 'vite-plus/test'
import {
  billboardModel,
  editSessionRequest,
  expandSeed,
  readRequest,
  recommend,
  recommendSession,
  seedGrid,
  setShowState,
  sessionRedoRequest,
  sessionRequestEditDraft,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { makeAnime } from './make-anime.ts'

// Asking for an Anime (#3190, spec #3166, D29): a Restrição over a list of all films or all Séries de TV, kept by every
// redo. The fixture's own anime are under the votes a Candidato needs, so these make one of the Candidatos an anime:
// O Vale Calado, a Série, and Bottle Rocket, a film.
const SHOW = 'tt9050702'
const OTHER_SHOW = 'tt9050701'
const FILM = 'tt9000101'

const idsOf = (films: readonly { readonly id: string }[]) =>
  films.map((film) => film.id)

test('the list is only anime, all Séries or all films, and films with no kind', async () => {
  const fixture = useFixture()
  makeAnime(fixture, SHOW, FILM)
  const asked = { attendees: ['bruno'], anime: true, unseen: false }

  const shows = await fixture.ok(recommend({ ...asked, kind: 'show' }))
  const films = await fixture.ok(recommend(asked))

  expect(idsOf(shows.films)).toEqual([SHOW])
  expect(idsOf(films.films)).toEqual([FILM])
})

test('leaving an anime excludes it without penalizing another by the same creator', async () => {
  const fixture = useFixture()
  const sameCreator = 'tt9050703'
  makeAnime(fixture, OTHER_SHOW, sameCreator)
  const request = recommend({ attendees: ['teo'], kind: 'show', anime: true })
  const off = { FILMES_CONNECTIONS_OFF: 'anilist' }
  const before = await fixture.ok(request, off)
  expect(idsOf(before.films)).toContain(OTHER_SHOW)
  const related = before.films.find((film) => film.id === sameCreator)
  expect(related).toBeDefined()

  await fixture.ok(
    setShowState({ person: 'teo', show: OTHER_SHOW, state: 'left' }),
  )
  const after = await fixture.ok(request, off)
  expect(idsOf(after.films)).toEqual([sameCreator])
  expect(after.films[0]?.utility).toEqual(related?.utility)
  expect(after.films[0]?.evidence).toEqual(related?.evidence)
})

test('too few anime says so, on the Cartaz too', async () => {
  const fixture = useFixture()
  makeAnime(fixture, SHOW)

  const { session, shortfall } = await fixture.ok(
    recommendSession({
      attendees: ['bruno'],
      kind: 'show',
      anime: true,
      count: 5,
    }),
  )
  const cartaz = await fixture.ok(billboardModel({ session: session!.id }))

  expect(shortfall).toMatchObject({ asked: 5, found: 1, anime: true })
  expect(cartaz.request.parts).toContain('só anime')
  expect(cartaz.anime).toBe(true)
  expect(cartaz.shortfall).toBe(
    'Só 1 anime passou nas Restrições, dos 5 pedidos.',
  )
})

test('no anime at all says so', async () => {
  const fixture = useFixture()

  const { session } = await fixture.ok(
    recommendSession({ attendees: ['bruno'], anime: true, count: 5 }),
  )
  const cartaz = await fixture.ok(billboardModel({ session: session!.id }))

  expect(cartaz.shortfall).toBe('Nenhum anime passou nas Restrições.')
})

test('a redo and an edit keep it, whatever else they ask, until one turns it off', async () => {
  const fixture = useFixture()
  makeAnime(fixture, SHOW)
  const ok: Fixture['ok'] = (effect) =>
    fixture.ok(effect, {}, { owner: 'bruno' })
  const { session } = await ok(
    recommendSession({
      attendees: ['bruno'],
      kind: 'show',
      anime: true,
      count: 3,
    }),
  )
  const id = session!.id

  const redone = await ok(
    recommendSession({
      attendees: ['bruno'],
      session: id,
      filters: { exclude: { genres: ['Horror'] } },
    }),
  )
  expect(idsOf(redone.films)).toEqual([SHOW])

  const edited = await ok(editSessionRequest(id, { moods: [], count: 3 }))
  expect(idsOf(edited.films)).toEqual([SHOW])
  expect(await ok(sessionRedoRequest(id))).toMatchObject({
    kind: 'show',
    anime: true,
  })
  expect(await ok(sessionRequestEditDraft(id))).toMatchObject({
    kind: 'show',
    anime: true,
  })

  const off = await ok(
    editSessionRequest(id, { moods: [], count: 3, anime: false }),
  )
  expect(idsOf(off.films)).toContain(OTHER_SHOW)
  expect(await ok(sessionRedoRequest(id))).not.toHaveProperty('anime')
})

test('the Grade de sementes offers only anime, and so does an expansion', async () => {
  const fixture = useFixture()
  makeAnime(fixture, SHOW, OTHER_SHOW)
  const asked = { attendees: ['teo'], kind: 'show', anime: true } as const

  const grid = await fixture.ok(seedGrid(asked))
  const opened = await fixture.ok(
    expandSeed({ ...asked, filmId: OTHER_SHOW, shown: [] }),
  )

  expect(idsOf(grid.tiles).toSorted()).toEqual([OTHER_SHOW, SHOW])
  expect(idsOf(opened).filter((film) => film !== SHOW)).toEqual([])
})

const SHOWS = { kind: 'show', anime: true }
const FILMS = { kind: 'film', anime: true }

test.each([
  ['um anime', SHOWS],
  ['Quero ver uns animes hoje', SHOWS],
  ['uma série de anime', SHOWS],
  ['um filme de anime', FILMS],
  ['um filme anime', FILMS],
  ['um longa de anime', FILMS],
])('the Leitura do pedido reads "%s"', async (text, request) => {
  const reading = await useFixture().ok(readRequest({ text }))
  expect(reading.request).toEqual(request)
})

test('the Leitura reads a Clima beside it, and does not ask for what is refused', async () => {
  const fixture = useFixture()
  const read = (text: string) => fixture.ok(readRequest({ text }))

  expect((await read('um anime de terror até 1h')).request).toMatchObject({
    ...SHOWS,
    maxDuration: 60,
    moods: ['assustador'],
  })
  for (const text of ['sem anime', 'nada de anime', 'nada de filme de anime'])
    expect((await read(text)).request).not.toHaveProperty('anime')
})
