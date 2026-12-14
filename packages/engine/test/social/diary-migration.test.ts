// The Diário's entries move into the Histórico (#1744, map #1740): the
// start-up reload turns every `diary/<slug>/<id>.md` into a `## Já vistos`
// line of hers with its day, Nota, Resenha, spoiler, "só eu" and Revisão,
// and the document goes. The watch keeps the entry's id: its Fato and its
// target (`diary:<id>`) stay, so Curtidas and comments still find it.

import { Effect, Logger } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  heart,
  history,
  reloadData,
  signIn,
  socialCounts,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const entry = (
  fields: Record<string, string | number | boolean | null>,
  writeup = '',
) =>
  `---\n${Object.entries(fields)
    .map(([key, value]) => `${key}: ${value === null ? 'null' : value}\n`)
    .join('')}---\n${writeup}`

/** Two entries of Bruno's, as the Diário wrote them. */
const withEntries = (fixture: Fixture) => {
  fixture.docs.write(
    'diary/bruno/2026-11-15-1.md',
    entry(
      {
        film: 'tt9000401',
        title: 'Cais',
        watched: '2026-11-15',
        rating: 8,
        rewatched: true,
        spoiler: true,
        visibility: 'public',
        created: '2026-11-16',
      },
      'Lindo até o fim.\nO fim!\n',
    ),
  )
  fixture.docs.write(
    'diary/bruno/2026-11-18-1.md',
    entry({
      film: 'tt9000302',
      title: 'Outro',
      watched: null,
      rewatched: false,
      spoiler: false,
      visibility: 'private',
      created: '2026-11-18',
    }),
  )
}

const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

test('the reload turns each Diário entry into a watch of her Histórico, with its day, Nota, Resenha and marks, and the document goes', async () => {
  const fixture = useFixture()
  withEntries(fixture)
  await fixture.ok(reloadData)
  expect(fixture.docs.exists('diary')).toBe(false)
  expect(fixture.docs.read('people/bruno.md')).toContain(
    '· diário 2026-11-15-1',
  )
  const page = await fixture.ok(
    history({ person: 'bruno', viewer: 'bruno', limit: 100 }),
  )
  const open = page.items.find((item) => item.target === 'diary:2026-11-15-1')
  expect(open).toMatchObject({
    film: 'tt9000401',
    day: '2026-11-15',
    rating: 8,
    text: 'Lindo até o fim.\nO fim!',
    spoiler: true,
    rewatch: true,
    visibility: 'public',
    editable: true,
    source: { kind: 'app', name: 'diário' },
  })
  expect(open?.id).toMatch(/^diario:/)
  const private_ = page.items.find(
    (item) => item.target === 'diary:2026-11-18-1',
  )
  expect(private_).toMatchObject({
    film: 'tt9000302',
    rating: null,
    visibility: 'private',
  })
})

test('a second reload changes nothing: the entry is migrated once', async () => {
  const fixture = useFixture()
  withEntries(fixture)
  await fixture.ok(reloadData)
  const once = fixture.docs.read('people/bruno.md')
  await fixture.ok(reloadData)
  expect(fixture.docs.read('people/bruno.md')).toBe(once)
})

test('the migrated watch keeps its target: a Curtida on the entry still finds it', async () => {
  const fixture = useFixture()
  const olga = await signUp(fixture, 'olga', 'Olga')
  const ana = await signUp(fixture, 'ana', 'Ana')
  fixture.docs.write(
    `diary/${olga.person}/2026-11-15-1.md`,
    entry(
      {
        film: 'tt9000401',
        title: 'Cais',
        watched: '2026-11-15',
        rating: 8,
        rewatched: false,
        spoiler: false,
        visibility: 'public',
        created: '2026-11-16',
      },
      'Lindo.\n',
    ),
  )
  await fixture.ok(reloadData)
  await fixture.ok(heart({ target: 'diary:2026-11-15-1' }), {}, ana.as)
  const counts = await fixture.ok(
    socialCounts({ targets: ['diary:2026-11-15-1'], viewer: ana.person }),
  )
  expect(counts[0]).toMatchObject({
    target: 'diary:2026-11-15-1',
    hearts: 1,
    hearted: true,
  })
})

test('an entry that does not read stays, and the others still move', async () => {
  const fixture = useFixture()
  withEntries(fixture)
  const broken = 'diary/bruno/2026-11-19-1.md'
  fixture.docs.write(broken, entry({ film: 'tt9000401', rating: 'oito' }))

  await fixture.ok(reloadData)

  expect(fixture.docs.exists(broken)).toBe(true)
  expect(fixture.docs.exists('diary/bruno/2026-11-15-1.md')).toBe(false)
  expect(
    (await fixture.ok(history({ person: 'bruno', viewer: 'bruno' }))).items.map(
      (item) => item.target,
    ),
  ).toEqual(
    expect.arrayContaining(['diary:2026-11-15-1', 'diary:2026-11-18-1']),
  )
})

test('an entry of a Pessoa whose file is gone goes, and the log says so', async () => {
  const fixture = useFixture()
  const orphan = 'diary/ninguem/2026-11-15-1.md'
  fixture.docs.write(
    orphan,
    entry({
      film: 'tt9000401',
      title: 'Cais',
      watched: null,
      rewatched: false,
      spoiler: false,
      visibility: 'public',
      created: '2026-11-16',
    }),
  )
  const logged: string[] = []

  const logger = Logger.make(({ message }) => {
    logged.push(
      (Array.isArray(message) ? message : [message]).map(String).join(' '),
    )
  })

  await fixture.ok(reloadData.pipe(Effect.provide(Logger.layer([logger]))))

  expect(fixture.docs.exists(orphan)).toBe(false)
  expect(logged.join('\n')).toContain(orphan)
})
