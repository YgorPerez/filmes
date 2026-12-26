import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  block,
  comment,
  heart,
  hide,
  history,
  importLetterboxd,
  setProfilePublic,
  setShowHistory,
  titleWriteups,
  type Viewer,
} from '../../src/index.ts'
import { asAdmin, AUTHOR, signUp } from '../data/accounts.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'
import { watch } from './watch.ts'

// The Finder's Resenhas of one title (#3832, spec #3810): the Resenhas tab's, of one film or series, for a visitor too.
describe('titleWriteups', () => {
  const FILM = 'tt9000101'
  const OTHER = 'tt9000102'
  const SERIES = 'tt9050701'

  const texts = async (fixture: Fixture, viewer: Viewer, film = FILM) =>
    (await fixture.ok(titleWriteups({ film, viewer }))).items.map(
      (item) => item.entry.writeup,
    )

  test('a visitor reads the public Resenhas of the title, and only of it', async () => {
    const fixture = useFixture()
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    const written = await fixture.ok(
      watch(beto.person, {
        film: FILM,
        watched: '2026-11-18',
        rating: 9,
        text: 'O farol no fim.',
        spoiler: true,
      }),
      {},
      beto.as,
    )
    await fixture.ok(
      watch(beto.person, { film: OTHER, text: 'De outro filme.' }),
      {},
      beto.as,
    )
    await fixture.ok(
      watch(caio.person, { film: SERIES, text: 'Da série.' }),
      {},
      caio.as,
    )
    // With nothing written it is a watch, not a Resenha.
    await fixture.ok(watch(caio.person, { film: FILM }), {}, caio.as)

    expect(
      await fixture.ok(titleWriteups({ film: FILM, viewer: null })),
    ).toEqual({
      film: FILM,
      total: 1,
      next: null,
      canReact: false,
      items: [
        {
          at: '2026-11-20',
          person: { handle: 'beto', name: 'Beto' },
          entry: {
            id: written.id,
            film: FILM,
            title: written.title,
            year: expect.any(Number),
            kind: 'film',
            watched: '2026-11-18',
            rating: 9,
            rewatched: false,
            writeup: 'O farol no fim.',
            spoiler: true,
            target: written.target,
          },
          popular: false,
          hearts: 0,
          comments: 0,
          hearted: false,
        },
      ],
    })
    expect(await texts(fixture, null, SERIES)).toEqual(['Da série.'])
  })

  test('a "só eu" Resenha is its author’s own, here as anywhere', async () => {
    const fixture = useFixture()
    const beto = await signUp(fixture, 'beto', 'Beto')
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(
      watch(beto.person, { film: FILM, text: 'Só minha.', private: true }),
      {},
      beto.as,
    )

    for (const viewer of [null, ana.person, beto.person])
      expect(
        await fixture.ok(titleWriteups({ film: FILM, viewer })),
      ).toMatchObject({ total: 0, items: [], next: null })
  })

  test('a closed Perfil and a Histórico off the Perfil keep theirs out', async () => {
    const fixture = useFixture()
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    for (const who of [beto, caio])
      await fixture.ok(
        watch(who.person, { film: FILM, text: `De ${who.person}.` }),
        {},
        who.as,
      )
    expect((await texts(fixture, null)).toSorted()).toEqual([
      'De beto.',
      'De caio.',
    ])

    await fixture.ok(
      setProfilePublic({ person: beto.person, public: false }),
      {},
      beto.as,
    )
    expect(await texts(fixture, null)).toEqual(['De caio.'])
    await fixture.ok(
      setShowHistory({ person: caio.person, show: false }),
      {},
      caio.as,
    )
    expect(await texts(fixture, null)).toEqual([])
    expect(await texts(fixture, 'ana')).toEqual([])
  })

  test('a Bloqueio keeps the two apart, whoever blocked', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    for (const who of [ana, beto])
      await fixture.ok(
        watch(who.person, { film: FILM, text: `De ${who.person}.` }),
        {},
        who.as,
      )
    await fixture.ok(block({ handle: beto.person }), {}, ana.as)

    expect(await texts(fixture, ana.person)).toEqual(['De ana.'])
    expect(await texts(fixture, beto.person)).toEqual(['De beto.'])
    expect(await texts(fixture, caio.person)).toHaveLength(2)
  })

  test('an Oculto one shows only to its author and an admin, with the notice', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const { target } = await fixture.ok(
      watch(beto.person, { film: FILM, text: 'O farol.' }),
      {},
      beto.as,
    )
    const admin = await asAdmin(fixture)
    await fixture.ok(hide({ target, reason: 'spam' }), {}, admin)

    expect(await texts(fixture, null)).toEqual([])
    expect(await texts(fixture, ana.person)).toEqual([])
    for (const viewer of [beto.person, admin.owner!]) {
      const { items } = await fixture.ok(titleWriteups({ film: FILM, viewer }))
      expect(items).toMatchObject([
        { hidden: { on: '2026-11-20', reason: 'spam' } },
      ])
    }
  })

  test('a review imported from Letterboxd stays out', async () => {
    const fixture = useFixture()
    const olga = await signUp(fixture, 'olga', 'Olga')
    const folder = join(ROOT, 'tests/fixture/letterboxd/olga')
    const content = zipOf(
      readdirSync(folder)
        .filter((name) => name.endsWith('.csv'))
        .sort()
        .map((name) => [name, readFileSync(join(folder, name))] as const),
    )
    await fixture.ok(
      importLetterboxd({
        person: olga.person,
        original: 'letterboxd-olga.zip',
        content,
        author: AUTHOR,
      }),
      { FILMES_TMDB_CHAVE: 'chave-de-teste', FILMES_GRAVACOES: RECORDINGS },
      olga.as,
    )
    // Her review of O Farol de Areia came with the import.
    const { items } = await fixture.ok(
      history({ person: olga.person, viewer: null }),
    )
    expect(items.map((item) => item.film)).toContain(FILM)
    expect(await texts(fixture, null)).toEqual([])
    expect(await texts(fixture, olga.person)).toEqual([])
  })

  test('pages without repeating, and says how many there are', async () => {
    const fixture = useFixture()
    for (const name of ['Ana', 'Beto', 'Caio']) {
      const who = await signUp(fixture, name.toLowerCase(), name)
      await fixture.ok(
        watch(who.person, { film: FILM, text: `De ${who.person}.` }),
        {},
        who.as,
      )
    }
    const page = (cursor?: string) =>
      fixture.ok(
        titleWriteups({
          film: FILM,
          viewer: null,
          limit: 2,
          ...(cursor !== undefined && { cursor }),
        }),
      )
    const first = await page()
    const last = await page(first.next!)
    expect([first.total, first.items.length]).toEqual([3, 2])
    expect([last.total, last.items.length, last.next]).toEqual([3, 1, null])
    expect(
      new Set([...first.items, ...last.items].map((it) => it.person.handle)),
    ).toEqual(new Set(['ana', 'beto', 'caio']))
    const refused = await fixture.run(
      titleWriteups({ film: FILM, viewer: null, limit: 0 }),
    )
    expect(refused).toMatchObject({
      output: { error: { code: 'invalid_usage' } },
    })
  })

  test('counts the Curtidas and comments, and only a Conta may react', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const { target } = await fixture.ok(
      watch(beto.person, { film: FILM, text: 'O farol.' }),
      {},
      beto.as,
    )
    await fixture.ok(heart({ target }), {}, ana.as)
    await fixture.ok(comment({ target, text: 'Eu também.' }), {}, ana.as)

    const seen = (viewer: Viewer) =>
      fixture.ok(titleWriteups({ film: FILM, viewer }))
    expect(await seen(ana.person)).toMatchObject({
      canReact: true,
      items: [{ hearts: 1, comments: 1, hearted: true }],
    })
    expect(await seen(null)).toMatchObject({
      canReact: false,
      items: [{ hearts: 1, comments: 1, hearted: false }],
    })
    // A Pessoa of the Casa with no Conta of her own: a child's profile.
    expect(await seen('iara')).toMatchObject({
      canReact: false,
      items: [{ hearted: false }],
    })
  })
})
