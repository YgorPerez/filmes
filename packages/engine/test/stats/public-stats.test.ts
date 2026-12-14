// The Estatísticas and the Retrospectiva on her Perfil (#627, map #586):
// anyone who may see her Perfil sees her own sections and her story of the
// year, without her private Diário entries, her watchlist or anything of a
// Session or of another Pessoa. A Perfil not public is `not_found`.

import { expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  joinSession,
  personCreate,
  publicStats,
  publicYearInReview,
  recommendSession,
  setProfilePublic,
  signIn,
  type RunOptions,
  type Vars,
} from '../../src/index.ts'
import { watch } from '../social/watch.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

/** Ana with a Letterboxd diary of 2025, a public and a private Diário
 * entry, and a Session with her kid Lia. */
const withAna = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    importLetterboxd({
      person: 'ana',
      original: 'letterboxd-ana.zip',
      content: zipOf([
        [
          'diary.csv',
          'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
            '2025-03-01,Linha Cruzada,2024,https://boxd.it/a1,5,,,2025-03-01\n',
        ],
      ]),
      author: AUTHOR,
    }),
    TMDB_ON,
    ana.as,
  )
  await fixture.ok(
    watch(ana.person, { film: 'tt9000101', watched: '2026-11-18', rating: 9 }),
    {},
    ana.as,
  )
  await fixture.ok(
    watch(ana.person, {
      film: 'tt9000102',
      watched: '2026-11-19',
      rating: 2,
      private: true,
    }),
    {},
    ana.as,
  )
  await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)
  const opened = await fixture.ok(
    recommendSession({ attendees: ['ana', 'lia'], count: 3 }),
    {},
    ana.as,
  )
  return { fixture, ana, session: opened.session.id }
}

// publicStats:
test('anyone sees her sections, without her private Diário entries', async () => {
  const { fixture } = await withAna(useFixture())

  const stats = await fixture.ok(
    publicStats({ handle: 'ana', viewer: null, period: 'all' }),
  )

  expect(stats).toMatchObject({ handle: 'ana', name: 'Ana', period: 'all' })
  // Linha Cruzada of her Letterboxd and O Farol de Areia of her public
  // entry; Maré Baixa, private, is out, its Nota too.
  expect(stats.totals.films).toBe(2)
  expect(stats.ratings).toMatchObject({ count: 2, mean: 9.5 })
  expect(JSON.stringify(stats)).not.toContain('Maré Baixa')
  expect(stats.reviewYears).toEqual([2025])
})

test('on her own Perfil she sees what anyone sees', async () => {
  const { fixture, ana } = await withAna(useFixture())

  const { ratings } = await fixture.ok(
    publicStats({ handle: 'ana', viewer: 'ana', period: 'all' }),
    {},
    ana.as,
  )

  // Her private entry stays on her Estatísticas page, not here.
  expect(ratings.count).toBe(2)
})

test('no Session, no other Pessoa and no watchlist', async () => {
  const { fixture, session } = await withAna(useFixture())

  const stats = await fixture.ok(
    publicStats({ handle: 'ana', viewer: null, period: 'all' }),
  )

  const serialized = JSON.stringify(stats)
  expect(serialized).not.toContain('lia')
  expect(serialized).not.toContain(session)
  expect(Object.keys(stats.progress).sort()).toEqual([
    'awards',
    'lists',
    'series',
    'topRated',
  ])
  expect(Object.keys(stats)).not.toContain('sessions')
})

test('a guest, a kid, a closed Perfil and an unknown handle are not found', async () => {
  const { fixture, ana, session } = await withAna(useFixture())
  const guest = await fixture.ok(joinSession({ session, name: 'Marina' }))
  await fixture.ok(
    setProfilePublic({ person: 'ana', public: false, author: AUTHOR }),
    {},
    ana.as,
  )

  for (const handle of ['ana', 'lia', guest.person, 'bruno', 'ninguem'])
    expect(
      await codeOf(
        fixture.run(publicStats({ handle, viewer: null, period: 'all' })),
      ),
    ).toBe('not_found')
})

test('a year counts her public entry and not the private one', async () => {
  const { fixture } = await withAna(useFixture())

  const stats = await fixture.ok(
    publicStats({ handle: 'ana', viewer: null, period: { year: 2026 } }),
  )

  // Both entries have a watch day in 2026 (#630); only the public one shows.
  expect(stats.totals.films).toBe(1)
  expect(stats.calendar.days.map((d) => d.date)).toEqual(['2026-11-18'])
  // The month's bar opens only the public entry's film too (#1724).
  expect(stats.calendar.titles.months['2026-11']).toHaveLength(1)
  expect(Object.values(stats.calendar.titles.months).flat()).toHaveLength(1)
})

// publicYearInReview:
test('her story of the year, without her Sessions', async () => {
  const { fixture, session } = await withAna(useFixture())

  const review = await fixture.ok(
    publicYearInReview({ handle: 'ana', viewer: null, year: 2025 }),
  )

  expect(review).toMatchObject({ handle: 'ana', name: 'Ana', year: 2025 })
  expect(review.totals).toMatchObject({ films: 1, viewings: 1 })
  expect(review.top.map((f) => f.title)).toEqual(['Linha Cruzada'])
  expect(Object.keys(review)).not.toContain('sessions')
  expect(Object.keys(review)).not.toContain('favouriteChoice')
  const serialized = JSON.stringify(review)
  expect(serialized).not.toContain('lia')
  expect(serialized).not.toContain(session)
})

test('the current year opens on December 1st, and a guest has none', async () => {
  const { fixture, session } = await withAna(useFixture())
  const guest = await fixture.ok(joinSession({ session, name: 'Marina' }))

  expect(
    await codeOf(
      fixture.run(
        publicYearInReview({ handle: 'ana', viewer: null, year: 2026 }),
      ),
    ),
  ).toBe('invalid_usage')
  expect(
    await codeOf(
      fixture.run(
        publicYearInReview({ handle: guest.person, viewer: null, year: 2025 }),
      ),
    ),
  ).toBe('not_found')
})
