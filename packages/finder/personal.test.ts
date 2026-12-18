import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  appendPage,
  companyText,
  feedDetails,
  feedHeadline,
  followWords,
  heartWords,
  listDetails,
  listsWords,
  memberSince,
  personalClient,
  profileCounts,
  watchDetails,
  writeupDetails,
} from './personal.ts'
import type {
  FeedItemView,
  FilmListView,
  HistoryView,
  HistoryWatchView,
  WatchView,
} from './social-views.ts'

const feedWatch: WatchView = {
  id: 'f1',
  film: 'tt0000001',
  title: 'Filme',
  year: 2020,
  kind: 'film',
  day: '2026-11-20',
  rating: 8,
  text: null,
  spoiler: false,
  rewatch: true,
  source: { kind: 'app' },
  target: 'seen:ana.tt0000001',
}

const watch: HistoryWatchView = {
  ...feedWatch,
  editable: true,
  visibility: 'private',
  poster: null,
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
      visibility: 'public',
      source: { kind: 'letterboxd' },
    }),
    'Não lembro o dia · Letterboxd',
  )
})

await test('a Perfil header says since when and the counts, and its Seguir button the site words (#2155)', () => {
  assert.equal(memberSince('2026-11-02'), 'No Finder desde novembro de 2026')
  assert.deepEqual(
    profileCounts({
      counts: { history: 1, lists: 2, followers: 1, following: 0, watched: 0 },
    }),
    ['1 vez no Histórico', '2 Listas', '1 seguidor', 'seguindo 0'],
  )
  assert.equal(
    profileCounts({
      counts: {
        history: 1234,
        lists: 1,
        followers: 0,
        following: 0,
        watched: 0,
      },
    })[0],
    '1.234 vezes no Histórico',
  )
  assert.equal(followWords('Ana', null), null)
  assert.deepEqual(followWords('Ana', { following: false }), {
    state: null,
    action: 'Seguir',
  })
  assert.deepEqual(followWords('Ana', { following: true }), {
    state: 'Você segue Ana.',
    action: 'Deixar de seguir',
  })
  assert.equal(heartWords(false), 'Curtir')
  assert.equal(heartWords(true), 'Curtiu')
})

await test('the next history page appends to the ones read', () => {
  const first: HistoryView = { items: [watch], total: 2, next: 'a' }
  const second: HistoryView = {
    items: [{ ...watch, film: 'tt0000002' }],
    total: 3,
    next: null,
  }
  assert.deepEqual(appendPage(null, first), first)
  assert.deepEqual(appendPage(first, second), {
    items: [watch, { ...watch, film: 'tt0000002' }],
    total: 3,
    next: null,
  })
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
    { items: [], total: 0, next: null },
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
  assert.equal((await account.history(null, 'ana')).total, 0)
  await assert.rejects(account.history())
  assert.deepEqual(asked, [
    ['conta', { op: 'estado' }],
    ['conta', { op: 'entrar' }],
    ['conta', { op: 'confirmar' }],
    ['conta', { op: 'confirmar' }],
    ['conta', { op: 'ler', path: 'historico', query: { antes: 'cursor' } }],
    ['conta', { op: 'ler', path: 'historico', query: { de: 'ana' } }],
    ['conta', { op: 'ler', path: 'historico' }],
  ])
})

const faróis: FilmListView = {
  id: 'a1b2c3d4e5',
  owner: 'bruno',
  title: 'Faróis',
  description: null,
  ranked: true,
  visibility: 'private',
  editedOn: '2026-11-20',
  items: [{ film: 'tt0000001', title: 'Filme', year: 2020, note: null }],
}

await test('Listas, a Lista and a Perfil go through the native module with their query, and a Lista line says what the site says (#2110, #2155)', async () => {
  assert.equal(listDetails(faróis), '1 filme, numerada, privada')
  assert.equal(
    listDetails({ ...faróis, ranked: false, visibility: 'public', items: [] }),
    '0 filmes',
  )
  const profile = {
    profile: {
      handle: 'ana',
      name: 'Ana',
      memberSince: '2026-11-02',
      public: true,
      counts: { lists: 0, followers: 0, following: 0, watched: 0, history: 0 },
    },
    lists: [],
    favorites: [],
    follow: { following: false },
  }
  const asked: unknown[] = []
  const answers: unknown[] = [
    { person: 'bruno', lists: [faróis] },
    { list: faróis, name: 'Bruno', covers: {}, viewer: 'owner' },
    profile,
    { ...profile, follow: null },
    { lists: 'no' },
    { ...profile, follow: undefined },
  ]
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return answers.shift()
  })
  assert.equal((await account.lists()).lists.length, 1)
  assert.equal((await account.list('bruno', 'a1b2c3d4e5')).list.title, 'Faróis')
  assert.equal((await account.profile('ana')).profile.name, 'Ana')
  assert.equal((await account.profile(undefined, true)).follow, null)
  await assert.rejects(account.lists())
  await assert.rejects(account.profile('ana'))
  assert.deepEqual(asked.slice(0, 4), [
    ['conta', { op: 'ler', path: 'listas' }],
    [
      'conta',
      { op: 'ler', path: 'lista', query: { de: 'bruno', id: 'a1b2c3d4e5' } },
    ],
    ['conta', { op: 'ler', path: 'perfil', query: { de: 'ana' } }],
    ['conta', { op: 'ler', path: 'perfil', query: { como: 'seguidor' } }],
  ])
})

await test('Seguir and Curtir go to the server as writes (#2155)', async () => {
  const asked: unknown[] = []
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return {}
  })
  await account.follow('ana', true)
  await account.heart('seen:ana.tt0000001', false)
  assert.deepEqual(asked, [
    [
      'conta',
      { op: 'agir', path: 'seguir', body: { handle: 'ana', on: true } },
    ],
    [
      'conta',
      {
        op: 'agir',
        path: 'curtir',
        body: { target: 'seen:ana.tt0000001', on: false },
      },
    ],
  ])
})

const ana = { handle: 'ana', name: 'Ana' }

await test('a Feed item opens with what the site says of it, and its Curtidas (#2111, #2155)', () => {
  const imports: FeedItemView = {
    kind: 'imports',
    at: '2023-03-12',
    person: ana,
    id: 'd1',
    target: 'imports:d1',
    source: { kind: 'letterboxd' },
    day: '2023-03-12',
    watches: [feedWatch, feedWatch, feedWatch],
    poster: null,
  }
  const list: FeedItemView = {
    kind: 'list',
    at: '2026-11-20',
    person: ana,
    list: {
      id: 'a1b2c3d4e5',
      title: 'Faroles',
      description: null,
      ranked: true,
      created: false,
      films: 1,
      preview: [],
    },
    poster: null,
    counts: { hearts: 2, comments: 0 },
  }
  const session: FeedItemView = {
    kind: 'session',
    at: '2026-11-15',
    person: ana,
    watch: { ...feedWatch, rewatch: false, day: '2026-11-15' },
    with: { named: [{ handle: 'caio', name: 'Caio' }], you: true, others: 2 },
    poster: null,
  }
  assert.equal(
    feedHeadline({
      kind: 'watch',
      at: '',
      person: ana,
      watch: feedWatch,
      poster: null,
    }),
    'Ana reviu',
  )
  assert.equal(feedHeadline(imports), 'Ana viu 3 filmes')
  assert.equal(feedDetails(imports), '12/03/2023 · pelo Letterboxd')
  assert.equal(feedHeadline(list), 'Ana mudou uma Lista')
  assert.equal(feedDetails(list), 'Faroles · 1 filme · numerada · 2 Curtidas')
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
      kind: 'watch',
      at: '2026-11-20',
      person: ana,
      watch: { ...feedWatch, day: null, rating: 9, rewatch: false },
      poster: null,
      counts: { hearts: 1, comments: 2 },
      popular: true,
    }),
    'Ana · Não lembra quando · Nota 9 · 1 Curtida · 2 comentários',
  )
})

await test('the Listas heading says whose they are', () => {
  assert.deepEqual(listsWords(null), {
    heading: 'Listas',
    empty: 'Você ainda não tem nenhuma Lista. Crie as suas no site.',
  })
  assert.deepEqual(listsWords('Ana'), {
    heading: 'Listas de Ana',
    empty: 'Ana não tem nenhuma Lista que você possa ver.',
  })
})
