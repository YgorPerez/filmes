// @vitest-environment happy-dom
// The queue of offline edits over IndexedDB (#3491): the move from localStorage, two tabs, the Conta that may send, the
// sign-out and a browser that refuses. A tab is a copy of the module of its own, over the same browser.
import { locks } from 'node:worker_threads'
import type { QueryClient } from '@tanstack/react-query'
import type { Edit } from '@filmes/finder/edits'
import { beforeEach, expect, test, vi } from 'vite-plus/test'
import { newDisk, openFakeEdits } from './edits-database.fixture'

const post = vi.hoisted(() => vi.fn<(asked: { data: Edit }) => unknown>())
// The same disk for every tab.
vi.mock('./edits-database', () => ({ openEdits: () => openFakeEdits() }))
vi.mock('@tanstack/react-start', async (original) => {
  const made = {
    middleware: () => made,
    validator: () => made,
    handler: () => post,
  }
  return {
    ...(await original<typeof import('@tanstack/react-start')>()),
    createServerFn: () => made,
  }
})

const edit = (id: string, person = 'ana'): Edit => ({
  id,
  person,
  version: 'v1',
  film: 'tt9000403',
  input: { action: 'nota', rating: '7' },
})
const OLD = 'finder.edits.v1'
const old = (...rows: Edit[]) =>
  rows.forEach((row) =>
    localStorage.setItem(`${OLD}.${row.id}`, JSON.stringify(row)),
  )
const oldKeys = () =>
  Object.keys(localStorage).filter((k) => k.startsWith('finder.edits'))
const sent = () => post.mock.calls.map(([{ data }]) => data.id)

let disk: ReturnType<typeof newDisk>
let online: boolean
let session: string | null
beforeEach(() => {
  localStorage.clear()
  disk = newDisk()
  online = true
  session = 'ana'
  post.mockReset().mockResolvedValue({ to: '/' })
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  Object.defineProperty(navigator, 'locks', {
    value: locks,
    configurable: true,
  })
})

const client = {
  fetchQuery: ({ queryFn }: { queryFn: () => unknown }) => queryFn(),
} as unknown as QueryClient

async function openTab() {
  vi.resetModules()
  const { ownerQuery } = await import('./owner')
  vi.spyOn(ownerQuery, 'queryFn').mockImplementation(async () =>
    session === null
      ? null
      : { person: session, name: '', admin: false, email: '' },
  )
  const { receiveFailures } = await import('@filmes/finder/failure-report')
  const said = vi.fn<(failure: unknown) => void>()
  receiveFailures({ leaves: async () => true, send: said })
  return { ...(await import('./edits')), said }
}

test('an edit saved offline is there for the next tab, which sends it once', async () => {
  online = false
  const tab = await openTab()
  expect(await tab.saveEdit(edit('one'))).toEqual({ pending: true })
  expect([...disk.edits.keys()]).toEqual(['one'])
  expect(oldKeys()).toEqual([])

  const next = await openTab()
  expect(await next.pendingEdits('ana')).toEqual([edit('one')])
  online = true
  expect(await next.syncEdits('ana', client)).toBe('ana')
  expect(sent()).toEqual(['one'])
  expect(await next.pendingEdits('ana')).toEqual([])
})

test('the edits of the old place move as a tab opens, even with no connection', async () => {
  online = false
  old(edit('one'))
  localStorage.setItem(OLD, JSON.stringify([edit('older')]))
  localStorage.setItem('finder.edits.locked', 'bruno')
  const tab = await openTab()
  tab.subscribeEdits(() => {})
  await vi.waitFor(() => expect(oldKeys()).toEqual([]))
  expect([...disk.edits.keys()].sort()).toEqual(['older', 'one'])
  expect(disk.locked).toBe('bruno')
  expect(await tab.pendingEdits('ana')).toHaveLength(2)
})

test('a moved edit that the browser brings back is not sent again', async () => {
  old(edit('one'))
  await (await openTab()).syncEdits('ana', client)
  expect(sent()).toEqual(['one'])

  // Killed at once: the disk still had what localStorage had let go.
  old(edit('one'))
  const tab = await openTab()
  expect(await tab.pendingEdits('ana')).toEqual([])
  old(edit('two'))
  await tab.syncEdits('ana', client)
  expect(sent()).toEqual(['one', 'two'])
  expect(oldKeys()).toEqual([])
})

test('an edit whose move stopped halfway is sent once', async () => {
  // Written in the new place, and still in the old one.
  old(edit('one'))
  disk.edits.set('one', edit('one'))
  disk.moved.add('one')
  const tab = await openTab()
  expect(await tab.pendingEdits('ana')).toEqual([edit('one')])
  await tab.syncEdits('ana', client)
  expect(sent()).toEqual(['one'])
  expect(oldKeys()).toEqual([])
})

test('two tabs that open on the same old edits send each one once', async () => {
  old(edit('one'), edit('two'))
  const [first, second] = [await openTab(), await openTab()]
  await Promise.all([
    first.syncEdits('ana', client),
    second.syncEdits('ana', client),
  ])
  expect(sent().sort()).toEqual(['one', 'two'])
  expect(disk.edits.size).toBe(0)
})

test('a tab hears of what another one saves and sends', async () => {
  online = false
  const [first, second] = [await openTab(), await openTab()]
  const told = vi.fn<() => void>()
  const stop = first.subscribeEdits(told)
  await vi.waitFor(() => expect(first.hasPendingEdits()).toBe(false))
  await second.saveEdit(edit('one'))
  await vi.waitFor(() => expect(first.hasPendingEdits('ana')).toBe(true))
  expect(first.hasPendingEdits('bruno')).toBe(false)
  await second.discardEdit('ana', 'one')
  await vi.waitFor(() => expect(first.hasPendingEdits()).toBe(false))
  expect(told).toHaveBeenCalled()
  stop()
})

test('only the Conta that made an edit sends it', async () => {
  old(edit('hers'), edit('his', 'bruno'))
  session = 'bruno'
  const tab = await openTab()
  expect(await tab.syncEdits('ana', client)).toBe('bruno')
  expect(sent()).toEqual(['his'])
  expect([...disk.edits.keys()]).toEqual(['hers'])
  expect(await tab.pendingEdits('ana')).toBeNull()

  // Back in her Conta, hers goes.
  session = 'ana'
  await tab.syncEdits('ana', client)
  expect(sent()).toEqual(['his', 'hers'])
})

test('what she discards to sign out leaves both places, and stays gone', async () => {
  disk.edits.set('new', edit('new'))
  old(edit('old'), edit('his', 'bruno'))
  const tab = await openTab()
  await tab.discardEdit('ana')
  expect(await tab.editsWait('ana')).toBe(false)
  expect([...disk.edits.keys()]).toEqual(['his'])
  expect(oldKeys()).toEqual([])

  old(edit('old'))
  const next = await openTab()
  expect(await next.editsWait('ana')).toBe(false)
  await next.syncEdits('ana', client)
  expect(sent()).toEqual([])
})

test('a browser that refuses IndexedDB keeps the edits where it can, and says only which error', async () => {
  disk.refuses.open = new DOMException('/filme/tt9000403', 'SecurityError')
  online = false
  const tab = await openTab()
  await tab.saveEdit(edit('one'))
  expect(oldKeys()).toEqual([`${OLD}.one`])
  expect(tab.said.mock.calls).toEqual([
    [{ operation: 'page', code: 'edits_security_error', film: undefined }, []],
  ])
  online = true
  await tab.syncEdits('ana', client)
  expect(sent()).toEqual(['one'])
  expect(oldKeys()).toEqual([])
  expect(tab.said).toHaveBeenCalledTimes(1)
})

test('a browser that never opens IndexedDB does not hold her edit', async () => {
  disk.silent = true
  online = false
  const tab = await openTab()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const saving = tab.saveEdit(edit('one'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(await saving).toEqual({ pending: true })
  } finally {
    vi.useRealTimers()
  }
  expect(oldKeys()).toEqual([`${OLD}.one`])
  expect(tab.said.mock.calls[0]?.[0]).toMatchObject({
    code: 'edits_timeout_error',
  })
})

test('with IndexedDB full, a new edit waits in the old place and still goes once', async () => {
  disk.refuses.write = new DOMException('', 'QuotaExceededError')
  online = false
  const tab = await openTab()
  await tab.saveEdit(edit('one'))
  expect(oldKeys()).toEqual([`${OLD}.one`])
  expect(tab.said.mock.calls[0]?.[0]).toMatchObject({
    code: 'edits_quota_exceeded_error',
  })
  online = true
  await tab.syncEdits('ana', client)
  expect(sent()).toEqual(['one'])
  expect(await tab.editsWait()).toBe(false)
})

test('a discard that IndexedDB did not take is not said to be done', async () => {
  disk.edits.set('one', edit('one'))
  disk.refuses.write = new DOMException('No room', 'QuotaExceededError')
  const tab = await openTab()
  await expect(tab.discardEdit('ana')).rejects.toThrow('No room')
  expect(await tab.editsWait('ana')).toBe(true)
})

test('Sair is not told that nothing waits where IndexedDB cannot say', async () => {
  disk.edits.set('one', edit('one'))
  const opened = await openTab()
  expect(await opened.editsLeft('ana')).toEqual({ waits: true, unread: false })
  expect(await opened.editsLeft('bruno')).toEqual({
    waits: false,
    unread: false,
  })

  disk.refuses.open = new DOMException('', 'UnknownError')
  const refused = await openTab()
  expect(await refused.editsLeft('ana')).toEqual({ waits: false, unread: true })
  // What it can read it still says, and empties.
  old(edit('two'))
  expect(await refused.editsLeft('ana')).toEqual({ waits: true, unread: true })
  await refused.discardEdit('ana')
  expect(oldKeys()).toEqual([])
  expect(await refused.editsLeft('ana')).toEqual({ waits: false, unread: true })
})

test('a reading that fails says its kind, once', async () => {
  disk.refuses.read = new DOMException('/filme/tt9000403', 'InvalidStateError')
  const tab = await openTab()
  const stop = tab.subscribeEdits(() => {})
  await vi.waitFor(() => expect(tab.said).toHaveBeenCalled())
  expect(await tab.editsLeft('ana')).toEqual({ waits: false, unread: true })
  expect(await tab.editsWait('ana')).toBe(true)
  expect(tab.said.mock.calls).toEqual([
    [
      { operation: 'page', code: 'edits_invalid_state_error', film: undefined },
      [],
    ],
  ])
  stop()
})

test('what the browser aborts is done again, and said only when it is aborted twice', async () => {
  online = false
  const tab = await openTab()
  disk.aborts = 1
  expect(await tab.editsLeft('ana')).toEqual({ waits: false, unread: false })
  disk.aborts = 1
  await tab.saveEdit(edit('one'))
  expect([...disk.edits.keys()]).toEqual(['one'])
  expect(oldKeys()).toEqual([])
  expect(tab.said).not.toHaveBeenCalled()

  disk.aborts = 2
  expect(await tab.editsLeft('ana')).toEqual({ waits: false, unread: true })
  expect(tab.said).toHaveBeenCalledTimes(1)
})
