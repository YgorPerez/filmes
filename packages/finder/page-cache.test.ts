import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  devicePageStore,
  offlineNote,
  savedPages,
  type PageStore,
  type SavedPage,
} from './page-cache.ts'

function memoryStore(): PageStore & { pages: Map<string, SavedPage> } {
  const pages = new Map<string, SavedPage>()
  return {
    pages,
    read: async (key) => pages.get(key) ?? null,
    write: async (key, page) => void pages.set(key, page),
    clear: async (prefix) => {
      for (const key of pages.keys())
        if (key.startsWith(prefix)) pages.delete(key)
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
  pages.listen((event) => events.push(event))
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

void test('the same copy again is not news', async () => {
  const store = memoryStore()
  store.pages.set('perfis:{}', kept({ profiles: [] }))
  const pages = savedPages(async () => ({ profiles: [] }), store)
  const events: unknown[] = []
  pages.listen((event) => events.push(event))
  await pages.request('perfis')
  await settle()
  assert.deepEqual(events, [])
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
  pages.listen((event) => events.push(event))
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
  pages.listen((event) => events.push(event))
  await pages.request('conta', { op: 'ler', path: 'perfil' })
  await settle()
  assert.deepEqual(events, [{ kind: 'refused', personal: true }])
  assert.deepEqual([...store.pages.keys()], ['perfis:{}'])
  await pages.request('perfis')
  await settle()
  assert.deepEqual(events[1], { kind: 'refused', personal: false })
  assert.equal(store.pages.size, 0)
})

void test('only pages are kept: Explorar, writes and a next page go through', async () => {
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
  assert.equal(store.pages.size, 0)
  await pages.request('conta', { op: 'ler', path: 'listas' })
  await pages.request('episodios', { person: 'ana', show: 'tt2' })
  await pages.request('titulo', { person: 'ana', film: 'tt3' })
  assert.deepEqual(
    [...store.pages.keys()],
    [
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
