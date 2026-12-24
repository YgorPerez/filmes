// One count of what a Pessoa saw (#2959, map #2937, D31): Filmes vistos, Vezes and Séries vistas are the same numbers in her
// Histórico, her Perfil, Meu gosto and her Estatísticas, for her and, of what they may see, for the others.
import { expect, test } from 'vite-plus/test'
import {
  history,
  importLetterboxd,
  importNetflix,
  markEpisodes,
  personRate,
  personState,
  personStats,
  personView,
  publicProfile,
  publicStats,
  signIn,
  type RunOptions,
  type Vars,
  setShowHistory,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'
import { watch } from './watch.ts'

const AUTHOR = { name: 'Ana', email: 'ana@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

/** O Farol de Areia on two days, Maré Baixa once with Rewatch=Yes, Cidade de Vidro without a day: 3 films, 4 times. */
const letterboxd = () =>
  zipOf([
    [
      'watched.csv',
      'Date,Name,Year,Letterboxd URI\n' +
        '2024-03-12,Cidade de Vidro,2018,https://boxd.it/w2\n',
    ],
    [
      'diary.csv',
      'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
        '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2024-01-10\n' +
        '2024-03-06,O Farol de Areia,2012,https://boxd.it/d2,,,,2024-03-05\n' +
        '2024-02-12,Maré Baixa,2015,https://boxd.it/d3,2,Yes,,2024-02-11\n',
    ],
  ])

/** Ana, with her own Conta, and one of everything a count could take or leave. In all: 4 films, 6 times and 2 séries for her;
 * 3 films, 5 times and 2 séries for anyone else. */
const withAna = async (fixture: Fixture) => {
  const signed = await fixture.ok(
    signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
  )
  if (signed.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: signed.account, owner: signed.login.person }
  const person = signed.login.person
  await fixture.ok(
    importLetterboxd({
      person,
      original: 'letterboxd-ana.zip',
      content: letterboxd(),
      author: AUTHOR,
    }),
    TMDB_ON,
    as,
  )
  // O Farol de Areia a third time, on the day of the Netflix line.
  await fixture.ok(
    importNetflix({
      person,
      original: 'NetflixViewingHistory.csv',
      content: Buffer.from('Title,Date\n"O Farol de Areia","3/5/25"\n'),
      author: AUTHOR,
    }),
    TMDB_ON,
    as,
  )
  // A film "só eu".
  await fixture.ok(
    watch(person, { film: 'tt9000501', rating: 6, private: true }),
    {},
    as,
  )
  // A film she says she loves is a Já visto for the Recomendação, and no film of her Histórico.
  await fixture.ok(
    personState({
      person,
      text: 'amo esse',
      target: 'tt9000401',
      reaction: 'love',
    }),
    {},
    as,
  )
  // A série with only a Nota, and one with only episodes.
  await fixture.ok(
    personRate({ person, ratings: [{ film: 'tt9050701', rating: 9 }] }),
    {},
    as,
  )
  await fixture.ok(
    markEpisodes({
      person,
      show: 'tt9050702',
      episodes: ['tt9050721'],
      date: '2025-06-01',
    }),
    {},
    as,
  )
  return { person, as }
}

const statsCounts = (stats: {
  readonly totals: { readonly films: number; readonly viewings: number }
  readonly shows: { readonly shows: number }
}) => ({
  films: stats.totals.films,
  viewings: stats.totals.viewings,
  shows: stats.shows.shows,
})

const profileCounts = (profile: {
  readonly counts: {
    readonly watched: number
    readonly history: number
    readonly shows: number
  }
}) => ({
  films: profile.counts.watched,
  viewings: profile.counts.history,
  shows: profile.counts.shows,
})

test('she reads the same counts in the Histórico, the Perfil, Meu gosto and the Estatísticas', async () => {
  const fixture = useFixture()
  const { person, as } = await withAna(fixture)
  const hers = { films: 4, viewings: 6, shows: 2 }

  const page = await fixture.ok(history({ person, viewer: person }), {}, as)
  expect(page.counts).toEqual(hers)
  // The list has the times and the série she rated.
  expect(page.total).toBe(7)
  expect(
    profileCounts(
      await fixture.ok(
        publicProfile({ handle: person, viewer: person }),
        {},
        as,
      ),
    ),
  ).toEqual(hers)
  expect((await fixture.ok(personView(person), {}, as)).watched).toEqual(hers)
  expect(
    statsCounts(
      await fixture.ok(personStats({ person, period: 'all' }), {}, as),
    ),
  ).toEqual(hers)
})

test('anyone else reads the same counts too, without what is "só eu"; none of the Histórico she hides', async () => {
  const fixture = useFixture()
  const { person, as } = await withAna(fixture)
  const theirs = { films: 3, viewings: 5, shows: 2 }

  expect((await fixture.ok(history({ person, viewer: null }))).counts).toEqual(
    theirs,
  )
  expect(
    profileCounts(
      await fixture.ok(publicProfile({ handle: person, viewer: null })),
    ),
  ).toEqual(theirs)
  expect(
    statsCounts(
      await fixture.ok(
        publicStats({ handle: person, viewer: null, period: 'all' }),
      ),
    ),
  ).toEqual(theirs)

  await fixture.ok(
    setShowHistory({ person, show: false, author: AUTHOR }),
    {},
    as,
  )
  expect((await fixture.ok(history({ person, viewer: null }))).counts).toEqual({
    films: 0,
    viewings: 0,
    shows: 0,
  })
})
