import { blockRow, FEED_ITEM } from './feed-words.ts'
import { newList, listVersion, type Edit } from './edits.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backName } from './page-names.ts'
import { listDetails } from './list-card.ts'
import {
  appendPage,
  companyText,
  countsText,
  feedDetails,
  feedHeadline,
  feedTarget,
  followWords,
  listSaveBody,
  listReaction,
  moveItem,
  openedProfile,
  personalClient,
  signedInState,
  writeupDetails,
} from './personal.ts'
import { profileInUse } from './profile-in-use.ts'
import type {
  FeedItemView,
  HistoryView,
  HistoryWatchView,
  ListJsonView,
  WatchView,
} from './social-views.ts'
import { latestDay, PROFILE_WORDS } from './profile-words.ts'
import { SITE_PAGES } from './site-pages.ts'

const feedWatch: WatchView = {
  id: 'app:1',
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

await test('a Perfil says since when, its numbers and the follow button (#2155, #2984)', () => {
  const { counts, since } = PROFILE_WORDS
  assert.equal(since('2026-11-02'), 'No Finder desde 2 nov 2026')
  assert.deepEqual(
    [
      counts.watched(1),
      counts.watched(1234),
      counts.lists(2),
      counts.followers(1),
      counts.following(0),
    ],
    ['1 título', '1.234 títulos', '2 Listas', '1 seguidor', '0 seguindo'],
  )
  // The latest of the Diário say the year only when it is another one.
  assert.equal(latestDay('2026-11-18', '2026-11-20'), '18 nov')
  assert.equal(latestDay('2025-11-18', '2026-11-20'), '18 nov 2025')
  assert.deepEqual(followWords('Ana', false), {
    state: null,
    action: 'Seguir',
  })
  assert.deepEqual(followWords('Ana', true), {
    state: 'Você segue Ana.',
    action: 'Deixar de seguir',
  })
})

const COUNTS = { films: 2, viewings: 2, shows: 0 }

await test('the next history page appends to the ones read', () => {
  const first: HistoryView = {
    items: [watch],
    total: 2,
    counts: COUNTS,
    next: 'a',
  }
  const other = { ...watch, film: 'tt0000002' }
  const second: HistoryView = {
    items: [other],
    total: 3,
    counts: COUNTS,
    next: null,
  }
  assert.deepEqual(appendPage(null, first), first)
  assert.deepEqual(appendPage(first, second), {
    items: [watch, other],
    total: 3,
    counts: COUNTS,
    next: null,
  })
})

await test('the client reads through the native module with each query, and refuses a broken answer', async () => {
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
    { profile: { handle: 'ana' }, lists: [], favorites: [], follow: null },
    { query: 'an', results: [], suggestions: [] },
  ]
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return answers.shift()
  })
  assert.equal(await account.signedIn(), true)
  assert.equal((await account.start()).code, 'BCDF-GHJK')
  assert.equal(await account.poll(), 'pending')
  assert.equal(await account.poll(), 'expired')
  assert.equal((await account.history('cursor', 'ana')).total, 1)
  await assert.rejects(account.history())
  assert.equal((await account.profile('ana')).profile.handle, 'ana')
  assert.deepEqual((await account.people(' an ')).results, [])
  assert.deepEqual(asked, [
    ['conta', { op: 'estado' }],
    ['conta', { op: 'entrar' }],
    ['conta', { op: 'confirmar' }],
    ['conta', { op: 'confirmar' }],
    [
      'conta',
      {
        op: 'ler',
        path: 'historico',
        query: { antes: 'cursor', de: 'ana' },
      },
    ],
    ['conta', { op: 'ler', path: 'historico' }],
    ['conta', { op: 'ler', path: 'perfil', query: { de: 'ana' } }],
    ['conta', { op: 'ler', path: 'pessoas', query: { q: 'an' } }],
  ])
})

const list: ListJsonView = {
  id: 'a1b2c3d4e5',
  owner: 'bruno',
  title: 'Faróis',
  description: null,
  ranked: true,
  visibility: 'private',
  editedOn: '2026-11-20',
  items: [{ film: 'tt0000001', title: 'Filme', year: 2020, note: 'O melhor' }],
}

void test('only public lists offer the same reactions as their feed card (#4313)', () => {
  assert.equal(listReaction(list, 'iara'), null)
  const shown = { ...list, visibility: 'public' } as const
  assert.deepEqual(listReaction(shown, 'iara'), {
    target: 'list:a1b2c3d4e5',
    title: 'Faróis',
    own: false,
  })
  assert.equal(listReaction(shown, 'bruno')?.own, true)
})

await test('a Lista line says what the site says, and one opens at its owner (#2110, #2155)', async () => {
  assert.equal(listDetails(list), '1 título, numerada, privada')
  assert.equal(
    listDetails({ ...list, ranked: false, visibility: 'public', items: [] }),
    '0 títulos',
  )
  const asked: unknown[] = []
  const answers: unknown[] = [
    { person: 'ana', lists: [] },
    { list, name: 'Bruno', covers: {}, viewer: 'owner' },
    { lists: 'no' },
  ]
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return answers.shift()
  })
  assert.equal((await account.lists('ana')).person, 'ana')
  assert.equal((await account.list('a1b2c3d4e5', 'bruno')).list.title, 'Faróis')
  await assert.rejects(account.lists())
  assert.deepEqual(asked.slice(0, 2), [
    ['conta', { op: 'ler', path: 'listas', query: { de: 'ana' } }],
    [
      'conta',
      { op: 'ler', path: 'lista', query: { id: 'a1b2c3d4e5', de: 'bruno' } },
    ],
  ])
})

await test('she saves a whole Lista, a film moved, as the site editor does (#2155)', async () => {
  const two = {
    ...list,
    items: [
      ...list.items,
      { film: 'tt0000002', title: 'Outro', year: null, note: null },
    ],
  }
  assert.deepEqual(
    moveItem(two.items, 1, -1).map((i) => i.film),
    ['tt0000002', 'tt0000001'],
  )
  assert.deepEqual(moveItem(two.items, 1, 1), two.items)
  assert.deepEqual(listSaveBody(two, { visibility: 'public' }), {
    id: 'a1b2c3d4e5',
    title: 'Faróis',
    description: null,
    ranked: true,
    visibility: 'public',
    items: [
      { film: 'tt0000001', note: 'O melhor' },
      { film: 'tt0000002', note: null },
    ],
  })
  const asked: unknown[] = []
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return { ok: true, id: 'b1b2c3d4e5' }
  })
  assert.deepEqual(await account.act('lista-criar', { title: 'Nova' }), {
    ok: true,
    id: 'b1b2c3d4e5',
  })
  assert.deepEqual(asked, [
    ['conta', { op: 'agir', path: 'lista-criar', body: { title: 'Nova' } }],
  ])
})

const ana = { handle: 'ana', name: 'Ana' }

await test('a Feed item opens with what the site says of it, and names what a Curtida is about (#2111, #2155)', () => {
  const block: FeedItemView = {
    kind: 'block',
    at: '2026-11-20',
    person: ana,
    id: 'import-letterboxd-2026-11-20',
    target: 'watches:ana.import-letterboxd-2026-11-20',
    films: 12,
    from: '2023-03-12',
    to: '2026-11-20',
    source: 'letterboxd',
    watches: [],
    poster: null,
  }
  const changed: Extract<FeedItemView, { kind: 'list' }> = {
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
    counts: { hearts: 2, comments: 1 },
  }
  const session: Extract<FeedItemView, { kind: 'session' }> = {
    kind: 'session',
    at: '2026-11-15',
    person: ana,
    watch: { ...feedWatch, rewatch: false, day: '2026-11-15' },
    with: { named: [{ handle: 'caio', name: 'Caio' }], you: true, others: 2 },
    poster: null,
  }
  const watched: FeedItemView = {
    kind: 'watch',
    at: '',
    person: ana,
    watch: feedWatch,
    poster: null,
  }
  assert.equal(feedHeadline(watched), 'Ana reviu')
  assert.equal(feedTarget(watched), 'seen:ana.tt0000001')
  assert.equal(feedDetails(watched), 'em 20 nov 2026')
  const imported = {
    ...watched,
    watch: { ...feedWatch, day: null, source: { kind: 'letterboxd' } },
  }
  assert.equal(feedDetails(imported), 'sem dia, pelo Letterboxd')
  assert.equal(feedHeadline(block), 'Ana viu 12 títulos')
  assert.equal(feedTarget(block), 'watches:ana.import-letterboxd-2026-11-20')
  assert.equal(feedHeadline(changed), 'Ana mudou uma Lista')
  assert.equal(feedDetails(changed), '1 título · numerada')
  assert.equal(feedTarget(changed), 'list:a1b2c3d4e5')
  assert.equal(countsText(changed.counts), '2 Curtidas · 1 comentário')
  assert.equal(countsText(undefined), '')
  assert.equal(feedHeadline(session), 'Ana viu')
  assert.equal(
    feedDetails(session),
    'numa Sessão em 15 nov 2026 · com você, Caio e mais 2 pessoas',
  )
  assert.equal(companyText({ named: [], you: false, others: 0 }), null)
  assert.equal(
    companyText({ named: [], you: false, others: 1 }),
    'com mais 1 pessoa',
  )
})

await test('a block says when its films were seen and where they came from (#2960)', () => {
  const { when } = FEED_ITEM
  assert.equal(when('20 nov 2026', '20 nov 2026', null), 'em 20 nov 2026')
  assert.equal(when('16 nov 2026', '20 nov 2026', null), 'de 16 a 20 nov 2026')
  assert.equal(
    when('30 nov 2026', '6 dez 2026', 'trakt'),
    'de 30 nov a 6 dez 2026 pelo Trakt',
  )
  assert.equal(
    when('12 mar 2023', '20 nov 2026', 'letterboxd'),
    'de 12 mar 2023 a 20 nov 2026 pelo Letterboxd',
  )
  assert.equal(when(null, null, 'imdb'), 'sem dia, pelo IMDb')
  assert.equal(when(null, null, null), 'não lembra quando')
})

await test('the row of a block shows every film while they fit, else how many more there are (#2960)', () => {
  assert.deepEqual(blockRow(5, [1, 2, 3, 4, 5]), {
    shown: [1, 2, 3, 4, 5],
    rest: 0,
  })
  assert.deepEqual(blockRow(12, [1, 2, 3, 4, 5]), {
    shown: [1, 2, 3, 4],
    rest: 8,
  })
})

await test('the Feed asks for blocks, and a block for its next page (#2960)', async () => {
  const asked: unknown[] = []
  const account = personalClient(async (_action, body) => {
    asked.push(body)
    return { items: [], next: null, block: { watches: [], next: null } }
  })
  await account.feed()
  await account.block('ana', 'semana-2026-11-16', 'depois')
  assert.deepEqual(asked, [
    { op: 'ler', path: 'feed', query: { blocos: '1' } },
    {
      op: 'ler',
      path: 'bloco',
      query: { de: 'ana', id: 'semana-2026-11-16', antes: 'depois' },
    },
  ])
})

await test('a Resenha says who and when (#2111)', () => {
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
    'Ana · não lembra quando',
  )
})

await test('she opens a page of the site signed in: the native side asks for the link and opens it (#2173)', async () => {
  const asked: unknown[] = []
  const account = personalClient(async (_action, body) => {
    asked.push(body)
    return {}
  })
  await account.openSite('/meu-gosto/importar')
  // And the page a QR names, with its code (#3038) and the open profile.
  await account.openSite('/tv?codigo=ABCDEFGH', 'iara')
  assert.deepEqual(asked, [
    { op: 'site', path: '/meu-gosto/importar', person: undefined },
    { op: 'site', path: '/tv?codigo=ABCDEFGH', person: 'iara' },
  ])
  assert.deepEqual(
    SITE_PAGES.map((page) => [page.path, page.label]),
    [
      ['/meu-gosto/importar', 'Importar'],
      ['/meu-gosto/levar', 'Exportar CSV'],
      ['/casas', 'Configurações da Casa'],
      ['/meu-gosto/dados', 'Baixar meus dados'],
    ],
  )
})

await test('phone persists before sending and leaves edits pending on refused authentication', async () => {
  let rows: unknown[] = []
  let online = false
  const account = personalClient(async (_, body) => {
    if (body.op === 'edicoes') {
      if (body.rows) rows = body.rows as unknown[]
      return { rows, id: '12345678-1234-1234-1234-123456789012' }
    }
    if (online) return { to: '/filme/tt9000403' }
    throw Object.assign(Error('expired'), { code: 'pair' })
  })
  const edits = account.edits('bruno')
  assert.deepEqual(
    await edits.save({
      film: 'tt9000403',
      input: { action: 'registrar' },
      version: 'v',
    }),
    { locked: true },
  )
  const [edit] = await edits.pending()
  assert.ok(edit)
  online = true
  await edits.retry(edit)
  assert.deepEqual(await edits.pending(), [])
})

await test('a phone restart keeps list creation and deletion separate until manual send or discard', async () => {
  let rows: Edit[] = []
  let online = false
  const open = () =>
    personalClient(async (_, body) => {
      if (body.op === 'edicoes') {
        if (body.rows) rows = body.rows as Edit[]
        return { rows, id: crypto.randomUUID() }
      }
      if (!online) throw new Error('offline')
      return { to: '/listas', listId: 'abc' }
    }).edits('bruno')
  await open().save(newList('Inverno'))
  await open().save({
    operation: 'delete',
    list: listSaveBody(list),
    version: listVersion(list),
  })
  online = true
  const edits = open()
  const [create, remove] = await edits.pending()
  assert.ok(create && remove)
  assert.equal(create.operation, 'create')
  assert.equal(remove.operation, 'delete')
  assert.equal((await edits.retry(create)).listId, 'abc')
  assert.deepEqual(await edits.pending(), [remove])
  await edits.discard(remove.id)
  assert.deepEqual(await open().pending(), [])
})

await test('opening a profile only uses an existing personal session and requires device approval', async () => {
  const calls: unknown[] = []
  const answers = [
    { signedIn: false },
    { signedIn: true },
    { ok: false },
    { signedIn: true },
    { ok: true },
  ]
  const account = personalClient(async (action, body) => {
    calls.push([action, body])
    return answers.shift()
  })
  assert.equal(await account.authorizeProfile('phone'), 'absent')
  assert.equal(await account.authorizeProfile('phone'), 'denied')
  assert.equal(await account.authorizeProfile('phone'), 'approved')
  const state = ['conta', { op: 'estado' }]
  const approval = [
    'conta',
    { op: 'autorizar-perfil', device: 'phone', person: undefined },
  ]
  assert.deepEqual(calls, [state, state, approval, state, approval])
})

await test('the phone hears who is in, and a profile it would not approve by itself asks the browser', async () => {
  const calls: unknown[] = []
  const account = personalClient(async (action, body) => {
    calls.push([action, body])
    return (body as { op: string }).op === 'estado'
      ? { signedIn: true }
      : { ok: false, confirm: true }
  })
  assert.equal(await account.authorizeProfile('phone', 'ana'), 'absent')
  assert.deepEqual(calls.at(-1), [
    'conta',
    { op: 'autorizar-perfil', device: 'phone', person: 'ana' },
  ])
})

void test('the picker passes nobody as the profile in use, whoever is tapped (#3199)', () => {
  const inside = { back: { chooser: { person: 'ana' } } }
  // Ajustes, in her own profile.
  assert.equal(profileInUse({ personal: 'ana', menu: inside }), 'ana')
  // The picker: before anyone is in, from Você with nobody in, and with
  // someone else in.
  assert.equal(profileInUse({ personal: 'ana' }), undefined)
  assert.equal(profileInUse({ personal: 'ana', menu: {} }), undefined)
  assert.equal(profileInUse({ personal: 'bruno', menu: inside }), undefined)
  // The Casa's own page edits nobody's profile.
  assert.equal(profileInUse({ menu: inside }), undefined)
})

await test('only the unlocked account chooser can read history after a cancelled PIN or profile switch', async () => {
  const replies: unknown[] = [
    { signedIn: true },
    { signedIn: true },
    { profile: { handle: 'ana' }, lists: [], favorites: [] },
    { signedIn: true },
    { profile: { handle: 'ana' }, lists: [], favorites: [] },
    { items: [], total: 0, next: null },
  ]
  const account = personalClient(async () => replies.shift())
  assert.equal((await signedInState(account)).kind, 'locked')
  assert.equal((await signedInState(account, 'teo')).kind, 'locked')
  assert.equal((await signedInState(account, 'ana')).kind, 'in')
  assert.equal(replies.length, 0)
})

await test('Voltar names the page under the open one, or the one it all opened over (#2809)', () => {
  const profile = { kind: 'profile', handle: 'iara' } as const
  const following = {
    kind: 'follows',
    handle: 'ana',
    name: 'Ana',
    side: 'following',
  } as const
  assert.equal(backName([], 'Amigos'), 'Amigos')
  assert.equal(backName([following], 'Amigos'), 'Amigos')
  assert.equal(backName([following], 'Amigos', profile), 'Perfil')
  assert.equal(backName([], 'Amigos', profile), 'Título')
  assert.equal(backName([following, profile], 'Amigos'), 'Seguindo')
  assert.equal(
    backName([{ ...following, side: 'followers' }, profile], 'Amigos'),
    'Seguidores',
  )
  assert.equal(backName([{ kind: 'lists' }, profile], 'Você'), 'Listas')
})

void test('her Conta comes back from the browser: the link goes to the phone, which says how it ended (#3198)', async () => {
  const asked: unknown[] = []
  const answers = [
    {},
    { status: 'none' },
    { status: 'done' },
    { status: 'unpaired' },
    { status: 'something else' },
  ]
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return answers.shift()
  })
  const link = 'https://finder.example/oauth/app?code=c&state=s'
  await account.askBrowser()
  assert.equal(await account.comeBack(link), 'none')
  assert.equal(await account.comeBack(link), 'done')
  // She is in, and the Casa she chose is not (#3199).
  assert.equal(await account.comeBack(link), 'unpaired')
  assert.equal(await account.comeBack(link), 'expired')
  assert.deepEqual(asked.slice(0, 2), [
    ['conta', { op: 'continuar' }],
    ['conta', { op: 'voltar', link }],
  ])
})

void test('a code she confirmed may not connect the Casa, and the phone says so (#3985)', async () => {
  const answers = ['unpaired', 'done', 'something else']
  const account = personalClient(async () => ({ status: answers.shift() }))
  assert.equal(await account.poll(), 'unpaired')
  assert.equal(await account.poll(), 'done')
  assert.equal(await account.poll(), 'expired')
})

void test('without a Casa, her own Conta is who uses the phone (#3198)', async () => {
  let casa: boolean | undefined = false
  const account = personalClient(async (_, body) => {
    if (body.op === 'estado') return { signedIn: true, casa }
    return body.path === 'perfil'
      ? { profile: { handle: 'ana' }, lists: [] }
      : { items: [], total: 0, next: null }
  })
  assert.equal((await signedInState(account)).kind, 'in')
  assert.equal((await signedInState(account, 'bruno')).kind, 'locked')
  // Only the phone says so, never the page it came from.
  casa = true
  assert.equal((await signedInState(account)).kind, 'locked')
  casa = undefined
  assert.equal((await signedInState(account)).kind, 'locked')
})

await test('after a start without connection, the import reads whose Conta it is first (#5146)', async () => {
  const calls: string[] = []
  let reader: string | undefined
  const account = personalClient(async (_action, body) => {
    calls.push([body.op, body.path].filter(Boolean).join(' '))
    if (body.op === 'leitor') return { person: reader }
    if (body.path === 'perfil') reader = 'ana'
    return {}
  })
  await account.importFile('ana', { action: 'preview' })
  assert.deepEqual(calls, ['leitor', 'ler perfil', 'agir importar'])
  calls.length = 0
  await account.importFile('ana', { action: 'apply' })
  assert.deepEqual(calls, ['leitor', 'agir importar'])
})

await test('the profile of someone else reads and writes by the Casa, and opens nothing of a sign-in (#3680)', async () => {
  const calls: unknown[] = []
  const request = async (action: string, body: Record<string, unknown>) => {
    calls.push([action, body])
    return { rows: [], id: 'x', ok: true }
  }
  const bruno = personalClient(openedProfile(request, 'bruno'))
  assert.deepEqual(await bruno.access(), {
    person: 'bruno',
    signedIn: true,
    alone: false,
  })
  assert.equal(await bruno.reader(), 'bruno')
  assert.deepEqual(calls, [])
  await bruno.act('seguir', { handle: 'iara', on: true })
  await bruno.edits('bruno').pending()
  assert.deepEqual(calls, [
    [
      'pessoal',
      {
        person: 'bruno',
        op: 'agir',
        path: 'seguir',
        body: { handle: 'iara', on: true },
      },
    ],
    ['conta', { op: 'edicoes', person: 'bruno', rows: undefined }],
  ])
  calls.length = 0
  const refused = { code: 'refused' }
  await assert.rejects(bruno.openSite('/casas', 'bruno'), refused)
  await assert.rejects(bruno.signOut(), refused)
  await assert.rejects(bruno.start(), refused)
  await assert.rejects(bruno.askBrowser(), refused)
  assert.deepEqual(calls, [])
})

await test('Para ver is read by her Conta, in all her Casas (#3684)', async () => {
  const asked: unknown[] = []
  const view = { films: [], total: 0, next: null }
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return view
  })
  assert.deepEqual(await account.toWatch({ situacao: 'comecados' }, '40'), view)
  assert.deepEqual(asked, [
    [
      'conta',
      {
        op: 'ler',
        path: 'para-ver',
        query: { situacao: 'comecados', cursor: '40' },
      },
    ],
  ])
  const old = personalClient(async () => ({ error: 'x' }))
  await assert.rejects(old.toWatch({}))
})
