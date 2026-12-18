import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  appendHistory,
  appendPage,
  companyText,
  feedDetails,
  feedHeadline,
  writeupDetails,
  type PersonalFeedItem,
  type PersonalFeedWatch,
  memberSince,
  personalClient,
  profileCounts,
  watchDetails,
  type PersonalHistory,
  type PersonalWatch,
} from './personal.ts'

const watch: PersonalWatch = {
  film: 'tt0000001',
  title: 'Filme',
  year: 2020,
  kind: 'film',
  day: '2026-11-20',
  rating: 8,
  text: null,
  spoiler: false,
  rewatch: true,
  private: true,
  source: 'app',
}

await test('a watch says its day, Nota, Reprise, Fonte and "só você" in the site words (#2102)', () => {
  assert.equal(
    watchDetails(watch),
    '20/11/2026 · Nota 8 · Reprise · Finder · Só você',
  )
  assert.equal(
    watchDetails({
      ...watch,
      day: null,
      rating: null,
      rewatch: false,
      private: false,
      source: 'letterboxd',
    }),
    'Não lembro o dia · Letterboxd',
  )
})

await test('her Perfil header says since when and her counts', () => {
  assert.equal(memberSince('2026-11-02'), 'No filmes desde novembro de 2026')
  assert.deepEqual(
    profileCounts({
      counts: { history: 1, lists: 2, followers: 1, following: 0, watched: 0 },
    }),
    ['1 vez no Histórico', '2 Listas', '1 seguidor', 'seguindo 0'],
  )
})

await test('the next history page appends to the ones read', () => {
  const first: PersonalHistory = { items: [watch], total: 2, next: 'a' }
  const second: PersonalHistory = {
    items: [{ ...watch, film: 'tt0000002' }],
    total: 2,
    next: null,
  }
  assert.deepEqual(appendHistory(null, first), first)
  assert.deepEqual(
    appendHistory(first, second).items.map((item) => item.film),
    ['tt0000001', 'tt0000002'],
  )
  assert.equal(appendHistory(first, second).next, null)
})

await test('the client asks the native module for each step, and refuses a broken answer', async () => {
  const asked: unknown[] = []
  const answers: unknown[] = [
    { signedIn: true },
    {
      code: 'BCDF-GHJK',
      url: 'https://finder.example/oauth/device?user_code=BCDF-GHJK',
    },
    { status: 'pending' },
    { status: 'something else' },
    { items: [watch], total: 1, next: null },
    { items: 'no' },
  ]
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return answers.shift()
  })
  assert.equal(await account.signedIn(), true)
  assert.equal((await account.start()).code, 'BCDF-GHJK')
  assert.equal(await account.poll(), 'pending')
  assert.equal(await account.poll(), 'expired')
  assert.equal((await account.history('cursor')).total, 1)
  await assert.rejects(account.history())
  assert.deepEqual(asked, [
    ['conta', { op: 'estado' }],
    ['conta', { op: 'entrar' }],
    ['conta', { op: 'confirmar' }],
    ['conta', { op: 'confirmar' }],
    ['conta', { op: 'ler', path: 'historico', before: 'cursor' }],
    ['conta', { op: 'ler', path: 'historico' }],
  ])
})

const ana = { handle: 'ana', name: 'Ana' }
const feedWatch: PersonalFeedWatch = {
  film: 'tt0000001',
  title: 'Filme',
  year: 2020,
  kind: 'film',
  day: '2026-11-20',
  rating: 8,
  text: null,
  spoiler: false,
  rewatch: true,
  source: 'app',
}

await test('a Feed item opens with what the site says of it (#2111)', () => {
  const imports: PersonalFeedItem = {
    kind: 'imports',
    at: '2023-03-12',
    person: ana,
    source: 'letterboxd',
    day: '2023-03-12',
    watches: [feedWatch, feedWatch, feedWatch],
  }
  const list: PersonalFeedItem = {
    kind: 'list',
    at: '2026-11-20',
    person: ana,
    list: {
      title: 'Faroles',
      description: null,
      ranked: true,
      created: false,
      films: 1,
      preview: [],
    },
  }
  const session: PersonalFeedItem = {
    kind: 'session',
    at: '2026-11-15',
    person: ana,
    watch: { ...feedWatch, rewatch: false, day: '2026-11-15' },
    with: { named: ['Caio'], you: true, others: 2 },
  }
  assert.equal(
    feedHeadline({ kind: 'watch', at: '', person: ana, watch: feedWatch }),
    'Ana reviu',
  )
  assert.equal(feedHeadline(imports), 'Ana viu 3 filmes')
  assert.equal(feedDetails(imports), '12/03/2023 · pelo Letterboxd')
  assert.equal(feedHeadline(list), 'Ana mudou uma Lista')
  assert.equal(feedDetails(list), 'Faroles · 1 filme · numerada')
  assert.equal(feedHeadline(session), 'Ana viu')
  assert.equal(
    feedDetails(session),
    'Numa Sessão em 15/11/2026 · com você, Caio e mais 2 pessoas · Nota 8',
  )
  assert.equal(companyText({ named: [], you: false, others: 0 }), null)
  assert.equal(
    companyText({ named: [], you: false, others: 1 }),
    'com mais 1 pessoa',
  )
})

await test('a Resenha says who, when, the Nota and its Curtidas (#2111)', () => {
  assert.equal(
    writeupDetails({
      at: '2026-11-20',
      person: ana,
      film: 'tt0000001',
      title: 'Filme',
      year: 2020,
      kind: 'film',
      day: null,
      rating: 9,
      rewatch: false,
      text: 'O farol no fim.',
      spoiler: true,
      popular: true,
      hearts: 1,
      comments: 2,
    }),
    'Ana · Não lembra quando · Nota 9 · 1 Curtida · 2 comentários',
  )
})

await test('a page of the Feed appends to the ones read (#2111)', () => {
  const first = { items: [1], next: 'a' }
  assert.deepEqual(appendPage(null, first), first)
  assert.deepEqual(appendPage(first, { items: [2], next: null }), {
    items: [1, 2],
    next: null,
  })
})
