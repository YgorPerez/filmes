import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  childBirthYearSet,
  Fetch,
  makeEngine,
  outsideReviews,
  outsideReviewsOffered,
  type ReviewBlock,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'
import { tempFolder } from '../temp-folder.ts'

// The reviews from Trakt on a title's page (#3833, spec #3810): which ones, in what order, who gets none, and what is
// left of a text a stranger wrote. Trakt answers from recordings, never the network; every name and text is invented.

const FILM = 'tt9000101'
const SERIES = 'tt9050701'
const QUIET = 'tt9000102'

/** An engine that reads Trakt from `recordings`, with the project's client
 * id or, with `trakt: false`, without one. */
const trakt = (
  fixture: Fixture,
  { recordings = RECORDINGS, trakt = true } = {},
) => {
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: recordings },
    trakt
      ? { trakt: { clientId: 'fixture', accessToken: async () => null } }
      : {},
  )
  onTestFinished(() => engine.dispose())
  const read = async (film = FILM, viewer: string | null = null) => {
    const done = await engine.run(outsideReviews({ film, viewer }))
    if (done.exitCode !== 0) throw new Error(done.output.error.code)
    return done.output
  }
  const offered = async (film = FILM, viewer: string | null = null) => {
    const done = await engine.run(outsideReviewsOffered({ film, viewer }))
    if (done.exitCode !== 0) throw new Error(done.output.error.code)
    return done.output
  }
  return { engine, read, offered }
}

/** A folder of recordings with `pages` of comments on the film. */
const recorded = (...pages: ReadonlyArray<ReadonlyArray<object>>) => {
  const recordings = tempFolder('trakt-comments-')
  mkdirSync(join(recordings, 'trakt'))
  pages.forEach((page, i) =>
    writeFileSync(
      join(recordings, 'trakt', `comments-${FILM}-${i + 1}.json`),
      JSON.stringify({ pages: pages.length, items: page }),
    ),
  )
  return recordings
}

const comment = (id: number, fields: object = {}) => ({
  id,
  created_at: '2025-03-12T21:40:00.000Z',
  comment: `Sample number ${id}.`,
  spoiler: false,
  review: false,
  likes: 0,
  language: 'en',
  user_stats: { rating: null },
  user: { username: `sample_${id}`, name: '' },
  ...fields,
})

/** What is left of one comment's text. */
const blocksOf = async (fixture: Fixture, text: string) => {
  const { read } = trakt(fixture, {
    recordings: recorded([comment(1, { comment: text })]),
  })
  return (await read())?.[0]?.blocks ?? []
}
const plain = (blocks: readonly ReviewBlock[]) =>
  blocks.map(({ runs }) => runs.map((run) => run.text).join(''))

test('the reviews come first, by likes, and shorter comments fill up to five', async () => {
  const { read, offered } = trakt(useFixture())
  expect(await offered()).toBe(true)
  const reviews = await read()
  expect(reviews?.map(({ author, language }) => [author, language])).toEqual([
    ['Sample Long', 'en'],
    // Without a language, Trakt's own rule: "Only write comments in English".
    ['sample_twist', 'en'],
    ['sample_short', 'en'],
    // As many likes as the English one after it.
    ['sample_portuguese', 'pt'],
    ['sample_english', 'en'],
  ])
  expect(reviews?.[1]).toMatchObject({ spoiler: true, rating: null })
  expect(reviews?.[2]).toEqual({
    id: 7001,
    author: 'sample_short',
    url: 'https://trakt.tv/comments/7001',
    language: 'en',
    day: '2025-03-12',
    rating: 9,
    spoiler: false,
    blocks: [
      {
        kind: 'text',
        runs: [{ text: 'Best seen with the lights off and the sound up.' }],
      },
    ],
  })
})

test('a series has its own', async () => {
  const { read } = trakt(useFixture())
  expect((await read(SERIES))?.map(({ author }) => author)).toEqual([
    'sample_series',
  ])
})

test('a review past the first page of comments still comes first', async () => {
  const full = Array.from({ length: 100 }, (_, i) =>
    comment(i + 1, { likes: 200 - i }),
  )
  const { read } = trakt(useFixture(), {
    recordings: recorded(full, [comment(900, { likes: 4, review: true })]),
  })
  expect((await read())?.map(({ id }) => id)).toEqual([900, 1, 2, 3, 4])
})

/** Trakt over a fake network. Like the real one, it leaves comments out after
 * it cuts a page: `pages` may be short, and the headers count them all. */
const overNetwork = (
  fixture: Fixture,
  pages: ReadonlyArray<ReadonlyArray<object>>,
) => {
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: undefined },
    { trakt: { clientId: 'fixture', accessToken: async () => null } },
  )
  onTestFinished(() => engine.dispose())
  const asked: number[] = []
  const answer: typeof fetch = async (input) => {
    const url = input instanceof Request ? input.url : input.toString()
    const page = Number(new URL(url).searchParams.get('page'))
    asked.push(page)
    return Response.json(pages[page - 1] ?? [], {
      headers: {
        'x-pagination-page-count': String(pages.length),
        'x-pagination-item-count': String(pages.length * 100),
      },
    })
  }
  const ids = async () => {
    const done = await engine.run(
      outsideReviews({ film: FILM, viewer: null }).pipe(
        Effect.provideService(Fetch, answer),
      ),
    )
    if (done.exitCode !== 0) throw new Error(done.output.error.code)
    return done.output?.map(({ id }) => id)
  }
  return { asked, ids }
}

test('a page with comments left out is not the last one', async () => {
  const short = Array.from({ length: 91 }, (_, i) =>
    comment(i + 1, { likes: 200 - i }),
  )
  const { asked, ids } = overNetwork(useFixture(), [
    short,
    // Even one with all of them left out.
    [],
    [comment(900, { likes: 4, review: true })],
  ])
  expect(await ids()).toEqual([900, 1, 2, 3, 4])
  expect(asked).toEqual([1, 3, 2])
})

test('a title with one page of comments costs one request', async () => {
  const { asked, ids } = overNetwork(useFixture(), [[comment(1)]])
  expect(await ids()).toEqual([1])
  expect(asked).toEqual([1])
})

/** A page of six reviews, with 50 likes and down. */
const liked = Array.from({ length: 6 }, (_, i) =>
  comment(i + 1, { likes: 50 - i, review: true }),
)

test('five reviews with more likes than the rest cost the first page and the last', async () => {
  const { asked, ids } = overNetwork(useFixture(), [
    liked,
    [comment(800, { likes: 3 })],
    [comment(900)],
  ])
  expect(await ids()).toEqual([1, 2, 3, 4, 5])
  expect(asked).toEqual([1, 3])
})

test('a much liked review out of order at the end of the last page has its place', async () => {
  const { asked, ids } = overNetwork(useFixture(), [
    liked,
    [comment(800, { likes: 3 })],
    [comment(900), comment(901, { likes: 48, review: true }), comment(902)],
  ])
  // As many likes as the third, which Trakt lists before it.
  expect(await ids()).toEqual([1, 2, 3, 901, 4])
  expect(asked).toEqual([1, 3])
})

test('a title with more pages than are read still has its last one read', async () => {
  const { asked, ids } = overNetwork(useFixture(), [
    ...Array.from({ length: 7 }, (_, i) => [comment(i + 1, { likes: 9 - i })]),
    [comment(900, { likes: 60, review: true })],
  ])
  expect(await ids()).toEqual([900, 1, 2, 3, 4])
  expect(asked).toEqual([1, 8, 2, 3, 4])
})

test("a child's profile gets none and is offered none", async () => {
  const fixture = useFixture()
  await fixture.ok(
    childBirthYearSet({ person: 'iara', birthYear: 2016 }),
    {},
    { owner: 'bruno' },
  )
  const { read, offered } = trakt(fixture)
  expect(await offered(FILM, 'iara')).toBe(false)
  expect(await read(FILM, 'iara')).toEqual([])
  expect(await read(FILM, 'bruno')).toHaveLength(5)
})

test('a title out of the Catálogo is refused before Trakt is asked', async () => {
  const { read } = trakt(useFixture())
  await expect(read('tt0000000')).rejects.toThrow('unknown_target')
})

test('without the client id nothing is offered; a source that fails gives null, and is asked again', async () => {
  const fixture = useFixture()
  const off = trakt(fixture, { trakt: false })
  expect(await off.offered()).toBe(false)
  expect(await off.read()).toBeNull()

  const recordings = recorded([comment(1)])
  const failure = join(recordings, 'trakt', `comments-${FILM}-1.falha.json`)
  writeFileSync(failure, JSON.stringify({ motivo: 'HTTP 503' }))
  const { read, offered } = trakt(fixture, { recordings })
  expect(await read()).toBeNull()
  expect(await offered()).toBe(true)
  writeFileSync(failure, JSON.stringify({ motivo: 'HTTP 503', vezes: 0 }))
  expect(await read()).toHaveLength(1)
})

test('what Trakt answered is kept: it is not asked again, and a title with none is no longer offered', async () => {
  const fixture = useFixture()
  const recordings = recorded([comment(1)])
  const { read, offered } = trakt(fixture, { recordings })
  expect(await read()).toHaveLength(1)
  writeFileSync(
    join(recordings, 'trakt', `comments-${FILM}-1.json`),
    JSON.stringify({ pages: 0, items: [] }),
  )
  expect(await read()).toHaveLength(1)

  expect(await offered(QUIET)).toBe(true)
  expect(await read(QUIET)).toEqual([])
  expect(await offered(QUIET)).toBe(false)
})

test('the Markdown becomes marked text', async () => {
  const blocks = await blocksOf(
    useFixture(),
    [
      '# The *light*',
      'A **strong** and _soft_ start,\nsnake_case and 2 * 3 * 4 as they are.',
      '> "Log it."',
      '- one\n- two',
      'See [the page](https://example.org/a_b).',
    ].join('\n\n'),
  )
  expect(blocks).toEqual([
    { kind: 'heading', runs: [{ text: 'The ' }, { text: 'light', em: true }] },
    {
      kind: 'text',
      runs: [
        { text: 'A ' },
        { text: 'strong', strong: true },
        { text: ' and ' },
        { text: 'soft', em: true },
        { text: ' start,\nsnake_case and 2 * 3 * 4 as they are.' },
      ],
    },
    { kind: 'quote', runs: [{ text: '"Log it."' }] },
    { kind: 'item', runs: [{ text: 'one' }] },
    { kind: 'item', runs: [{ text: 'two' }] },
    {
      kind: 'text',
      runs: [
        { text: 'See ' },
        { text: 'the page', href: 'https://example.org/a_b' },
        { text: '.' },
      ],
    },
  ])
})

test('no HTML, no image and only http links are left of a hostile text', async () => {
  const blocks = await blocksOf(
    useFixture(),
    [
      '<script>alert(1)</script><img src=x onerror=alert(2)>Hello <b onclick="x()">there</b><br>friend',
      '![pixel](https://example.org/p.gif) [![x](https://example.org/i.png)](https://example.org/z)',
      '[a](javascript:alert(1)) [b](data:text/html,x) [c](//example.org) [d](https://trakt.tv@example.org/) [e](HTTPS://example.org/ok "t")',
      '\u202Egnp.exe\u202C',
    ].join('\n\n'),
  )
  expect(
    blocks.flatMap(({ runs }) => runs.flatMap((r) => r.href ?? [])),
  ).toEqual(['https://example.org/ok'])
  const text = plain(blocks).join('\n')
  expect(text).not.toMatch(/<|onerror|onclick|pixel|\u202E|i\.png/)
  expect(text).toContain('Hello there\nfriend')
  expect(text).toContain('a b c d e')
})

test.each([
  ['inline', 'It ends. [spoiler]He dies.[/spoiler] I cried.'],
  [
    'in capitals and with spaces',
    'It ends. [SPOILER ]He dies.[ /Spoiler] I cried.',
  ],
  ['inside emphasis', 'It ends. **[spoiler]He** dies.[/spoiler] I cried.'],
  [
    'opened in a link',
    'It ends. [x[spoiler]](https://example.org) He dies.[/spoiler] I cried.',
  ],
  [
    'opened in an image',
    'It ends. ![[spoiler]](https://example.org/a.png) He dies.[/spoiler] I cried.',
  ],
  [
    'nested',
    'It ends. [spoiler]A [spoiler]b[/spoiler] He dies.[/spoiler] I cried.',
  ],
])('a spoiler %s keeps its mark', async (_, text) => {
  const runs = (await blocksOf(useFixture(), text)).flatMap(
    (block) => block.runs,
  )
  const open = runs.filter((run) => run.spoiler === undefined)
  expect(open.map((run) => run.text).join('')).toMatch(
    /It ends\..* I cried\.$/s,
  )
  expect(open.map((run) => run.text).join('')).not.toMatch(/dies|He/)
  expect(
    runs.some((run) => run.spoiler === 1 && run.text.includes('dies')),
  ).toBe(true)
})

test('a spoiler over paragraphs is one, and one never closed goes to the end', async () => {
  expect(
    await blocksOf(
      useFixture(),
      'A [spoiler]b\n\nc[/spoiler] d\n\n[spoiler]e\n\n- f',
    ),
  ).toEqual([
    { kind: 'text', runs: [{ text: 'A ' }, { text: 'b', spoiler: 1 }] },
    { kind: 'text', runs: [{ text: 'c', spoiler: 1 }, { text: ' d' }] },
    { kind: 'text', runs: [{ text: 'e', spoiler: 2 }] },
    { kind: 'item', runs: [{ text: 'f', spoiler: 2 }] },
  ])
})

test('a text made to be slow to read is read at once', async () => {
  const fixture = useFixture()
  for (const piece of ['_a ', '**a', '[a](', '<a ', '![', '[spoiler]', '*_'])
    expect(await blocksOf(fixture, piece.repeat(20_000))).toBeDefined()
})
