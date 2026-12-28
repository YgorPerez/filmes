import { expect, test } from 'vite-plus/test'
import { removeHouseholdDebrid } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { keySaved } from '../../server/debrid-clients'
import { restOf } from '../../server/key-rests'
import { forgetOutsideFailures } from '../../server/outside-failure'
import { playbackFile } from '../../server/playback-file'
import { torBox } from '../../server/torbox-client'
import { saveDebrid, tvCasa } from '../../test/finder'
import { hashOf } from '../../test/real-debrid'
import { nzbHashOf, refusedBy, type TorBoxFile } from '../../test/torbox'
import { later, MINUTE, stepped, torBoxCasas } from '../../test/torbox-casa'

// The NZBs an addon lists, through TorBox's Usenet (#3603, spec #3600): what
// it has cached plays as a torrent does, and the Casa's own key has it fetch
// the rest (#3604). The Conferência do arquivo of an NZB is in
// `several-keys-playback.test.ts`.

const { state, casa } = torBoxCasas()
const torrent = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const nzb = (letter: string) =>
  playbackFile({ hash: nzbHashOf(letter), index: 0 })

test.each([
  ['its own key', false],
  ['the Chave do Finder', true],
])(
  'a cached NZB plays through %s on every client, and for a Download',
  async (_, lent) => {
    const { box, device, site } = await casa(
      useFixture(),
      [['a', { usenet: true, cached: true, filename: 'a.1080p.mp4' }]],
      lent,
    )
    const played = { status: 200, url: 'https://cdn.example/a/film/0' }
    expect(await device()).toMatchObject({ ...played, fileId: nzb('a') })
    expect(await site()).toMatchObject({ ...played, converts: false })
    // A Download and an older app do not go file by file.
    expect(await device({})).toMatchObject(played)
    expect([...box.keys]).toEqual([state.key])
    expect(new Set(box.log)).toEqual(
      new Set([
        'usenet/checkcached',
        'usenet/createusenetdownload',
        'usenet/myitem',
        'usenet/requestdl',
      ]),
    )
    expect(box.fetched).toEqual([])
  },
)

test('a cached NZB ranks with the torrents by language, quality and what plays at once', async () => {
  const { box, device } = await casa(useFixture(), [
    ['a', { cached: true, name: 'Film English 720p', filename: 'a.720p.mkv' }],
    [
      'b',
      {
        usenet: true,
        cached: true,
        name: 'Film English 1080p',
        filename: 'b.1080p.mkv',
      },
    ],
    [
      'c',
      { usenet: true, name: 'Film English 2160p', filename: 'c.2160p.mkv' },
    ],
    ['d', { cached: true, filename: 'd.1080p.Dublado.mkv' }],
    [
      'e',
      {
        usenet: true,
        cached: true,
        name: 'Filme 720p Dublado',
        filename: 'e.720p.mkv',
      },
    ],
  ])
  const order = async (body: object) =>
    (
      await device({ ...stepped, ...body, sources: true, refresh: true })
    ).sourceDetails?.map(({ fileId }) => fileId)
  // In Portuguese, then by quality; what is not cached is last.
  expect(await order({})).toEqual([
    torrent('d'),
    nzb('e'),
    nzb('b'),
    torrent('a'),
    nzb('c'),
  ])
  expect((await order({ audio: 'en' }))?.slice(0, 2)).toEqual([
    nzb('b'),
    torrent('a'),
  ])
  expect(await device({ ...stepped, audio: 'en' })).toMatchObject({
    url: 'https://cdn.example/b/film/0',
    fileId: nzb('b'),
  })
  expect(box.fetched).toEqual([])
})

test('the cache is asked about every NZB, a hundred at a time', async () => {
  const { box, device } = await casa(useFixture(), [
    ['a', { usenet: true, cached: true }],
  ])
  box.otherNzbs = Array.from({ length: 100 }, (_, i) => `other-${i}`)
  expect(await device()).toMatchObject({ fileId: nzb('a') })
  expect(box.log.filter((path) => path === 'usenet/checkcached')).toHaveLength(
    2,
  )
})

test('a torrent and an NZB with the same number at TorBox are two entries', async () => {
  const { box, device } = await casa(useFixture(), [
    ['a', { usenet: true, cached: true }],
    ['b', { cached: true, name: 'Filme Dublado 720p', filename: 'b.720p.mkv' }],
  ])
  const next = { step: true, failedFiles: [nzb('a')] }
  for (let i = 0; i < 2; i++) {
    expect(await device()).toMatchObject({
      url: 'https://cdn.example/a/film/0',
    })
    expect(await device(next)).toMatchObject({
      url: 'https://cdn.example/b/film/0',
    })
  }
  expect([...box.nzbs]).toEqual([[1, 'a']])
  expect([...box.torrents]).toEqual([[1, 'b']])
})

test('an NZB the account already has opens from its entry', async () => {
  const { box, device } = await casa(useFixture(), [
    ['a', { usenet: true, cached: true }],
  ])
  box.nzbs.set(7, 'a')
  box.hooks.set('usenet/createusenetdownload', refusedBy(409, 'DUPLICATE_ITEM'))
  expect(await device()).toMatchObject({ status: 200, fileId: nzb('a') })
})

test('the page gets an NZB only as the browser opens it, with no conversion and no Extensão', async () => {
  const { box, site } = await casa(useFixture(), [
    ['a', { usenet: true, cached: true, filename: 'a.1080p.DTS.x264.mkv' }],
    [
      'b',
      {
        usenet: true,
        cached: true,
        name: 'Filme Dublado 720p',
        filename: 'b.720p.AAC.x264.mp4',
      },
    ],
  ])
  const page = {
    ...stepped,
    capabilities: {
      video: ['H.264'],
      audio: [],
      repackage: ['mkv'],
      convertAudio: ['DTS'],
      convertLinks: true,
      nativeContainers: ['mp4', 'webm'],
      extension: true,
    },
  }
  const played = await site(page)
  expect(played).toMatchObject({ fileId: nzb('b'), converts: false })
  expect(played).not.toHaveProperty('download')
  const asked = box.log.length
  expect(
    await site(
      { download: 'DOWNLOAD1', debridRef: played.debridRef },
      'conversao',
    ),
  ).toMatchObject({ status: 404, error: 'no_source' })
  expect(box.log).toHaveLength(asked)
  // The Motor converts any of them.
  expect(await site({ ...page, motor: true, remux: true })).toMatchObject({
    fileId: nzb('a'),
  })
})

test.each([
  ['carries the key', () => `https://cdn.example/f.mkv?token=${state.key}`],
  [
    'carries it encoded',
    () =>
      `https://cdn.example/f?u=${encodeURIComponent(
        Buffer.from(state.key).toString('hex').replace(/../g, '%$&'),
      )}`,
  ],
  ['leads back to TorBox', () => 'https://api.torbox.app/v1/api/usenet/x'],
])('a link of Usenet that %s goes nowhere', async (_, link) => {
  const { box, device, site } = await casa(useFixture(), [
    ['a', { usenet: true, cached: true }],
    ['b', { usenet: true, cached: true }],
  ])
  box.hooks.set('usenet/requestdl', () =>
    Response.json({ success: true, error: null, data: link() }),
  )
  expect(await device()).toEqual({
    status: 502,
    error: 'provider_unavailable',
  })
  expect(await site({ ...stepped, independent: undefined })).not.toHaveProperty(
    'url',
  )
  // Every link of the account would be the same: no other file is tried.
  expect(box.nzbs.size).toBe(1)
  expect(state.logged).toContain(
    'outside: torbox household key account_down: unsafe',
  )
})

const noUsenet = refusedBy(403, 'PLAN_RESTRICTED_FEATURE')
const restOfKey = (key: string) =>
  restOf({ service: 'torbox', account: torBox(key).account })

test('a key whose plan has no Usenet plays its torrents, and is asked again in an hour or once it is saved', async () => {
  const { box, engine, device } = await casa(useFixture(), [
    ['a', { usenet: true, cached: true }],
    ['b', { cached: true, name: 'Filme Dublado 720p', filename: 'b.720p.mkv' }],
  ])
  box.hooks.set('usenet/checkcached', noUsenet)
  const asks = () => box.log.filter((path) => path.startsWith('usenet/')).length
  expect(await device()).toMatchObject({ status: 200, fileId: torrent('b') })
  expect(asks()).toBe(1)
  expect(restOfKey(state.key)).toBeUndefined()
  expect(state.logged).toContain(
    'outside: torbox plan without usenet: status 403',
  )
  // Playing a torrent through the key says nothing of its Usenet.
  later(60 * MINUTE - 1)
  expect(await device()).toMatchObject({ status: 200, fileId: torrent('b') })
  expect(asks()).toBe(1)
  later(1)
  expect(await device()).toMatchObject({ status: 200, fileId: torrent('b') })
  expect(asks()).toBe(2)

  // The Casa changed plans, and says so by saving the key.
  box.hooks.clear()
  expect(await device()).toMatchObject({ fileId: torrent('b') })
  await saveDebrid(engine, 'torbox', state.key)
  keySaved({ service: 'torbox', key: state.key })
  expect(await device()).toMatchObject({ status: 200, fileId: nzb('a') })
})

test('a plan without Usenet never brings in the Chave do Finder, nor another try of an NZB', async () => {
  const { box, engine, device } = await casa(
    useFixture(),
    [
      ['a', { usenet: true, cached: true }],
      ['b', { usenet: true, cached: true }],
    ],
    true,
  )
  const own = `${state.key}-own`
  await saveDebrid(engine, 'torbox', own)
  // Found only by the add, after the cache answered.
  box.hooks.set('usenet/createusenetdownload', noUsenet)
  expect(await device({})).toMatchObject({ status: 404, error: 'no_source' })
  expect(
    box.log.filter((path) => path === 'usenet/createusenetdownload'),
  ).toHaveLength(1)
  expect(await device()).toMatchObject({ status: 404, error: 'no_source' })
  expect([...box.keys]).toEqual([own])
  expect(restOfKey(own)).toBeUndefined()
})

test.each([
  ['a refused key', 401, 'BAD_TOKEN', 'invalid_key', 'account_refused'],
  [
    'no premium',
    403,
    'UPGRADE_REQUIRED',
    'provider_denied',
    'account_no_premium',
  ],
  [
    'an outage',
    503,
    'AUTH_UNAVAILABLE',
    'provider_unavailable',
    'account_down',
  ],
] as const)(
  '%s (status %i, %s) at Usenet ends the play as at the torrents',
  async (_, status, code, error, kind) => {
    const { box, device } = await casa(useFixture(), [
      ['a', { usenet: true, cached: true }],
    ])
    for (const path of [
      'usenet/checkcached',
      'usenet/createusenetdownload',
      'usenet/requestdl',
    ]) {
      forgetOutsideFailures()
      state.logged = []
      box.hooks.clear()
      box.hooks.set(path, refusedBy(status, code))
      expect(await device()).toMatchObject({ status: 502, error })
      expect(state.logged).toContain(
        `outside: torbox household key ${kind}: status ${status}`,
      )
      expect(restOfKey(state.key)?.kind).toBe(kind)
    }
  },
)

test('Usenet asked for fewer requests rests the key for as long as TorBox says', async () => {
  const { box, device } = await casa(useFixture(), [
    ['a', { usenet: true, cached: true }],
  ])
  box.hooks.set(
    'usenet/createusenetdownload',
    refusedBy(429, 'RATE_LIMIT_EXCEEDED', { 'retry-after': '90' }),
  )
  expect(await device()).toMatchObject({
    status: 502,
    error: 'provider_unavailable',
  })
  expect(restOfKey(state.key)?.kind).toBe('account_limited')
  later(1.5 * MINUTE)
  expect(restOfKey(state.key)).toBeUndefined()
})

test.each([
  ['is no longer cached', 404, 'DOWNLOAD_NOT_CACHED', 'no_source'],
  ['is not a valid one', 400, 'BOZO_NZB', 'no_source'],
  ['is refused', 403, 'ITEM_NOT_ALLOWED', 'file_restricted'],
])(
  'an NZB that %s gives way to the next file',
  async (_, status, code, why) => {
    const { box, device } = await casa(useFixture(), [
      ['a', { usenet: true, cached: true }],
      [
        'b',
        { cached: true, name: 'Filme Dublado 720p', filename: 'b.720p.mkv' },
      ],
    ])
    box.hooks.set('usenet/createusenetdownload', refusedBy(status, code))
    expect(await device()).toMatchObject({
      status: 202,
      advance: { fileId: nzb('a'), reason: why },
    })
    expect(await device({})).toMatchObject({
      url: 'https://cdn.example/b/film/0',
    })
    expect(restOfKey(state.key)).toBeUndefined()
  },
)

test('through the Chave do Finder no NZB is fetched, nor given to a device as a torrent', async () => {
  const { box, device, site } = await casa(
    useFixture(),
    [['a', { usenet: true }]],
    true,
  )
  for (const body of [stepped, { ...stepped, torrents: true }]) {
    const answer = await device(body)
    expect(answer).toMatchObject({
      advance: { fileId: nzb('a'), reason: 'no_source' },
    })
    expect(answer).not.toHaveProperty('torrent')
  }
  expect(await device({})).toMatchObject({ status: 404, error: 'no_source' })
  expect(await site()).not.toHaveProperty('url')
  expect(box.fetched).toEqual([])
  expect(box.nzbs.size).toBe(0)
})

test('an NZB the Chave do Finder added and did not find ready leaves the account, and nothing else does', async () => {
  const { box, device } = await casa(
    useFixture(),
    [['a', { usenet: true, cached: true }]],
    true,
  )
  // What the account had, and a torrent with the number of the new entry.
  box.nzbs.set(7, 'z')
  box.torrents.set(8, 'z')
  box.slow = 99
  expect(await device()).toMatchObject({
    advance: { fileId: nzb('a'), reason: 'no_source' },
  })
  await expect.poll(() => [...box.nzbs]).toEqual([[7, 'z']])
  expect([...box.torrents]).toEqual([[8, 'z']])
  expect(box.log).toContain('usenet/controlusenetdownload')
})

const preparing = (fileId: string) => ({
  status: 202,
  advance: { fileId, reason: 'preparing', remaining: 0 },
})

test("without a cached file, the Casa's key fetches the best one, an NZB here, once, and it plays when it is there", async () => {
  const files: [string, TorBoxFile][] = [
    ['a', { name: 'Filme Dublado 720p', filename: 'a.720p.mkv' }],
    ['b', { usenet: true }],
    ['c', { usenet: true, name: 'Filme Dublado 480p', filename: 'c.480p.mkv' }],
  ]
  const { box, device, site } = await casa(useFixture(), files)
  expect(await device()).toMatchObject(preparing(nzb('b')))
  // The website asks for the same file, and so do a Download and an older app.
  expect(await site({ ...stepped, remux: true })).toMatchObject(
    preparing(nzb('b')),
  )
  expect(await device({})).toMatchObject({ status: 409, error: 'preparing' })
  expect(box.fetched).toEqual(['b'])
  expect([...box.nzbs.values()]).toEqual(['b'])
  expect(box.torrents.size).toBe(0)

  files[1]![1].cached = true
  expect(await device()).toMatchObject({ status: 200, fileId: nzb('b') })
  expect(box.fetched).toEqual(['b'])
})

test('a better torrent is fetched ahead of an NZB', async () => {
  const { box, device } = await casa(useFixture(), [
    ['a', { usenet: true, name: 'Filme Dublado 720p', filename: 'a.720p.mkv' }],
    ['b', {}],
  ])
  expect(await device()).toMatchObject(preparing(torrent('b')))
  expect(box.fetched).toEqual(['b'])
})

test('no NZB is fetched while a cached file plays', async () => {
  const { box, device } = await casa(useFixture(), [
    [
      'a',
      { usenet: true, name: 'Filme Dublado 2160p', filename: 'a.2160p.mkv' },
    ],
    ['b', { cached: true, name: 'Filme Dublado 480p', filename: 'b.480p.mkv' }],
  ])
  expect(await device()).toMatchObject({ status: 200, fileId: torrent('b') })
  expect(box.fetched).toEqual([])
})

test.each([
  ['is downloading it already', undefined],
  ['answers that it is there', refusedBy(409, 'DUPLICATE_ITEM')],
])(
  'an NZB is not added twice when the account %s, as after a restart',
  async (_, answer) => {
    const { box, device } = await casa(useFixture(), [['a', { usenet: true }]])
    // This server has no memory of the entry.
    let lists = 0
    if (answer) {
      box.hooks.set('usenet/createusenetdownload', answer)
      box.hooks.set('usenet/mylist', () =>
        lists++ ? undefined : Response.json({ success: true, data: [] }),
      )
    }
    box.nzbs.set(7, 'a')
    expect(await device()).toMatchObject(preparing(nzb('a')))
    expect(await device()).toMatchObject(preparing(nzb('a')))
    expect(box.fetched).toEqual([])
    expect([...box.nzbs]).toEqual([[7, 'a']])
  },
)

test('an NZB that waits in the queue of TorBox is being prepared too', async () => {
  const { box, device } = await casa(useFixture(), [['a', { usenet: true }]])
  box.hooks.set('usenet/createusenetdownload', () =>
    Response.json({ success: true, data: { queued_id: 3 } }),
  )
  expect(await device()).toMatchObject(preparing(nzb('a')))
  for (const code of ['DUPLICATE_ITEM', 'DIFF_ISSUE']) {
    box.hooks.set('usenet/createusenetdownload', refusedBy(400, code))
    expect(await device()).toMatchObject(preparing(nzb('a')))
  }
})

test('an NZB TorBox gave up on, or a plan found without Usenet, gives way to the next file', async () => {
  const { box, device } = await casa(useFixture(), [
    ['a', { usenet: true }],
    ['b', { name: 'Filme Dublado 720p', filename: 'b.720p.mkv' }],
  ])
  const next = {
    status: 202,
    advance: { fileId: nzb('a'), reason: 'no_source', remaining: 1 },
  }
  box.going = 'failed (Aborted, cannot be completed)'
  expect(await device()).toMatchObject(next)
  box.nzbs.clear()
  box.hooks.set('usenet/createusenetdownload', noUsenet)
  expect(await device()).toMatchObject(next)
  expect(restOfKey(state.key)).toBeUndefined()
  // The key is known to take none now: only the torrent is left.
  box.going = 'downloading'
  expect(await device()).toMatchObject(preparing(torrent('b')))
})

test.each([
  ['no free slot', 'ACTIVE_LIMIT', {}],
  ['the hourly limit', 'RATE_LIMIT_EXCEEDED', { 'retry-after': '1800' }],
  ['the monthly limit', 'MONTHLY_LIMIT', {}],
])(
  '%s of Usenet is not a refused key: what is cached goes on playing, and no Chave do Finder comes in',
  async (_, code, headers) => {
    const files: [string, TorBoxFile][] = [['a', { usenet: true }]]
    const { box, engine, device } = await casa(useFixture(), files, true)
    const own = `${state.key}-own`
    await saveDebrid(engine, 'torbox', own)
    box.hooks.set('usenet/createusenetdownload', refusedBy(429, code, headers))
    expect(await device()).toMatchObject({
      status: 502,
      error: 'provider_unavailable',
    })
    expect(state.logged).toContain(
      'outside: torbox household key account_full: status 429',
    )
    // Asking again in a second would not free a slot.
    expect(box.waits).toEqual([])
    expect(restOfKey(own)).toBeUndefined()

    box.hooks.clear()
    files[0]![1].cached = true
    expect(await device()).toMatchObject({ status: 200, fileId: nzb('a') })
    expect([...box.keys]).toEqual([own])
  },
)

test('without a key that takes Usenet, no NZB is listed, played or sent anywhere', async () => {
  const { box, engine, device, site } = await casa(useFixture(), [
    ['a', { usenet: true, cached: true }],
    ['b', { name: 'Filme Dublado 720p', filename: 'b.720p.mkv' }],
  ])
  // The Real-Debrid of the fixture is down, and the peers play the torrent.
  await engine.run(
    removeHouseholdDebrid({ household: tvCasa, service: 'torbox' }),
    { owner: 'bruno' },
  )
  const listed = { ...stepped, torrents: true, sources: true, refresh: true }
  expect((await device(listed)).sourceDetails).toMatchObject([
    { fileId: torrent('b') },
  ])
  expect(await device({ ...stepped, torrents: true })).toMatchObject({
    torrent: { infoHash: hashOf('b') },
  })
  await saveDebrid(engine, 'real-debrid', `${state.key}-rd`)
  expect((await device({ ...stepped, torrents: true })).torrent).toEqual(
    expect.objectContaining({ infoHash: hashOf('b') }),
  )
  expect(JSON.stringify(await site())).not.toContain(nzb('a'))
  expect(box.log).toEqual([])
})
