// Restaurar de um pacote (#642, map #461): the ZIP of "Baixar meus dados"
// (#605) brought back into a Conta. Only the taste of the package's own
// Pessoa comes back, merged into the restoring Conta's own Pessoa: what she
// already has stays as it is.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  exportMyData,
  importImdb,
  personCreate,
  personAdjust,
  personState,
  personVeto,
  personView,
  presets,
  programSave,
  recommendSession,
  recordSeenBatch,
  restoreMyData,
  diaryAdd,
  listCreate,
  signIn,
  personWatchlistOf,
  watchlistAdd,
  type RunOptions,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from './zip.ts'

const VERA_CSV = readFileSync(join(ROOT, 'tests/fixture/imdb/vera.csv'))

/** A new Conta and her own Pessoa, as the app runs her. */
const signUp = async (fixture: Fixture, name: string) => {
  const result = await fixture.ok(
    signIn({
      sub: `sub-${name}`,
      email: `${name.toLowerCase()}@example.org`,
      name,
    }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const person = result.login.person
  const as: RunOptions = { account: result.account, owner: person }
  const author = { name, email: `${name.toLowerCase()}@example.org` }
  return { account: result.account, person, as, author }
}

type Conta = Awaited<ReturnType<typeof signUp>>

/** Ana's taste: a Veto, an Ajuste, a Declarado, Notas and a Já visto of
 * the rating screen, an IMDb import, a Programa, a film on her Lista do
 * filmes and a Session. */
const withTaste = async (fixture: Fixture, ana: Conta) => {
  const { person, as, author } = ana
  await fixture.ok(
    personVeto({ person, text: 'nunca mais', target: 'tt9000602', author }),
    {},
    as,
  )
  await fixture.ok(
    personAdjust({ person, link: 'cast', level: 'low', author }),
    {},
    as,
  )
  await fixture.ok(
    personState({
      person,
      text: 'adoro os filmes dela',
      target: 'Q9000001',
      reaction: 'love',
      author,
    }),
    {},
    as,
  )
  await fixture.ok(
    recordSeenBatch({
      person,
      films: [{ film: 'tt9000101', rating: 8 }, { film: 'tt9000201' }],
      author,
    }),
    {},
    as,
  )
  await fixture.ok(
    importImdb({
      person,
      original: 'ratings.csv',
      content: new Uint8Array(VERA_CSV),
      author,
    }),
    {},
    as,
  )
  await fixture.ok(
    programSave({
      name: 'Sexta leve',
      fields: { moods: ['leve'], noSad: true },
      author,
    }),
    {},
    as,
  )
  await fixture.ok(watchlistAdd({ person, film: 'tt9000701', author }), {}, as)
  await fixture.ok(recommendSession({ attendees: [person], count: 3 }), {}, as)
  // An Escolha de grupo, as the Link da Sessão writes it (#415).
  const file = `people/${person}.md`
  fixture.docs.write(
    file,
    `${fixture.docs.read(file)}\n## Escolhas de grupo\n\n${GROUP_PICK}\n`,
  )
}

const GROUP_PICK =
  '- 2026-11-19 · escolha de grupo 2026-11-19-ana · Comoventes (bittersweet) · tt9000101, tt9000201, tt9000301'

/** What a Pessoa's page says of her taste, without the fato_ids and the
 * Fonte that name her. */
const tasteOf = async (fixture: Fixture, conta: Conta) => {
  const view = await fixture.ok(personView(conta.person), {}, conta.as)
  const plain = <A extends object>(items: readonly A[]) =>
    items.map(({ factId: _f, ...rest }: A & { factId?: string }) => rest)
  return {
    vetoes: plain(view.vetoes),
    adjustments: plain(view.adjustments),
    stated: plain(view.stated),
    seen: plain(view.seen),
    ratings: (view.ratings ?? [])
      .map((r) => [r.filmId, r.rating, r.date].join(' '))
      .toSorted(),
  }
}

const packageOf = async (fixture: Fixture, conta: Conta) =>
  (await fixture.ok(exportMyData({ account: conta.account }))).content

describe('restoreMyData', () => {
  test('counts her own Diário and Listas apart from the other kinds (#926)', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    for (const film of ['tt9000101', 'tt9000102'])
      await fixture.ok(diaryAdd({ film }), {}, ana.as)
    await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
    const zip = await packageOf(fixture, ana)

    const report = await fixture.ok(
      restoreMyData({ account: ana.account, zip, dryRun: true }),
      {},
      ana.as,
    )

    expect(report.ignored).toEqual({
      sessions: 0,
      people: 0,
      diary: 2,
      lists: 1,
      social: 0,
    })
  })

  test('a package restored into a fresh Conta brings her taste back', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    await withTaste(fixture, ana)
    const zip = await packageOf(fixture, ana)
    const beto = await signUp(fixture, 'Beto')

    const report = await fixture.ok(
      restoreMyData({ account: beto.account, zip, author: beto.author }),
      {},
      beto.as,
    )

    expect(report).toMatchObject({
      person: beto.person,
      from: ana.person,
      sameAccount: false,
      dryRun: false,
      ignored: { sessions: 1, people: 0, diary: 0, lists: 0, social: 0 },
    })
    expect(report.added).toEqual({
      vetoes: 1,
      adjustments: 1,
      stated: 1,
      seen: 2,
      groupPicks: 1,
      watchlist: 1,
      imports: 1,
      programs: 1,
    })
    expect(await tasteOf(fixture, beto)).toEqual(await tasteOf(fixture, ana))
    const own = await fixture.ok(personView(beto.person), {}, beto.as)
    expect(own.ratings?.length).toBeGreaterThan(3)
    const programs = await fixture.ok(presets(), {}, beto.as)
    expect(programs.filter((p) => p.own).map((p) => p.name)).toEqual([
      'Sexta leve',
    ])
    const file = fixture.docs.read(`people/${beto.person}.md`)
    expect(file).toContain(GROUP_PICK)
    // Her Lista do filmes comes in as hers.
    expect(
      await fixture.ok(
        personWatchlistOf({ person: beto.person, films: ['tt9000701'] }),
        {},
        beto.as,
      ),
    ).toEqual({ tt9000701: 'filmes' })
    expect(file).toContain(`added_by: ${beto.person}`)
    expect(file).not.toContain('added_by: ana')
  })

  test('restoring twice adds nothing, and what she had stays as it was', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    await withTaste(fixture, ana)
    const zip = await packageOf(fixture, ana)
    const beto = await signUp(fixture, 'Beto')
    // Beto already vetoes the same film, with his own words.
    await fixture.ok(
      personVeto({
        person: beto.person,
        text: 'chato demais',
        target: 'tt9000602',
        author: beto.author,
      }),
      {},
      beto.as,
    )
    const restore = () =>
      fixture.ok(
        restoreMyData({ account: beto.account, zip, author: beto.author }),
        {},
        beto.as,
      )

    const first = await restore()
    const changes = fixture.trackChanges()
    const second = await restore()

    expect(first.added.vetoes).toBe(0)
    expect(first.kept.vetoes).toBe(1)
    expect(Object.values(second.added).every((n) => n === 0)).toBe(true)
    expect(second.kept).toEqual({ ...first.added, vetoes: 1 })
    expect(changes()).toEqual([])
    const view = await fixture.ok(personView(beto.person), {}, beto.as)
    expect(view.vetoes.map((v) => v.text)).toEqual(['chato demais'])
  })

  test('the whole restore is one change, by the Conta that restores', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    await withTaste(fixture, ana)
    const zip = await packageOf(fixture, ana)
    const beto = await signUp(fixture, 'Beto')
    const changes = fixture.trackChanges()

    await fixture.ok(
      restoreMyData({ account: beto.account, zip, author: beto.author }),
      {},
      beto.as,
    )

    expect(changes()).toEqual([
      {
        author: 'Beto <beto@example.org>',
        message: 'restaurar pacote em beto: de ana',
      },
    ])
  })

  test('a dry run writes nothing and gives the same counts', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    await withTaste(fixture, ana)
    const zip = await packageOf(fixture, ana)
    const beto = await signUp(fixture, 'Beto')
    const before = fixture.docs.read(`people/${beto.person}.md`)
    const changes = fixture.trackChanges()

    const preview = await fixture.ok(
      restoreMyData({ account: beto.account, zip, dryRun: true }),
      {},
      beto.as,
    )

    expect(preview.dryRun).toBe(true)
    expect(preview.added.seen).toBe(2)
    expect(changes()).toEqual([])
    expect(fixture.docs.read(`people/${beto.person}.md`)).toBe(before)
    const done = await fixture.ok(
      restoreMyData({ account: beto.account, zip }),
      {},
      beto.as,
    )
    expect(done.added).toEqual(preview.added)
  })

  test('her own package restores into her, and the Pessoas she kept stay out', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    await fixture.ok(
      personCreate({ name: 'Caio', author: ana.author }),
      {},
      ana.as,
    )
    const caio = fixture.docs.read('people/caio.md')
    const zip = await packageOf(fixture, ana)

    const report = await fixture.ok(
      restoreMyData({ account: ana.account, zip }),
      {},
      ana.as,
    )

    expect(report).toMatchObject({
      person: 'ana',
      from: 'ana',
      sameAccount: true,
      ignored: { people: 1 },
    })
    expect(fixture.docs.read('people/caio.md')).toBe(caio)
  })

  test('another Pessoa of the package never reaches another Pessoa here', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    await fixture.ok(
      personCreate({ name: 'Caio', author: ana.author }),
      {},
      ana.as,
    )
    await fixture.ok(
      personVeto({
        person: 'caio',
        text: 'nunca',
        target: 'tt9000101',
        author: ana.author,
      }),
      {},
      ana.as,
    )
    const zip = await packageOf(fixture, ana)
    const beto = await signUp(fixture, 'Beto')
    const others = fixture.docs
      .list('people')
      .filter((path) => path !== `people/${beto.person}.md`)
    const before = others.map((path) => fixture.docs.read(path))

    const report = await fixture.ok(
      restoreMyData({ account: beto.account, zip }),
      {},
      beto.as,
    )

    expect(report.added.vetoes).toBe(0)
    expect(others.map((path) => fixture.docs.read(path))).toEqual(before)
  })

  test('a file that is no package of hers is refused, and so is an unknown version', async () => {
    const fixture = useFixture()
    const beto = await signUp(fixture, 'Beto')
    const refusal = async (zip: Uint8Array) => {
      const outcome = await fixture.run(
        restoreMyData({ account: beto.account, zip }),
        {},
        beto.as,
      )
      if (outcome.exitCode === 0) throw new Error('expected a refusal')
      return outcome.output.error.reason
    }
    const manifest = (version: number) =>
      JSON.stringify({ version, exportedOn: '2026-11-20', files: [] })

    expect(await refusal(new TextEncoder().encode('oi'))).toBe('not_my_data')
    expect(await refusal(zipOf([['notas.csv', 'a,b']]))).toBe('not_my_data')
    expect(
      await refusal(
        zipOf([
          ['manifest.json', manifest(1)],
          ['account.json', JSON.stringify({ id: 'x', access: [] })],
        ]),
      ),
    ).toBe('not_my_data')
    expect(
      await refusal(
        zipOf([
          ['manifest.json', manifest(2)],
          ['account.json', JSON.stringify({ id: 'x', access: [] })],
        ]),
      ),
    ).toBe('unknown_version')
  })
})
