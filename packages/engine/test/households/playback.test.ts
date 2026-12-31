import { Duration, Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  Fetch,
  deleteHousehold,
  recommendSession,
  markEpisodes,
  unmarkEpisodes,
  progress,
  addHouseholdMember,
  createHousehold,
  removeHouseholdMember,
  personEdit,
  tvSync,
  pairTv,
  tvEpisodes,
  seasonPreviews,
  revokeTv,
  nameDevice,
  householdTvs,
  tvProfiles,
  avatarSet,
  tvPosition,
  castTitles,
  playbackCredential,
  playbackPositions,
  tvShelves,
  unfinishedFilms,
  filmPage,
  tvSession,
  tvTonight,
  tvWatched,
  sessionTonight,
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
  childBirthYearSet,
  childMayPlay,
  originalLanguages,
  playedLanguages,
  titleLength,
  tvSearch,
  dismissPlayback,
  episodeHistory,
  titleNamesSet,
} from '../../src/index.ts'
import { BackgroundReads } from '../../src/runtime/BackgroundReads.ts'
import { ROOT, useFixture, FIXTURE_TODAY, type Fixture } from '../fixture.ts'
import { loveHelena } from '../recommendation/support.ts'
import {
  cachedSeries,
  cacheRows,
  OFFLINE,
  RECORDINGS,
} from '../sources/support.ts'
import { DatabaseSync } from 'node:sqlite'
import {
  AS_BRUNO,
  AS_VERA,
  CASA,
  VILA,
  casa,
  asBruno,
  errorOf,
  member,
  refuses,
  viewingFixture,
} from './support.ts'

const both = ['bruno', 'iara']
test('Finder TV: only a Dono member can pair, list or revoke, and a new Casa with the same slug inherits no TV', async () => {
  const f = useFixture()
  for (const owner of ['vera', 'iara'])
    await refuses(f.run(pairTv(CASA), {}, { owner }))
  const { deviceToken, id } = await asBruno(f, pairTv(CASA))
  expect(f.docs.read('households/' + CASA + '.md')).not.toContain(
    deviceToken.split('.')[1],
  )
  expect(await asBruno(f, householdTvs(CASA))).toEqual([
    { id, pairedOn: FIXTURE_TODAY },
  ])
  await refuses(f.run(householdTvs(CASA), {}, AS_VERA))
  await refuses(f.run(revokeTv(CASA, id), {}, AS_VERA))
  await refuses(f.run(tvProfiles(deviceToken + 'x')))
  await f.ok(nameDevice(deviceToken, 'Pixel', true))
  await f.ok(nameDevice(deviceToken, 'Meu celular'))
  await f.ok(nameDevice(deviceToken, 'Pixel', true))
  expect(await f.ok(tvProfiles(deviceToken))).toHaveProperty(
    'deviceName',
    'Meu celular',
  )
  expect(await asBruno(f, householdTvs(CASA))).toMatchObject([
    { id, name: 'Meu celular' },
  ])
  await refuses(f.run(nameDevice(deviceToken, '   ')))
  const second = await asBruno(f, pairTv(CASA))
  await asBruno(f, revokeTv(CASA, id))
  await refuses(f.run(tvProfiles(deviceToken)))
  expect(await f.ok(tvProfiles(second.deviceToken))).toHaveProperty('profiles')
  await asBruno(f, deleteHousehold(casa))
  await asBruno(f, createHousehold({ name: 'Casa do Bruno', members: [] }))
  await refuses(f.run(tvProfiles(second.deviceToken)))
})

test('Finder TV: only Iara enables auto-skip, disables autoplay and changes her audio and subtitles', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const defaults = DEFAULT_AUDIO_PROFILE
  const iara = {
    ...defaults,
    preferredAudioLanguage: 'en',
    autoplay: false,
    autoSkip: true,
    maxResolution: 1080,
    subtitleStyle: 'yellow',
  } as const
  await asBruno(f, audioProfileSet({ person: 'iara', profile: iara }))
  const { profiles } = await f.ok(tvProfiles(token))
  const audio = profiles.map((p) => p.playbackProfile)
  // She changed the audio as an app from before the list does (#3937).
  expect(audio).toEqual([
    defaults,
    { ...iara, audioLanguages: ['en'] },
    defaults,
  ])
  expect(audio[0]?.autoSkip).toBe(false)
})

test('Finder TV: the picker shows the Avatar Iara chose, and the initial for the others (#1951)', async () => {
  const { f, token } = await viewingFixture(useFixture())
  await asBruno(f, avatarSet({ person: 'iara', avatar: 'anime/amber' }))
  const { profiles } = await f.ok(tvProfiles(token))
  expect(profiles.map((p) => p.avatar.id)).toEqual([
    undefined,
    'anime/amber',
    undefined,
  ])
  expect(profiles[1]?.avatar.initial).toBe('I')
})

test('Finder TV: profiles and shelves use current members only and reveal no personal evidence', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const { profiles } = await f.ok(tvProfiles(token))
  expect(profiles.map((p) => p.person)).toEqual(['bruno', 'iara', 'teo'])
  const avatar = { initial: 'I', color: expect.any(Number) }
  expect(profiles[1]).toMatchObject({ name: 'Iara', avatar })
  const result = await f.ok(tvShelves(token, 'iara'))
  expect(result.shelves[0]?.films[0]).toHaveProperty('id')
  expect(result.shelves[0]?.films[0]).not.toHaveProperty('evidence')
  await asBruno(f, removeHouseholdMember(member))
  await refuses(f.run(tvShelves(token, 'iara')))
  await refuses(f.run(tvSession(token, ['bruno', 'iara'])))
})

test('Finder TV: even two guests can watch together, and only this TV can confirm its own list', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const { deviceToken: other } = await asBruno(f, pairTv(CASA))
  const attendees = ['iara', 'teo']
  const { session, films } = await f.ok(tvSession(token, attendees))
  const film = films[0]!.id
  expect(films[0]).not.toHaveProperty('evidence')
  const request = { attendees, household: CASA }
  const web = await asBruno(f, recommendSession(request))
  await refuses(f.run(tvTonight(token, web.session.id, web.films[0]!.id)))
  await refuses(f.run(tvTonight(other, session, film)))
  await refuses(f.run(tvTonight(token, session, 'tt9999999')))
  await f.ok(tvTonight(token, session, film))
  expect(await f.ok(sessionTonight(session))).toMatchObject({ film })
})

test('Finder TV: the home leads with a trailer where TMDB has one and lists the Lançamentos it can play', async () => {
  const { f, token } = await viewingFixture(useFixture())
  await loveHelena(f)
  const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
  const home = async (person: string) =>
    (await f.ok(tvShelves(token, person), tmdb)).shelves
  const [bruno, iara] = [await home('bruno'), await home('iara')]
  const lead = (rows: typeof bruno) =>
    rows.find((row) => row.slug === 'para-voce')?.films[0]
  expect(lead(bruno)).toMatchObject({
    id: 'tt9000104',
    trailer: 'https://www.youtube.com/watch?v=hOrAsPtBr01',
  })
  expect(lead(iara)).not.toHaveProperty('trailer')
  // Guardiões: Hora Final and Longe Demais joined the Catálogo when the
  // list was read (#2459).
  const releases = iara.find((row) => row.slug === 'lancamentos')
  expect(releases?.films.map((film) => film.id)).toEqual([
    'tt9200601',
    'tt9000701',
    'tt9000601',
    'tt9200602',
  ])
  // The original title the Lançamentos page shows comes along (#1971).
  expect(releases?.films.map((film) => film.originalTitle)).toEqual([
    'Guardians: Final Hour',
    null,
    'Small Miracles',
    'Too Far Gone',
  ])
})

// The films of the fixture a child of 12 may see: a rating at or under 12
// in `classificacoes.csv`, ClassInd first (#1957). Fronteira (R), Barulho
// (15), Explosão Final (16) and Ficha Completa (ClassInd 14) are out, and
// so is every film with no rating.
const UP_TO_12 = new Set(
  'tt9000101 tt9000102 tt9000103 tt9000104 tt9000105 tt9000202 tt9000203 tt9000303 tt9000403 tt9000503'.split(
    ' ',
  ),
)

test('Finder: a child profile is "Infantil" and sees and plays only what her age allows, the youngest in a group', async () => {
  const { f, token } = await viewingFixture(useFixture())
  // Born in 2013: 12 on the fixture's day (#1116).
  await asBruno(f, childBirthYearSet({ person: 'teo', birthYear: 2013 }))
  const { profiles } = await f.ok(tvProfiles(token))
  const child = { age: 12, maxRating: '12' }
  expect(profiles.find((p) => p.person === 'teo')).toMatchObject({ child })
  expect(profiles.find((p) => p.person === 'bruno')).not.toHaveProperty('child')
  const { shelves, unfinished } = await f.ok(tvShelves(token, 'teo'))
  const shown = [...unfinished, ...shelves.flatMap((row) => row.films)]
  expect(shown.length).toBeGreaterThan(0)
  for (const film of shown) expect(UP_TO_12).toContain(film.id)
  const found = async (person: string) =>
    (await f.ok(tvSearch(token, person, 'Fronteira'))).films.map((m) => m.id)
  expect(await found('bruno')).toContain('tt9000401')
  expect(await found('teo')).not.toContain('tt9000401')
  const group = await f.ok(tvSession(token, ['bruno', 'teo']))
  expect(group.films.length).toBeGreaterThan(0)
  for (const film of group.films) expect(UP_TO_12).toContain(film.id)
  // In the group's home, the chooser's rows and progress keep to Teo too.
  const adult = await f.ok(tvShelves(token, 'bruno'))
  const allOf = (rows: typeof adult) => [
    ...rows.unfinished,
    ...rows.shelves.flatMap((row) => row.films),
  ]
  expect(allOf(adult).some((film) => !UP_TO_12.has(film.id))).toBe(true)
  const together = await f.ok(
    tvShelves(token, 'bruno', undefined, ['bruno', 'teo']),
  )
  expect(allOf(together).length).toBeGreaterThan(0)
  for (const film of allOf(together)) expect(UP_TO_12).toContain(film.id)
  await refuses(f.run(tvShelves(token, 'bruno', undefined, ['bruno', 'vera'])))
  const plays = (people: string[], film: string) =>
    f.ok(childMayPlay(people, film))
  expect(await plays(['bruno'], 'tt9000401')).toBe(true)
  expect(await plays(['bruno', 'teo'], 'tt9000401')).toBe(false)
  expect(await plays(['bruno', 'teo'], 'tt9000104')).toBe(true)
  // A younger child narrows the group: at 9 she keeps to L.
  await asBruno(f, childBirthYearSet({ person: 'iara', birthYear: 2016 }))
  expect(await plays(['teo', 'iara'], 'tt9000104')).toBe(false)
  expect(await plays(['teo', 'iara'], 'tt9000101')).toBe(true)
})

test("a title's original languages come as codes, none when the Catálogo does not know them (#2702)", async () => {
  const f = useFixture()
  expect(await f.ok(originalLanguages('tt9000102'))).toEqual(['pt'])
  expect(await f.ok(originalLanguages('tt9999999'))).toEqual([])
})

/** What TMDB's /find is known to say of a title without catalog languages. */
function found(fixture: Fixture, film: string, answer: object) {
  const f = cachedSeries(fixture, film, [])
  using cache = new DatabaseSync(join(f.root, 'filmes-cache.sqlite'))
  cache
    .prepare('UPDATE respostas SET corpo = ? WHERE chave = ?')
    .run(JSON.stringify(answer), `find-${film}-pt-BR`)
  using db = new DatabaseSync(f.database)
  db.prepare('DELETE FROM main_countries WHERE film_id = ?').run(film)
  return f
}

test.each([
  ['ko', 'ko'],
  // TMDB's own code for Cantonese.
  ['cn', 'zh'],
])(
  'a play asks TMDB for an original language the Catálogo lacks: %s (#6130)',
  async (original_language, language) => {
    const film = 'tt9000102'
    const fixture = useFixture()
    expect(await fixture.ok(playedLanguages(film))).toEqual({
      languages: ['pt'],
    })
    const f = found(fixture, film, {
      movie_results: [{ id: 5, original_language }],
    })
    expect(await f.ok(playedLanguages(film))).toEqual({
      languages: [language],
    })
  },
)

test.each([
  ['no title', {}],
  ['a title without words', { movie_results: [{ original_language: 'xx' }] }],
  [
    'two titles',
    {
      movie_results: [{ original_language: 'en' }],
      tv_results: [{ original_language: 'ko' }],
    },
  ],
])(
  'when TMDB answers %s, the country speaks for it, as a guess (#6130)',
  async (_, answer) => {
    const film = 'tt9000102'
    const f = found(useFixture(), film, answer)
    expect(await f.ok(playedLanguages(film))).toEqual({
      languages: [],
      guessed: 'nothing',
    })
    using db = new DatabaseSync(f.database)
    db.prepare("INSERT INTO main_countries VALUES (?, 'Q9055401')").run(film)
    expect(await f.ok(playedLanguages(film))).toEqual({
      languages: ['pt'],
      guessed: 'country',
    })
  },
)

test('a play goes on without TMDB (#6130)', async () => {
  const film = 'tt9000102'
  const f = cachedSeries(useFixture(), film, [])
  using cache = new DatabaseSync(join(f.root, 'filmes-cache.sqlite'))
  cache.exec('DELETE FROM respostas')
  expect(await f.ok(playedLanguages(film), OFFLINE)).toMatchObject({
    guessed: expect.any(String) as string,
  })
})

test('one play waits for a slow TMDB, and the answer that comes late is there for the next (#6130)', async () => {
  const film = 'tt9000102'
  const f = cachedSeries(useFixture(), film, [])
  using cache = new DatabaseSync(join(f.root, 'filmes-cache.sqlite'))
  cache.exec('DELETE FROM respostas')
  const answer = Promise.withResolvers<Response>()
  let asked = 0
  const slow: typeof fetch = () => {
    asked++
    return answer.promise
  }
  const took = Effect.map(
    Effect.timed(playedLanguages(film)),
    ([time, { languages, guessed }]) => ({
      waited: Duration.toMillis(time) > 1000,
      languages: guessed ? undefined : languages,
    }),
  )
  const plays = Effect.gen(function* () {
    const first = yield* took
    const second = yield* took
    answer.resolve(
      Response.json({ movie_results: [{ id: 5, original_language: 'ko' }] }),
    )
    yield* Effect.sleep(200)
    return [first, second, yield* took]
  }).pipe(Effect.provideService(Fetch, slow))
  expect(await f.ok(plays, { FILMES_TMDB_CHAVE: 'key' })).toEqual([
    { waited: true, languages: undefined },
    { waited: false, languages: undefined },
    { waited: false, languages: ['ko'] },
  ])
  expect(asked).toBe(1)
})

test('a read that failed is not asked for again for some minutes (#6130)', async () => {
  let asked = 0
  const read = Effect.sync(() => ({ value: ++asked, complete: asked > 1 }))
  const wait = Effect.flatMap(BackgroundReads, (reads) =>
    reads.waitOnce('one', '1 second', read),
  )
  const answers = Effect.gen(function* () {
    const early = [yield* wait, yield* wait]
    yield* TestClock.adjust('6 minutes')
    return [...early, yield* wait]
  }).pipe(Effect.provide([BackgroundReads.layer, TestClock.layer()]))
  expect(await Effect.runPromise(answers)).toEqual([
    { value: 1, complete: false },
    undefined,
    { value: 2, complete: true },
  ])
})

test("a title's length is the film's or the episode's own, never the show's (#5448)", async () => {
  const f = useFixture()
  const length = (film: string, season?: number, episode?: number) =>
    f.ok(titleLength({ film, season, episode }))
  expect(await length('tt9000102')).toBe(98 * 60_000)
  expect(await length('tt9050701', 1, 2)).toBe(46 * 60_000)
  expect(await length('tt9050701')).toBeUndefined()
  expect(await length('tt9050701', 1, 99)).toBeUndefined()
  expect(await length('tt9999999')).toBeUndefined()
})

test.each([
  {
    name: 'matching lookup',
    results: [{ id: 71, original_language: 'it' }],
    expected: ['it'],
  },
  {
    name: 'another IMDb id',
    results: [{ id: 71, original_language: 'en', imdb_id: 'tt9050702' }],
  },
  {
    name: 'ambiguous results',
    results: [
      { id: 71, original_language: 'en' },
      { id: 72, original_language: 'it' },
    ],
  },
  {
    name: 'movie',
    results: [{ id: 71, original_language: 'en', media_type: 'movie' }],
  },
  {
    name: 'another external id',
    results: [
      {
        id: 71,
        original_language: 'en',
        external_ids: { imdb_id: 'tt9050702' },
      },
    ],
  },
  { name: 'missing result', results: [] },
  {
    name: 'matching detail',
    results: [{ id: 71 }],
    detail: { id: 71, original_language: 'it' },
    expected: ['it'],
  },
  {
    name: 'unrelated detail',
    results: [{ id: 71 }],
    detail: { id: 72, original_language: 'it' },
  },
])(
  'a series without catalog languages uses only an unambiguous TMDB identity: $name',
  async ({ results, detail, expected }) => {
    const film = 'tt9050701'
    const f = cachedSeries(useFixture(), film, results, detail)
    expect(await f.ok(originalLanguages(film))).toEqual(expected ?? [])
  },
)

test('Finder TV: one dated viewing per selected member, ratings can arrive later and retries keep them', async () => {
  const { f, token, film, watched } = await viewingFixture(useFixture())
  const both = [{ person: 'iara' }, { person: 'bruno' }]
  for (const invalid of [{ person: 'vera' }, { person: 'bruno', rating: 11 }]) {
    await refuses(f.run(tvWatched(token, film, [{ person: 'iara' }, invalid])))
    expect(await watched('iara')).toHaveLength(0)
  }
  await f.ok(tvWatched(token, film, both))
  await f.ok(tvWatched(token, film, [{ person: 'bruno', rating: 9 }]))
  await f.ok(tvWatched(token, film, both))
  const viewing = { film, watched: FIXTURE_TODAY }
  expect(await watched('bruno')).toMatchObject([{ ...viewing, rating: 4.5 }])
  expect(await watched('iara')).toMatchObject([{ ...viewing, rating: null }])
  expect(await watched('teo')).toHaveLength(0)
})

test('Finder TV: a queued report keeps the day it was watched, up to 7 days back, and a later Nota on that day updates it', async () => {
  const { f, film, watched, report } = await viewingFixture(useFixture())
  const outside = ['2026-11-21', '2026-11-12']
  const invalid = ['2026-11-19T22:00', '19/11/2026', '2026-11-31']
  for (const day of [...outside, ...invalid])
    expect((await errorOf(f.run(report(day))))?.code).toBe('invalid_usage')
  expect(await watched()).toHaveLength(0)
  const day = '2026-11-19'
  expect(await f.ok(report(day))).toEqual({ film, watched: day })
  await f.ok(report(day, 8))
  await f.ok(report('2026-11-13'))
  expect(await watched()).toMatchObject([
    { film, watched: '2026-11-19', rating: 4 },
    { film, watched: '2026-11-13', rating: null },
  ])
})

test('removing a viewer invalidates the selection without revoking the TV', async () => {
  const { f, token, film, watched } = await viewingFixture(useFixture())
  const group = ['bruno', 'iara']
  const viewers = group.map((person) => ({ person }))
  const saved = await f.ok(tvPosition(token, group, film, 500, [0, 0]))
  await asBruno(f, removeHouseholdMember(member))
  for (const result of [
    await f.run(playbackCredential(CASA, group, token)),
    await f.run(tvPosition(token, group, film)),
    await f.run(tvPosition(token, group, film, 900, saved.revisions)),
    await f.run(tvWatched(token, film, viewers)),
  ])
    expect(result.output).toMatchObject({ error: { code: 'invalid_usage' } })
  for (const person of group) expect(await watched(person)).toHaveLength(0)
  await asBruno(f, addHouseholdMember(member))
  expect(await f.ok(tvPosition(token, group, film))).toEqual(saved)
})

test('poster progress follows the newest save even after rewinding or finishing', async () => {
  const { f, film } = await viewingFixture(useFixture())
  const path = 'people/bruno.md'
  const original = f.docs.read(path)
  const save = (position: number) =>
    f.docs.write(
      path,
      original.replace(
        '---',
        `---
playback_positions:
  - { film: ${film}, household: ${CASA}, position: ${position}, duration: 100000 }
  - { film: ${film}, household: ${CASA}, position: 80000, duration: 100000 }`,
      ),
    )
  save(49000)
  expect(await asBruno(f, playbackPositions())).toMatchObject({
    [film]: { fraction: 0.49 },
  })
  save(0)
  expect(await asBruno(f, playbackPositions())).toEqual({})
  // Past its length, the poster has no bar: a fraction is only strictly between 0 and 1.
  save(120_000)
  expect(
    (await asBruno(f, playbackPositions()))[film]?.fraction,
  ).toBeUndefined()
})

test('playback position follows the group and rejects replay after completion', async () => {
  const { f, token, film, watched } = await viewingFixture(useFixture())
  const { deviceToken: tv } = await f.ok(pairTv(CASA, true), {}, AS_BRUNO)
  const position = () => asBruno(f, playbackPositions(film))
  await refuses(f.run(tvPosition(tv, ['vera'], film, 1000, [0])))
  await f.ok(tvPosition(token, both, film, 1000, [0, 0]))
  expect((await f.ok(tvPosition(tv, both, film))).position).toBe(1000)
  await f.ok(tvPosition(tv, ['bruno'], film, 0, [1]))
  expect(await position()).toEqual({})
  await f.ok(tvPosition(tv, ['bruno'], film, 900, [2]))
  expect(await asBruno(f, playbackPositions())).toMatchObject({
    [film]: { household: CASA, position: 900, fraction: 900 / 7_560_000 },
  })
  await f.ok(
    tvPosition(tv, ['bruno'], 'tt9000104', 49_000, [0], '', 'bruno', 100_000),
  )
  expect(await asBruno(f, playbackPositions())).toMatchObject({
    [film]: { position: 900 },
    tt9000104: { fraction: 0.49 },
  })
  expect(await f.ok(playbackPositions(), {}, AS_VERA)).toEqual({})
  await f.ok(tvPosition(tv, ['bruno'], film, 0, [3]))
  await f.ok(tvWatched(token, film, [{ person: 'bruno', rating: 8 }]))
  await refuses(f.run(tvPosition(token, both, film, 1000, [0, 0])))
  expect(await position()).toEqual({})
  expect((await f.ok(tvShelves(tv, 'iara'))).unfinished).toHaveLength(1)
  expect(await watched('bruno')).toMatchObject([{ film, rating: 4 }])
})

test('Continuar assistindo keeps the length she played, Remover hides a title until she plays it again, and a series comes from her episodes', async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const length = 5_400_000
  const play = (position: number, revision: number, duration?: number) =>
    tvPosition(
      token,
      ['iara'],
      film,
      position,
      [revision],
      '',
      'iara',
      duration,
    )
  const unfinished = async () =>
    (await f.ok(tvShelves(token, 'iara'))).unfinished
  await refuses(f.run(play(1000, 0, 0)))
  await f.ok(play(2_400_000, 0, length))
  expect(await unfinished()).toMatchObject([
    { id: film, position: 2_400_000, lengthMs: length },
  ])
  await f.ok(dismissPlayback(token, 'iara', film))
  expect((await unfinished()).find((t) => t.id === film)).toMatchObject({
    dismissed: true,
    position: 2_400_000,
  })
  await f.ok(play(2_500_000, 1, length))
  expect((await unfinished()).find((t) => t.id === film)).toMatchObject({
    position: 2_500_000,
  })
  await f.ok(
    markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
  )
  expect((await unfinished()).find((t) => t.id === VILA)).toMatchObject({
    episode: { code: 'T1E2' },
  })
  await f.ok(dismissPlayback(token, 'iara', VILA))
  expect((await unfinished()).find((t) => t.id === VILA)).toMatchObject({
    dismissed: true,
  })
})

test('a lost group receipt cannot displace another viewer even at the same position', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const group = ['bruno', 'iara']
  const target = { episode: 'tt9050713', season: 2, number: 1 }
  const write = (device = token) =>
    tvPosition(
      device,
      group,
      VILA,
      219000,
      [0, 0],
      target,
      'bruno',
      1800000,
      'receipt',
    )
  const saved = await f.ok(write())
  expect(await f.ok(write())).toEqual(saved)
  const other = await asBruno(f, pairTv(CASA))
  await refuses(f.run(write(other.deviceToken)))
  await f.ok(tvPosition(token, ['iara'], VILA, 219000, [1], target))
  await refuses(f.run(write()))
  await refuses(f.run(tvPosition(token, group, VILA, 345000, [1, 1], target)))
  expect(
    await f.ok(tvPosition(token, group, VILA, undefined, undefined, target)),
  ).toMatchObject({
    position: 219000,
    revisions: [1, 2],
  })
})

test('Finder TV: a series in Continuar has the pictures its page brought (#3178, #3959)', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
  await f.ok(
    markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
  )
  const resumed = async () =>
    (await f.ok(tvShelves(token, 'iara'), tmdb)).unfinished.find(
      (title) => title.id === VILA,
    )
  // The home asks TMDB for no series' image of its own.
  expect(await resumed()).not.toHaveProperty('backdrop')
  await f.ok(filmPage({ id: VILA }), tmdb)
  expect(await resumed()).toMatchObject({
    backdrop: 'https://image.tmdb.org/t/p/w1280/vIlAfUnDo.jpg',
    logo: 'https://image.tmdb.org/t/p/w500/vIlAlOgO.png',
  })
})

test('Finder TV: a series in Continuar has the picture of her Episódio once its season was read, and never of another one (#3962)', async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
  const stopAt = (episode: string, number: number, revision: number) =>
    f.ok(
      tvPosition(token, ['iara'], VILA, 600_000, [revision], {
        episode,
        season: 2,
        number,
      }),
    )
  const home = () => f.ok(tvShelves(token, 'iara'), tmdb)
  const resumed = async (id = VILA) =>
    (await home()).unfinished.find((title) => title.id === id)
  const asked = () =>
    cacheRows(join(f.root, 'filmes-cache.sqlite')).map((row) => row['chave'])
  await stopAt('tt9050713', 1, 0)
  await home()
  const before = asked()
  expect(await resumed()).not.toHaveProperty('scene')
  // The home asks for no picture: it has the ones another page brought.
  expect(
    before.filter((key) => /^(extras-tv|temporada)-9501\b/.test(String(key))),
  ).toEqual([])
  expect(asked()).toEqual(before)
  await f.ok(filmPage({ id: VILA }), tmdb)
  await f.ok(seasonPreviews(VILA, 2), tmdb)
  const kept = asked()
  expect(await resumed()).toMatchObject({
    scene: 'https://image.tmdb.org/t/p/w780/winter.jpg',
    episode: { code: 'T2E1' },
  })
  // Nobody sees an episode's picture or name while one of them hides
  // spoilers and has not seen it (#4224).
  const hide = (person: string, hideSpoilers: boolean) =>
    f.ok(
      audioProfileSet({
        person,
        profile: { ...DEFAULT_AUDIO_PROFILE, hideSpoilers },
      }),
    )
  const together = async () =>
    (
      await f.ok(tvShelves(token, 'iara', undefined, ['iara', 'bruno']), tmdb)
    ).unfinished.find((title) => title.id === VILA)
  for (const [person, card] of [
    ['iara', resumed],
    ['bruno', together],
  ] as const) {
    await hide(person, true)
    expect(await card()).toMatchObject({
      backdrop: 'https://image.tmdb.org/t/p/w1280/vIlAfUnDo.jpg',
      episode: { code: 'T2E1', title: '', hidden: true },
    })
    expect(await card()).not.toHaveProperty('scene')
    await hide(person, false)
    expect(await card()).toHaveProperty('scene')
  }
  // The second has no picture: the title's stays, not the first one's.
  await stopAt('tt9050714', 2, 1)
  const second = await resumed()
  expect(second).toMatchObject({
    backdrop: 'https://image.tmdb.org/t/p/w1280/vIlAfUnDo.jpg',
    episode: { code: 'T2E2' },
  })
  expect(second).not.toHaveProperty('scene')
  await f.ok(tvPosition(token, ['iara'], film, 1000, [0]))
  expect(await resumed(film)).not.toHaveProperty('scene')
  expect(asked()).toEqual(kept)
})

test("Finder TV: a film's logo comes with its wide image, and a database from before it has the image alone (#3959)", async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  await f.ok(tvPosition(token, ['iara'], film, 1000, [0], '', 'iara'))
  const kept = {
    cast: [],
    certificationBr: null,
    backdrop: 'https://image.test/wide.jpg',
    alternativeTitlesBr: [],
  }
  const resumed = async (extras: object) => {
    {
      using db = new DatabaseSync(f.database)
      db.prepare(
        'INSERT OR REPLACE INTO tmdb_extras (filme_id, json) VALUES (?, ?)',
      ).run(film, JSON.stringify(extras))
    }
    const { unfinished } = await f.ok(tvShelves(token, 'iara'))
    return unfinished.find((title) => title.id === film)
  }
  const old = await resumed(kept)
  expect(old).toMatchObject({ backdrop: kept.backdrop })
  expect(old).not.toHaveProperty('logo')
  const logo = 'https://image.test/logo.png'
  expect(await resumed({ ...kept, logo })).toMatchObject({
    backdrop: kept.backdrop,
    logo,
  })
})

test('a logo gives way to the typed title when the main name she chose is another (#4183)', async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  await f.ok(tvPosition(token, ['iara'], film, 1000, [0], '', 'iara'))
  const logo = 'https://image.test/logo.png'
  const extras = {
    cast: [],
    certificationBr: null,
    backdrop: 'https://image.test/wide.jpg',
    logo,
    alternativeTitlesBr: [],
  }
  const write = (original: string) => {
    using db = new DatabaseSync(f.database)
    db.prepare(
      'INSERT OR REPLACE INTO tmdb_extras (filme_id, json) VALUES (?, ?)',
    ).run(film, JSON.stringify(extras))
    db.prepare(
      'UPDATE filmes SET titulo_br = ?, titulo_original = ? WHERE id = ?',
    ).run('Ataque dos Titãs', original, film)
  }
  const logos = async () => {
    const { unfinished } = await f.ok(
      tvShelves(token, 'iara'),
      {},
      { reader: 'iara' },
    )
    const page = await f.ok(
      filmPage({ id: film, viewer: 'iara' }),
      {},
      { owner: 'iara' },
    )
    return [
      unfinished.find((title) => title.id === film)?.logo,
      page.details.logo,
    ]
  }
  write('Shingeki no Kyojin')
  expect(await logos()).toEqual([logo, logo])
  await f.ok(
    titleNamesSet({
      person: 'iara',
      titleNames: { main: 'original', second: 'automatic' },
    }),
    {},
    { owner: 'iara' },
  )
  expect(await logos()).toEqual([undefined, null])
  // A title whose original name is the Brazilian one still says it.
  write('Ataque dos titas')
  expect(await logos()).toEqual([logo, logo])
})

test("the web home's Continuar assistindo is the TV's: the same titles, with the length she played, Remover and her series", async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const play = (id: string, position: number) =>
    tvPosition(token, ['bruno'], id, position, [0], '', 'bruno', 6_000_000)
  await f.ok(play(film, 2_400_000))
  await f.ok(play('tt9000302', 60_000))
  await f.ok(play('tt9000303', 3_000_000))
  await f.ok(dismissPlayback(token, 'bruno', 'tt9000303'))
  await f.ok(
    markEpisodes({ person: 'bruno', show: VILA, episodes: ['tt9050711'] }),
  )
  const tv = (await f.ok(tvShelves(token, 'bruno'))).unfinished
  const web = await f.ok(unfinishedFilms(), {}, AS_BRUNO)
  // The TV's carry the backdrop besides.
  expect(tv.filter((t) => !t.dismissed)).toMatchObject(web)
  expect(web).toMatchObject([
    { id: 'tt9000302', position: 60_000, lengthMs: 6_000_000 },
    { id: film, position: 2_400_000, lengthMs: 6_000_000, year: 2017 },
    { id: VILA, kind: 'show', episode: { code: 'T1E2' } },
  ])
})

test("Remover on the web is the TV's: her signed-in removal hides the title from both rows, preserves the poster bar and position, and playing brings it back", async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const play = (position: number, revision: number) =>
    tvPosition(
      token,
      ['bruno'],
      film,
      position,
      [revision],
      '',
      'bruno',
      6_000_000,
    )
  await f.ok(play(2_400_000, 0))
  await refuses(f.run(dismissPlayback(casa, 'iara', film), {}, AS_BRUNO))
  await f.ok(dismissPlayback(casa, 'bruno', film), {}, AS_BRUNO)
  const tv = (await f.ok(tvShelves(token, 'bruno'))).unfinished
  const row = await f.ok(unfinishedFilms(), {}, AS_BRUNO)
  expect(tv.find((t) => t.id === film)).toMatchObject({ dismissed: true })
  expect(row.find((t) => t.id === film)).toBeUndefined()
  expect(await f.ok(playbackPositions(film), {}, AS_BRUNO)).toMatchObject({
    [film]: { position: 2_400_000, fraction: 0.4 },
  })
  for (const access of [token, casa]) {
    const read = await f.ok(tvPosition(access, ['bruno'], film), {}, AS_BRUNO)
    expect(read).toMatchObject({ position: 2_400_000, revisions: [1] })
  }
  await f.ok(play(60_000, 1))
  const back = await f.ok(unfinishedFilms(), {}, AS_BRUNO)
  expect(back.find((t) => t.id === film)).toMatchObject({ position: 60_000 })
})

test('a hidden series resumes the same episode on another client', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const episode = { episode: 'tt9050711', season: 1, number: 1 }
  await f.ok(tvPosition(token, ['iara'], VILA, 600_000, [0], episode))
  await f.ok(dismissPlayback(token, 'iara', VILA))
  expect(
    await f.ok(
      tvPosition(token, ['iara'], VILA, undefined, undefined, episode),
    ),
  ).toMatchObject({ position: 600_000, revisions: [1] })
  const { unfinished } = await f.ok(tvShelves(token, 'iara'))
  expect(unfinished.find((t) => t.id === VILA)).toMatchObject({
    position: 600_000,
    dismissed: true,
    episode: { code: 'T1E1' },
  })
})

test('completion fences delayed pauses, and stale completion and history retries preserve replay', async () => {
  const { f, token, film, watched, report } = await viewingFixture(useFixture())
  const progress = (position?: number, revision = 0) =>
    tvPosition(token, ['iara'], film, position, [revision])
  await f.ok(progress(0))
  await f.ok(report())
  await refuses(f.run(progress(500)))
  const { revisions } = await f.ok(progress())
  await f.ok(progress(8000, revisions[0]))
  await refuses(f.run(progress(0, revisions[0])))
  await f.ok(report())
  for (const day of ['2026-11-19', FIXTURE_TODAY]) {
    await f.ok(report(day, 8))
    const entry = { film, watched: day, rating: 4 }
    expect(await watched()).toContainEqual(expect.objectContaining(entry))
    const replay = { film, position: 8000, revisions: [2] }
    expect(await f.ok(progress())).toEqual(replay)
  }
})

const target = { episode: 'tt9050712', season: 1, number: 2 }
test('episode position follows each viewer across devices and seasons', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const bruno = ['bruno']
  const next = { episode: 'tt9050713', season: 2, number: 1 }
  const titles = new Map([[VILA, new Set(['T2E1', 'T1E2', 'T8E1'])]])
  const cast = await f.ok(castTitles(CASA, ['teo'], token, () => titles))
  expect(cast.map((t) => t.item)).toMatchObject([target, next])
  const group = (ms?: number, rev?: number[]) =>
    tvPosition(token, both, VILA, ms, rev, target, 'iara')
  await f.ok(tvPosition(token, bruno, VILA, 12000, [0], target))
  expect((await asBruno(f, playbackPositions(VILA)))[VILA]).toMatchObject({
    episode: target.episode,
    position: 12000,
  })
  expect((await f.ok(group())).position).toBe(0)
  await f.ok(tvPosition(token, ['iara'], VILA, 34000, [0], target))
  expect((await f.ok(group())).position).toBe(34000)
  await f.ok(tvPosition(token, ['iara'], VILA, 56000, [1], next))
  // She left this one for another, and it keeps her place (#3993).
  expect(await f.ok(group())).toMatchObject({
    position: 34000,
    revisions: [1, 2],
  })
  await refuses(f.run(group(41234, [2, 1])))
  const read = tvPosition(casa, bruno, VILA, undefined, undefined, target)
  await f.ok(group(41234, [1, 2]))
  const point = { position: 41234, revisions: [2] }
  expect(await asBruno(f, read)).toMatchObject(point)
  const shelf = async (person: string) =>
    (await f.ok(tvShelves(token, person))).unfinished
  const paused = [{ id: VILA, episode: target, position: 41234 }]
  expect(await shelf('iara')).toMatchObject(paused)
  const done = { ...target, completed: true }
  const finish = tvPosition(token, bruno, VILA, 0, [2], done)
  await f.ok(finish)
  await refuses(f.run(finish))
  await refuses(f.run(group(15000, [2, 3])))
  expect(await shelf('iara')).toMatchObject(paused)
  expect(await shelf('bruno')).toMatchObject([{ episode: next, position: 0 }])
  const finale = { ...done, episode: 'tt9050715', season: 3, number: 1 }
  await f.ok(tvPosition(token, bruno, VILA, 0, [3], finale))
  expect(await shelf('bruno')).toEqual([])
})

test('each episode keeps its own place (#3993), with one card for the series on the last she played', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const first = { episode: 'tt9050711', season: 1, number: 1 }
  const play = (episode: object, position?: number, revision = 0) =>
    f.ok(
      tvPosition(
        token,
        ['iara'],
        VILA,
        position,
        [revision],
        episode as typeof first,
        'iara',
        position ? 3_000_000 : undefined,
      ),
    )
  const card = async () =>
    (await f.ok(tvShelves(token, 'iara'))).unfinished.filter(
      (t) => t.id === VILA,
    )
  // As the server wrote it before the change: the place of the episode it names.
  const file = 'people/iara.md'
  f.docs.write(
    file,
    f.docs.read(file).replace(
      '---',
      `---
playback_positions:
  - { film: ${VILA}, household: ${CASA}, position: 537000, revision: 4, at: 5, episode: tt9050711 }`,
    ),
  )
  expect(await play(first)).toMatchObject({ position: 537_000, revisions: [4] })
  await play(target, 60_000, 4)
  expect(await play(first)).toMatchObject({ position: 537_000, revisions: [5] })
  expect(await play(target)).toMatchObject({ position: 60_000 })
  expect(await card()).toMatchObject([{ episode: target, position: 60_000 }])
  // The save from before the switch is late, and changes neither.
  await refuses(
    f.run(tvPosition(token, ['iara'], VILA, 1000, [4], first, 'iara')),
  )
  await play(first, 600_000, 5)
  expect(await play(target)).toMatchObject({ position: 60_000 })
  // Someone else of the Casa has her own places.
  const his = tvPosition(token, ['bruno'], VILA, undefined, undefined, first)
  expect(await f.ok(his)).toMatchObject({ position: 0, revisions: [0] })
  // Finished, it starts over, and the next goes on from its place.
  await f.ok(
    tvPosition(token, ['iara'], VILA, 0, [6], { ...first, completed: true }),
  )
  expect(await play(first)).toMatchObject({ position: 0 })
  expect(await card()).toMatchObject([
    { episode: target, position: 60_000, lengthMs: 3_000_000 },
  ])
  // Removed from Continuar assistindo, the series keeps them all.
  await f.ok(dismissPlayback(token, 'iara', VILA))
  expect(await play(target)).toMatchObject({ position: 60_000 })
})

test.each([false, true])(
  'incompatible episode playback preserves the pause and revision (completed=%s)',
  async (completed) => {
    const { f, token } = await viewingFixture(useFixture())
    const target = { episode: 'tt9050711', season: 1, number: 1 }
    const db = new DatabaseSync(f.database)
    db.prepare('UPDATE episodios SET duracao_min = 58 WHERE id = ?').run(
      target.episode,
    )
    db.close()
    const play = (position?: number, duration?: number, revision = 1) =>
      f.ok(
        tvPosition(
          token,
          ['iara'],
          VILA,
          position,
          [revision],
          { ...target, completed: position === 0 && completed },
          'iara',
          duration,
        ),
      )
    const saved = await play(600_000, undefined, 0)
    expect(saved).toMatchObject({ position: 600_000, revisions: [1] })
    const position = completed ? 0 : 45_000
    expect(await play(position, 120_000)).toEqual(saved)
    expect(await play(position, 347_000)).toEqual(saved)
    expect(await play()).toEqual(saved)
    expect(await play(position, 348_000)).toMatchObject({
      position,
      revisions: [2],
    })
  },
)

test('a file far shorter than the title ends without marking the episode watched (#5130)', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const done = {
    episode: 'tt9050711',
    season: 1,
    number: 1,
    completed: true,
  }
  const end = (length: number, revision: number) =>
    f.ok(tvPosition(token, ['iara'], VILA, 0, [revision], done, 'iara', length))
  const watched = async () =>
    (await f.ok(episodeHistory('iara')))
      .filter(({ show }) => show === VILA)
      .flatMap(({ seasons }) => seasons.flatMap((one) => one.episodes)).length
  const before = await watched()
  expect(await end(60_000, 0)).toMatchObject({ position: 0, revisions: [0] })
  expect(await watched()).toBe(before)
  await end(2_700_000, 0)
  expect(await watched()).toBe(before + 1)
})

test.each([
  ['its own length', 22, 60_000, 22 * 60_000],
  ['a short episode', 1, 5_000, 60_000],
  ['90 s with no length of its own', null, 89_000, 91_000],
])(
  'an episode ends by %s, never by the length of its whole show (#5162)',
  async (_, own, notice, whole) => {
    const { f, token } = await viewingFixture(useFixture())
    const db = new DatabaseSync(f.database)
    db.prepare('UPDATE filmes SET duracao_min = 522 WHERE id = ?').run(VILA)
    const episode = 'tt9050711'
    db.prepare('UPDATE episodios SET duracao_min = ? WHERE id = ?').run(
      own,
      episode,
    )
    db.close()
    const done = { episode, season: 1, number: 1, completed: true }
    const end = async (length: number, revision: number) => {
      await f.ok(
        tvPosition(token, ['iara'], VILA, 0, [revision], done, 'iara', length),
      )
      const history = await f.ok(episodeHistory('iara'))
      return JSON.stringify(history).split(`"${episode}"`).length - 1
    }
    const before = await end(notice, 0)
    expect(await end(whole, own === null ? 1 : 0)).toBe(before + 1)
  },
)

const day = '2026-10-01'
const at = Date.parse(day + 'T17:00Z')
const viewer = { person: 'iara', day }
const offline = (film: string) => ({ ...viewer, film, id: crypto.randomUUID() })

test('after a replay the latest pause wins even if an older pause syncs last', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const first = { episode: 'tt9050711', season: 1, number: 1 }
  const latest = { episode: 'tt9050713', season: 2, number: 1 }
  await f.ok(
    tvSync(token, {
      ...offline(VILA),
      target: first,
      position: 0,
      completed: true,
      at: at + 9000,
    }),
  )
  await f.ok(
    tvSync(token, {
      ...offline(VILA),
      target: latest,
      position: 42_000,
      at: at + 5000,
    }),
  )
  await f.ok(
    tvSync(token, {
      ...offline(VILA),
      target,
      position: 17_000,
      at,
    }),
  )
  const { unfinished } = await f.ok(tvShelves(token, 'iara'))
  expect(unfinished).toMatchObject([
    { id: VILA, episode: latest, position: 42_000 },
  ])
})

test('an episode watched offline before the last one changes its own place alone (#3993)', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const first = { episode: 'tt9050711', season: 1, number: 1 }
  const sync = (target: typeof first, position: number, after: number) =>
    f.ok(tvSync(token, { ...offline(VILA), target, position, at: at + after }))
  const read = async (target: typeof first) =>
    await f.ok(tvPosition(token, ['iara'], VILA, undefined, undefined, target))
  await sync(target, 60_000, 9000)
  await sync(first, 30_000, 5000)
  await sync(first, 10_000, 1000)
  // One she finished starts over, whatever comes late from before that.
  const third = { episode: 'tt9050713', season: 2, number: 1 }
  const finished = { target: third, position: 0, completed: true }
  await f.ok(tvSync(token, { ...offline(VILA), ...finished, at: at + 7000 }))
  await sync(third, 20_000, 3000)
  expect(await read(third)).toMatchObject({ position: 0 })
  expect(await read(first)).toMatchObject({ position: 30_000, revisions: [1] })
  expect(await read(target)).toMatchObject({ position: 60_000 })
  const { unfinished } = await f.ok(tvShelves(token, 'iara'))
  expect(unfinished).toMatchObject([{ episode: target, position: 60_000 }])
  expect(unfinished[0]?.places).toEqual({ [first.episode]: 30_000 })
  // The last one finished here, and its own late pause after the next began.
  const done = { ...target, completed: true }
  await f.ok(tvPosition(token, ['iara'], VILA, 0, [1], done))
  await f.ok(tvPosition(token, ['iara'], VILA, 5000, [2], third))
  await sync(target, 50_000, 9500)
  expect(await read(target)).toMatchObject({ position: 0 })
})

test.each([true, false])(
  'offline progress follows viewing time, phone first %s',
  async (first) => {
    const { f, token, film, watched } = await viewingFixture(useFixture())
    const { deviceToken: tv } = await asBruno(f, pairTv(CASA))
    const event = { ...offline(film), at, position: 8000 }
    const latest = { ...offline(film), at: at + 5000, position: 300 }
    const a = tvSync(token, event)
    const b = tvSync(tv, latest)
    for (const op of first ? [a, b, a] : [b, a, b]) await f.ok(op)
    const done = { completed: true, position: 0, rating: 8 }
    const report = tvSync(token, { ...offline(film), ...done })
    await f.ok(report)
    await f.ok(tvSync(token, { ...offline(film), ...done, rating: 9, at: 1 }))
    await f.ok(report)
    expect(await watched()).toMatchObject([{ film, watched: day, rating: 4.5 }])
    const read = tvPosition(tv, [event.person], film)
    const saved = await f.ok(read, { FILMES_MAINTENANCE: '1' })
    expect(saved).toMatchObject({ position: 300, revisions: [first ? 2 : 1] })
  },
)
test('only newer offline playback restores a hidden series', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const play = (time: number) =>
    f.ok(tvSync(token, { ...offline(VILA), at: time, target, position: 8900 }))
  const shelf = async () => (await f.ok(tvShelves(token, 'iara'))).unfinished
  await play(at)
  await f.ok(
    Effect.gen(function* () {
      yield* TestClock.setTime(at + 500)
      yield* dismissPlayback(token, 'iara', VILA)
    }).pipe(Effect.provide(TestClock.layer())),
  )
  await play(at - 1000)
  expect(await shelf()).toMatchObject([{ id: VILA, dismissed: true }])
  await play(at + 250)
  expect(await shelf()).toMatchObject([{ id: VILA, dismissed: true }])
  const read = tvPosition(token, ['iara'], VILA, undefined, undefined, target)
  expect(await f.ok(read)).toMatchObject({ revisions: [2] })
  await play(at + 500)
  expect(await shelf()).toMatchObject([{ id: VILA, dismissed: true }])
  await play(at + 1000)
  const resumed = await shelf()
  expect(resumed).toMatchObject([{ id: VILA, episode: target, position: 8900 }])
  expect(resumed[0]?.dismissed).toBeFalsy()
})

test('offline episode advances once and its receipt survives catalog removal', async () => {
  const { f, token, film: movie } = await viewingFixture(useFixture())
  const { deviceToken: tv } = await asBruno(f, pairTv(CASA))
  const person = 'iara'
  const pause = { ...offline(VILA), at, target, position: 8900 }
  await f.ok(tvSync(token, pause))
  const shelf = async () => (await f.ok(tvShelves(tv, person))).unfinished
  expect(await shelf()).toMatchObject([{ episode: target, position: 8900 }])
  const end = { target, position: 0, completed: true, rating: 8, at: at + 9000 }
  const done = tvSync(token, { ...offline(VILA), ...end })
  await f.ok(done)
  await f.ok(done)
  const episode = { episode: 'tt9050713' }
  expect(await shelf()).toMatchObject([{ episode, position: 0 }])
  const { shows } = await f.ok(progress({ person }))
  expect(shows).toMatchObject([{ show: VILA, date: day, watched: 1 }])
  using db = new DatabaseSync(f.database)
  db.prepare('DELETE FROM episodios WHERE id=?').run(target.episode)
  await f.ok(done)
  await refuses(f.run(tvSync(token, { ...offline(VILA), ...end })))
  await f.ok(tvSync(token, { ...offline(movie), position: 300, at }))
  expect((await f.ok(tvPosition(token, [person], movie))).position).toBe(300)
})

test.each(['older first', 'newer first', 'TV', 'history'])(
  'offline ratings follow viewing time after %s',
  async (order) => {
    const { f, token, film, watched, report } =
      await viewingFixture(useFixture())
    const day = FIXTURE_TODAY
    const now = Date.parse(day + 'T15:00Z')
    const person = 'iara'
    const sync = async (rating: number, at?: number) => {
      const done = { day, position: 0, completed: true, rating, at }
      await f.ok(tvSync(token, { ...offline(film), ...done }))
      await f.ok(tvSync(token, { ...offline(VILA), target, ...done }))
    }
    const older = () => sync(3, Date.parse(day + 'T10:00Z'))
    if (order === 'older first') await older()
    if (order === 'TV' || order === 'history') {
      await sync(4, now - 21600000)
      const edit = { person, kind: 'seen', id: film, rating: '9/10' } as const
      const mark = { person, show: VILA, episodes: [target.episode], rating: 9 }
      await f.ok(
        Effect.gen(function* () {
          yield* TestClock.setTime(now)
          if (order === 'TV') yield* report(day, 9)
          else yield* personEdit(edit)
          yield* markEpisodes(mark)
        }).pipe(Effect.provide(TestClock.layer())),
      )
    } else await sync(9, now)
    if (order !== 'older first') await older()
    await sync(2)
    await sync(1, now)
    const check = async (score: number) => {
      const entry = { watched: day, rating: score / 2 }
      expect.soft(await watched()).toMatchObject([entry])
      const history = f.docs.read('episodes/iara.md')
      expect.soft(history).toContain('(tt9050712) · nota ' + score)
    }
    await check(9)
    await sync(7, now + 1000)
    await check(7)
  },
)

test('the public season has the recorded synopsis and a catalog fallback', async () => {
  const f = useFixture()
  const result = await f.ok(seasonPreviews(VILA, 2), {
    FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
    FILMES_TMDB_CHAVE: 'fixture',
  })
  expect(result.episodes).toMatchObject([
    { episode: 'tt9050713', synopsis: 'A vila enfrenta uma tempestade.' },
    { episode: 'tt9050714', title: 'O Farol' },
  ])
})

test('phone episodes match the recorded season and retain titles without translated details', async () => {
  const f = useFixture()
  const { deviceToken } = await asBruno(f, pairTv(CASA))
  const list = (season: number) =>
    f.ok(tvEpisodes(deviceToken, 'iara', VILA, season), {
      FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
      FILMES_TMDB_CHAVE: 'fixture',
    })
  const { episodes } = await list(2)
  expect(episodes).toMatchObject([
    {
      episode: 'tt9050713',
      title: 'O inverno chega',
      still: 'https://image.tmdb.org/t/p/w780/winter.jpg',
      synopsis: 'A vila enfrenta uma tempestade.',
    },
    { episode: 'tt9050714', title: 'O Farol' },
  ])
  expect(episodes[1]).not.toHaveProperty('synopsis')
  expect(episodes[1]).not.toHaveProperty('still')
  expect((await list(3)).episodes).toMatchObject([
    { episode: 'tt9050715', title: 'Despedida' },
  ])
})

test('a season says how long each episode is', async () => {
  const f = useFixture()
  expect((await f.ok(seasonPreviews(VILA, 1))).episodes).toMatchObject([
    { code: 'T1E1', runtime: 44 },
    { code: 'T1E2', runtime: 46 },
  ])
})

test('a fresh engine recovers the exact mark, and a replay after undo cannot remove a later watch', async () => {
  const f = useFixture()
  const person = 'iara'
  const show = VILA
  await f.ok(markEpisodes({ person, show, upTo: 'tt9050711' }))
  const receipt = 'a'.repeat(64)
  const mark = () =>
    f.ok(markEpisodes({ person, show, upTo: 'tt9050713', receipt }), {})
  await mark()
  const episodes = (await mark()).marked.map((e) => e.episode)
  expect(episodes).toEqual(['tt9050712', 'tt9050713'])
  const undo = () => f.ok(unmarkEpisodes({ person, episodes, receipt }), {})
  expect((await undo()).removed).toEqual(episodes)
  await f.ok(markEpisodes({ person, show, upTo: 'tt9050712' }))
  expect((await undo()).removed).toEqual([])
  expect((await mark()).marked).toEqual([])
  expect(
    (await f.ok(markEpisodes({ person, show, upTo: 'tt9050713' }))).marked.map(
      (e) => e.episode,
    ),
  ).toEqual(['tt9050713'])
})

test('a manual rating conflict keeps the saved Assistida until the author chooses against its current value', async () => {
  const { f, token, film, watched } = await viewingFixture(useFixture())
  const { deviceToken: other } = await asBruno(f, pairTv(CASA))
  const event = {
    ...offline(film),
    at,
    completed: true,
    position: 0,
    manual: true,
    rating: 8,
  }
  const local = { ...event, id: crypto.randomUUID(), rating: 5 }
  await f.ok(tvSync(token, event))
  expect(await f.ok(tvSync(other, local))).toMatchObject({ conflict: 8 })
  expect(await watched()).toMatchObject([{ film, rating: 4 }])
  const third = {
    ...event,
    id: crypto.randomUUID(),
    expectedRating: 8,
    rating: 9,
  }
  await f.ok(tvSync(token, third))
  expect(
    await f.ok(tvSync(other, { ...local, expectedRating: 8 })),
  ).toMatchObject({ conflict: 9 })
  await f.ok(tvSync(other, { ...local, expectedRating: 9 }))
  await f.ok(tvSync(token, event))
  expect(await watched()).toMatchObject([{ film, rating: 2.5 }])
})
