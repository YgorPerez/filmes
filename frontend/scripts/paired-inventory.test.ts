import {
  deliveryScope,
  comparePlayback,
  measurePlayback,
} from './paired-playback.ts'
import { expect, it } from 'vite-plus/test'
import { MOST_STREAMS } from '../server/addons/stremio'
import { pairedInventory } from './paired-inventory.ts'

const media = { film: 'tt9050701', season: 1, episode: 3, from: 0 }
const ranking = { language: 'ja', torrents: true }
const origin = 'https://private.example'
const hash = 'a'.repeat(40)
const file = (fileIdx: number, filename = 'Private.S01E03.mkv') => ({
  infoHash: hash,
  fileIdx,
  behaviorHints: { filename },
})
const capture = (streams: unknown[], provider = 901) => ({
  provider,
  scope: 902,
  variant: 'canonical' as const,
  complete: true,
  streams,
})
const torrentio = (index: string, token = 'secret') => ({
  url:
    origin +
    '/resolve/rd/' +
    token +
    '/' +
    hash +
    '/123/' +
    index +
    '/Private.mkv',
})
const contract = { provider: 'torrentio' as const, origin }
const pair = { media, ranking }

it('counts 14 + 10 anonymous Desktop rows without guessing from names or links', async () => {
  const rows = Array.from({ length: 14 }, () => ({
    ...torrentio('0'),
    title: 'Private.S01E03',
    size: 123,
  }))
  const result = await pairedInventory({
    ...pair,
    finder: [capture([file(0)]), capture([], 903)],
    desktop: [capture(rows), capture(rows.slice(0, 10), 903)],
  })
  expect(result.desktop).toMatchObject([
    { raw: 14, missingBoth: 14 },
    { raw: 10, missingBoth: 10 },
  ])
  expect(result.comparison).toMatchObject({
    shared: 0,
    finderOnly: 0,
    indeterminate: { unidentifiedRows: 24, possibleMatch: 1 },
  })
  expect(JSON.stringify(result)).not.toMatch(
    /private|secret|https|aaaa|90[123]/i,
  )
})

it('keeps zero and provider duplicates while Finder rejects a pack neighbor', async () => {
  const finder = [
    capture([file(0), file(0), file(1, 'Private.S01E04.mkv')]),
    capture([file(0)], 903),
  ]
  const result = await pairedInventory({ ...pair, finder, desktop: finder })
  expect(result.comparison).toMatchObject({
    finder: { files: 1, providerFiles: 2, losses: { filter: 1 } },
    shared: 1,
    stremioOnly: 1,
  })
  expect(result.finder).toMatchObject([
    { raw: 3, discovered: 1, selected: 1, sharedFiles: 1 },
    { raw: 1, sharedFiles: 1 },
  ])
})

function linked(index: string, filename = 'Private.S01E03.mkv') {
  return { ...torrentio(index), infoHash: hash, behaviorHints: { filename } }
}

function replayPack(streams: unknown[], desktopIndex: number, converts = true) {
  return pairedInventory({
    media,
    ranking: { ...ranking, debrid: converts ? { converts } : false },
    finder: [{ ...capture(streams), urlContract: contract }],
    desktop: [capture([file(desktopIndex)])],
  })
}

it.each([false, true])(
  'tracks the selected episode within a pack (reversed: %s)',
  async (reverse) => {
    const rows = [linked('0'), linked('1', 'Private.S01E04.mkv')]
    if (reverse) rows.reverse()
    const neighbor = await replayPack(rows, 1)
    expect(neighbor.finder[0]).toMatchObject({ selected: 1, sharedFiles: 0 })
    expect(neighbor.comparison).toMatchObject({
      finder: { files: 1, losses: { filter: 1 } },
      shared: 0,
      stremioOnly: 1,
    })
    expect((await replayPack(rows, 0)).comparison.shared).toBe(1)
    expect((await replayPack(rows, 0, false)).finder[0].selected).toBe(0)
  },
)

it('does not borrow a recovered index from a rejected neighbor', async () => {
  const result = await replayPack(
    [linked('undefined'), linked('1', 'Private.S01E04.mkv')],
    1,
  )
  expect(result.comparison).toMatchObject({
    finder: { files: 0 },
    shared: 0,
    indeterminate: { unidentifiedRows: 1, possibleMatch: 1 },
  })
})

it('leaves conflicting recovered indices for one Finder choice indeterminate', async () => {
  const result = await replayPack([linked('0'), linked('1')], 1)
  expect(result.finder[0].selected).toBe(1)
  expect(result.comparison).toMatchObject({
    finder: { files: 0 },
    shared: 0,
    indeterminate: { possibleMatch: 1 },
  })
})

it('keeps distinct choices in one pack and counts a repeated choice once', async () => {
  const rows = [linked('0'), linked('0'), linked('1', 'Other.S01E03.mkv')]
  const result = await replayPack(rows, 1)
  expect(result.finder[0]).toMatchObject({
    raw: 3,
    selected: 2,
    sharedFiles: 1,
  })
  expect(result.comparison).toMatchObject({ finder: { files: 2 }, shared: 1 })
})

it('counts exact links, packs and files independently, including rotating URLs', async () => {
  const finder = [capture([file(0), torrentio('undefined')])]
  const desktop = [
    {
      ...capture([torrentio('0', 'rotated'), torrentio('undefined')]),
      urlContract: contract,
    },
  ]
  const result = await pairedInventory({ ...pair, finder, desktop })
  expect(result.finder[0]).toMatchObject({
    sharedLinks: 1,
    sharedPacks: 1,
    sharedFiles: 1,
  })
  expect(result.desktop[0]).toMatchObject({
    recoveredHash: 2,
    recoveredIndex: 1,
    missingIndex: 1,
  })
  expect(JSON.stringify(result)).not.toMatch(/rotated|secret|private|aaaa/i)
})

it('trusts only configured routes and never uses season, episode or debrid IDs as indices', async () => {
  const url =
    origin +
    '/streaming_provider/secret/playback/rd/' +
    hash +
    '/1/3/Private.mkv'
  const desktop = [
    {
      ...capture([{ url }, torrentio('0')]),
      urlContract: { provider: 'mediafusion' as const, origin },
    },
    {
      ...capture(
        [
          { url: torrentio('0').url.replace('private', 'other') },
          torrentio('-1'),
          torrentio('9007199254740992'),
          { ...torrentio('0'), fileIdx: 1 },
          { fileIdx: 0 },
        ],
        903,
      ),
      urlContract: contract,
    },
  ]
  const result = await pairedInventory({
    ...pair,
    finder: [capture([file(0)]), capture([], 903)],
    desktop,
  })
  expect(result.desktop).toMatchObject([
    { recoveredHash: 1, missingIndex: 2, missingBoth: 1 },
    { recoveredIndex: 0, missingHash: 4, missingBoth: 3, conflicts: 1 },
  ])
  expect(result.comparison.shared).toBe(0)
})

it('separates mapped discovery and refuses to compare an unknown scope', async () => {
  const mapped = {
    ...capture([file(0, 'Black.Clover.S02E13.Final.Declaration.183.mkv')]),
    variant: 'mapped' as const,
  }
  const result = await pairedInventory({
    media: { film: 'tt7441658', season: 5, episode: 13, from: 0 },
    ranking,
    finder: [capture([]), mapped],
    desktop: [capture([]), { ...mapped, scope: null }],
  })
  expect(result.finder[1]).toMatchObject({ selected: 1, comparable: false })
  expect(result.comparison.indeterminate.scope).toBe(2)
})

it('distinguishes the provider admission limit from an episode conflict', async () => {
  const streams = Array.from({ length: MOST_STREAMS + 1 }, (_, i) =>
    file(i, 'S01E03.' + i + '.mkv'),
  )
  const finder = [capture(streams)]
  const result = await pairedInventory({ ...pair, finder, desktop: finder })
  expect(result.comparison.finder.losses).toEqual({ admission: 1 })
})

it('allows a verified CDN on either side and keeps the original direct route in Finder', async () => {
  const row = { url: torrentio('0').url.replace('private', 'cdn') }
  const entry = {
    ...capture([row]),
    urlContract: { ...contract, cdnOrigins: ['https://cdn.example'] },
  }
  const result = await pairedInventory({
    ...pair,
    finder: [entry],
    desktop: [capture([file(0)])],
  })
  expect(result.finder[0]).toMatchObject({
    recoveredHash: 1,
    recoveredIndex: 1,
    sharedFiles: 1,
    sharedLinks: 0,
  })
})

it('keeps unavailable listings partial and does not leak decoder errors', async () => {
  const finder = [capture([{ url: origin + '/' }])]
  const desktop = [capture([file(0)])]
  const result = await pairedInventory({ ...pair, finder, desktop })
  expect(result.finder[0]).toMatchObject({ failed: true, partial: true })
  expect(result.comparison.indeterminate.partial).toBe(1)
  await expect(
    pairedInventory({
      ...pair,
      finder: [],
      desktop: [
        {
          ...capture([torrentio('0')]),
          identifyUrl(url) {
            throw new Error(url.href)
          },
        },
      ],
    }),
  ).rejects.toThrow(/^identity_decoder_failed$/)
})

it('reports the configured address independently of the mapped episode replay', async () => {
  const row = {
    ...torrentio('0', 'private-token'),
    behaviorHints: { filename: 'Black.Clover.S02E13.mkv' },
  }
  const entry = {
    ...capture([row]),
    variant: 'mapped' as const,
    base: origin + '/settings/private-token/',
    urlContract: contract,
    controlBase: 'https://addon.invalid/',
  }
  const result = await pairedInventory({
    media: { film: 'tt7441658', season: 5, episode: 13, from: 0 },
    ranking,
    finder: [entry],
    desktop: [{ ...entry, base: entry.controlBase }],
  })
  expect(result.desktop[0].options[0].configuredAddress).toBe(false)
  const [option] = result.finder[0].options
  expect(option).toMatchObject({
    configuredAddress: true,
    identity: 'resolved',
    control: { stage: 'filter', reason: 'episode-identity' },
  })
  // A parser that accepts the link reaches the mapped episode filter.
  const loss = result.comparison.finder.losses
  expect(option.replay).toEqual(
    loss.listing
      ? { stage: 'listing', reason: 'unparsed' }
      : { stage: 'filter', reason: 'episode-identity' },
  )
  expect(loss).toEqual({ [option.replay.stage]: 1 })
  expect(option).toMatchObject(option.replay)
  expect(result.comparison.shared).toBe(0)
  expect(JSON.stringify(result)).not.toMatch(/private|https|clover|aaaa/i)
})

it.each([
  ['The Body', 1, 5],
  ['The Body', 1, 6],
  ['Rick and Morty', 1, 3],
  ['Rick and Morty', 1, 4],
  ['Rick and Morty', 9, 3],
] as const)(
  'keeps playback evidence on the observed row of %s S%iE%i',
  async (show, season, episode) => {
    const row = file(0, show + '.S0' + season + 'E0' + episode + '.mkv')
    const entry = {
      ...capture([row, row]),
      evidence: [
        { motion: true, requestedTrack: true, requestedDialogue: false },
      ],
    }
    const result = await pairedInventory({
      media: { ...media, season, episode },
      ranking,
      finder: [entry],
      desktop: [{ ...entry, evidence: [{ available: false }] }],
    })
    expect(result.comparison.finder).toMatchObject({ displayed: 2, files: 1 })
    expect(result.finder[0].options).toMatchObject([
      {
        playback: {
          motion: true,
          requestedTrack: true,
          requestedDialogue: false,
        },
        stage: 'playback',
        reason: 'wrong-dialogue',
      },
      {
        playback: { motion: null, requestedDialogue: null },
        reason: 'selected',
      },
    ])
    expect(result.desktop[0].options[0]).toMatchObject({
      stage: 'inspection',
      reason: 'unavailable',
    })
  },
)

it('counts only timed PT-BR cues and separates visibility from offers on both sides', async () => {
  const cue = { start: 1, end: 2, text: 'private dialogue' }
  const track = { language: 'pob', cues: [cue], visible: true }
  const subtitles = [
    { ...track, source: 'embedded' },
    { ...track, source: 'inline', cues: [{ ...cue, end: 0 }] },
    { ...track, language: 'por' },
    { language: 'pt-BR', available: false },
    { language: 'pt-BR' },
    { language: 'pt-BR', cues: [cue] },
  ]
  const entry = {
    ...capture([{ ...torrentio('0'), fileIdx: 1 }]),
    urlContract: contract,
    evidence: [{ subtitles }],
  }
  const result = await pairedInventory({
    ...pair,
    finder: [entry],
    desktop: [entry],
  })
  for (const side of [result.finder, result.desktop]) {
    expect(side[0].options[0]).toMatchObject({
      identity: 'conflict',
      subtitles: [
        { source: 'embedded', stage: 'playback', reason: 'visible', cues: 1 },
        { source: 'inline', stage: 'inspection', reason: 'no-cues', cues: 0 },
        { reason: 'unverified-language', cues: null },
        { reason: 'unavailable', cues: null },
        { reason: 'unobserved', cues: null },
        { reason: 'timed-cues', cues: 1 },
      ],
    })
  }
  expect(JSON.stringify(result)).not.toMatch(/private|secret|https|aaaa/i)
})

it('does not credit a rejected row when a matching row has the same direct URL', async () => {
  const entry = {
    ...capture(
      ['Black.Clover.S02E13', 'Black.Clover.S02E13.183'].map((filename) => ({
        ...torrentio('0'),
        behaviorHints: { filename: filename + '.mkv' },
      })),
    ),
    variant: 'mapped' as const,
    urlContract: contract,
  }
  const result = await pairedInventory({
    media: { film: 'tt7441658', season: 5, episode: 13, from: 0 },
    ranking,
    finder: [entry],
    desktop: [entry],
  })
  expect(result.finder[0].options).toMatchObject([
    { reason: 'episode-identity' },
    { reason: 'selected' },
  ])
})

const opened = { infoHash: hash, fileIdx: 0, indexProven: true }
const run = {
  opened,
  fallback: false,
  viewer: 1,
  episode: 2,
  platform: 'computer',
  build: 3,
  positionMs: 0,
  cache: 'cold',
  order: 1,
  intent: 100,
  prelisted: 80,
  selected: 150,
  resolverStart: 170,
  resolved: 190,
  firstByte: 210,
  frame: 250,
  motion: 270,
  audio: 260,
  cue: 400,
  output: 'audible',
  track: 'original',
  dialogue: 'unknown',
  sourceHeight: 720,
  presentedHeight: 1080,
} as const
const second = { ...run, order: 2, build: 4 } as const

it('T9E3 keeps mixed cache and unknown route separate from verified file playback', async () => {
  const { playback } = await pairedInventory({
    ...pair,
    finder: [capture([file(0)])],
    desktop: [capture([file(0)])],
    playback: [{ finder: run, desktop: { ...second, cache: 'warm' } }],
  })
  expect(playback).toMatchObject([
    {
      sameFile: true,
      sameRoute: null,
      sameCache: false,
      samePosition: true,
      finder: {
        prelistedBeforeIntentMs: 20,
        intentToSelectionMs: 50,
        resolverMs: 20,
        firstByteFromSelectionMs: 60,
        frameFromIntentMs: 150,
        avFromIntentMs: 170,
        avFromSelectionMs: 120,
        cueFromIntentMs: 300,
        quality: 'upscale',
        track: 'original',
        dialogue: 'unknown',
      },
    },
  ])
  expect(JSON.stringify(playback)).not.toContain(hash)
})

it('B6 separates routes and positions and never promotes silent motion to A/V', async () => {
  const { playback } = await pairedInventory({
    ...pair,
    finder: [capture([file(0)])],
    desktop: [capture([file(0)])],
    playback: [
      {
        finder: { ...run, route: 1, output: 'silent', sourceHeight: 1080 },
        desktop: {
          ...second,
          route: 2,
          positionMs: 7000,
          sourceHeight: undefined,
        },
      },
    ],
  })
  expect(playback).toMatchObject([
    {
      sameFile: true,
      sameRoute: false,
      samePosition: false,
      finder: { quality: 'native', avFromIntentMs: null, output: 'silent' },
      desktop: { quality: 'unknown' },
    },
  ])
})

it('rejects unverified opens, fallback, other files and cross-viewer or episode pairs', async () => {
  const variants = [
    { opened: undefined },
    { opened: { ...opened, indexProven: false } },
    { opened: { ...opened, fileIdx: 1 } },
    { opened: { ...opened, infoHash: 'b'.repeat(40) } },
    { fallback: true },
    { viewer: 3 },
    { episode: 4 },
  ]
  const { playback } = await pairedInventory({
    ...pair,
    finder: [capture([file(0)])],
    desktop: [capture([file(0)])],
    playback: variants.map((change) => ({
      finder: run,
      desktop: { ...second, ...change },
    })),
  })
  expect(playback?.map((row) => row.sameFile)).toEqual([
    null,
    null,
    false,
    false,
    null,
    null,
    null,
  ])
})

it('runs three cold and three warm pairs serially with alternating order and observed cache', async () => {
  let tick = 0
  const calls: string[] = []
  const rows = await measurePlayback(
    async (client, cache, mark) => {
      calls.push(client + '-' + cache)
      mark('intent')
      mark('selected')
      mark('frame')
      mark('frame')
      return { opened, fallback: false, viewer: 1, episode: 2, cache: 'mixed' }
    },
    () => calls.length * 10 + tick++,
  )
  expect(calls).toEqual([
    'finder-cold',
    'desktop-cold',
    'desktop-cold',
    'finder-cold',
    'finder-cold',
    'desktop-cold',
    'desktop-warm',
    'finder-warm',
    'finder-warm',
    'desktop-warm',
    'desktop-warm',
    'finder-warm',
  ])
  expect(rows.map((row) => row.finder.order)).toEqual([1, 2, 1, 2, 1, 2])
  expect(rows.map(comparePlayback)[0]).toMatchObject({
    sameCache: null,
    sameFile: true,
    finder: { cache: 'mixed', frameFromSelectionMs: 1, avFromIntentMs: null },
  })
})

it('requires positive route evidence and strips collector fields from published rows', () => {
  const privateRun = {
    ...run,
    route: 9,
    url: origin,
    title: 'Private',
    dialogue: 'original' as const,
    opened: { ...opened, infoHash: hash.toUpperCase() },
  }
  const row = comparePlayback({
    finder: privateRun,
    desktop: { ...second, route: 9 },
  })
  expect(row).toMatchObject({
    sameFile: true,
    sameRoute: true,
    finder: { dialogue: 'original' },
  })
  expect(JSON.stringify(row)).not.toMatch(/Private|private|a{40}/i)
  expect(
    comparePlayback({ finder: run, desktop: { ...second, viewer: 2 } }),
  ).toEqual({
    sameFile: null,
    sameRoute: null,
    reason: 'viewer',
  })
  expect(
    comparePlayback({ finder: run, desktop: { ...second, fallback: true } }),
  ).toMatchObject({
    sameFile: null,
    reason: 'fallback',
  })
})

it('requires motion and audible output after each timing origin independently', () => {
  for (const [audio, motion, expected] of [
    [90, 180, null],
    [180, 90, null],
    [120, 180, 80],
    [180, 120, 80],
  ] as const) {
    expect(
      comparePlayback({ finder: { ...run, audio, motion }, desktop: second }),
    ).toMatchObject({
      finder: { avFromIntentMs: expected, avFromSelectionMs: null },
    })
  }
})

it('distinguishes equal resolver durations before and after selection', () => {
  expect(
    comparePlayback({
      finder: { ...run, resolverStart: 110, resolved: 130 },
      desktop: { ...second, resolverStart: 160, resolved: 180 },
    }),
  ).toMatchObject({
    finder: {
      resolverMs: 20,
      resolverStartFromIntentMs: 10,
      resolvedFromIntentMs: 30,
      resolverStartFromSelectionMs: -40,
      resolvedFromSelectionMs: -20,
    },
    desktop: {
      resolverMs: 20,
      resolverStartFromIntentMs: 60,
      resolvedFromIntentMs: 80,
      resolverStartFromSelectionMs: 10,
      resolvedFromSelectionMs: 30,
    },
  })
})

for (const field of ['viewer', 'episode'] as const) {
  it(
    'stops collecting as soon as the experiment changes ' + field,
    async () => {
      let calls = 0
      await expect(
        measurePlayback(async () =>
          ++calls <= 2 ? run : { ...run, [field]: 9 },
        ),
      ).rejects.toThrow(field)
      expect(calls).toBe(3)
    },
  )

  it('excludes a consistent manual pair from another ' + field, async () => {
    const { playback } = await pairedInventory({
      ...pair,
      finder: [capture([file(0)])],
      desktop: [capture([file(0)])],
      playback: [
        { finder: run, desktop: second },
        { finder: { ...run, [field]: 9 }, desktop: { ...second, [field]: 9 } },
      ],
    })
    expect(playback?.[0].sameFile).toBe(true)
    expect(playback?.[1]).toEqual({
      sameFile: null,
      sameRoute: null,
      reason: field,
    })
  })
}

it('S01E04 separates an observed relay from direct playback despite hidden upstream', () => {
  const scope = deliveryScope()
  const finder = scope.observe({
    player: 'private-player',
    intermediary: 'absent',
  })
  const desktop = scope.observe({
    player: 'private-player',
    intermediary: 'https://secret',
    upstream: 'unknown',
  })
  const row = comparePlayback({
    finder: { ...run, startup: finder },
    desktop: { ...second, startup: desktop },
  })
  expect(row).toMatchObject({
    sameFile: true,
    sameRoute: false,
    delivery: {
      player: { same: true },
      intermediary: { finder: 'absent', desktop: 'observed', same: false },
      upstream: { finder: 'unobserved', desktop: 'unknown', same: null },
    },
  })
  expect(JSON.stringify([row, finder, desktop])).not.toMatch(
    /private|secret|https|a{40}/i,
  )
})

it('keeps mixed and conflicting startup observations while a proven miss disproves cache equality', () => {
  const scope = deliveryScope()
  const finder = scope.observe({
    cache: { local: 'hit', intermediary: 'mixed', provider: 'conflicting' },
  })
  const desktop = scope.observe({
    cache: { local: 'miss', intermediary: 'absent' },
  })
  expect(
    comparePlayback({
      finder: { ...run, startup: finder },
      desktop: { ...second, startup: desktop },
    }),
  ).toMatchObject({
    sameRoute: null,
    sameCache: false,
    cacheLayers: {
      local: { finder: 'hit', desktop: 'miss', same: false },
      intermediary: { finder: 'mixed', desktop: 'absent', same: null },
      provider: { finder: 'conflicting', desktop: 'unobserved', same: null },
    },
  })
})

it('requires actual startup media and reports why keys cannot be compared', () => {
  const scope = deliveryScope()
  const input = { player: 'absent', intermediary: 'absent', upstream: 'absent' }
  const empty = scope.observe(input)
  expect(
    comparePlayback({
      finder: { ...run, startup: empty },
      desktop: { ...second, startup: empty },
    }),
  ).toMatchObject({ sameRoute: null, sameCache: null })
  const path = { ...input, player: 'private', upstream: 'private-source' }
  expect(
    comparePlayback({
      finder: { ...run, startup: scope.observe(path) },
      desktop: { ...second, startup: deliveryScope().observe(path) },
    }),
  ).toMatchObject({
    sameRoute: null,
    delivery: { player: { same: null, reason: 'different-scope' } },
  })
})

it('matches verified absence of every cache layer in a shared scope', () => {
  const scope = deliveryScope()
  const path = {
    player: 'private-player',
    intermediary: 'absent',
    upstream: 'private-upstream',
    cache: { local: 'absent', intermediary: 'absent', provider: 'absent' },
  } as const
  const finder = { ...run, startup: scope.observe(path) }
  const compare = (startup: ReturnType<typeof scope.observe>) =>
    comparePlayback({ finder, desktop: { ...second, startup } })
  expect(compare(scope.observe(path))).toMatchObject({
    sameFile: true,
    sameRoute: true,
    sameCache: true,
  })
  expect(compare(deliveryScope().observe(path))).toMatchObject({
    sameCache: null,
  })
  expect(
    compare(scope.observe({ ...path, cache: { local: 'absent' } })),
  ).toMatchObject({ sameCache: null })
  expect(
    compare(scope.observe({ ...path, cache: { local: 'miss' } })),
  ).toMatchObject({ sameCache: false })
})

it('only credits complete startup matches on the verified opened file', async () => {
  const scope = deliveryScope()
  const observed = {
    player: 'private-player',
    intermediary: 'absent',
    upstream: 'private-upstream',
    cache: { local: 'miss', intermediary: 'absent', provider: 'hit' },
  } as const
  const rows = await measurePlayback(async () => ({
    ...run,
    startup: scope.observe(observed),
  }))
  const { finder, desktop } = rows[0]
  expect(comparePlayback({ finder, desktop })).toMatchObject({
    sameRoute: true,
    sameCache: true,
  })
  expect(
    comparePlayback({ finder, desktop: { ...desktop, fallback: true } }),
  ).toMatchObject({
    sameFile: null,
    sameRoute: null,
    sameCache: null,
  })
  expect(
    comparePlayback({
      finder,
      desktop: {
        ...desktop,
        startup: scope.observe({
          ...observed,
          upstream: ' ',
          cache: { local: 'miss', provider: 'unknown' },
        }),
      },
    }),
  ).toMatchObject({ sameRoute: null, sameCache: null })
  expect(comparePlayback({ finder, desktop: second })).toMatchObject({
    sameRoute: null,
    sameCache: null,
  })
})

it('distinguishes private player keys even if the rest of the path is hidden', () => {
  const scope = deliveryScope()
  const pair = (player: string) =>
    comparePlayback({
      finder: {
        ...run,
        route: 1,
        startup: scope.observe({
          player,
          intermediary: 'mixed',
          upstream: 'unknown',
        }),
      },
      desktop: {
        ...second,
        route: 1,
        startup: scope.observe({
          player: 'private-b',
          intermediary: 'conflicting',
          upstream: 'unknown',
        }),
      },
    })
  expect(pair('private-a')).toMatchObject({
    sameRoute: false,
    delivery: {
      player: { same: false },
      intermediary: { finder: 'mixed', desktop: 'conflicting', same: null },
      upstream: { same: null },
    },
  })
  expect(pair('unobserved')).toMatchObject({ sameRoute: null })
})

it('tells the error of one listing only once no other replaces the fetch of the process', async () => {
  const own = globalThis.fetch
  const rows = Array.from({ length: 20 }, (_, n) => file(n))
  await expect(
    pairedInventory({
      ...pair,
      finder: [
        capture(rows),
        // No mapping is known for the episode: it is refused at once.
        { ...capture([], 903), variant: 'mapped' },
      ],
      desktop: [],
    }),
  ).rejects.toThrow('unmapped_episode')
  const seen = new Set<unknown>()
  for (let turn = 0; turn < 50; turn++) {
    seen.add(globalThis.fetch)
    await new Promise((next) => setImmediate(next))
  }
  expect([...seen]).toEqual([own])
})
