// Restaurar de um pacote (#642, map #461): the ZIP of "Baixar meus dados"
// (#605) brought back into a Conta. Only the taste of the package's own
// Pessoa comes back, merged into the restoring Conta's own Pessoa: what she
// already has stays as it is.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  createHousehold,
  exportMyData,
  history,
  favoritesSet,
  importImdb,
  markEpisodes,
  personCreate,
  choiceSettings,
  choiceSettingsSet,
  personState,
  personVeto,
  personView,
  presets,
  programRemove,
  programSave,
  recommendSession,
  recordSeenBatch,
  restoreMyData,
  listCreate,
  signIn,
  subscribePush,
  personWatchlistOf,
  watchlistAdd,
  type RunOptions,
} from '../../src/index.ts'
import { legacyEntry, watch } from '../social/watch.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { unzipStored, zipOf } from './zip.ts'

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

/** Ana's taste: a Veto, an elo weight, a Declarado, Notas and a Já visto of
 * the rating screen, an IMDb import, a Programa, a film on her Lista do
 * filmes, two episodes, two Favoritos, a Session, a phone and a Casa. */
const withTaste = async (fixture: Fixture, ana: Conta) => {
  const { person, as, author } = ana
  await fixture.ok(
    personVeto({ person, text: 'nunca mais', target: 'tt9000602', author }),
    {},
    as,
  )
  await fixture.ok(
    choiceSettingsSet({ person, settings: { links: { cast: 0.25 } }, author }),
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
  await fixture.ok(
    markEpisodes({ person, show: VILA, upTo: 'tt9050712', author }),
    {},
    as,
  )
  await fixture.ok(
    favoritesSet({ person, films: ['tt9000101', 'tt9000102'], author }),
    {},
    as,
  )
  await fixture.ok(
    subscribePush(person, {
      endpoint: 'https://push.example/ana',
      keys: { p256dh: 'BAnaKey', auth: 'anaAuth' },
      device: 'Chrome no Android',
    }),
    {},
    as,
  )
  await fixture.ok(createHousehold({ name: 'Casa da Ana' }), {}, as)
  // An Escolha de grupo, as the Link da Sessão writes it (#415).
  const file = `people/${person}.md`
  fixture.docs.write(
    file,
    `${fixture.docs.read(file)}\n## Escolhas de grupo\n\n${GROUP_PICK}\n`,
  )
}

const VILA = 'tt9050701'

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
    links: (
      await fixture.ok(choiceSettings({ person: conta.person }), {}, conta.as)
    ).settings.links,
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
  test('counts her own Listas apart from the other kinds (#926)', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    for (const film of ['tt9000101', 'tt9000102'])
      await fixture.ok(watch(ana.person, { film }), {}, ana.as)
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
      lists: 1,
      social: 0,
      households: 0,
      devices: 0,
    })
  })

  test('an old package with her Diário entries brings them back as watches (#1744)', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    const members = unzipStored(await packageOf(fixture, ana))
    const entry = `diary/${ana.person}/2026-11-10-1.md`
    legacyEntry(
      { write: (path, content) => members.set(path, Buffer.from(content)) },
      ana.person,
      '2026-11-10-1',
      {
        film: 'tt9000401',
        watched: '2026-11-08',
        rating: 8,
        writeup: 'Lindo até o fim.',
        spoiler: true,
      },
    )
    const manifest = JSON.parse(members.get('manifest.json')!.toString()) as {
      files: { path: string; kind: string }[]
    }
    manifest.files.push({ path: entry, kind: 'diary' })
    members.set('manifest.json', Buffer.from(JSON.stringify(manifest)))
    const zip = zipOf([...members.entries()])
    const beto = await signUp(fixture, 'Beto')

    await fixture.ok(
      restoreMyData({ account: beto.account, zip, author: beto.author }),
      {},
      beto.as,
    )

    const watches = await fixture.ok(
      history({ person: beto.person, viewer: beto.person }),
      {},
      beto.as,
    )
    expect(watches.items).toMatchObject([
      {
        film: 'tt9000401',
        day: '2026-11-08',
        rating: 8,
        text: 'Lindo até o fim.',
        spoiler: true,
        visibility: 'public',
        source: { kind: 'app' },
      },
    ])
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
      ignored: {
        sessions: 1,
        people: 0,
        lists: 0,
        social: 0,
        households: 1,
        devices: 1,
      },
    })
    expect(report.added).toEqual({
      vetoes: 1,
      links: 1,
      stated: 1,
      seen: 2,
      groupPicks: 1,
      watchlist: 1,
      imports: 1,
      programs: 1,
      episodes: 2,
      favorites: 2,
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
    // Her episodes and Favoritos; the phone and the Casa stay Ana's.
    const view = await fixture.ok(personView(beto.person), {}, beto.as)
    expect(view.favorites?.map((f) => f.film)).toEqual([
      'tt9000101',
      'tt9000102',
    ])
    expect(fixture.docs.read(`episodes/${beto.person}.md`)).toBe(
      fixture.docs.read(`episodes/${ana.person}.md`),
    )
    expect(fixture.docs.list('push')).toEqual(['push/ana.json'])
  })

  test('her version of a fixed Programa comes in, unless the one restoring hid it (#1154)', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    await fixture.ok(
      programSave({ name: 'Encontro', fields: { noSlow: true } }),
      {},
      ana.as,
    )
    await fixture.ok(
      programRemove({ name: 'Noite com as crianças' }),
      {},
      ana.as,
    )
    const zip = await packageOf(fixture, ana)
    const beto = await signUp(fixture, 'Beto')
    const caio = await signUp(fixture, 'Caio')
    await fixture.ok(programRemove({ name: 'Encontro' }), {}, caio.as)
    const restore = (conta: Conta) =>
      fixture.ok(
        restoreMyData({ account: conta.account, zip, author: conta.author }),
        {},
        conta.as,
      )

    const intoBeto = await restore(beto)
    const intoCaio = await restore(caio)

    expect(intoBeto.added.programs).toBe(1)
    expect(intoCaio.added.programs).toBe(0)
    // What Ana hid is not Beto's to lose.
    expect(await fixture.ok(presets(), {}, beto.as)).toMatchObject([
      { name: 'Noite com as crianças', own: false },
      { name: 'Encontro', fields: { noSlow: true }, overrides: true },
    ])
    expect(
      (await fixture.ok(presets(), {}, caio.as)).map((p) => p.name),
    ).toEqual(['Noite com as crianças'])
  })

  test('Favoritos come in after hers while there is room, episodes she has stay', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'Ana')
    await withTaste(fixture, ana)
    const zip = await packageOf(fixture, ana)
    const beto = await signUp(fixture, 'Beto')
    const { person, as, author } = beto
    await fixture.ok(
      favoritesSet({
        person,
        films: ['tt9000102', 'tt9000103', 'tt9000104'],
        author,
      }),
      {},
      as,
    )
    await fixture.ok(
      markEpisodes({
        person,
        show: VILA,
        upTo: 'tt9050711',
        rating: 4,
        author,
      }),
      {},
      as,
    )

    const report = await fixture.ok(
      restoreMyData({ account: beto.account, zip, author }),
      {},
      as,
    )

    expect(report.added).toMatchObject({ favorites: 1, episodes: 1 })
    expect(report.kept).toMatchObject({ favorites: 1, episodes: 1 })
    expect(JSON.parse(fixture.docs.read(`favorites/${person}.json`))).toEqual([
      'tt9000102',
      'tt9000103',
      'tt9000104',
      'tt9000101',
    ])
    const episodes = fixture.docs.read(`episodes/${person}.md`)
    expect(episodes).toContain('(tt9050711) · sem data · nota 4')
    expect(episodes).toContain('tt9050712')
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
