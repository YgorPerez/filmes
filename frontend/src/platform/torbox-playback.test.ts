import { expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { resolveAddon } from '../../server/debrid-playback'
import { recordTracks } from '../../server/file-tracks'
import { restOf } from '../../server/key-rests'
import { forgetOutsideFailures } from '../../server/outside-failure'
import { playbackFile } from '../../server/playback-file'
import { torBox as torBoxClient } from '../../server/torbox-client'
import { debridPlaysBetter, saveDebrid } from '../../test/finder'
import { audioTrack, matroska } from '../../test/matroska'
import { hashOf } from '../../test/real-debrid'
import { fakeTorBox, refusedBy, type TorBoxFile } from '../../test/torbox'
import { later, MINUTE, stepped, torBoxCasas } from '../../test/torbox-casa'

// A Casa that plays through TorBox (#3453, ADR 0020): its own key, or a Chave
// do Finder. What TorBox has cached plays, and the Casa's own key has it fetch
// the rest (#3454). Its Usenet is in `torbox-usenet-playback.test.ts`.

const { state, casa } = torBoxCasas()
const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })

test.each([
  ['its own key', false],
  ['the Chave do Finder', true],
])(
  'a Casa with TorBox plays what it has cached through %s, and a Download too',
  async (_, lent) => {
    const { box, device, site } = await casa(
      useFixture(),
      [['a', { cached: true, filename: 'a.mp4' }]],
      lent,
    )
    const played = { status: 200, url: 'https://cdn.example/a/film/0' }
    expect(await device()).toMatchObject({ ...played, fileId: idOf('a') })
    // A Download and an older app do not go file by file.
    expect(await device({})).toMatchObject(played)
    expect(await site()).toMatchObject(played)
    expect([...box.keys]).toEqual([state.key])
    expect(new Set(box.log)).toEqual(
      new Set([
        'torrents/checkcached',
        'torrents/createtorrent',
        'torrents/myitem',
        'torrents/requestdl',
      ]),
    )
  },
)

test('what TorBox has cached goes as what a Real-Debrid account holds, ahead of what cannot open', async () => {
  const { box, device } = await casa(useFixture(), [
    ['a', { name: 'Filme Dublado 2160p', filename: 'a.2160p.mkv' }],
    ['b', { name: 'Filme Dublado 720p', filename: 'b.720p.mkv', cached: true }],
    ['c', { cached: true }],
    ['d', {}],
  ])
  // Held at 1080p, it leads a better picture nobody holds (#3240).
  expect(await device()).toMatchObject({ fileId: idOf('c') })
  // One that is not cached takes no turn from one that is.
  expect(await device({ ...stepped, failedFiles: [idOf('c')] })).toMatchObject({
    fileId: idOf('b'),
  })
  expect([...box.torrents.values()]).toEqual(['c', 'b'])
  const { sourceDetails } = await device({ sources: true, refresh: true })
  expect(sourceDetails?.map(({ fileId }) => fileId)).toEqual(
    ['c', 'b', 'a', 'd'].map(idOf),
  )
})

test.each([false, true])(
  'an inconclusive cache check still permits a cached-only open (platform %s)',
  async (lent) => {
    const { box, device } = await casa(
      useFixture(),
      [['a', { cached: true }]],
      lent,
    )
    box.hooks.set('torrents/checkcached', refusedBy(400, 'INVALID_OPTION'))
    expect(await device()).toMatchObject({ status: 200, fileId: idOf('a') })
    expect(box.fetched).toEqual([])
    expect(
      box.log.filter((path) => path === 'torrents/requestdl'),
    ).toHaveLength(1)
  },
)

test('a silent cache check is cancelled and leaves time to open a ready platform file', async () => {
  const { box, device } = await casa(
    useFixture(),
    [['a', { cached: true }]],
    true,
  )
  let cancelled = false
  box.hooks.set(
    'torrents/checkcached',
    (signal) =>
      new Promise<Response>((_, reject) => {
        signal?.addEventListener(
          'abort',
          () => {
            cancelled = true
            reject(signal.reason)
          },
          { once: true },
        )
      }),
  )
  const start = performance.now()
  expect(await device()).toMatchObject({ status: 200, fileId: idOf('a') })
  expect(performance.now() - start).toBeLessThan(5000)
  expect(cancelled).toBe(true)
  expect(box.fetched).toEqual([])
  expect(box.log).toEqual([
    'torrents/checkcached',
    'torrents/createtorrent',
    'torrents/myitem',
    'torrents/requestdl',
  ])
}, 6000)

test('the cache is asked about every file, a hundred at a time', async () => {
  const { box, device } = await casa(useFixture(), [['a', { cached: true }]])
  box.others = Array.from({ length: 100 }, (_, i) =>
    `b${String(i).padStart(3, '0')}`.padEnd(40, 'c'),
  )
  expect(await device()).toMatchObject({ fileId: idOf('a') })
  expect(
    box.log.filter((path) => path === 'torrents/checkcached'),
  ).toHaveLength(2)
})

test('the file with the name listed opens, whatever its place; without one, the one in the place listed', async () => {
  const { device } = await casa(useFixture(), [
    ['a', { cached: true, files: { 0: 'other.mkv', 4: 'a.1080p.mkv' } }],
    ['b', { cached: true, files: { 0: 'renamed.mkv', 1: 'extra.mkv' } }],
    ['c', { cached: true, files: { 0: 'readme.txt', 1: 'x.mkv' } }],
  ])
  const next = (failedFiles: string[]) => device({ step: true, failedFiles })
  expect(await next([])).toMatchObject({ url: box('a', 4) })
  expect(await next([idOf('a')])).toMatchObject({ url: box('b', 0) })
  expect(await next(['a', 'b'].map(idOf))).toMatchObject({
    advance: { fileId: idOf('c'), reason: 'no_source' },
  })
})
const box = (letter: string, file: number) =>
  `https://cdn.example/${letter}/film/${file}`

async function openStalePack(
  lent: boolean,
  alternative: string,
  language = 'jpn',
  asked: {
    exactQuality?: number
    anyAudio?: boolean
    resolution?: number
  } = {},
) {
  const filename = 'Black Clover S02E13 Final Declaration 183.mkv'
  const wrong = 'Black Clover 182.mkv'
  const service = fakeTorBox([
    ['a', { cached: true, files: { 0: wrong } }],
    ['b', { cached: true, files: { 0: wrong, 1: filename } }],
  ])
  const previous = globalThis.fetch
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (input !== box('b', 1) || (init?.method ?? 'GET') !== 'GET')
      return previous(input, init)
    return new Response(matroska([audioTrack({ codec: 'A_AAC', language })]))
  })
  const own = torBoxClient(state.key)
  const client = lent
    ? { ...own, cachedOnly: true as const, fetch: undefined }
    : own
  const result = await resolveAddon(
    { film: 'tt7441658', season: 5, episode: 13, from: 0 },
    client,
    {
      language: 'ja',
      requestedAudio: 'ja',
      ...asked,
      step: true,
      failedFiles: new Set<string>(),
    },
    async () => null,
    [
      {
        name: 'offline',
        async streams({ season }) {
          return season === 2
            ? ['a', 'b'].map((letter) => ({
                hash: hashOf(letter),
                index: 0,
                filename,
                resolution: 720,
                audio: [letter === 'a' ? 'ja' : alternative],
                addons: ['offline'],
              }))
            : []
        },
      },
    ],
  )
  return { result, service }
}

test.each([false, true])(
  'a cached pack missing the episode gives the next pack a turn (platform %s)',
  async (lent) => {
    const { result, service } = await openStalePack(lent, 'ja')
    expect(result).toMatchObject({
      url: box('b', 1),
      checkedTracks: true,
      audio: ['ja'],
      rejectedFiles: [idOf('a')],
    })
    expect(service.fetched).toEqual([])
    expect(
      service.log.filter((path) => path === 'torrents/requestdl'),
    ).toHaveLength(1)
  },
)

test('a denied primary Final Declaration request never tries the other numbering', async () => {
  const service = fakeTorBox([['a', { cached: true }]])
  const denied = new Response(null, { status: 403 })
  const seasons: unknown[] = []
  const result = await resolveAddon(
    { film: 'tt7441658', season: 5, episode: 13, from: 0 },
    torBoxClient(state.key),
    { language: 'pt-BR', requestedAudio: 'pt-BR', exactQuality: 720 },
    async () => denied,
    [
      {
        name: 'offline',
        async streams({ season }) {
          seasons.push(season)
          return [
            {
              hash: hashOf('a'),
              index: 0,
              filename: 'Black Clover S05E13 Final Declaration.mkv',
              resolution: 720,
              audio: ['ja'],
              addons: ['offline'],
            },
          ]
        },
      },
    ],
  )
  expect(result).toBe(denied)
  expect(seasons).toEqual([5])
  expect(service.log).not.toContain('torrents/createtorrent')
})

test.each([
  ['the site and the app', { resolution: 1080 }],
  // Apps up to 1.2.0-beta.69 and the page of the Chromecast.
  ['a client that sends no resolution', {}],
])(
  'Final Declaration cannot drop to a cached 720p alternate when 1080p was selected (%s)',
  async (_, pin) => {
    const { result, service } = await openStalePack(true, 'ja', 'jpn', {
      exactQuality: 1080,
      anyAudio: true,
      ...pin,
    })
    expect(result).toMatchObject({ error: 'no_source' })
    expect(service.log).not.toContain('torrents/createtorrent')
  },
)

test.each([
  ['is only remembered', {}],
  [
    'was picked on the Chromecast',
    { anyAudio: true, marksAudio: true, nearestQuality: true },
  ],
])(
  'Final Declaration plays a cached Japanese 720p when 1080p %s',
  async (_, asked) => {
    const { result, service } = await openStalePack(true, 'ja', 'jpn', {
      exactQuality: 1080,
      ...asked,
    })
    expect(result).toMatchObject({
      url: box('b', 1),
      audio: ['ja'],
      resolution: 720,
      rejectedFiles: [idOf('a')],
    })
    expect(service.fetched).toEqual([])
  },
)

test('a pack advertised as Japanese cannot play with only an English track', async () => {
  const { result, service } = await openStalePack(true, 'ja', 'eng')
  expect(result).toMatchObject({ error: 'no_source' })
  expect(
    service.log.filter((path) => path === 'torrents/requestdl'),
  ).toHaveLength(1)
})

test('a stale episode pack never switches the requested Japanese audio to a dub', async () => {
  const { result, service } = await openStalePack(true, 'pt')
  expect(result).toMatchObject({
    advance: { fileId: idOf('a'), reason: 'no_source' },
  })
  expect(service.log).not.toContain('torrents/requestdl')
  expect(service.fetched).toEqual([])
})

test('two stale episode hints leave the third candidate to the next request', async () => {
  const { box, device } = await casa(
    useFixture(),
    ['a', 'b', 'c'].map((letter) => [
      letter,
      {
        cached: true,
        filename: 'Series.S02E01.mkv',
        files: { 0: 'Series.S02E02.mkv', 1: 'Series.S02E03.mkv' },
      },
    ]),
    true,
  )
  expect(
    await device({ ...stepped, film: 'tt9050703', season: 2, episode: 1 }),
  ).toMatchObject({
    advance: { fileId: idOf('b'), reason: 'no_source', remaining: 1 },
  })
  expect(
    box.log.filter((path) => path === 'torrents/createtorrent'),
  ).toHaveLength(2)
  expect(box.log).not.toContain('torrents/requestdl')
  expect(box.fetched).toEqual([])
})

test('a cached file TorBox is still getting ready is waited for', async () => {
  const { box, device } = await casa(useFixture(), [['a', { cached: true }]])
  box.slow = 2
  expect(await device()).toMatchObject({ status: 200, fileId: idOf('a') })
})

test('a torrent the account already has opens from its entry', async () => {
  const { box, device } = await casa(useFixture(), [['a', { cached: true }]])
  box.torrents.set(7, 'a')
  box.hooks.set('torrents/createtorrent', refusedBy(409, 'DUPLICATE_ITEM'))
  expect(await device()).toMatchObject({ status: 200, fileId: idOf('a') })
})

test('a torrent TorBox was already downloading stays when the Chave do Finder finds it not ready', async () => {
  const { box, device } = await casa(useFixture(), [['a', {}]], true)
  // Another Casa of the same account asked for it.
  box.torrents.set(7, 'a')
  box.hooks.set('torrents/createtorrent', refusedBy(409, 'DUPLICATE_ITEM'))
  for (let i = 0; i < 2; i++)
    expect(await device()).toMatchObject({
      advance: { fileId: idOf('a'), reason: 'no_source' },
    })
  expect([...box.torrents]).toEqual([[7, 'a']])
  expect(box.log).not.toContain('torrents/controltorrent')
})

test('a torrent taken out of the account is added again, once, and opens on the next play', async () => {
  const { box, device } = await casa(useFixture(), [['a', { cached: true }]])
  const played = { status: 200, fileId: idOf('a') }
  const adds = () =>
    box.log.filter((path) => path === 'torrents/createtorrent').length
  expect(await device()).toMatchObject(played)
  expect(await device()).toMatchObject(played)
  expect(adds()).toBe(1)
  box.torrents.clear()
  expect(await device()).toMatchObject(played)
  expect(adds()).toBe(2)
  // The new one is the one remembered.
  expect(await device()).toMatchObject(played)
  expect(adds()).toBe(2)
  // An account that loses each one is not asked for ever.
  box.hooks.set('torrents/myitem', refusedBy(404, 'ITEM_NOT_FOUND'))
  expect(await device()).toMatchObject({
    status: 502,
    error: 'provider_unavailable',
  })
  expect(adds()).toBe(3)
  expect(state.logged).toContainEqual(
    expect.stringContaining(
      'key left torbox household entry_gone info/rejected 404',
    ),
  )
})

/** What a page on a computer without the Motor nor the Extension says. */
const page = {
  capabilities: {
    video: ['H.264'],
    audio: [],
    repackage: ['mkv'],
    convertAudio: ['AC-3', 'E-AC-3', 'DTS'],
    convertVideo: ['HEVC'],
    convertLinks: true,
    nativeContainers: ['mp4', 'webm'],
    extension: false,
  },
}
const opensMkv = {
  capabilities: {
    ...page.capabilities,
    nativeContainers: ['mkv', 'mp4', 'webm'],
  },
}

test('on the website a file only a converter could open goes behind the ones that play, unless the Motor converts it', async () => {
  const { site } = await casa(useFixture(), [
    ['a', { cached: true, filename: 'a.1080p.DTS.x264.mkv' }],
    ['b', { cached: true, filename: 'b.1080p.AAC.x264.mkv' }],
    ['c', { cached: true, filename: 'c.1080p.AC3.x264.mp4' }],
    ['d', { cached: true, filename: 'd.720p.AAC.x264.mp4', name: '720p' }],
  ])
  const order = async (body: object) =>
    (
      await site({ ...stepped, ...body, sources: true, refresh: true })
    ).sourceDetails?.map(({ fileId }) => fileId)
  expect((await order(page))?.[0]).toBe(idOf('d'))
  // This browser opens an MKV by itself, and none of the Dolby and DTS.
  expect((await order(opensMkv))?.slice(0, 2)).toEqual(['b', 'd'].map(idOf))
  // The Motor converts any of them, and so did an older page's.
  expect((await order({ remux: true }))?.[0]).toBe(idOf('a'))
  expect((await order({ ...page, motor: true, remux: true }))?.[0]).toBe(
    idOf('a'),
  )
  // A Motor without the converter plays no link the browser does not.
  expect((await order({ ...page, motor: true }))?.[0]).toBe(idOf('d'))
  // They are behind, not gone.
  const rest = ['d', 'b'].map(idOf)
  expect(await site({ ...page, step: true, failedFiles: rest })).toMatchObject({
    status: 200,
    fileId: idOf('a'),
  })
})

test('a file known to play by itself leads while TorBox has it cached, and is downloaded when no other speaks her language', async () => {
  const files = (cached: boolean): [string, TorBoxFile][] => [
    ['a', { cached, name: 'Filme Dublado 720p', filename: 'a.720p.mkv' }],
    [
      'b',
      { cached: true, name: 'Filme Dublado 1080p', filename: 'b.1080p.mp4' },
    ],
  ]
  recordTracks(idOf('a'), {
    source: 'header',
    video: { codec: 'h264', width: 1280, height: 720 },
    audio: [
      { language: 'en', codec: 'aac', channels: 2, role: null, default: null },
    ],
  })
  const { site } = await casa(useFixture(), files(true))
  const asked = { ...stepped, ...opensMkv, audio: 'en' }
  expect(await site(asked)).toMatchObject({
    fileId: idOf('a'),
    selfSufficient: true,
  })
  // The Extensão reads no link of TorBox.
  const extension = {
    ...asked,
    capabilities: { ...opensMkv.capabilities, extension: true },
  }
  expect(await site(extension)).toMatchObject({
    fileId: idOf('a'),
    selfSufficient: true,
    converts: false,
  })
  // The other one is in Portuguese, and she asks for English (#4669).
  fakeTorBox(files(false))
  expect(await site(asked)).toMatchObject(preparing('a'))
  expect(await site({ ...stepped, ...opensMkv })).toMatchObject({
    fileId: idOf('b'),
  })
})

test('the page is offered no conversion of a TorBox file, and gets none if it asks', async () => {
  const { box, site } = await casa(useFixture(), [['a', { cached: true }]])
  const played = await site({ ...stepped, ...page })
  expect(played.status).toBe(200)
  // The page asks the converter, and offers the Extensão, only with it.
  expect(played).not.toHaveProperty('download')
  const asked = box.log.length
  expect(
    await site(
      { download: 'DOWNLOAD1', debridRef: played.debridRef },
      'conversao',
    ),
  ).toMatchObject({ status: 404, error: 'no_source' })
  expect(box.log).toHaveLength(asked)
})

test.each([
  ['carries the key', () => `https://cdn.example/f.mkv?token=${state.key}`],
  ['carries it encoded', () => `https://cdn.example/f?u=${encoded(state.key)}`],
  [
    'carries it in capitals',
    () => `https://cdn.example/${state.key.toUpperCase()}`,
  ],
  ['leads back to TorBox', () => 'https://api.torbox.app/v1/api/x'],
])('a link that %s is a failure, and goes nowhere', async (_, link) => {
  const { box, device, site } = await casa(useFixture(), [
    ['a', { cached: true }],
    ['b', { cached: true }],
  ])
  box.hooks.set('torrents/requestdl', () =>
    Response.json({ success: true, error: null, data: link() }),
  )
  const failed = { status: 502, error: 'provider_unavailable' }
  expect(await device()).toEqual(failed)
  expect(await site({ ...stepped, independent: undefined })).not.toHaveProperty(
    'url',
  )
  // Every link of the account would be the same: no other file is tried.
  expect(box.torrents.size).toBe(1)
  expect(state.logged).toContain(
    'outside: torbox household key account_down: unsafe',
  )
})
const encoded = (text: string) =>
  encodeURIComponent(Buffer.from(text).toString('hex').replace(/../g, '%$&'))

const NOT_THE_KEY = undefined
test.each([
  ['a refused key', 401, 'BAD_TOKEN', 'invalid_key', 'account_refused'],
  ['a denied key', 403, 'AUTH_ERROR', 'invalid_key', 'account_refused'],
  [
    'no premium',
    403,
    'PLAN_RESTRICTED_FEATURE',
    'provider_denied',
    'account_no_premium',
  ],
  [
    'too many requests',
    429,
    'RATE_LIMIT_EXCEEDED',
    'provider_unavailable',
    'account_limited',
  ],
  [
    'an outage',
    503,
    'AUTH_UNAVAILABLE',
    'provider_unavailable',
    'account_down',
  ],
  [
    'an option refused',
    400,
    'INVALID_OPTION',
    'provider_unavailable',
    NOT_THE_KEY,
  ],
] as const)(
  '%s (status %i, %s) ends the play as with Real-Debrid',
  async (_, status, code, error, kind) => {
    const { box, device } = await casa(useFixture(), [
      ['a', { cached: true }],
      ['b', { cached: true }],
    ])
    for (const path of ['torrents/createtorrent', 'torrents/requestdl']) {
      forgetOutsideFailures()
      state.logged = []
      box.hooks.clear()
      box.hooks.set(path, refusedBy(status, code))
      expect(await device()).toMatchObject({ status: 502, error })
      expect(
        state.logged.filter((line) => line.startsWith('outside: ')),
      ).toEqual(
        kind ? [`outside: torbox household key ${kind}: status ${status}`] : [],
      )
      const left = 'key left torbox household inconclusive account_down '
      expect(state.logged.some((line) => line.includes(left))).toBe(!kind)
    }
    // The same of the first call of a play; one that says nothing of the
    // account does not stop it.
    box.hooks.clear()
    box.hooks.set('torrents/checkcached', refusedBy(status, code))
    expect(await device()).toMatchObject(
      kind ? { status: 502, error } : { status: 200 },
    )
  },
)

test('TorBox out of reach, or answering what nobody can read, is an outage', async () => {
  const { box, device } = await casa(useFixture(), [['a', { cached: true }]])
  for (const [answer, why] of [
    [() => new Response('SECRET <html>'), 'malformed'],
    [() => new Response('SECRET <html>', { status: 502 }), 'status 502'],
    [unreachable, 'unreachable'],
  ] as const) {
    box.hooks.set('torrents/checkcached', answer)
    expect(await device()).toMatchObject({
      status: 502,
      error: 'provider_unavailable',
    })
    expect(state.logged).toContain(
      `outside: torbox household key account_down: ${why}`,
    )
  }
})
function unreachable(): never {
  throw new TypeError('SECRET https://api.torbox.app/requestdl?token=fake-')
}

test('a key asked for fewer requests waits, and rests for as long as TorBox says', async () => {
  const { box, device } = await casa(
    useFixture(),
    [['a', { cached: true }]],
    true,
  )
  box.hooks.set(
    'torrents/createtorrent',
    refusedBy(429, 'RATE_LIMIT_EXCEEDED', { 'retry-after': '90' }),
  )
  expect(await device()).toMatchObject({ status: 502 })
  expect(box.waits).toEqual([1000, 2000, 4000])
  const rest = () =>
    restOf({ service: 'torbox', account: torBoxClient(state.key).account })
  expect(rest()?.kind).toBe('account_limited')
  later(1.5 * MINUTE - 1)
  expect(rest()).toBeDefined()
  later(1)
  expect(rest()).toBeUndefined()
})

test.each([false, true])(
  'a file no longer cached, or that TorBox refuses, gives way to the next (Chave do Finder: %s)',
  async (lent) => {
    const { box, device } = await casa(
      useFixture(),
      [
        ['a', { cached: true }],
        ['b', { cached: true }],
      ],
      lent,
    )
    const once = (status: number, code: string) => () => {
      box.hooks.clear()
      return refusedBy(status, code)()
    }
    box.hooks.set('torrents/createtorrent', once(404, 'DOWNLOAD_NOT_CACHED'))
    expect(await device()).toMatchObject({
      status: 202,
      advance: { fileId: idOf('a'), reason: 'no_source' },
    })
    expect(box.torrents.size).toBe(0)
    // One that is refused is not asked for again for a while.
    box.hooks.set('torrents/createtorrent', once(403, 'ITEM_NOT_ALLOWED'))
    expect(await device()).toMatchObject({
      status: 202,
      advance: { fileId: idOf('a'), reason: 'file_restricted' },
    })
    expect(box.torrents.size).toBe(0)
    // It is the next one that plays, one file at a time or not (#5011).
    for (const body of [undefined, {}])
      expect(await device(body)).toMatchObject({
        url: 'https://cdn.example/b/film/0',
      })
    expect(state.logged.join()).not.toContain('torbox household key')
  },
)

const preparing = (letter: string) => ({
  status: 202,
  advance: { fileId: idOf(letter), reason: 'preparing', remaining: 0 },
})

test('without a cached file, TorBox fetches the best one, once, and it plays when it is there', async () => {
  const files: [string, TorBoxFile][] = [
    ['a', { name: 'Filme Dublado 720p', filename: 'a.720p.mkv' }],
    ['b', {}],
    ['c', { name: 'Filme Dublado 480p', filename: 'c.480p.mkv' }],
  ]
  const { box, device, site } = await casa(useFixture(), files)
  // Nothing after it is tried: TorBox would fetch that one too.
  expect(await device()).toMatchObject(preparing('b'))
  // The website asks for the same file, and so do a Download and an older app.
  expect(await site({ ...stepped, remux: true })).toMatchObject(preparing('b'))
  expect(await device({})).toMatchObject({ status: 409, error: 'preparing' })
  expect(box.fetched).toEqual(['b'])
  expect(state.logged.join()).not.toContain('torbox household key')

  files[1]![1].cached = true
  expect(await device()).toMatchObject({ status: 200, fileId: idOf('b') })
  expect(box.fetched).toEqual(['b'])
})

test('a device that reaches the peers plays the same file at once, whether or not TorBox was asked to fetch it', async () => {
  const { box, device } = await casa(useFixture(), [['a', {}]])
  const fromPeers = { status: 200, torrent: { infoHash: hashOf('a') } }
  // Its own peers need nothing fetched first, as with Real-Debrid (#2578).
  expect(await device({ ...stepped, torrents: true })).toMatchObject(fromPeers)
  expect(box.fetched).toEqual([])
  for (let i = 0; i < 2; i++)
    expect(await device({ ...stepped, ...debridPlaysBetter() })).toMatchObject(
      fromPeers,
    )
  expect(box.fetched).toEqual(['a'])
})

test.each([
  ['is downloading it already', () => {}],
  ['answers that it is there', refusedBy(409, 'DUPLICATE_ITEM')],
])(
  'a file is not added twice when the account %s, as after a restart',
  async (_, answer) => {
    const { box, device } = await casa(useFixture(), [['a', {}]])
    // This server has no memory of the torrent.
    let lists = 0
    if (answer() !== undefined) {
      box.hooks.set('torrents/createtorrent', answer as () => Response)
      box.hooks.set('torrents/mylist', () =>
        lists++ ? undefined : Response.json({ success: true, data: [] }),
      )
    }
    box.torrents.set(7, 'a')
    expect(await device()).toMatchObject(preparing('a'))
    expect(await device()).toMatchObject(preparing('a'))
    expect(box.fetched).toEqual([])
    expect(box.torrents.size).toBe(1)
  },
)

test('a torrent that waits in the queue of TorBox is being prepared too', async () => {
  const { box, device } = await casa(useFixture(), [['a', {}]])
  box.hooks.set('torrents/createtorrent', () =>
    Response.json({ success: true, data: { queued_id: 3, hash: hashOf('a') } }),
  )
  expect(await device()).toMatchObject(preparing('a'))
  // TorBox answers this for one that is in the queue already.
  box.hooks.set('torrents/createtorrent', refusedBy(400, 'DIFF_ISSUE'))
  expect(await device()).toMatchObject(preparing('a'))
})

test('a file TorBox gave up on, or that is too large for the plan, gives way to the next', async () => {
  const { box, device } = await casa(useFixture(), [
    ['a', {}],
    ['b', { name: 'Filme Dublado 720p', filename: 'b.720p.mkv' }],
  ])
  const next = {
    status: 202,
    advance: { fileId: idOf('a'), reason: 'no_source', remaining: 1 },
  }
  box.hooks.set('torrents/createtorrent', refusedBy(400, 'DOWNLOAD_TOO_LARGE'))
  expect(await device()).toMatchObject(next)
  box.hooks.clear()
  // Too large, it goes behind the other in the next plays (#5011).
  box.going = 'failed (Aborted)'
  expect(await device()).toMatchObject({
    status: 202,
    advance: { fileId: idOf('b'), reason: 'no_source', remaining: 1 },
  })
  box.going = 'stalled (no seeds)'
  expect(await device({ ...stepped, failedFiles: [idOf('a')] })).toMatchObject(
    preparing('b'),
  )
})

test.each([
  ['no free slot', 'ACTIVE_LIMIT', {}],
  ['the hourly limit', 'RATE_LIMIT_EXCEEDED', { 'retry-after': '1800' }],
  ['the monthly limit', 'MONTHLY_LIMIT', {}],
])(
  '%s is not a refused key: what is cached goes on playing, and the peers play the rest',
  async (_, code, headers) => {
    const files: [string, TorBoxFile][] = [['a', {}]]
    const { box, engine, device } = await casa(useFixture(), files, true)
    await saveDebrid(engine, 'torbox', `${state.key}-own`)
    box.hooks.set('torrents/createtorrent', refusedBy(429, code, headers))
    // Neither `invalid_key` nor `provider_denied`.
    expect(await device()).toMatchObject({
      status: 502,
      error: 'provider_unavailable',
    })
    expect(state.logged).toContain(
      'outside: torbox household key account_full: status 429',
    )
    expect(await device({ ...stepped, ...debridPlaysBetter() })).toMatchObject({
      status: 200,
      torrent: { infoHash: hashOf('a') },
    })
    // Asking again in a second would not free a slot.
    expect(box.waits).toEqual([])
    const { account } = torBoxClient(`${state.key}-own`)
    expect(restOf({ service: 'torbox', account })).toBeUndefined()

    box.hooks.clear()
    files[0]![1].cached = true
    expect(await device()).toMatchObject({ status: 200, fileId: idOf('a') })
    // The Chave do Finder was never brought in.
    expect([...box.keys]).toEqual([`${state.key}-own`])
  },
)

test('through the Chave do Finder nothing is fetched: the next cached file plays, or the peers do', async () => {
  const { box, device } = await casa(
    useFixture(),
    [
      ['a', { name: 'Filme Dublado 2160p', filename: 'a.2160p.mkv' }],
      [
        'b',
        { name: 'Filme Dublado 720p', filename: 'b.720p.mkv', cached: true },
      ],
    ],
    true,
  )
  expect(await device()).toMatchObject({ status: 200, fileId: idOf('b') })
  const without = { ...stepped, failedFiles: [idOf('b')] }
  expect(await device(without)).toMatchObject({
    advance: { fileId: idOf('a'), reason: 'no_source' },
  })
  expect(await device({ ...debridPlaysBetter(), ...without })).toMatchObject({
    torrent: { infoHash: hashOf('a') },
  })
  expect(await device({ failedFiles: [idOf('b')] })).toMatchObject({
    status: 404,
    error: 'no_source',
  })
  expect(box.fetched).toEqual([])
  expect([...box.torrents.values()]).toEqual(['b'])
})

test('before it fetches, every addon is waited for: a late one may list a cached file', async () => {
  const { box, device } = await casa(useFixture(), [
    ['a', { name: 'Filme 1080p English' }],
    ['b', { late: true, cached: true, name: '720p', filename: 'b.720p.mkv' }],
  ])
  const { promise, resolve } = Promise.withResolvers<void>()
  box.late = promise
  box.hooks.set('torrents/checkcached', () => resolve() as undefined)
  // The first one is good enough to stop waiting, if it could play.
  expect(
    await device({ ...stepped, audio: 'en', play: 'late-addon-play' }),
  ).toMatchObject({ status: 200, fileId: idOf('b') })
  expect(box.fetched).toEqual([])
})

test('her last file is not fetched while a cached one plays, and is when none does', async () => {
  const files: [string, TorBoxFile][] = [
    ['a', {}],
    ['b', { cached: true }],
    ['c', { name: 'Filme Dublado 720p', filename: 'c.720p.mkv' }],
  ]
  const { box, device } = await casa(useFixture(), files)
  const last = { ...stepped, preferredFile: idOf('c') }
  expect(await device(last)).toMatchObject({ status: 200, fileId: idOf('b') })
  expect(box.fetched).toEqual([])
  files[1]![1].cached = false
  expect(await device(last)).toMatchObject(preparing('c'))
  expect(box.fetched).toEqual(['c'])
})
