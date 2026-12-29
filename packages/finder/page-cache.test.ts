import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { personalClient } from './personal.ts'
import { partKey, saveShowProgress } from './episode-marks.ts'
import { finderClient } from './client.ts'
import { titleFacts } from './title-facts.ts'
import {
  devicePageStore,
  authorizedPages as authorized,
  offlineNote,
  pageOf,
  pageKey,
  savedPages as cache,
  type PageStore,
  type SavedPage,
} from './page-cache.ts'

const now = () => new Date('2026-12-18T00:00:00Z')
const savedPages = (
  request: Parameters<typeof cache>[0],
  store: PageStore,
  clock = now,
) => cache(request, store, clock)
const authorizedPages = (
  request: Parameters<typeof authorized>[0],
  store: PageStore,
) => authorized(request, store, now)

function memoryStore(): PageStore & {
  pages: Map<string, SavedPage>
  forgotten: string[]
} {
  const pages = new Map<string, SavedPage>()
  const forgotten: string[] = []
  return {
    pages,
    forgotten,
    read: async (key) => pages.get(key) ?? null,
    write: async (key, page) => void pages.set(key, page),
    clear: async (prefix) => {
      for (const key of pages.keys())
        if (key.startsWith(prefix)) pages.delete(key)
    },
    forgetPerson: async (person) => {
      forgotten.push(person)
      pages.clear()
    },
  }
}

void test('a page she opened comes back at once on the next launch', async () => {
  const store = memoryStore()
  const first = savedPages(async () => ({ shelves: ['old'] }), store)
  await first.request('prateleiras', { person: 'ana' })
  let asked = 0
  const next = savedPages(async () => {
    asked++
    return new Promise(() => {})
  }, store)
  assert.deepEqual(await next.request('prateleiras', { person: 'ana' }), {
    shelves: ['old'],
  })
  assert.equal(asked, 1)
})

const settle = () => new Promise((resolve) => setImmediate(resolve))
const kept = (page: unknown): SavedPage => ({
  page,
  savedAt: '2026-12-17T20:00:00.000Z',
})

void test('a newer copy from the server replaces the kept one and says so', async () => {
  const store = memoryStore()
  store.pages.set('prateleiras:{"person":"ana"}', kept(['old']))
  const pages = savedPages(async () => ['new'], store)
  const events: unknown[] = []
  pages.listen((event) => {
    if (event.kind !== 'saved') events.push(event)
  })
  assert.deepEqual(await pages.request('prateleiras', { person: 'ana' }), [
    'old',
  ])
  await settle()
  assert.deepEqual(events, [
    { kind: 'fresh', key: 'prateleiras:{"person":"ana"}' },
  ])
  assert.deepEqual(await pages.request('prateleiras', { person: 'ana' }), [
    'new',
  ])
  assert.deepEqual(store.pages.get('prateleiras:{"person":"ana"}')?.page, [
    'new',
  ])
})

void test('the same copy again is not news, and she sees it is current', async () => {
  const store = memoryStore()
  store.pages.set('perfis:{}', kept({ profiles: [] }))
  const pages = savedPages(async () => ({ profiles: [] }), store)
  const events: unknown[] = []
  pages.listen((event) => {
    if (event.kind !== 'saved') events.push(event)
  })
  await pages.request('perfis')
  await settle()
  assert.deepEqual(events, [{ kind: 'current', key: 'perfis:{}' }])
})

void test('offline, she keeps the saved page and learns when it was saved', async () => {
  const store = memoryStore()
  store.pages.set('perfis:{}', kept({ profiles: ['ana'] }))
  let online = false
  const pages = savedPages(async () => {
    if (!online) throw Object.assign(new Error('offline'), { code: 'offline' })
    return { profiles: ['ana', 'bia'] }
  }, store)
  const events: unknown[] = []
  pages.listen((event) => {
    if (event.kind !== 'saved') events.push(event)
  })
  assert.deepEqual(await pages.request('perfis'), { profiles: ['ana'] })
  await settle()
  assert.deepEqual(events, [
    { kind: 'offline', savedAt: '2026-12-17T20:00:00.000Z' },
  ])
  online = true
  await pages.request('perfis')
  await settle()
  assert.deepEqual(events.slice(1), [
    { kind: 'online' },
    { kind: 'fresh', key: 'perfis:{}' },
  ])
})

void test('with nothing kept, a page waits for the server and its failure', async () => {
  const pages = savedPages(async () => {
    throw Object.assign(new Error('offline'), { code: 'offline' })
  }, memoryStore())
  await assert.rejects(
    pages.request('prateleiras', { person: 'ana' }),
    /offline/,
  )
})

void test('a refused Casa forgets every page; a refused Conta only hers', async () => {
  const store = memoryStore()
  store.pages.set('perfis:{}', kept({ profiles: ['ana'] }))
  store.pages.set('conta:{"op":"ler","path":"perfil"}', kept({ name: 'Ana' }))
  const pair = Object.assign(new Error('pair'), { code: 'pair' })
  const pages = savedPages(async () => Promise.reject(pair), store)
  const events: unknown[] = []
  pages.listen((event) => {
    if (event.kind !== 'saved') events.push(event)
  })
  await pages.request('conta', { op: 'ler', path: 'perfil' })
  await settle()
  assert.deepEqual(events, [{ kind: 'refused', personal: true }])
  assert.deepEqual([...store.pages.keys()], ['perfis:{}'])
  await pages.request('perfis')
  await settle()
  assert.deepEqual(events[1], { kind: 'refused', personal: false })
  assert.equal(store.pages.size, 0)
})

void test('Explore is kept while writes and a next history page go through', async () => {
  const store = memoryStore()
  const pages = savedPages(async (action) => ({ action }), store)
  await pages.request('explorar', { person: 'ana', filters: {} })
  await pages.request('assistida', { film: 'tt1', viewers: [] })
  await pages.request('acao', { person: 'ana', film: 'tt1', acao: 'vetar' })
  await pages.request('conta', {
    op: 'ler',
    path: 'historico',
    query: { antes: 'x' },
  })
  await pages.request('conta', { op: 'entrar' })
  assert.equal(store.pages.size, 1)
  await pages.request('conta', { op: 'ler', path: 'listas' })
  await pages.request('episodios', { person: 'ana', show: 'tt2' })
  await pages.request('episodios', {
    person: 'ana',
    show: 'tt2',
    season: 1,
    reveal: 'tt4',
  })
  await pages.request('titulo', { person: 'ana', film: 'tt3' })
  await pages.request('titulo', { person: 'ana', film: 'tt3', part: 'trailer' })
  // Not the Guardian's headlines (#3850): nobody may keep them for a day.
  await pages.request('titulo', { person: 'ana', film: 'tt3', part: 'news' })
  // Nor the reviews from Trakt (#3833).
  await pages.request('titulo', { person: 'ana', film: 'tt3', part: 'outside' })
  assert.deepEqual(
    [...store.pages.keys()],
    [
      'explorar:{"person":"ana","filters":{}}',
      'conta:{"op":"ler","path":"listas"}',
      'episodios:{"person":"ana","show":"tt2"}',
      'titulo:{"person":"ana","film":"tt3"}',
    ],
  )
})

void test('a page just fetched is shown again without asking the server', async () => {
  const store = memoryStore()
  store.pages.set('perfis:{}', kept(['old']))
  let clock = Date.parse('2026-12-18T10:00:00.000Z')
  let asked = 0
  const pages = savedPages(
    async () => (asked++, ['new']),
    store,
    () => new Date(clock),
  )
  await pages.request('perfis')
  await settle()
  await pages.request('perfis')
  assert.equal(asked, 1)
  clock += 61_000
  assert.deepEqual(await pages.request('perfis'), ['new'])
  assert.equal(asked, 2)
})

void test('the offline line says when what she sees was saved', () => {
  assert.equal(
    offlineNote('2026-12-17T15:00:00.000Z'),
    'Sem conexão · salvo em 17/12/2026',
  )
})

void test('on Android the pages stay through the device bridge', async () => {
  const calls: unknown[] = []
  const store = devicePageStore(async (action, body) => {
    calls.push([action, JSON.parse(body)])
    return JSON.parse(body).op === 'ler' ? 'null' : '{}'
  })
  assert.equal(await store.read('perfis:{}'), null)
  await store.write('perfis:{}', kept([]))
  await store.clear('conta:')
  assert.deepEqual(calls, [
    ['pagina', { op: 'ler', key: 'perfis:{}' }],
    ['pagina', { op: 'gravar', key: 'perfis:{}', saved: kept([]) }],
    ['pagina', { op: 'esquecer', prefix: 'conta:' }],
  ])
})

void test('what she does with her Conta forgets its kept pages: the next read asks the server (#2155)', async () => {
  const store = memoryStore()
  store.pages.set('prateleiras:{"person":"ana"}', kept(['shelf']))
  let following = false
  const pages = savedPages(async (_action, body) => {
    if (body?.op === 'agir') {
      following = true
      return {}
    }
    return { following }
  }, store)
  const perfil = { op: 'ler', path: 'perfil', query: { de: 'caio' } }
  assert.deepEqual(await pages.request('conta', perfil), { following: false })
  await pages.request('conta', {
    op: 'agir',
    path: 'seguir',
    body: { handle: 'caio', on: true },
  })
  assert.deepEqual(await pages.request('conta', perfil), { following: true })
  // The Casa's pages are not hers: they stay.
  assert.ok(store.pages.has('prateleiras:{"person":"ana"}'))
})

void test('Sair do perfil forgets her pages: the next read of them asks the server (#2170)', async () => {
  const store = memoryStore()
  let asked = 0
  const pages = savedPages(async (action, body) => {
    asked++
    return { action, body }
  }, store)
  await pages.request('prateleiras', { person: 'ana' })
  await pages.request('titulo', { person: 'ana', film: 'tt1' })
  await pages.request('sessao', { attendees: ['bia', 'ana'] })
  await pages.request('prateleiras', { person: 'bia' })
  await pages.request('perfis')
  await pages.forgetPerson('ana')
  assert.deepEqual(store.forgotten, ['ana'])
  asked = 0
  await pages.request('prateleiras', { person: 'bia' })
  await pages.request('perfis')
  assert.equal(asked, 0)
  await pages.request('prateleiras', { person: 'ana' })
  await pages.request('titulo', { person: 'ana', film: 'tt1' })
  await pages.request('sessao', { attendees: ['bia', 'ana'] })
  assert.equal(asked, 3)
})

void test('the phone asks its store to forget her pages by name (#2170)', async () => {
  const sent: string[] = []
  const store = devicePageStore(async (_, body) => {
    sent.push(body)
    return '{}'
  })
  await store.forgetPerson('ana')
  assert.deepEqual(sent, ['{"op":"esquecer","person":"ana"}'])
})

void test('her pages are the ones read for her, alone or in a group', () => {
  assert.equal(pageOf('prateleiras:{"person":"ana"}', 'ana'), true)
  assert.equal(pageOf('sessao:{"attendees":["bia","ana"]}', 'ana'), true)
  assert.equal(pageOf('prateleiras:{"person":"anabela"}', 'ana'), false)
  assert.equal(pageOf('perfis:{}', 'ana'), false)
  assert.equal(pageOf('conta:{"op":"ler","path":"perfil"}', 'ana'), false)
})

void test('disk shelves stay locked until every viewer has a verified profile', async () => {
  const store = memoryStore()
  const group = { attendees: ['ana', 'bia'] }
  store.pages.set('prateleiras:' + JSON.stringify(group), kept(['private']))
  let locked = true
  const pages = authorizedPages(async (action) => {
    if (action === 'perfis')
      return { profiles: [{ person: 'ana' }, { person: 'bia', locked }] }
    if (action === 'sair') return {}
    throw new Error('offline')
  }, store)
  await assert.rejects(pages.request('prateleiras', group), /offline/)
  await pages.request('perfis')
  await assert.rejects(pages.request('prateleiras', group), /offline/)
  locked = false
  await pages.request('perfis')
  assert.deepEqual(await pages.request('prateleiras', group), ['private'])
  await pages.request('sair')
  assert.equal(store.pages.size, 0)
  await assert.rejects(pages.request('prateleiras', group), /offline/)
})

void test('a profile exit cancels an outstanding disk read before it can refresh', async () => {
  const store = memoryStore()
  let finish!: (page: SavedPage) => void
  store.read = () =>
    new Promise<SavedPage>((resolve) => {
      finish = resolve
    })
  let refreshes = 0
  const pages = authorizedPages(async (action) => {
    if (action === 'perfis') return { profiles: [{ person: 'ana' }] }
    refreshes++
    return ['private']
  }, store)
  await pages.request('perfis')
  const reading = pages.request('prateleiras', { person: 'ana' })
  await pages.forgetPerson('ana')
  finish(kept(['old']))
  await assert.rejects(reading, /Profile changed/)
  assert.equal(refreshes, 0)
  assert.equal(store.pages.size, 0)
})

void test('a local account record alone never unlocks history and a refused account loses it', async () => {
  const store = memoryStore()
  const profile = { op: 'ler', path: 'perfil' }
  const history = { op: 'ler', path: 'historico' }
  let online = true
  const open = () =>
    authorizedPages(async (_action, body) => {
      assert.equal(body?.account, undefined)
      if (body?.op === 'estado') return { signedIn: true }
      if (body?.path === 'perfil') return { profile: { handle: 'ana' } }
      if (body?.path === 'feed') throw { code: 'pair' }
      if (!online) throw new Error('offline')
      return ['private']
    }, store)
  const first = open()
  await first.request('conta', profile)
  await first.request('conta', history)
  online = false
  const second = open()
  await second.request('conta', { op: 'estado' })
  await assert.rejects(second.request('conta', history), /offline/)
  await second.request('conta', profile)
  assert.deepEqual(await second.request('conta', history), ['private'])
  await assert.rejects(second.request('conta', { op: 'ler', path: 'feed' }))
  assert.equal(store.pages.size, 0)
})

void test('phone restores Explore after verification and offers the newer order separately', async () => {
  const store = memoryStore()
  const body = { person: 'ana', filters: { genre: 'Drama' } }
  let films = ['a', 'b']
  const launch = () =>
    authorizedPages(
      async (action) =>
        action === 'perfis' ? { profiles: [{ person: 'ana' }] } : { films },
      store,
    )
  const first = launch()
  await first.request('perfis')
  await first.request('explorar', body)
  films = ['b', 'a']
  const next = launch()
  await next.request('perfis')
  const events: string[] = []
  next.listen((event) => events.push(event.kind))
  assert.deepEqual(await next.request('explorar', body), { films: ['a', 'b'] })
  await settle()
  assert.deepEqual(events, ['saved', 'fresh'])
  assert.deepEqual(await next.request('explorar', body), { films: ['b', 'a'] })
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

void test('TV search starts after authorization, keeps the remote selection while refreshing and expires offline', async () => {
  const store = memoryStore()
  let time = now().getTime()
  const first = { id: 'tt1', title: 'Lua' }
  const second = { id: 'tt2', title: 'Lua cheia' }
  const old = { films: [first, second] }
  const key = 'buscar:{"person":"ana","query":"lua"}'
  const refresh = deferred<typeof old>()
  let read = async () => old
  const launch = () =>
    authorized(
      async (action) =>
        action === 'perfis' ? { profiles: [{ person: 'ana' }] } : read(),
      store,
      () => new Date(time),
    )
  const original = finderClient(launch().request)
  await original.home()
  await original.search('ana', 'lua')
  read = async () => {
    throw new Error('offline')
  }
  const pages = launch()
  const tv = finderClient(pages.request)
  await assert.rejects(tv.search('ana', 'lua'), /offline/)
  await tv.home()
  await assert.rejects(tv.search('ana', 'sol'), /offline/)
  read = () => refresh.promise
  const events: unknown[] = []
  pages.listen((event) => events.push(event))
  const shown = await tv.search('ana', 'lua')
  const selected = shown[1]
  assert.deepEqual(events, [
    { kind: 'saved', key, savedAt: now().toISOString() },
  ])
  refresh.resolve({ films: [second, first] })
  await settle()
  assert.deepEqual(events.at(-1), { kind: 'fresh', key })
  assert.equal(shown[1], selected)
  assert.deepEqual(await tv.search('ana', 'lua'), [second, first])
  read = async () => {
    throw new Error('offline')
  }
  time += 7 * 86400000
  await assert.rejects(tv.search('ana', 'lua'), /offline/)
  assert.equal(store.pages.has(key), false)
})

void test('a denied TV title is evicted and a late reply cannot restore a previous viewer', async () => {
  const store = memoryStore()
  const body = { person: 'ana', film: 'tt1' }
  const key = 'titulo:' + JSON.stringify(body)
  const late = deferred<unknown>()
  let denied = false
  const pages = authorizedPages(async (action) => {
    if (action === 'perfis') return { profiles: [{ person: 'ana' }] }
    if (denied) throw { code: 'refused' }
    return late.promise
  }, store)
  await pages.request('perfis')
  store.pages.set(key, kept({ id: 'tt1' }))
  await pages.request('titulo', body)
  await pages.forgetPerson('ana')
  late.resolve({ id: 'tt1' })
  await settle()
  assert.equal(store.pages.size, 0)
  await pages.request('perfis')
  store.pages.set(key, kept({ id: 'tt1' }))
  denied = true
  await pages.request('titulo', body)
  await settle()
  assert.equal(store.pages.size, 0)
  await assert.rejects(pages.request('titulo', body))
})

void test('phone keeps shared lists only for the verified reader and drops them on revocation', async () => {
  const store = memoryStore()
  let denied = false
  const pages = authorizedPages(async (_, body) => {
    if (body?.path === 'perfil') return { profile: { handle: 'ana' } }
    if (denied) throw { code: 'missing' }
    return ['shared']
  }, store)
  await pages.request('conta', { op: 'ler', path: 'perfil' })
  const list = { op: 'ler', path: 'lista', query: { de: 'bia', id: '1' } }
  await pages.request('conta', list)
  assert.equal(store.pages.size, 2)
  denied = true
  await assert.rejects(pages.request('conta', list))
  assert.equal(store.pages.size, 1)
  await assert.rejects(pages.request('conta', list))
})

void test('phone expires week-old pages and never reuses provisional predictions', async () => {
  const store = memoryStore()
  let time = 0
  let n = 0
  const pages = savedPages(
    async () => ({ n: ++n, computing: n === 1 }),
    store,
    () => new Date(time),
  )
  const body = { person: 'ana', filters: {} }
  await pages.request('explorar', body)
  assert.deepEqual(await pages.request('explorar', body), {
    n: 2,
    computing: false,
  })
  time += 7 * 86400000
  assert.deepEqual(await pages.request('explorar', body), {
    n: 3,
    computing: false,
  })
})

void test('first verified profile stays available and shared snapshots refuse writes offline', async () => {
  let online = true
  let writes = 0
  const pages = authorizedPages(async (_, body) => {
    if (body?.op === 'agir') writes++
    if (!online) throw { code: 'offline' }
    return { profile: { handle: 'ana' } }
  }, memoryStore())
  const profile = { op: 'ler', path: 'perfil' }
  await pages.request('conta', profile)
  const shared = { ...profile, query: { de: 'bia' } }
  await pages.request('conta', shared)
  online = false
  pages.invalidate()
  assert.deepEqual(await pages.request('conta', profile), {
    profile: { handle: 'ana' },
  })
  await pages.request('conta', shared)
  await settle()
  await assert.rejects(pages.request('conta', { op: 'agir', path: 'seguir' }))
  assert.equal(writes, 0)
  online = true
  await pages.request('conta', {
    op: 'agir',
    path: 'editar',
    body: { person: 'ana' },
  })
  assert.equal(writes, 1)
})

void test('a group in Explore needs every profile unlocked and is forgotten with any member', async () => {
  const store = memoryStore()
  const body = { person: 'ana', filters: { grupo: 'bia,caio' } }
  const pages = authorizedPages(
    async (action) =>
      action === 'perfis'
        ? {
            profiles: [
              { person: 'ana' },
              { person: 'bia', locked: true },
              { person: 'caio' },
            ],
          }
        : { films: [] },
    store,
  )
  await pages.request('perfis')
  await pages.request('explorar', body)
  assert.equal(store.pages.size, 0)
  assert.equal(pageOf('explorar:' + JSON.stringify(body), 'bia'), true)
})

void test('an unseen title keeps its card facts offline without a speculative details request', async () => {
  const store = memoryStore()
  const card = { id: 'tt1', title: 'Lua', year: 2010, imdbRating: 7.4 }
  const calls: string[] = []
  let online = true
  const open = () =>
    finderClient(
      authorizedPages(async (action) => {
        if (action === 'perfis')
          return { household: 'casa', profiles: [{ person: 'ana' }] }
        calls.push(action)
        if (!online) throw new Error('offline')
        return { films: [card], groups: [], total: 1, next: null }
      }, store).request,
    )
  const first = open()
  await first.home()
  await first.explore('ana', {})
  online = false
  const next = open()
  await next.home()
  const { films } = await next.explore('ana', {})
  assert.deepEqual(calls, ['explorar', 'explorar'])
  await assert.rejects(next.title('ana', films[0].id), /offline/)
  assert.equal(films[0].title, 'Lua')
  assert.equal(titleFacts(films[0]), '2010 · IMDb 7,4')
})

void test('reopening a film after a group viewing shows each viewer’s own result', async () => {
  const film = 'tt9000102'
  const people = ['iara', 'bruno']
  let watched = false
  const pages = authorizedPages(async (action, body) => {
    if (action === 'perfis')
      return { profiles: people.map((person) => ({ person })) }
    if (action === 'assistida') {
      assert.deepEqual(body, {
        film,
        viewers: [{ person: 'iara', rating: 8 }, { person: 'bruno' }],
      })
      watched = true
      return { film, watched: '2026-11-20' }
    }
    assert.equal(action, 'titulo')
    return {
      id: film,
      you: !watched
        ? {}
        : body?.person === 'iara'
          ? { rating: 8 }
          : { facts: ['Você já viu · 20 nov'] },
    }
  }, memoryStore())
  const client = finderClient(pages.request)
  await client.home()
  for (const person of people)
    assert.deepEqual((await client.title(person, film)).you, {})
  await client.watched(film, people, { iara: 8 })
  assert.equal((await client.title('iara', film)).you?.rating, 8)
  assert.deepEqual((await client.title('bruno', film)).you?.facts, [
    'Você já viu · 20 nov',
  ])
})

for (const access of ['account', 'paired']) {
  void test(
    'marking a part clears Pausado on the first read of a warm title via ' +
      access,
    async () => {
      const person = 'iara'
      const show = 'tt9000102'
      const part = ['tt9000103', 'tt9000104']
      let paused = true
      const network = async (
        action: string,
        body?: Record<string, unknown>,
      ) => {
        if (action === 'perfis') return { profiles: [{ person }] }
        if (action === 'titulo')
          return { id: show, you: { showState: paused ? 'paused' : null } }
        const mark =
          action === 'acao' ? body : (body?.body as Record<string, unknown>)
        assert.deepEqual(mark?.episodes, part)
        paused = false
        return { ok: true, undo: 'added' }
      }
      const pages = authorizedPages(network, memoryStore())
      const app = finderClient(pages.request)
      await app.home()
      const state = async () => (await app.title(person, show)).you?.showState
      assert.equal(await state(), 'paused')
      const client =
        access === 'account'
          ? personalClient(network)
          : personalClient((_, input) =>
              network('acao', {
                ...(input.body as object),
                acao: input.path,
                person,
                film: show,
              }),
            )
      let revised: ReturnType<typeof state> | undefined
      await saveShowProgress(
        { episode: partKey(part), part, requestId: 'mark-1' },
        {
          client,
          show,
          person,
          pages,
          read: async () => undefined,
          saved: () => {
            revised = state()
          },
        },
      )
      assert.equal(await revised, null)
    },
  )
}

void test('a late title response cannot hide a confirmed viewing', async () => {
  const film = 'tt9000102'
  const person = 'iara'
  let finish!: (value: unknown) => void
  const pending = new Promise((resolve) => {
    finish = resolve
  })
  let watched = false
  const pages = authorizedPages(async (action) => {
    if (action === 'perfis') return { profiles: [{ person }] }
    if (action === 'assistida') {
      watched = true
      return { film, watched: '2026-11-20' }
    }
    return watched ? { id: film, you: { rating: 8 } } : pending
  }, memoryStore())
  const client = finderClient(pages.request)
  await client.home()
  const earlier = client.title(person, film)
  await settle()
  await client.watched(film, [person], { iara: 8 })
  finish({ id: film, you: {} })
  await earlier
  assert.equal((await client.title(person, film)).you?.rating, 8)
})

void test('an action of hers is on the title page she comes back to (#2884)', async () => {
  const film = 'tt9000102'
  const person = 'iara'
  let wants = false
  const pages = authorizedPages(async (action) => {
    if (action === 'perfis') return { profiles: [{ person }] }
    if (action === 'acao') {
      wants = true
      return { ok: true }
    }
    return { id: film, you: { wants } }
  }, memoryStore())
  await pages.request('perfis')
  assert.deepEqual(await pages.request('titulo', { person, film }), {
    id: film,
    you: { wants: false },
  })
  await pages.request('acao', { person, film, action: 'want' })
  assert.deepEqual(await pages.request('titulo', { person, film }), {
    id: film,
    you: { wants: true },
  })
})

void test('returning from playback replaces even a recent shelf and keeps it offline', async () => {
  const store = memoryStore()
  const group = { person: 'iara', attendees: ['iara', 'bruno'] }
  let position = 100
  const pages = authorizedPages(
    async (action) =>
      action === 'perfis'
        ? { profiles: group.attendees.map((person) => ({ person })) }
        : { position },
    store,
  )
  await pages.request('perfis')
  await pages.request('prateleiras', group)
  position = 900
  assert.deepEqual(await pages.request('prateleiras', group, undefined, true), {
    position: 900,
  })
  assert.deepEqual(await pages.request('prateleiras', group), { position: 900 })
  assert.deepEqual(
    store.pages.get('prateleiras:' + JSON.stringify(group))?.page,
    { position: 900 },
  )
})

void test('a PIN given while the profiles are read stays given (#3671)', async () => {
  const asked: string[] = []
  let answer = () => {}
  const pages = authorizedPages(async (action) => {
    asked.push(action)
    if (action === 'perfis' && asked.length > 1)
      await new Promise<void>((done) => (answer = done))
    return action === 'perfis'
      ? { profiles: [{ person: 'ana' }, { person: 'teo', locked: true }] }
      : {}
  }, memoryStore())
  await pages.request('perfis')
  // A play asks for the terms again, and she changes to Teo meanwhile.
  const terms = pages.request('perfis')
  const unlocking = pages.request('desbloquear', { person: 'teo', pin: '1234' })
  await new Promise(setImmediate)
  // The device drops the PIN it holds when the older answer says "locked".
  assert.deepEqual(asked, ['perfis', 'perfis'])
  answer()
  await Promise.all([terms, unlocking])
  assert.deepEqual(asked, ['perfis', 'perfis', 'desbloquear'])
  assert.equal(pages.locked(['teo']), false)
})

void test('the pages of an opened profile stay hers: kept only while it opens, and changed only by what is done in it (#3680)', async () => {
  const store = memoryStore()
  let locked = false
  let reads = 0
  const pages = authorizedPages(async (action, body) => {
    if (action === 'perfis')
      return { profiles: [{ person: 'ana', locked }, { person: 'bia' }] }
    if (body?.op === 'agir') return { ok: true }
    return { of: body?.person, read: ++reads }
  }, store)
  const lists = (person: string) =>
    pages.request('pessoal', { person, op: 'ler', path: 'listas' })
  // Not before the Casa says that her profile opens.
  await lists('ana')
  assert.equal(store.pages.size, 0)
  await pages.request('perfis')
  assert.deepEqual(await lists('ana'), { of: 'ana', read: 2 })
  assert.deepEqual(await lists('bia'), { of: 'bia', read: 3 })
  assert.deepEqual(await lists('ana'), { of: 'ana', read: 2 })
  await pages.request('pessoal', {
    person: 'ana',
    op: 'agir',
    path: 'lista-criar',
    body: { title: 'Noite' },
  })
  assert.deepEqual(await lists('ana'), { of: 'ana', read: 4 })
  assert.deepEqual(await lists('bia'), { of: 'bia', read: 3 })
  // A PIN set meanwhile: what was kept goes, and nothing is kept until it is given.
  locked = true
  await pages.request('perfis')
  assert.deepEqual(store.forgotten, ['ana'])
  const kept = store.pages.size
  await lists('ana')
  assert.equal(store.pages.size, kept)
})

void test('Para ver is kept as it opens, and read again after what changes it (#3684)', async () => {
  const store = memoryStore()
  const person = 'iara'
  let asked = 0
  const pages = authorizedPages(async (action) => {
    if (action === 'perfis') return { profiles: [{ person }] }
    if (['para-ver', 'pessoal'].includes(action))
      return { films: [], total: asked++, next: null }
    return {}
  }, store)
  await pages.request('perfis')
  const phone = { person, op: 'ler', path: 'para-ver' }
  const opened = [
    ['para-ver', { person }],
    ['pessoal', phone],
  ] as const
  for (const [action, body] of opened) await pages.request(action, body)
  for (const [action, body] of opened) await pages.request(action, body)
  assert.equal(asked, 2)
  // A filter and a next page are asked each time, and not kept.
  await pages.request('para-ver', { person, situacao: 'comecados' })
  await pages.request('para-ver', { person, cursor: 'two' })
  await pages.request('pessoal', { ...phone, query: { ordem: 'titulo' } })
  assert.equal(asked, 5)
  assert.equal(store.pages.size, 2)
  for (const [action, change] of [
    ['remover', { film: 'tt1' }],
    ['acao', { film: 'tt1', acao: 'quero' }],
    ['assistida', { film: 'tt1', viewers: [{ person }] }],
    ['desmarcar-episodio', { episode: 'tt2' }],
    ['diario', { entry: {} }],
  ] as const) {
    asked = 0
    await pages.request(action, { person, ...change })
    for (const [read, body] of opened) await pages.request(read, body)
    assert.equal(asked, 2, action)
  }
})

void test('a Para ver asked for before a change does not come back after it (#3684)', async () => {
  const person = 'iara'
  let finish!: (value: unknown) => void
  const late = new Promise((resolve) => {
    finish = resolve
  })
  let removed = false
  const pages = authorizedPages(async (action) => {
    if (action === 'perfis') return { profiles: [{ person }] }
    if (action === 'remover') removed = true
    if (action !== 'para-ver') return {}
    return removed ? 'new' : late
  }, memoryStore())
  await pages.request('perfis')
  const before = pages.request('para-ver', { person })
  await settle()
  await pages.request('remover', { person, film: 'tt1' })
  finish('old')
  await before
  assert.equal(await pages.request('para-ver', { person }), 'new')
})

void test('changing title names replaces fresh shelves of the open profile', async () => {
  for (const action of ['meu-perfil', 'administrar']) {
    let title = 'Farol'
    const pages = authorizedPages(async (read) => {
      if (read === 'perfis') return { profiles: [{ person: 'ana' }] }
      if (read !== action) return title
      title = 'Tōdai'
      return { saved: true }
    }, memoryStore())
    await pages.request('perfis')
    const home = () => pages.request('prateleiras', { attendees: ['ana'] })
    assert.equal(await home(), 'Farol')
    await pages.request(action, {
      action: 'titleNames',
      person: 'ana',
      titleNames: { main: 'romaji', second: 'none' },
    })
    assert.equal(await home(), 'Tōdai')
  }
})

void test('saving spoiler protection replaces even fresh episodes and Continue watching', async () => {
  for (const action of ['meu-perfil', 'administrar']) {
    let hidden = false
    const pages = authorizedPages(async (read) => {
      if (read === 'perfis') return { profiles: [{ person: 'ana' }] }
      if (read === action) {
        hidden = true
        return { person: 'ana', saved: true, playback: { hideSpoilers: true } }
      }
      return hidden ? 'T1E2' : 'T1E2 · Inverno'
    }, memoryStore())
    await pages.request('perfis')
    const season = () =>
      pages.request('episodios', {
        person: 'ana',
        show: 'tt9000701',
        season: 1,
      })
    const home = () => pages.request('prateleiras', { attendees: ['ana'] })
    assert.equal(await season(), 'T1E2 · Inverno')
    assert.equal(await home(), 'T1E2 · Inverno')
    await pages.request(action, {
      person: 'ana',
      action: 'playback',
      profile: { hideSpoilers: true },
    })
    assert.equal(await season(), 'T1E2')
    assert.equal(await home(), 'T1E2')
  }
})

void test('a new launch respects protection enabled on a different device', async () => {
  const store = memoryStore()
  const read = async (hideSpoilers: boolean) => {
    const pages = authorizedPages(
      async (action) =>
        action === 'perfis'
          ? { profiles: [{ person: 'ana', playbackProfile: { hideSpoilers } }] }
          : hideSpoilers
            ? 'T1E2'
            : 'T1E2 · Inverno',
      store,
    )
    await pages.request('perfis')
    return pages.request('episodios', { person: 'ana', show: 'tt9000701' })
  }
  assert.equal(await read(false), 'T1E2 · Inverno')
  assert.equal(await read(true), 'T1E2')
  assert.equal(await read(false), 'T1E2 · Inverno')
})

void test('a group never inherits one viewer’s cached details or keeps a reveal', async () => {
  const store = memoryStore()
  const show = 'tt9050701'
  const id = 'tt9050713'
  const pages = savedPages(
    async (_, body) => ({
      show,
      episodes: [
        {
          season: 2,
          number: 1,
          episode: id,
          title: body?.attendees && !body.reveal ? '' : 'Inverno',
        },
      ],
    }),
    store,
  )
  const client = finderClient(pages.request)
  const read = async (viewer: string | string[], reveal?: string) =>
    (await client.seasons(viewer, show, 2, reveal))[0].episodes[0].title
  assert.equal(await read('ana'), 'Inverno')
  const group = ['ana', 'bia']
  assert.equal(await read(group), '')
  assert.equal(await read(group, id), 'Inverno')
  assert.equal(await read(group), '')
})

await test('shared title pages always recheck current spoiler preferences', () => {
  assert.equal(
    pageKey('titulo', {
      person: 'ana',
      film: 'tt3',
      attendees: ['ana', 'teo'],
    }),
    undefined,
  )
})

void test('a child joining the chooser cannot reuse the titles of a person read alone (#4518)', async () => {
  const store = memoryStore()
  let left = 0
  const pages = savedPages(
    async (_, body) => ({
      page: null,
      films: body?.attendees ? [] : [{ id: 'tt18', title: 'Tarde' }],
      total: body?.attendees ? left : 1,
      next: null,
    }),
    store,
  )
  const client = finderClient(pages.request)
  const alone = { person: 'bruno', name: 'Q1' }
  const group = { ...alone, attendees: ['bruno', 'teo'] }
  assert.equal((await client.namePage(alone)).total, 1)
  assert.equal((await client.namePage(group)).total, 0)
  assert.equal(
    [...store.pages.keys()].filter((key) => pageOf(key, 'teo')).length,
    1,
  )
  // A new limit of the group applies to a page she has just opened.
  left = 2
  assert.equal((await client.namePage(group)).total, 2)
})
