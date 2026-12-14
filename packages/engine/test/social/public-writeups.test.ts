// Resenhas (#1679, map #1676): the public entries of the Diário with a
// Resenha, from anyone whose Perfil the viewer sees, "Populares da semana"
// first (Curtidas and comments of the last 7 days), then the newest, a
// page at a time, each entry through the visibility rule.

import { expect, test } from 'vite-plus/test'
import {
  block,
  comment,
  heart,
  hide,
  publicWriteups,
  setProfilePublic,
  signIn,
  type PublicWriteup,
  type RunOptions,
} from '../../src/index.ts'
import { watch } from './watch.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

const on = (day: string) => ({ FILMES_HOJE: day })

/** Who wrote each item, and about which film. */
const what = (items: readonly PublicWriteup[]) =>
  items.map((item) => `${item.person.handle}:${item.entry.film}`)

test('has the public entries with a Resenha of anyone she sees, newest first', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')

  const older = await fixture.ok(
    watch(beto.person, {
      film: 'tt9000101',
      watched: '2026-11-01',
      rating: 8,
      text: 'O farol no fim.',
      spoiler: true,
    }),
    on('2026-11-02'),
    beto.as,
  )
  await fixture.ok(
    watch(caio.person, { film: 'tt9000102', text: 'Do Caio.' }),
    on('2026-11-05'),
    caio.as,
  )
  await fixture.ok(
    watch(ana.person, { film: 'tt9000103', text: 'Minha.' }),
    {},
    ana.as,
  )
  // Out: private, no Resenha, a blank one, and a closed Perfil.
  await fixture.ok(
    watch(beto.person, {
      film: 'tt9000104',
      text: 'Só minha.',
      private: true,
    }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000105', rating: 7 }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000102', text: '   ' }),
    {},
    beto.as,
  )
  const dora = await signUp(fixture, 'dora', 'Dora')
  await fixture.ok(
    watch(dora.person, { film: 'tt9000101', text: 'Da Dora.' }),
    {},
    dora.as,
  )
  await fixture.ok(
    setProfilePublic({ person: 'dora', public: false }),
    {},
    dora.as,
  )

  const page = await fixture.ok(publicWriteups({ viewer: 'ana' }))

  expect(what(page.items)).toEqual([
    'ana:tt9000103',
    'caio:tt9000102',
    'beto:tt9000101',
  ])
  expect(page.next).toBeNull()
  expect(page.items[2]).toEqual({
    at: '2026-11-02',
    person: { handle: 'beto', name: 'Beto' },
    entry: {
      id: older.id,
      film: 'tt9000101',
      title: older.title,
      year: expect.any(Number),
      kind: 'film',
      watched: '2026-11-01',
      rating: 8,
      rewatched: false,
      writeup: 'O farol no fim.',
      spoiler: true,
      target: 'seen:beto.tt9000101',
    },
    popular: false,
    hearts: 0,
    comments: 0,
    hearted: false,
  })
  // Her own closed Perfil keeps her entry out for her too.
  expect(
    what((await fixture.ok(publicWriteups({ viewer: 'dora' }))).items),
  ).not.toContain('dora:tt9000101')
  expect(await fixture.ok(publicWriteups({ viewer: null }))).toEqual({
    items: [],
    next: null,
  })
})

test('puts the popular of the week first, by Curtidas and comments of the last 7 days', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')

  const write = (film: string, day: string) =>
    fixture.ok(
      watch(beto.person, { film, text: `Sobre ${film}.` }),
      on(day),
      beto.as,
    )
  const old = await write('tt9000101', '2026-10-01')
  const quiet = await write('tt9000102', '2026-11-19')
  const liked = await write('tt9000103', '2026-11-01')
  const talked = await write('tt9000104', '2026-11-03')
  const stale = await write('tt9000105', '2026-11-10')

  // Two reactions this week on two entries: a tie, the newer first.
  await fixture.ok(heart({ target: liked.target }), on('2026-11-14'), ana.as)
  await fixture.ok(heart({ target: liked.target }), {}, caio.as)
  await fixture.ok(
    comment({ target: talked.target, text: 'Bom!', author: AUTHOR }),
    {},
    ana.as,
  )
  await fixture.ok(
    comment({
      target: talked.target,
      text: 'Concordo.',
      author: AUTHOR,
    }),
    on('2026-11-17'),
    caio.as,
  )
  // Three on the oldest, one of them this week: it leads with one.
  await fixture.ok(heart({ target: old.target }), on('2026-11-20'), ana.as)
  // Older than the week: counted, not popular.
  await fixture.ok(heart({ target: stale.target }), on('2026-11-13'), ana.as)
  await fixture.ok(heart({ target: old.target }), on('2026-11-13'), caio.as)

  const { items } = await fixture.ok(publicWriteups({ viewer: 'ana' }))

  expect(items.map((item) => item.entry.id)).toEqual([
    talked.id,
    liked.id,
    old.id,
    quiet.id,
    stale.id,
  ])
  expect(items.map((item) => item.popular)).toEqual([
    true,
    true,
    true,
    false,
    false,
  ])
  expect(items[1]).toMatchObject({ hearts: 2, comments: 0, hearted: true })
  expect(items[2]).toMatchObject({ hearts: 2, hearted: true })
  expect(items[4]).toMatchObject({ hearts: 1, popular: false })

  // A week later, nothing is popular: the newest first.
  const later = await fixture.ok(
    publicWriteups({ viewer: 'ana' }),
    on('2026-11-27'),
  )
  expect(later.items.map((item) => item.entry.id)).toEqual([
    quiet.id,
    stale.id,
    talked.id,
    liked.id,
    old.id,
  ])
})

test('a Bloqueio and an Oculto keep entries and reactions out', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  const vera = await signUp(fixture, 'vera', 'Vera')
  fixture.docs.write(
    'people/vera.md',
    fixture.docs.read('people/vera.md').replace(/^---\n/, '---\nadmin: true\n'),
  )

  const betos = await fixture.ok(
    watch(beto.person, { film: 'tt9000101', text: 'Do Beto.' }),
    {},
    beto.as,
  )
  await fixture.ok(heart({ target: betos.target }), {}, caio.as)
  const caios = await fixture.ok(
    watch(caio.person, { film: 'tt9000102', text: 'Do Caio.' }),
    {},
    caio.as,
  )
  await fixture.ok(block({ handle: 'caio' }), {}, ana.as)
  await fixture.ok(hide({ target: caios.target, reason: 'spam' }), {}, vera.as)

  const forAna = await fixture.ok(publicWriteups({ viewer: 'ana' }))
  expect(what(forAna.items)).toEqual(['beto:tt9000101'])
  // Caio's Curtida does not count for whom he is blocked from.
  expect(forAna.items[0]).toMatchObject({ hearts: 0, popular: false })

  const forBeto = await fixture.ok(publicWriteups({ viewer: 'beto' }))
  expect(what(forBeto.items)).toEqual(['beto:tt9000101'])
  expect(forBeto.items[0]).toMatchObject({ hearts: 1, popular: true })
  // The admin passes the Oculto.
  expect(
    what((await fixture.ok(publicWriteups({ viewer: 'vera' }))).items),
  ).toEqual(['beto:tt9000101', 'caio:tt9000102'])
})

test('pages walk every entry once, and a bad size is refused', async () => {
  const fixture = useFixture()
  const beto = await signUp(fixture, 'beto', 'Beto')
  await signUp(fixture, 'ana', 'Ana')
  const films = ['tt9000101', 'tt9000102', 'tt9000103', 'tt9000104']
  for (const [i, film] of films.entries())
    await fixture.ok(
      watch(beto.person, { film, watched: `2026-11-1${i}`, text: 'Texto.' }),
      {},
      beto.as,
    )
  const all = await fixture.ok(publicWriteups({ viewer: 'ana' }))

  const seen: string[] = []
  let cursor: string | undefined
  for (;;) {
    const page = await fixture.ok(
      publicWriteups({
        viewer: 'ana',
        limit: 3,
        ...(cursor === undefined ? {} : { cursor }),
      }),
    )
    seen.push(...page.items.map((item) => item.entry.id))
    if (page.next === null) break
    cursor = page.next
  }

  expect(seen).toEqual(all.items.map((item) => item.entry.id))
  expect(what(all.items)).toEqual(films.toReversed().map((f) => `beto:${f}`))
  const done = await fixture.run(publicWriteups({ viewer: 'ana', limit: 0 }))
  expect(done.exitCode).toBe(2)
})
