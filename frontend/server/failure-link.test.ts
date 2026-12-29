import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { acceptPlaybackTerms, PLAYBACK_TERMS } from '@filmes/engine'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { signedUp } from '../../packages/engine/test/consent.ts'
import { debridCasa } from '../test/debrid-casa'
import { tvCasa, tvOwner } from '../test/finder'
import { hashOf, rejected } from '../test/real-debrid'
import { closeCheckEntries, moment, recordEntry } from './check-entries'
import { debridClient } from './debrid-clients'
import { lookedFile, removeAdded } from './debrid-files'
import { failureLinks } from './failure-link'
import { forgetKeptLists } from './kept-list'
import { joinLook } from './shared-look'

// What the link of a Relatório de falha may touch in the account (#5008). Decision
// of the Owner, 2026-12-28: "Sim, consultar a lista completa antes, preservar
// entradas existentes e pular a operação se a lista falhar".

const FULL = 5000
const FILE = {
  infoHash: hashOf('a').toUpperCase(),
  name: 'Film a1.mkv',
  fileIndex: 0,
}
const LISTS = ['torrents', 'downloads']
const CHANGES = /addMagnet|selectFiles|delete/

let made = 0
beforeEach(() => {
  made++
  const logged: string[] = []
  forgetKeptLists()
  vi.stubEnv(
    'FILMES_CHECK_ENTRIES',
    join(tempFolder('failure-link-'), 'check-entries.sqlite'),
  )
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    closeCheckEntries()
    if (logged.some((line) => /fake-|SECRET|Film|cdn\.example/.test(line)))
      throw new Error('a key, a title or a link in the log')
  })
})

async function links(fixture: Fixture, neverReady = false) {
  const { rd, engine, device, keys } = await debridCasa(
    fixture,
    ['real-debrid'],
    [['a', { neverReady }]],
    `failure-link-${made}`,
  )
  rd.reuses = true
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  const accepted = await engine.run(
    acceptPlaybackTerms({
      household: tvCasa,
      person: tvOwner.person,
      version: PLAYBACK_TERMS.version,
      token: null,
    }),
    { owner: tvOwner.person },
  )
  expect(accepted.exitCode).toBe(0)
  const as = { owner: tvOwner.person, account: tvOwner.email }
  let server = failureLinks(engine, as)
  return {
    rd,
    device,
    client: debridClient({ service: 'real-debrid', key: keys['real-debrid'] })!,
    open: async () => {
      const opened = await server.open(FILE, randomBytes(32).toString('hex'))
      return 'ticket' in opened
        ? { ticket: opened.ticket }
        : { error: opened.error }
    },
    close: (ticket: string) => server.close(ticket),
    /** Another process: it knows only what the store has. */
    restart: async () => {
      closeCheckEntries()
      vi.resetModules()
      const next = await import('./failure-link')
      const entries = await import('./check-entries')
      onTestFinished(entries.closeCheckEntries)
      server = next.failureLinks(engine, as)
    },
    changes: () => rd.log.filter((path) => CHANGES.test(path)),
    /** An entry that somebody put there. */
    hers: (status: string, selected: number[] = []) => {
      const torrent = { hash: hashOf('a'), status, selected }
      rd.torrents.set('HERS', torrent)
      return { ...torrent, selected: [...selected] }
    },
  }
}

test('what the link added is removed once, and every page of the account is read before the add', async () => {
  for (const others of [0, FULL]) {
    made++
    const { rd, open, close } = await links(useFixture())
    rd.others = others
    const { ticket } = await open()
    const add = rd.log.indexOf('torrents/addMagnet')
    const lists = rd.log.slice(0, add).filter((path) => LISTS.includes(path))
    expect(lists.filter((path) => path === 'torrents').length).toBeGreaterThan(
      others ? 3 : 0,
    )
    expect(lists).toHaveLength(
      rd.log.filter((path) => LISTS.includes(path)).length,
    )
    expect(await close(ticket!)).toEqual({ deleted: true })
    await close(ticket!)
    expect(rd.torrents.size + rd.downloads.size).toBe(0)
    expect(rd.log.filter((path) => path.startsWith('torrents/delete'))).toEqual(
      ['torrents/delete/T1'],
    )
  }
})

test.each([
  ['on the first page', 0],
  ['on a later page', FULL],
])(
  'an entry that was there, %s, plays as it is and stays',
  async (_, others) => {
    const { rd, open, close, changes, hers } = await links(useFixture())
    const before = hers('downloaded', [1])
    rd.others = others
    const { ticket } = await open()
    expect(ticket!.split('.')[1]).toBe('')
    await close(ticket!)
    expect(changes().filter((path) => !path.startsWith('downloads/'))).toEqual(
      [],
    )
    expect(rd.torrents.get('HERS')).toEqual(before)
  },
)

test.each([
  ['has no file chosen', 'waiting_files_selection', [], 0, 'no_source'],
  ['leaves this file out', 'downloaded', [2], 0, 'no_source'],
  [
    'leaves this file out, on a later page',
    'downloaded',
    [2],
    FULL,
    'no_source',
  ],
  ['is downloaded still', 'downloading', [1], 0, 'preparing'],
  ['failed', 'magnet_error', [], 0, 'no_source'],
])(
  'an entry that was there and %s is not changed, and the link does not open',
  async (_, status, selected, others, error) => {
    const { rd, open, changes, hers } = await links(useFixture())
    const before = hers(status, selected)
    rd.others = others
    expect(await open()).toEqual({ error })
    expect(changes()).toEqual([])
    expect([...rd.torrents]).toEqual([['HERS', before]])
  },
)

const fullPage = () =>
  Response.json(
    Array.from({ length: FULL }, (_, i) => ({
      id: `A${i}`,
      hash: hashOf('9'),
      status: 'downloaded',
    })),
  )
type Answer = () => Response | Promise<Response>
test.each(
  LISTS.flatMap((list) =>
    (
      [
        ['fails', () => rejected(503, 25)],
        ['is refused for too many requests', () => rejected(429, 34)],
        ['is no list', () => Response.json({ odd: true })],
        ['repeats a page', fullPage],
        ['gets no answer', () => Promise.reject(new TypeError('no route'))],
      ] as [string, Answer][]
    ).map(([how, answer]) => ({ list, how, answer })),
  ),
)(
  'when the list of $list $how, nothing changes in the account and the link says only what kind of failure it was',
  async ({ list, answer }) => {
    for (const there of [false, true]) {
      made++
      const { rd, open, changes, hers } = await links(useFixture())
      if (there) hers('waiting_files_selection')
      rd.hooks.set(list, answer)
      expect(await open()).toEqual({ error: 'provider_unavailable' })
      expect(changes()).toEqual([])
      expect(rd.downloads.size).toBe(0)
    }
  },
  60_000,
)

test('an add that answers with an entry that was there changes nothing in it', async () => {
  const { rd, open, changes, hers } = await links(useFixture())
  const before = hers('waiting_files_selection')
  // Its hash is told only once the magnet was read.
  rd.hooks.set('torrents', () =>
    Response.json([{ id: 'HERS', hash: '', status: before.status }]),
  )
  expect(await open()).toEqual({ error: 'no_source' })
  expect(changes()).toEqual(['torrents/addMagnet'])
  expect([...rd.torrents]).toEqual([['HERS', before]])
})

test.each<[string, string, Answer]>([
  ['its state', 'torrents/info/T1', () => rejected(503, 25)],
  [
    'the choice of its file',
    'torrents/selectFiles/T1',
    () => rejected(451, 35),
  ],
  ['its link', 'unrestrict/link', () => rejected(503, 19)],
])(
  'an error of %s after the add removes the new entry once',
  async (_, path, answer) => {
    const { rd, open } = await links(useFixture())
    let looks = 0
    // The first look tells whether the entry is new.
    rd.hooks.set(path, () =>
      path.includes('/info/') && looks++ === 0 ? undefined : answer(),
    )
    expect(await open()).toHaveProperty('error')
    expect(rd.torrents.size + rd.downloads.size).toBe(0)
    expect(rd.log.filter((path) => path.startsWith('torrents/delete'))).toEqual(
      ['torrents/delete/T1'],
    )
  },
)

test('one that is not ready is removed, and so is one whose time ends', async () => {
  const { rd, open } = await links(useFixture(), true)
  expect(await open()).toEqual({ error: 'preparing' })
  expect(rd.torrents.size).toBe(0)

  made++
  const slow = await links(useFixture())
  const time = new AbortController()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 30_000 ? time.signal : timeout(ms),
  )
  slow.rd.hooks.set('torrents/selectFiles/T1', () => time.abort())
  expect(await slow.open()).toHaveProperty('error')
  expect(slow.rd.torrents.size).toBe(0)
  expect(
    slow.rd.log.filter((path) => path.startsWith('torrents/delete')),
  ).toEqual(['torrents/delete/T1'])
})

test('an entry of the link that a play came to use stays, though the link is closed or the server restarts', async () => {
  for (const restarts of [false, true]) {
    made++
    // Another account, with the same ids.
    closeCheckEntries()
    const { rd, device, open, close } = await links(useFixture())
    const { ticket } = await open()
    expect(await device()).toMatchObject({ status: 200 })
    if (restarts) closeCheckEntries()
    // Its own download goes, and then there is nothing more to delete.
    expect(await close(ticket!)).toEqual({ deleted: true })
    expect(await close(ticket!)).toEqual({ deleted: false })
    expect([...rd.torrents.keys()]).toEqual(['T1'])
  }
})

test.each([
  ['before the first is closed', false],
  ['after a restart', true],
])(
  'a report opened again %s has the same entry, which is removed once, with the last link',
  async (_, restarts) => {
    const { rd, open, close, changes, restart } = await links(useFixture())
    const first = await open()
    if (restarts) await restart()
    const second = await open()
    expect(second.ticket!.split('.')[1]).toBe('T1')
    expect(changes().filter((path) => path.includes('addMagnet'))).toHaveLength(
      1,
    )
    const removed = () =>
      rd.log.filter((path) => path.startsWith('torrents/delete'))
    await close(first.ticket!)
    expect(removed()).toEqual([])
    expect(await close(second.ticket!)).toEqual({ deleted: true })
    await close(first.ticket!)
    expect(removed()).toEqual(['torrents/delete/T1'])
    expect(rd.torrents.size + rd.downloads.size).toBe(0)
  },
)

test('an error of a report opened again leaves the entry to the first link', async () => {
  const { rd, open, close } = await links(useFixture())
  const { ticket } = await open()
  rd.hooks.set('unrestrict/link', () => rejected(503, 19))
  expect(await open()).toHaveProperty('error')
  expect([...rd.torrents.keys()]).toEqual(['T1'])
  expect(await close(ticket!)).toEqual({ deleted: true })
  expect(rd.torrents.size).toBe(0)
})

test('an answer with no download asks for the removal of none', async () => {
  const { rd, open } = await links(useFixture())
  rd.hooks.set('unrestrict/link', () => Response.json({}))
  expect(await open()).toEqual({ error: 'provider_unavailable' })
  expect(rd.log.filter((path) => path.includes('delete'))).toEqual([
    'torrents/delete/T1',
  ])
})

test('after a restart the link still removes its own entry', async () => {
  const { rd, open, close, restart } = await links(useFixture())
  const { ticket } = await open()
  await restart()
  expect(await close(ticket!)).toEqual({ deleted: true })
  expect(rd.torrents.size + rd.downloads.size).toBe(0)
})

test('ACCEPTED RISK: somebody adds the same torrent between the list and the add, and the link takes it for its own', async () => {
  const { rd, open, close, hers } = await links(useFixture())
  rd.hooks.set('torrents/addMagnet', () => void hers('waiting_files_selection'))
  const { ticket } = await open()
  await close(ticket!)
  // The Owner accepted this; it is what happens, and not what is right.
  expect(rd.torrents.size).toBe(0)
})

test('a link that nobody closes keeps its torrent from a look for 6 hours, and no longer', async () => {
  const { rd, open, client } = await links(useFixture())
  // The timers of hours are run by hand.
  const later: (() => void)[] = []
  const soon = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms = 0) => {
    if (ms < 3_600_000) return soon(then, ms)
    expect(ms).toBe(6 * 3_600_000)
    later.push(then)
    return { unref: () => undefined }
  })
  await open()
  const entry = { kind: 'torrents', id: 'T1' } as const
  const removed = () =>
    removeAdded(client, entry, AbortSignal.timeout(5000), 'track check')
  await removed()
  expect([...rd.torrents.keys()]).toEqual(['T1'])
  for (const end of later) end()
  // The last to need it removes it.
  await vi.waitFor(() => expect(rd.torrents.size).toBe(0))
})

const FILE_ID = lookedFile({
  hash: hashOf('a'),
  filename: FILE.name,
  index: FILE.fileIndex,
})

test('the link that is closed last removes what the looks left to it', async () => {
  const { rd, open, close, client } = await links(useFixture())
  const { ticket } = await open()
  // Somebody took the entry out, and a look added the torrent again.
  rd.torrents.delete('T1')
  const other = { kind: 'torrents', id: 'OTHER' } as const
  rd.torrents.set(other.id, {
    hash: hashOf('a'),
    status: 'downloaded',
    selected: [1],
  })
  recordEntry(client.account, other, moment())
  const look = joinLook(client.account, FILE_ID)
  look.uses(other)
  expect(look.leave()).toBeUndefined()
  await close(ticket!)
  expect(rd.torrents.size).toBe(0)
})

test('after a restart a link that is closed leaves the entry to the look that uses it', async () => {
  const { rd, open, close, client, restart } = await links(useFixture())
  const { ticket } = await open()
  await restart()
  // Of the new process.
  const shared = await import('./shared-look')
  const look = shared.joinLook(client.account, FILE_ID)
  look.uses({ kind: 'torrents', id: 'T1' })
  await close(ticket!)
  expect([...rd.torrents.keys()]).toEqual(['T1'])
  expect(look.leave()).toEqual({ kind: 'torrents', id: 'T1' })
})
