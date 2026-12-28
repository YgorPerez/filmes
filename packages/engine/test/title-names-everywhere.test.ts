// Every answer that names a title says the pair its reader chose (#4187):
// each title of the Catálogo gets names of its own, and the answers of the
// operations are walked for a title without its second name or with a name
// she did not choose.

import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  accountShelves,
  billboardModel,
  browseCatalog,
  compareStats,
  createHousehold,
  type EngineServices,
  episodeHistory,
  favoriteChoices,
  favoritesSet,
  feed,
  filmCard,
  filmCards,
  filmPage,
  filmTileMeta,
  follow,
  groupStats,
  groupYearInReview,
  history,
  householdCollection,
  addToCollection,
  addToHouseholdList,
  listCreate,
  listGet,
  listsWithFilm,
  markEpisodes,
  namePage,
  pairwiseQuestions,
  personSeen,
  personSessions,
  personStats,
  personVeto,
  personView,
  progress,
  publicWriteups,
  ratingQueue,
  readHouseholdList,
  recommend,
  recommendSession,
  recordFeedback,
  type Run,
  sagaFilms,
  sagas,
  searchCatalog,
  searchTitles,
  seedGrid,
  seenCheck,
  sessionTonight,
  setShowState,
  showEpisodes,
  showStates,
  similarTitles,
  statsTitles,
  surpriseDraw,
  titleNamesSet,
  titleSuggestions,
  toWatch,
  unfinishedFilms,
  profileWatched,
  yearInReview,
} from '../src/index.ts'
import { type Fixture, useFixture } from './fixture.ts'
import { signUp } from './data/accounts.ts'
import { watch } from './social/watch.ts'

const VILA = 'tt9050701'
const FILM = 'tt9000101'

const rename = ({ database }: Fixture) => {
  using db = new DatabaseSync(database)
  db.exec(`UPDATE filmes SET titulo = 'Catalog ' || id,
    titulo_br = 'Brasil ' || id, titulo_en = 'English ' || id,
    titulo_original = 'Original ' || id`)
}

type Ask = Effect.Effect<
  unknown,
  { readonly _tag: string },
  EngineServices | Run
>
type Found = { readonly at: string; readonly value: unknown }

/** What is wrong in an answer: a title said by another name, or alone. The
 * sentences of a Sessão come from its file, which everyone in it reads, so
 * they keep the default names. */
const wrongIn = (answer: unknown, ofSession: boolean) => {
  const other = ofSession
    ? /^(?:Brasil|Catalog) tt\d+$/u
    : /(?:Brasil|Catalog) tt/u
  const wrong: Found[] = []
  let named = 0
  const visit = (value: unknown, at: string) => {
    if (typeof value === 'string') {
      if (other.test(value)) wrong.push({ at, value })
      return
    }
    if (typeof value !== 'object' || value === null) return
    const item = value as Record<string, unknown>
    const main = item['mainTitle'] ?? item['title'] ?? item['label']
    if (typeof main === 'string' && /^English tt\d+$/u.test(main)) {
      named += 1
      if (item['secondTitle'] !== main.replace('English', 'Original'))
        wrong.push({ at, value: item })
    }
    // A search says the Catálogo's own names beside the pair.
    const own = item['mainTitle'] === undefined ? [] : ['title', 'brTitle']
    for (const [key, inside] of Object.entries(item))
      if (!own.includes(key)) visit(inside, `${at}.${key}`)
  }
  visit(answer, '')
  return { wrong, named }
}

const IN_SESSION = new Set(['recommendSession', 'billboard', 'toldBillboard'])

// The year is told from December on.
const IN_YEAR = new Set(['yearInReview', 'groupYearInReview'])
const DECEMBER = { FILMES_HOJE: '2026-12-05' }

test('a session does not keep the written second title when its reader wants none', async () => {
  const fixture = useFixture()
  rename(fixture)
  const owner = { owner: 'bruno' }
  await fixture.ok(
    titleNamesSet({
      person: 'iara',
      titleNames: { main: 'english', second: 'none' },
    }),
    {},
    { owner: 'iara' },
  )
  const { films } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    {},
    { ...owner, reader: 'iara' },
  )
  expect(films.length).toBeGreaterThan(0)
  for (const film of films) {
    expect(film.title).toBe('English ' + film.id)
    expect(film).not.toHaveProperty('secondTitle')
  }
})

test('every answer that names a title says the pair its reader chose', async () => {
  const f = useFixture()
  rename(f)
  const as = { owner: 'bruno' }
  const chosenNames = { main: 'english', second: 'original' }
  const ok = f.ok
  await ok(titleNamesSet({ person: 'bruno', titleNames: chosenNames }), {}, as)
  const { household } = await ok(
    createHousehold({ name: 'Casa', members: ['iara'] }),
    {},
    as,
  )
  await ok(addToHouseholdList({ household, film: FILM }), {}, as)
  await ok(addToCollection({ household, film: FILM, format: 'disc' }), {}, as)
  await ok(favoritesSet({ person: 'bruno', films: [FILM] }), {}, as)
  await ok(
    watch('bruno', { film: FILM, watched: '2026-03-10', rating: 8 }),
    {},
    as,
  )
  await ok(
    setShowState({ person: 'bruno', show: 'tt9050702', state: 'paused' }),
    {},
    as,
  )
  const { id: list } = await ok(
    listCreate({ title: 'Minha lista', items: [{ film: FILM }] }),
    {},
    as,
  )
  const { episodes } = await ok(showEpisodes({ show: VILA }))
  await ok(
    markEpisodes({
      person: 'bruno',
      show: VILA,
      episodes: [episodes[0]!.episode],
      date: '2026-03-11',
    }),
    {},
    as,
  )
  const told = await ok(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    {},
    as,
  )
  const chosen = told.films[0]!.id
  await ok(
    recordFeedback({
      session: told.session.id,
      film: chosen,
      ratings: ['bruno=4,5'],
    }),
    {},
    as,
  )
  const open = await ok(
    recommendSession({ attendees: ['bruno', 'iara'], request: 'leve' }),
    {},
    as,
  )
  const session = open.session.id
  const [saga] = (await ok(sagas({}))).sagas
  const me = { person: 'bruno' }
  const group = ['bruno', 'iara']

  const asked = {
    browseCatalog: browseCatalog({ limit: 24 }),
    filmPage: filmPage({ id: FILM, viewer: 'bruno' }),
    showPage: filmPage({ id: VILA, viewer: 'bruno' }),
    filmCard: filmCard({ film: FILM }),
    filmCards: filmCards([FILM]),
    filmTileMeta: filmTileMeta([FILM]),
    namePage: namePage({ id: 'Q9000002' }),
    sagaFilms: sagaFilms({ saga: saga!.id }),
    similarTitles: similarTitles({ film: FILM }),
    searchCatalog: searchCatalog({ query: FILM }),
    searchTitles: searchTitles({ query: FILM }),
    titleSuggestions: titleSuggestions(['bruno'], FILM),
    favoriteChoices: favoriteChoices(me),
    recommend: recommend({ attendees: ['bruno'] }),
    recommendSession: Effect.succeed(open),
    billboard: billboardModel({ session }),
    toldBillboard: billboardModel({ session: told.session.id }),
    sessionTonight: sessionTonight(session),
    surpriseDraw: surpriseDraw({ session, after: [] }),
    seenCheck: seenCheck(session),
    seedGrid: seedGrid({ attendees: ['bruno'] }),
    pairwise: pairwiseQuestions({ session, person: 'iara' }),
    personSessions: personSessions('bruno'),
    accountShelves: accountShelves('bruno'),
    history: history({ person: 'bruno', viewer: 'bruno' }),
    profileWatched: profileWatched({ handle: 'bruno', viewer: 'bruno' }),
    listGet: listGet({ id: list, viewer: 'bruno' }),
    showStates: showStates(me),
    listsWithFilm: listsWithFilm({ film: FILM, viewer: 'bruno' }),
    personView: personView('bruno', {
      predictionError: true,
      tasteAnalysis: true,
    }),
    ratingQueue: ratingQueue(me),
    progress: progress(me),
    episodeHistory: episodeHistory('bruno'),
    showEpisodes: showEpisodes({ show: VILA }),
    unfinishedFilms: unfinishedFilms(),
    toWatch: toWatch({}),
    householdList: readHouseholdList({ household }),
    householdCollection: householdCollection({ household }),
    personStats: personStats({ person: 'bruno', period: 'all' }),
    statsTitles: statsTitles({ person: 'bruno', period: 'all', of: 'total' }),
    yearInReview: yearInReview({ person: 'bruno', year: 2026 }),
    groupStats: groupStats({ people: group }),
    groupYearInReview: groupYearInReview({ people: group, year: 2026 }),
    compareStats: compareStats({ a: 'bruno', b: 'iara' }),
    personSeen: personSeen({ person: 'bruno', film: 'tt9000102' }),
    personVeto: personVeto({
      person: 'bruno',
      target: 'tt9000103',
      text: 'nunca',
    }),
  } as const

  // The social pages take a Conta of each side.
  const ana = await signUp(f, 'ana', 'Ana')
  const beto = await signUp(f, 'beto', 'Beto')
  await ok(follow({ handle: 'beto' }), {}, ana.as)
  await ok(
    watch('beto', { film: FILM, watched: '2026-11-19', text: 'Bom.' }),
    {},
    beto.as,
  )
  await ok(
    titleNamesSet({ person: 'ana', titleNames: chosenNames }),
    {},
    ana.as,
  )
  const social = {
    feed: feed({ viewer: 'ana' }),
    publicWriteups: publicWriteups({ viewer: 'ana' }),
  }

  const wrong: Record<string, readonly Found[]> = {}
  const silent: string[] = []
  const all = [
    ...Object.entries<Ask>(asked).map((one) => [...one, as] as const),
    ...Object.entries<Ask>(social).map((one) => [...one, ana.as] as const),
  ]
  for (const [name, effect, who] of all) {
    const outcome = await f.run(effect, IN_YEAR.has(name) ? DECEMBER : {}, who)
    if (outcome.exitCode !== 0) {
      wrong[name] = [{ at: 'failed', value: outcome.output }]
      continue
    }
    const found = wrongIn(outcome.output, IN_SESSION.has(name))
    if (found.wrong.length > 0) wrong[name] = found.wrong.slice(0, 3)
    if (found.named === 0) silent.push(name)
  }
  expect(wrong).toEqual({})
  expect(silent).toEqual([])
})
