// Amigos by person (#2960, map #2937): what one Pessoa saw close together is one block of the Feed. The Fatos of an import
// are one block however far apart its days are; everything else gathers by the week she saw it. A film alone keeps its card.
import { describe, expect, test } from 'vite-plus/test'
import {
  comment,
  feed,
  flag,
  follow,
  heart,
  hide,
  importLetterboxd,
  listCreate,
  makeEngine,
  personRate,
  recommendSession,
  recordFeedback,
  setProfilePublic,
  setShowHistory,
  socialCounts,
  syncTrakt,
  watchBlock,
  type FeedItem,
  type FeedPage,
  type Vars,
} from '../../src/index.ts'
import { AUTHOR, signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'
import { watch } from './watch.ts'

const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

type User = Awaited<ReturnType<typeof signUp>>

/** Ana follows Beto and Caio. */
const setUp = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
  return { ana, beto, caio }
}

const saw = (
  fixture: Fixture,
  who: User,
  film: string,
  watched: string | null,
  rest: Partial<Parameters<typeof watch>[1]> = {},
) => fixture.ok(watch(who.person, { film, watched, ...rest }), {}, who.as)

/** What the Feed says, short: who, how many films, which. */
const told = (items: readonly FeedItem[]) =>
  items.map((item) => {
    const { handle } = item.person
    switch (item.kind) {
      case 'block':
        return [handle, item.films, item.watches.map((w) => w.film)]
      case 'list':
        return [handle, item.list.title]
      default:
        return [handle, item.watch.film]
    }
  })

const blockIn = (items: readonly FeedItem[]) => {
  const block = items.find((item) => item.kind === 'block')
  if (block?.kind !== 'block') throw new Error('no block')
  return block
}

const letterboxd = (
  fixture: Fixture,
  person: string,
  rows: readonly string[],
  vars: Vars = {},
) =>
  fixture.ok(
    importLetterboxd({
      person,
      original: `letterboxd-${person}.zip`,
      content: zipOf([
        [
          'diary.csv',
          'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
            rows.map((row) => `${row}\n`).join(''),
        ],
      ]),
      author: AUTHOR,
    }),
    { ...TMDB_ON, ...vars },
  )

/** Three films over three years. */
const YEARS_APART = [
  '2023-03-12,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2023-03-12',
  '2024-07-02,Maré Baixa,2015,https://boxd.it/d2,,,,2024-07-01',
  '2025-01-05,Rio Abaixo,2014,https://boxd.it/d3,3,,,2025-01-04',
]

describe('a block', () => {
  test('gathers what one Pessoa saw in a week, and a film alone keeps its card', async () => {
    const fixture = useFixture()
    const { beto } = await setUp(fixture)
    // Monday 16 and Sunday 22 are one week; the 15th, a Sunday, is another.
    await saw(fixture, beto, 'tt9000101', '2026-11-15', {
      rating: 9,
      text: 'O farol no fim.',
    })
    await saw(fixture, beto, 'tt9000102', '2026-11-16', { rating: 7 })
    await saw(fixture, beto, 'tt9000103', '2026-11-19')

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))

    expect(told(items)).toEqual([
      ['beto', 2, ['tt9000103', 'tt9000102']],
      ['beto', 'tt9000101'],
    ])
    expect(blockIn(items)).toMatchObject({
      at: '2026-11-19',
      person: { handle: 'beto', name: 'Beto' },
      from: '2026-11-16',
      to: '2026-11-19',
      source: null,
    })
    expect(items[1]).toMatchObject({
      kind: 'watch',
      watch: { rating: 9, text: 'O farol no fim.' },
    })
  })

  test('never holds the films of two Pessoas', async () => {
    const fixture = useFixture()
    const { beto, caio } = await setUp(fixture)
    for (const who of [beto, caio])
      for (const film of ['tt9000101', 'tt9000102'])
        await saw(fixture, who, film, '2026-11-18')

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))

    expect(items).toHaveLength(2)
    expect(told(items).map(([who, films]) => [who, films])).toEqual(
      expect.arrayContaining([
        ['beto', 2],
        ['caio', 2],
      ]),
    )
  })

  test('gathers the films without a day by the day they entered', async () => {
    const fixture = useFixture()
    const { beto } = await setUp(fixture)
    await fixture.ok(
      personRate({
        person: 'beto',
        ratings: [
          { film: 'tt9000101', rating: 9 },
          { film: 'tt9000201', rating: 6 },
        ],
      }),
      {},
      beto.as,
    )

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))

    expect(items).toHaveLength(1)
    expect(blockIn(items)).toMatchObject({ films: 2, from: null, to: null })
  })

  test('says who watched with her on the film of a Sessão', async () => {
    const fixture = useFixture()
    const { beto } = await setUp(fixture)
    const asBeto = { owner: 'beto', account: null }
    const opened = await fixture.ok(
      recommendSession({ attendees: ['beto', 'ana'], count: 3 }),
      {},
      asBeto,
    )
    const film = opened.films[0]!.id
    await fixture.ok(
      recordFeedback({ session: opened.session.id, film }),
      {},
      asBeto,
    )
    const other = film === 'tt9000101' ? 'tt9000102' : 'tt9000101'
    await saw(fixture, beto, other, '2026-11-20')

    const page = await fixture.ok(feed({ viewer: 'ana' }))

    const { watches } = blockIn(page.items)
    expect(watches.find((w) => w.film === film)?.with).toEqual({
      named: [],
      you: true,
      others: 0,
    })
    expect(watches.find((w) => w.film === other)?.with).toBeNull()
    expect(JSON.stringify(page)).not.toContain(opened.session.id)
  })
})

describe('an import', () => {
  test('of many films takes one block, however far apart its days are', async () => {
    const fixture = useFixture()
    await setUp(fixture)
    await letterboxd(fixture, 'beto', YEARS_APART)

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))

    expect(told(items)).toEqual([
      ['beto', 3, ['tt9000303', 'tt9000102', 'tt9000101']],
    ])
    expect(blockIn(items)).toMatchObject({
      at: '2025-01-04',
      from: '2023-03-12',
      to: '2025-01-04',
      source: 'letterboxd',
    })
  })

  test('stays in the Feed without a day, in the block of its import', async () => {
    const fixture = useFixture()
    await setUp(fixture)
    await fixture.ok(
      importLetterboxd({
        person: 'beto',
        original: 'letterboxd-beto.zip',
        content: zipOf([
          [
            'watched.csv',
            'Date,Name,Year,Letterboxd URI\n' +
              '2020-05-01,O Farol de Areia,2012,https://boxd.it/w1\n' +
              '2022-09-09,Maré Baixa,2015,https://boxd.it/w2\n',
          ],
        ]),
        author: AUTHOR,
      }),
      TMDB_ON,
    )

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))

    expect(items).toHaveLength(1)
    expect(blockIn(items)).toMatchObject({ films: 2, from: null, to: null })
  })

  test('of later films takes a block of its own, and the first one keeps its id', async () => {
    const fixture = useFixture()
    await setUp(fixture)
    await letterboxd(fixture, 'beto', YEARS_APART.slice(0, 2), {
      FILMES_HOJE: '2024-08-01',
    })
    const before = blockIn((await fixture.ok(feed({ viewer: 'ana' }))).items)

    await letterboxd(fixture, 'beto', [
      ...YEARS_APART,
      '2026-01-05,Cidade de Vidro,2018,https://boxd.it/d4,,,,2026-01-04',
    ])

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))
    expect(told(items).map(([who, films]) => [who, films])).toEqual([
      ['beto', 2],
      ['beto', 2],
    ])
    expect(items[1]).toMatchObject({ id: before.id, target: before.target })
  })
})

describe('her connected Trakt', () => {
  test('keeps its first read as one block when it reads again', async () => {
    const fixture = useFixture()
    await setUp(fixture)
    const read = async (day: string, user?: string) => {
      const engine = makeEngine(
        {
          ...fixture.vars,
          FILMES_GRAVACOES: RECORDINGS,
          FILMES_HOJE: day,
        },
        {
          trakt: {
            clientId: 'fixture',
            accessToken: async () => (user ? null : 'fixture-token'),
          },
        },
      )
      try {
        expect(
          await engine.run(syncTrakt({ person: 'beto', user, author: AUTHOR })),
        ).toMatchObject({ exitCode: 0 })
      } finally {
        await engine.dispose()
      }
      return blockIn((await fixture.ok(feed({ viewer: 'ana' }))).items)
    }

    const first = await read('2026-11-01', 'teo_trakt')
    const again = await read('2026-11-20')

    expect(first).toMatchObject({ source: 'trakt' })
    expect(again.id).toBe(first.id)
  })
})

describe('the Visibilidade inside a block', () => {
  test('leaves out a "só eu" film and an Oculto one, and does not count them', async () => {
    const fixture = useFixture()
    const { ana, beto, caio } = await setUp(fixture)
    const path = `people/${caio.person}.md`
    fixture.docs.write(
      path,
      fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
    )
    await saw(fixture, beto, 'tt9000101', '2026-11-18')
    await saw(fixture, beto, 'tt9000102', '2026-11-18')
    await saw(fixture, beto, 'tt9000103', '2026-11-18', { private: true })
    const hidden = await saw(fixture, beto, 'tt9000104', '2026-11-18')
    await fixture.ok(
      hide({ target: hidden.target, reason: 'spam' }),
      {},
      caio.as,
    )

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))
    const { id, films } = blockIn(items)
    const page = await fixture.ok(
      watchBlock({ person: 'beto', viewer: 'ana', id }),
      {},
      ana.as,
    )

    expect(films).toBe(2)
    for (const read of [items, page]) {
      expect(JSON.stringify(read)).not.toContain('tt9000103')
      expect(JSON.stringify(read)).not.toContain('tt9000104')
    }
    expect(page.films).toBe(2)
  })

  test('leaves one film as a card when the others are hers alone', async () => {
    const fixture = useFixture()
    const { beto } = await setUp(fixture)
    await saw(fixture, beto, 'tt9000101', '2026-11-18')
    await saw(fixture, beto, 'tt9000102', '2026-11-18', { private: true })

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))

    expect(items.map((item) => item.kind)).toEqual(['watch'])
  })

  test('closes the block with her Histórico and with her Perfil', async () => {
    const fixture = useFixture()
    const { ana, beto } = await setUp(fixture)
    await saw(fixture, beto, 'tt9000101', '2026-11-18')
    await saw(fixture, beto, 'tt9000102', '2026-11-18')
    const { id, target } = blockIn(
      (await fixture.ok(feed({ viewer: 'ana' }))).items,
    )
    await fixture.ok(heart({ target }), {}, ana.as)
    const refused = async () => {
      expect((await fixture.ok(feed({ viewer: 'ana' }))).items).toEqual([])
      for (const outcome of [
        fixture.run(watchBlock({ person: 'beto', viewer: 'ana', id })),
        fixture.run(comment({ target, text: 'De novo' }), {}, ana.as),
      ])
        expect(await outcome).toMatchObject({
          output: { error: { code: 'not_found' } },
        })
    }

    await fixture.ok(
      setShowHistory({ person: 'beto', show: false }),
      {},
      beto.as,
    )
    await refused()
    expect(
      await fixture.ok(watchBlock({ person: 'beto', viewer: 'beto', id })),
    ).toMatchObject({ films: 2, visibility: 'private' })
    await fixture.ok(
      setShowHistory({ person: 'beto', show: true }),
      {},
      beto.as,
    )
    await fixture.ok(
      setProfilePublic({ person: 'beto', public: false }),
      {},
      beto.as,
    )
    await refused()
  })
})

describe('the pages of the Feed', () => {
  test('never repeat nor split a block', async () => {
    const fixture = useFixture()
    const { beto, caio } = await setUp(fixture)
    for (const who of [beto, caio])
      for (const n of [1, 2, 3]) {
        await saw(fixture, who, `tt900010${n}`, `2026-11-1${5 + n}`)
        await saw(fixture, who, `tt900020${n}`, `2026-10-2${5 + n}`)
      }
    await fixture.ok(listCreate({ title: 'Do Caio' }), {}, caio.as)
    await letterboxd(fixture, 'beto', YEARS_APART)
    const whole = await fixture.ok(feed({ viewer: 'ana' }))
    expect(whole.items).toHaveLength(6)

    const paged: FeedItem[] = []
    let next: string | null = null
    do {
      const page: FeedPage = await fixture.ok(
        feed({ viewer: 'ana', limit: 1, ...(next && { before: next }) }),
      )
      paged.push(...page.items)
      next = page.next
    } while (next !== null)

    expect(paged).toEqual(whole.items)
  })

  test('do not bring back a block that grew after it was read', async () => {
    const fixture = useFixture()
    const { beto } = await setUp(fixture)
    await saw(fixture, beto, 'tt9000101', '2026-11-17')
    await saw(fixture, beto, 'tt9000102', '2026-11-18')
    await saw(fixture, beto, 'tt9000103', '2026-10-01')
    const first = await fixture.ok(feed({ viewer: 'ana', limit: 1 }))

    await saw(fixture, beto, 'tt9000104', '2026-11-16')
    await saw(fixture, beto, 'tt9000105', '2026-11-19')

    const second = await fixture.ok(
      feed({ viewer: 'ana', limit: 1, before: first.next! }),
    )
    expect(told(second.items)).toEqual([['beto', 'tt9000103']])
  })
})

describe("a block's page", () => {
  test('gives the rest of its films, a page at a time', async () => {
    const fixture = useFixture()
    const { beto } = await setUp(fixture)
    const films = [1, 2, 3, 4, 5, 6].map((n) => `tt900010${n}`)
    for (const film of films) await saw(fixture, beto, film, '2026-11-18')
    const block = blockIn((await fixture.ok(feed({ viewer: 'ana' }))).items)
    expect(block.films).toBe(6)
    expect(block.watches).toHaveLength(5)

    const read = (before?: string) =>
      fixture.ok(
        watchBlock({
          person: 'beto',
          viewer: 'ana',
          id: block.id,
          limit: 4,
          ...(before && { before }),
        }),
      )
    const first = await read()
    const second = await read(first.next!)

    expect(second.next).toBeNull()
    expect(
      [...first.watches, ...second.watches].map((w) => w.film).toSorted(),
    ).toEqual(films)
    expect(first.watches.map((w) => w.id)).toEqual(
      block.watches.slice(0, 4).map((w) => w.id),
    )
    for (const id of ['semana-2026-11-09', 'semana-2026-11-17', 'x'])
      expect(
        await fixture.run(watchBlock({ person: 'beto', viewer: 'ana', id })),
      ).toMatchObject({ output: { error: { code: 'not_found' } } })
  })

  test('takes a Curtida, a comment, a Denúncia and an Oculto', async () => {
    const fixture = useFixture()
    const { ana, beto, caio } = await setUp(fixture)
    await saw(fixture, beto, 'tt9000101', '2026-11-17')
    await saw(fixture, beto, 'tt9000102', '2026-11-18')
    const { target } = blockIn(
      (await fixture.ok(feed({ viewer: 'ana' }))).items,
    )

    await fixture.ok(heart({ target }), {}, ana.as)
    await fixture.ok(comment({ target, text: 'Que semana!' }), {}, ana.as)
    // Another film of the week keeps what the block has.
    await saw(fixture, beto, 'tt9000103', '2026-11-19')
    expect(
      await fixture.ok(socialCounts({ targets: [target], viewer: 'ana' })),
    ).toEqual([{ target, hearts: 1, comments: 1, hearted: true }])
    expect(await fixture.run(heart({ target }), {}, beto.as)).toMatchObject({
      output: { error: { reason: 'self_heart' } },
    })

    const path = `people/${caio.person}.md`
    fixture.docs.write(
      path,
      fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
    )
    await fixture.ok(flag({ target, reason: 'spam' }), {}, ana.as)
    await fixture.ok(hide({ target, reason: 'spam' }), {}, caio.as)
    expect((await fixture.ok(feed({ viewer: 'ana' }))).items).toEqual([])
  })
})
