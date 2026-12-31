import { join } from 'node:path'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { closeCheckEntries, takeTurn } from '../../server/check-entries'
import { clientOf } from '../../server/debrid-clients'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeptLists } from '../../server/kept-list'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetOutsideFailures } from '../../server/outside-failure'
import { playbackFile } from '../../server/playback-file'
import { debridCasa } from '../../test/debrid-casa'
import { hashOf, rejected } from '../../test/real-debrid'
import { refusedBy } from '../../test/torbox'

// What a check may touch in a debrid account (#4669). Decision of the Owner,
// 2026-12-28: "Comparar a lista completa antes de adicionar. Há risco de alterar
// ou apagar uma entrada se alguém adicionar o mesmo arquivo nesse intervalo. Sem
// lista completa, pular a verificação."

const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const stepped = {
  audio: 'pt-BR',
  waits: true,
  step: true,
  failedFiles: [] as string[],
}
/** The phone has the file by its own peers, and asks the Casa's debrid too. */
const beside = {
  ...stepped,
  torrents: true,
  readyDebrid: true,
  manual: true,
  from: 0,
  expectedFile: idOf('a'),
}
/** A page that looks for a file which plays by itself. */
const PAGE = {
  audio: 'pt-BR',
  capabilities: {
    nativeContainers: ['mkv', 'mp4', 'webm'],
    extension: false,
    video: ['H.264'],
    audio: [],
  },
}
const FULL = 5000

let made = 0
let logged: string[]
beforeEach(() => {
  made++
  logged = []
  forgetKeptLists()
  forgetKeyFailures()
  forgetOutsideFailures()
  vi.stubEnv(
    'FILMES_CHECK_ENTRIES',
    join(tempFolder('ownership-'), 'check-entries.sqlite'),
  )
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.restoreAllMocks()
    closeCheckEntries()
    closeFileTracks()
    vi.unstubAllEnvs()
    if (logged.some((line) => /fake-|SECRET|Film/.test(line)))
      throw new Error('a key, a title or a message in the log')
  })
})

/** Who looks: the Casa's own key, or the Chave do Finder. */
const KEYS = ['own', 'lent'] as const
type Key = (typeof KEYS)[number]

async function casa(fixture: Fixture, key: Key = 'own', neverReady = true) {
  const { rd, device, site, lend } = await debridCasa(
    fixture,
    key === 'own' ? ['real-debrid'] : [],
    [['a', { neverReady }]],
    `ownership-${made}-${key}`,
  )
  if (key === 'lent') await lend()
  rd.reuses = true
  const at = { from: 0 }
  return {
    rd,
    device,
    site,
    /** Asks whether the file is ready, and waits for the cleanup. */
    look: async () => {
      at.from = rd.log.length
      const answer = await device(key === 'own' ? beside : stepped)
      // The answer does not wait for it.
      for (let i = 0; i < 20; i++) await new Promise(setImmediate)
      return answer
    },
    /** What was asked since, without the first list, which orders the files. */
    asked: () => rd.log.slice(at.from).slice(1),
    hers: (status: string) => {
      const torrent = { hash: hashOf('a'), status, selected: [] }
      rd.torrents.set('HERS', torrent)
      return { ...torrent }
    },
  }
}
const LIST = 'torrents'
const ADD = 'torrents/addMagnet'
const LOOKED = [
  LIST,
  ADD,
  'torrents/info/T1',
  'torrents/info/T1',
  'torrents/selectFiles/T1',
  'torrents/info/T1',
]

test.each(KEYS)(
  'what the check added is looked at and removed, once: %s key',
  async (key) => {
    const { rd, look, asked } = await casa(useFixture(), key)
    expect(await look()).toMatchObject(
      key === 'own' ? { status: 404 } : { advance: { reason: 'no_source' } },
    )
    // One look right after it is chosen, and one after the pause (#5921).
    expect(asked()).toEqual([
      ...LOOKED,
      'torrents/info/T1',
      'torrents/delete/T1',
    ])
    expect(rd.torrents.size).toBe(0)
  },
)

test('one that is ready plays, and stays in the account', async () => {
  const { rd, look, asked } = await casa(useFixture(), 'own', false)
  expect(await look()).toMatchObject({ status: 200 })
  expect(asked()).toEqual([...LOOKED, 'unrestrict/link'])
  expect([...rd.torrents.keys()]).toEqual(['T1'])
})

test.each(
  KEYS.flatMap((key) =>
    [
      'waiting_files_selection',
      'magnet_conversion',
      'magnet_error',
      'queued',
      'downloading',
    ].map((status) => [status, key] as const),
  ),
)('a torrent that was there, %s, is only read: %s key', async (status, key) => {
  const { rd, look, asked, hers } = await casa(useFixture(), key)
  const before = hers(status)
  await look()
  expect(asked()).toEqual([LIST, 'torrents/info/HERS'])
  expect([...rd.torrents]).toEqual([['HERS', before]])
})

test('one that the list names by its id alone is not touched either', async () => {
  const { rd, look, asked, hers } = await casa(useFixture())
  const before = hers('waiting_files_selection')
  // Its hash is told only once the magnet was read.
  let lists = 0
  rd.hooks.set(LIST, () =>
    lists++
      ? Response.json([{ id: 'HERS', hash: '', status: before.status }])
      : undefined,
  )
  await look()
  expect(asked()).toEqual([LIST, ADD, 'torrents/info/HERS'])
  expect([...rd.torrents]).toEqual([['HERS', before]])
})

/** How each page after the first list is answered; no answer is the account's. */
type Pages = (
  page: number,
) => Response | undefined | void | Promise<Response | void>
const row = (id: string) => ({ id, hash: hashOf('9'), status: 'downloaded' })
const fullPage = (name: string) =>
  Response.json(Array.from({ length: FULL }, (_, i) => row(`${name}${i}`)))
test.each<[string, Pages, number]>([
  ['fails', () => rejected(503, 25), 1],
  ['is refused for too many requests', () => rejected(429, 34), 1],
  ['is no list', () => Response.json({ odd: true }), 1],
  ['names an entry with no id', () => Response.json([{ hash: 'x' }]), 1],
  [
    'fails in the middle',
    (page) => (page === 1 ? fullPage('A') : rejected(503, 25)),
    2,
  ],
  ['repeats a page', () => fullPage('A'), 2],
  [
    'changes from each reading to the next',
    (page) => (page % 2 ? fullPage('A') : Response.json([row(`B${page}`)])),
    6,
  ],
])(
  'the check is skipped when the list %s: nothing is added, chosen or removed',
  async (_, answer, requests) => {
    const { rd, look, asked, hers } = await casa(useFixture())
    const before = hers('waiting_files_selection')
    let lists = 0
    rd.hooks.set(LIST, () => (lists++ ? answer(lists - 1) : undefined))
    // An account that says it is down, or asks for a pause, is told as that.
    expect([404, 502]).toContain((await look()).status)
    expect(asked()).toEqual(Array.from({ length: requests }, () => LIST))
    expect([...rd.torrents]).toEqual([['HERS', before]])
    expect(logged.join('\n')).toMatch(/debrid check: (no list|list not whole)/)
  },
)

test.each([
  ['one page', 0, 1],
  // A second page, empty, tells that it was all.
  ['one that is exactly full', FULL - 1, 4],
  ['many pages', 2 * FULL, 6],
])(
  'the torrent that was there is found on the last page: %s',
  async (_, others, lists) => {
    const { rd, look, asked, hers } = await casa(useFixture())
    const before = hers('waiting_files_selection')
    rd.others = others
    await look()
    expect(asked()).toEqual([
      ...Array.from({ length: lists }, () => LIST),
      'torrents/info/HERS',
    ])
    expect(rd.torrents.get('HERS')).toEqual(before)
  },
)

test('two checks of one torrent on one key take turns, and only the first adds', async () => {
  const { rd, device } = await casa(useFixture(), 'own', false)
  await Promise.all([device(beside), device(beside)])
  const calls = rd.log.filter((path) => path !== LIST)
  expect(calls.filter((path) => path === ADD)).toHaveLength(1)
  // The second one read the list once the first was over.
  expect(rd.log.lastIndexOf(LIST)).toBeGreaterThan(
    rd.log.indexOf('unrestrict/link'),
  )
  expect([...rd.torrents.keys()]).toEqual(['T1'])
})

test('while another process looks at the torrent, the check is skipped', async () => {
  const { look, asked } = await casa(useFixture())
  const { account } = clientOf(`fake-rd-ownership-${made}-own`)
  const end = takeTurn(`${account}:${hashOf('a')}`)
  expect(end).toBeDefined()
  expect(await look()).toMatchObject({ status: 404 })
  expect(asked()).toEqual([])
  end!()
  await look()
  expect(asked()).toContain(ADD)
})

test('a check slower than its turn gives back only its own', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => void vi.useRealTimers())
  const slow = takeTurn('torrent')!
  vi.setSystemTime(Date.now() + 2 * 60_000)
  const next = takeTurn('torrent')
  expect(next).toBeDefined()
  slow()
  expect(takeTurn('torrent')).toBeUndefined()
  next!()
  expect(takeTurn('torrent')).toBeDefined()
})

test('a play that comes during the check keeps the torrent', async () => {
  const { rd, device, asked, look } = await casa(useFixture())
  let play: Promise<unknown> | undefined
  // The check has added it, and has not chosen the file yet.
  rd.hooks.set('torrents/selectFiles/T1', async () => {
    if (play) return
    play = device({ ...stepped, pressed: true })
    await play
  })
  await look()
  expect(play).toBeDefined()
  expect(asked().filter((path) => path.startsWith('torrents/delete'))).toEqual(
    [],
  )
  expect([...rd.torrents.keys()]).toEqual(['T1'])
})

test('a removal that fails is left to the next check of the account, which leaves what a play took', async () => {
  for (const taken of [false, true]) {
    made++
    const { rd, device, site, look } = await casa(useFixture())
    rd.hooks.set('torrents/delete/T1', () => rejected(503, 25))
    await look()
    expect([...rd.torrents.keys()]).toEqual(['T1'])
    // The server restarts.
    closeCheckEntries()
    rd.hooks.clear()
    if (taken) await device({ ...stepped, pressed: true })
    // The page looks for a file that plays by itself.
    await site(PAGE, 'conferir')
    for (let i = 0; i < 20; i++) await new Promise(setImmediate)
    expect([...rd.torrents.keys()].includes('T1')).toBe(taken)
  }
})

test('a check whose client left removes what it added', async () => {
  const { rd, site } = await casa(useFixture(), 'lent')
  const tab = new AbortController()
  rd.hooks.set('torrents/selectFiles/T1', () => tab.abort())
  await site(stepped, 'resolver', tab.signal)
  for (let i = 0; i < 20; i++) await new Promise(setImmediate)
  expect(rd.torrents.size).toBe(0)
  expect(rd.log.filter((path) => path === 'torrents/delete/T1')).toHaveLength(1)
})

/** A play that nobody pressed, as the next episode of a countdown and every play of
 * an older player: her file has to be added, and an English one is ready. */
const BY_ITSELF = [
  ['in steps', stepped],
  ['with no steps', { ...stepped, step: undefined }],
] as const
const WAYS = BY_ITSELF.flatMap(([how, body]) =>
  (
    [
      ['real-debrid'],
      ['real-debrid', 'torbox'],
      ['torbox', 'real-debrid'],
    ] as const
  ).map((services) => ({ how, body, services })),
)
const PREPARING = expect.objectContaining({
  status: expect.toBeOneOf([202, 409]) as number,
}) as object
async function byItself(
  fixture: Fixture,
  { services, body }: Pick<(typeof WAYS)[number], 'services' | 'body'>,
) {
  const { rd, box, device } = await debridCasa(
    fixture,
    [...services],
    [
      ['e', { name: 'Film English 1080p', held: true }],
      ['a', { neverReady: true }],
    ],
    `by-itself-${made}`,
  )
  // TorBox takes no more downloads: it is up to Real-Debrid.
  box.hooks.set('torrents/createtorrent', refusedBy(403, 'ACTIVE_LIMIT'))
  rd.reuses = true
  let lists = 0
  return {
    rd,
    /** The first list only orders the files. */
    second: (answer: Pages) =>
      rd.hooks.set(LIST, async () => (lists++ ? answer(lists - 1) : undefined)),
    reads: () => lists - 1,
    play: () => device(body),
    hers: () => [...rd.torrents].filter(([, { hash }]) => hash === hashOf('a')),
  }
}

test.each(WAYS)(
  'a play by itself waits for the whole list before it adds, however late it is: $how, $services',
  async (way) => {
    const { rd, second, play, hers } = await byItself(useFixture(), way)
    const { promise: late, release } = rd.gate()
    second(() => late)
    const answer = play()
    const asked = () => rd.log.filter((path) => path === LIST).length
    await rd.when(() => asked() === 2)
    for (let i = 0; i < 20; i++) await new Promise(setImmediate)
    expect(rd.log).not.toContain(ADD)
    release()
    // Its own new entry is no one else's: the file is chosen, and waited for.
    expect(await answer).toEqual(PREPARING)
    expect(hers()).toMatchObject([['T1', { selected: [1] }]])
    expect(rd.log).not.toContain('torrents/delete/T1')
  },
)

test.each(
  WAYS.flatMap((way) =>
    (
      [
        ['is no list', () => Response.json({ odd: true })],
        ['repeats a page', () => fullPage('A')],
      ] as [string, Pages][]
    ).map(([list, answer]) => ({ ...way, list, answer })),
  ),
)(
  'a play by itself adds nothing when the list $list, and what is ready plays: $how, $services',
  async ({ answer, ...way }) => {
    const { rd, second, play, hers } = await byItself(useFixture(), way)
    second(answer)
    expect(await play()).toMatchObject({
      status: 200,
      fileId: idOf('e'),
      failures: { [idOf('a')]: 'file_stalled' },
    })
    expect(rd.log).not.toContain(ADD)
    expect(hers()).toEqual([])
  },
)

test.each(
  WAYS.flatMap((way) =>
    (
      [
        ['says that it is down', () => rejected(503, 25)],
        ['gives no answer', () => Promise.reject(new TypeError('no route'))],
      ] as [string, Pages][]
    ).map(([account, answer]) => ({ ...way, account, answer })),
  ),
)(
  'a play by itself adds nothing to an account that $account to the list, and what opens all the same plays: $how, $services',
  async ({ answer, ...way }) => {
    const { rd, second, play, hers } = await byItself(useFixture(), way)
    second(answer)
    expect(await play()).toMatchObject({
      status: 200,
      fileId: idOf('e'),
      failures: { [idOf('a')]: 'file_stalled' },
    })
    expect(rd.log).not.toContain(ADD)
    expect(hers()).toEqual([])
  },
)

test.each(WAYS)(
  'a play by itself reads an account of several pages twice, and then adds its file: $how, $services',
  async (way) => {
    const { rd, second, reads, play, hers } = await byItself(useFixture(), way)
    rd.others = FULL
    second(() => undefined)
    expect(await play()).toEqual(PREPARING)
    expect(reads()).toBe(4)
    expect(rd.log.lastIndexOf(LIST)).toBeLessThan(rd.log.indexOf(ADD))
    expect(hers()).toMatchObject([['T1', { selected: [1] }]])
  },
)

/** A long account whose second page is another one `times` readings long. */
function changes(
  rd: Pick<Awaited<ReturnType<typeof byItself>>, 'rd'>['rd'],
  times: number,
) {
  let asked = 0
  // The first one only orders the files, and shows none of these.
  rd.hooks.set(LIST, () => {
    const at = asked++
    const last = Response.json([row(`B${Math.min(at, times * 2 + 2)}`)])
    return at && at % 2 === 0 ? last : fullPage('A')
  })
}

test.each(WAYS)(
  'a long account that changed as it was read is read once more, and her file is added: $how, $services',
  async (way) => {
    const { rd, play, hers } = await byItself(useFixture(), way)
    changes(rd, 1)
    expect(await play()).toEqual(PREPARING)
    expect(rd.log.filter((path) => path === LIST)).toHaveLength(1 + 6)
    expect(hers()).toMatchObject([['T1', { selected: [1] }]])
  },
)

test.each(WAYS)(
  'while a long account goes on changing nothing is added, and the play goes on to the next file: $how, $services',
  async (way) => {
    const { rd, play, hers } = await byItself(useFixture(), way)
    changes(rd, 100)
    // English is not in what was read, and would have to be added too.
    expect(await play()).toMatchObject({
      error: 'no_source',
      failures: { [idOf('a')]: 'file_stalled', [idOf('e')]: 'file_stalled' },
    })
    expect(rd.log).not.toContain(ADD)
    expect(hers()).toEqual([])
  },
)

test.each(BY_ITSELF)(
  'a play by itself touches nothing in an entry that was there, whatever Real-Debrid answers to the add: %s',
  async (_, body) => {
    for (const reuses of [true, false]) {
      made++
      const services = ['real-debrid'] as const
      const { rd, play } = await byItself(useFixture(), { services, body })
      rd.reuses = reuses
      const before = {
        hash: hashOf('a'),
        status: 'waiting_files_selection',
        selected: [],
      }
      rd.torrents.set('HERS', { ...before })
      const { advance, error, fileId } = await play()
      expect(rd.torrents.get('HERS')).toEqual(before)
      // With an entry of its own, the play has its file in that one.
      const own = rd.torrents.get('T1')?.selected
      expect({ own, why: advance?.reason ?? error, fileId }).toEqual(
        reuses
          ? {
              why: body.step && 'no_source',
              fileId: body.step ? undefined : idOf('e'),
            }
          : {
              own: [1],
              why: 'preparing',
              fileId: body.step ? undefined : idOf('a'),
            },
      )
    }
  },
)

test('ACCEPTED RISK: somebody adds the same torrent between the list and the add, and the check takes it for its own', async () => {
  const { rd, look, asked, hers } = await casa(useFixture())
  rd.hooks.set(ADD, () => void hers('waiting_files_selection'))
  await look()
  // The Owner accepted this; it is what happens, and not what is right.
  expect(asked()).toContain('torrents/selectFiles/HERS')
  expect(asked()).toContain('torrents/delete/HERS')
  expect(rd.torrents.size).toBe(0)
})

// "O que foi adicionado sai da conta" (#4864), and nothing that was there. The
// answer comes at the 9 seconds of the search, and the account answers later.
test.each([
  { what: 'the entry it made', was: false },
  { what: 'nothing of an entry that was there', was: true },
])(
  'a file that names no language and answers after the search ended takes $what out of the account',
  async ({ was }) => {
    const { rd, device, lend } = await debridCasa(
      useFixture(),
      [],
      [['a', { name: 'Filme 1080p', language: 'por', neverReady: true }]],
      `ownership-late-${String(was)}`,
    )
    await lend()
    const hers = { hash: hashOf('a'), status: 'downloading', selected: [1] }
    if (was) rd.torrents.set('HERS', { ...hers })
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    const ends: AbortController[] = []
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      if (ms !== 9000) return timeout(ms)
      ends.push(new AbortController())
      return ends.at(-1)!.signal
    })
    const silent = rd.gate()
    rd.hooks.set(was ? 'torrents/info/HERS' : ADD, () => {
      for (const end of ends) end.abort(new DOMException('', 'TimeoutError'))
      return silent.promise
    })
    const answer = await device({
      ...stepped,
      play: 'late-' + String(was),
      requestedAudio: 'pt-BR',
    })
    expect(answer.url).toBeUndefined()
    expect(ends.length).toBeGreaterThan(0)
    expect(rd.log.some((path) => path.includes('delete'))).toBe(false)
    silent.release()
    if (!was) await rd.when(() => rd.log.includes('torrents/delete/T1'))
    for (let i = 0; i < 20; i++) await new Promise(setImmediate)
    expect([...rd.torrents]).toEqual(was ? [['HERS', hers]] : [])
    expect(rd.log.filter((path) => /delete|select/.test(path))).toEqual(
      was ? [] : ['torrents/delete/T1'],
    )
  },
)
