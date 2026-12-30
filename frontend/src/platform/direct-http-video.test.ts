import {
  link,
  torrent,
  at,
  video,
  logged,
  casa,
  dubbed,
  inMkv,
  mkvs,
  headersRead,
  playlists,
  reader,
  holds,
  opensOf,
  cdn,
  unstated,
  lower,
} from '../../test/direct-http'
import { expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  audioTrack,
  hevcSetup,
  matroska,
  videoTrack,
} from '../../test/matroska'

test('a browser that repackages MKV through the proxy plays a nameless Matroska link (#4140)', async () => {
  const { site } = await casa(
    useFixture(),
    [
      link('pixeldrain-id', {
        name: '2160p',
        title: 'Filme Multi 2160p H.264',
        hints: { notWebReady: true },
      }),
      link('fallback.mp4', { name: '720p' }),
    ],
    {
      probe: ({ method, url }) =>
        url.endsWith('pixeldrain-id')
          ? new Response(method === 'HEAD' ? null : inMkv('hin', 'por'), {
              headers: { 'content-type': 'video/x-matroska' },
            })
          : video(),
    },
  )
  const capabilities = {
    video: ['H.264'],
    audio: [],
    nativeContainers: ['mp4', 'webm'],
    repackage: ['mkv'],
    proxy: true,
  }
  const played = await site({ capabilities })
  expect(played).toMatchObject({
    status: 200,
    url: at('pixeldrain-id'),
    audio: ['hi', 'pt'],
    remux: true,
    proxy: expect.stringMatching(/^\/api\/video\//),
  })
})

const hevc = () =>
  matroska([
    videoTrack('V_MPEGH/ISO/HEVC', 1920, 1080),
    audioTrack({ codec: 'A_AAC', language: 'por' }),
  ])

test('a header overrides the listing for this decoder only, without a second read (#4774)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [
      link('first.mkv', { title: 'Filme Dublado H.264' }),
      link('second.mp4', { name: '720p' }),
    ],
    { probe: mkvs({ 'first.mkv': hevc() }) },
  )
  const capabilities = { video: ['H.264'], skipUnplayable: true }
  await device({ capabilities, list: true })
  expect(asked).toEqual([])
  expect(await device({ capabilities })).toMatchObject({
    url: at('second.mp4'),
  })
  expect(
    await device({ capabilities: { ...capabilities, video: ['HEVC'] } }),
  ).toMatchObject({ url: at('first.mkv') })
  expect(await device({ capabilities, manual: true })).toMatchObject({
    url: at('first.mkv'),
  })
  expect(headersRead(asked)).toEqual([at('first.mkv')])
})

test('a link the device has no decoder for goes after the ones it shows, by its listing or once it was read, and is the last resort (#5014)', async () => {
  const deep = matroska([
    videoTrack('V_MPEGH/ISO/HEVC', 1920, 1080, hevcSetup(10)),
    audioTrack({ codec: 'A_AAC', language: 'por' }),
  ])
  const { device } = await casa(
    useFixture(),
    [
      link('says.mkv', { title: 'Filme Dublado x265 10bit' }),
      link('read.mkv', { title: 'Filme Dublado' }),
      link('shown.mp4', { name: '720p', title: 'Filme Dublado H.264' }),
    ],
    { probe: mkvs({ 'says.mkv': deep, 'read.mkv': deep }) },
  )
  const capabilities = {
    video: ['H.264', 'HEVC'],
    tenBits: [] as string[],
    skipUnplayable: true,
  }
  const shown = await device({ capabilities })
  expect(shown).toMatchObject({ url: at('shown.mp4') })
  expect(await device({ capabilities })).toMatchObject({
    url: at('shown.mp4'),
  })
  const left = await device({ capabilities, failedFiles: [shown.fileId] })
  expect([at('says.mkv'), at('read.mkv')]).toContain(left.url)
  expect(
    await device({ capabilities: { ...capabilities, tenBits: ['HEVC'] } }),
  ).toMatchObject({ url: at('says.mkv') })
})

const eightBits = {
  video: ['H.264', 'HEVC'],
  tenBits: [] as string[],
  skipUnplayable: true,
}
const track = (language: string, bits?: 8 | 10) =>
  matroska([
    bits
      ? videoTrack('V_MPEGH/ISO/HEVC', 1920, 1080, hevcSetup(bits))
      : videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
    audioTrack({ codec: 'A_AAC', language }),
  ])

test('a link the device cannot show goes after one in another language (#5014)', async () => {
  const { device } = await casa(
    useFixture(),
    [link('other.mkv'), link('dark.mkv')],
    {
      probe: mkvs({
        'other.mkv': track('eng'),
        'dark.mkv': track('por', 10),
      }),
    },
  )
  const other = await device({ capabilities: eightBits, audio: 'pt-BR' })
  expect(other).toMatchObject({ url: at('other.mkv') })
  expect(
    await device({
      capabilities: eightBits,
      audio: 'pt-BR',
      failedFiles: [other.fileId],
    }),
  ).toMatchObject({ url: at('dark.mkv') })
  expect(
    await device({
      capabilities: { ...eightBits, tenBits: ['HEVC'] },
      audio: 'pt-BR',
    }),
  ).toMatchObject({ url: at('dark.mkv') })
})

test('a torrent the device cannot show goes after a link in another language (#5014)', async () => {
  const deep = { ...torrent('a'), title: 'Filme Dublado x265 10bit 👤 40' }
  const { device } = await casa(useFixture(), [link('other.mkv'), deep], {
    probe: mkvs({ 'other.mkv': track('eng') }),
  })
  expect(
    await device({ capabilities: eightBits, audio: 'pt-BR' }),
  ).toMatchObject({ url: at('other.mkv') })
})

test('a link whose picture nobody knows does not give way to one the device cannot show (#5014)', async () => {
  const { device } = await casa(useFixture(), [
    link('unknown.mp4'),
    link('dark.mp4', { title: 'Filme Dublado x265 10bit' }),
  ])
  expect(await device({ capabilities: eightBits })).toMatchObject({
    url: at('unknown.mp4'),
  })
})

test('a browser can still convert the video discovered without a language request (#4774)', async () => {
  const { site, asked } = await casa(useFixture(), [link('movie.mkv')], {
    probe: mkvs({ 'movie.mkv': hevc() }),
  })
  const capabilities = {
    video: ['H.264'],
    nativeContainers: ['mkv'],
    convertVideo: ['HEVC'],
    repackage: ['mkv'],
    proxy: true,
    skipUnplayable: true,
  }
  const played = await site({ capabilities, avoidAudio: 'en' })
  expect(played).toMatchObject({ url: at('movie.mkv'), remux: true })
  expect(headersRead(asked)).toEqual([at('movie.mkv')])
})

test('debrid reuses the language probe and cached video for each decoder before opening again (#4774)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-decoders',
    held: [
      ['1', unstated('por')],
      ['2', { ...lower, name: 'Filme Dublado H.264' }],
    ],
  })
  holds(rd!, '12')
  // Only the first is HEVC.
  rd!.hooks.set('read', () =>
    rd!.reads.at(-1) === '1' ? new Response(hevc()) : undefined,
  )
  const limited = { capabilities: { video: ['H.264'], skipUnplayable: true } }
  const played = await device(limited)
  expect(played).toMatchObject({
    url: cdn('2'),
    sourceDetails: [{ unplayable: true }, { fileId: played.fileId }],
  })
  expect(
    await device({ ...limited, failedFiles: [played.fileId] }),
  ).toMatchObject({ error: 'no_source' })
  expect(opensOf(rd!)).toBe(2)
  expect(await device(limited)).toMatchObject({ url: cdn('2') })
  expect(opensOf(rd!)).toBe(3)
  expect(
    await device({ capabilities: { video: ['HEVC'], skipUnplayable: true } }),
  ).toMatchObject({ url: cdn('1') })
  expect(rd!.reads).toEqual(['1', '2'])
})

test('an unreadable debrid header is tried just once before the web answer and leaves the file available (#4774)', async () => {
  const { site, rd } = await casa(useFixture(), [], {
    key: 'fake-key-inconclusive',
    held: [
      ['1', dubbed],
      ['2', lower],
    ],
  })
  holds(rd!, '12')
  rd!.hooks.set('read', () => new Response('not Matroska'))
  const played = await site({
    capabilities: { ...reader, skipUnplayable: true },
  })
  expect(played).toMatchObject({ url: cdn('1') })
  expect(played.rejectedFiles).toBeUndefined()
  expect(opensOf(rd!)).toBe(1)
  expect(rd!.reads).toEqual(['1'])
  expect(logged.some((line) => line.includes('unreadable'))).toBe(true)
})

test('a held file whose picture nobody knows does not give way to one the device cannot show (#5014)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unknown-dark',
    held: [
      ['1', dubbed],
      ['2', { ...dubbed, name: 'Filme Dublado 1080p x265 10bit' }],
    ],
  })
  holds(rd!, '12')
  rd!.hooks.set('read', () => new Response('not Matroska'))
  expect(
    await device({ capabilities: eightBits, avoidAudio: 'en' }),
  ).toMatchObject({ url: cdn('1') })
  expect(
    await device({
      capabilities: { ...eightBits, tenBits: ['HEVC'] },
      avoidAudio: 'en',
    }),
  ).toMatchObject({ url: cdn('2') })
})

function nextHeaderDeadline() {
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  const limit = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 2500 && !limit.signal.aborted ? limit.signal : timeout(ms),
  )
  return limit
}

test('a metadata timeout yields to a ready link without resting or rejecting the slow one (#4774)', async () => {
  const limit = nextHeaderDeadline()
  const { device, asked } = await casa(
    useFixture(),
    [link('slow.mkv'), link('ready.mp4', { title: 'Filme Dublado H.264 AAC' })],
    {
      probe: ({ method }, signal) => {
        if (method === 'HEAD') return video()
        limit.abort()
        signal.throwIfAborted()
        return video()
      },
    },
  )
  const capabilities = { skipUnplayable: true, video: ['H.264'] }
  const played = await device({ capabilities })
  expect(played).toMatchObject({ url: at('ready.mp4') })
  expect(played.rejectedFiles).toBeUndefined()
  expect(headersRead(asked)).toEqual([at('slow.mkv')])
  expect(
    await device({ capabilities, failedFiles: [played.fileId] }),
  ).toMatchObject({ url: at('slow.mkv') })
})

test('a stalled debrid header uses the same deadline and yields to a known held file (#4774)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-stalled',
    held: [
      ['1', dubbed],
      ['2', { name: 'Filme Dublado H.264 AAC' }],
    ],
  })
  holds(rd!, '12')
  const limit = nextHeaderDeadline()
  rd!.hooks.set('read', () => {
    limit.abort()
    return Promise.reject(limit.signal.reason)
  })
  const played = await device({
    capabilities: { video: ['H.264'], skipUnplayable: true },
  })
  expect(played).toMatchObject({ url: cdn('2') })
  expect(played.rejectedFiles).toBeUndefined()
  expect(rd!.reads).toEqual(['1', '2'])
  expect(opensOf(rd!)).toBe(2)
  expect(logged).toContain('Finder resolver debrid tracks timeout')
})

test('a direct MP4 wins before opening an equal conversion and leaves it for recovery', async () => {
  const {
    site,
    device: native,
    rd,
  } = await casa(
    useFixture(),
    [link('film.mp4', { title: 'Filme Dublado x264 AAC' })],
    {
      key: 'fake-ready-direct',
      held: [
        ['a', { name: 'Filme Dublado x265', videoCodec: 'V_MPEGH/ISO/HEVC' }],
      ],
    },
  )
  holds(rd!, 'a')
  const capabilities = {
    video: ['H.264'],
    audio: [],
    nativeContainers: ['mp4'],
    skipUnplayable: true,
    convertLinks: true,
  }
  for (const device of ['phone', 'desktop', 'tv']) {
    const request = { capabilities, context: { device, network: 'unknown' } }
    const before = opensOf(rd!)
    const first = await site(request)
    expect(first.url).toBe(at('film.mp4'))
    expect(opensOf(rd!)).toBe(before)
    expect(
      await site({ ...request, failedFiles: [first.fileId] }),
    ).toMatchObject({
      url: cdn('a'),
      download: expect.any(String),
    })
  }
  // Android TV and Fire TV share the TV device class and report their decoders.
  for (const device of ['phone', 'tv']) {
    const context = { device, network: 'wifi' }
    const appCapabilities = {
      linkHeaders: true,
      skipUnplayable: true,
      audio: [],
    }
    const play = (video: string[]) =>
      native({ context, capabilities: { ...appCapabilities, video } })
    expect((await play(['H.264'])).url).toBe(at('film.mp4'))
    expect((await play(['H.264', 'HEVC'])).url).toBe(cdn('a'))
  }
})

test('a playable remux beats a remote transcode but never a native copy (#5608)', async () => {
  const { site, rd } = await casa(
    useFixture(),
    [link('copy.mkv', { title: 'Filme Dublado x264 AAC' })],
    {
      key: 'fake-remux-cost',
      held: [
        ['a', { name: 'Filme Dublado x265', videoCodec: 'V_MPEGH/ISO/HEVC' }],
      ],
    },
  )
  holds(rd!, 'a')
  const capabilities = {
    video: ['H.264'],
    audio: [],
    repackage: ['mkv'],
    proxy: true,
    convertLinks: true,
    skipUnplayable: true,
  }
  expect((await site({ capabilities })).url).toBe(at('copy.mkv'))
  expect(opensOf(rd!)).toBe(0)
  const capable = {
    ...capabilities,
    video: ['H.264', 'HEVC'],
    nativeContainers: ['mkv'],
  }
  expect((await site({ capabilities: capable })).url).toBe(cdn('a'))
})

test('a browser prefers the direct link over an equal link needing local conversion', async () => {
  const { site, asked } = await casa(useFixture(), [
    link('packed.mkv', { title: 'Filme Dublado x264' }),
    link('plain.mp4', { title: 'Filme Dublado x264' }),
  ])
  const capabilities = {
    ...reader,
    nativeContainers: ['mp4'],
    proxy: true,
    skipUnplayable: true,
  }
  const first = await site({ capabilities })
  expect(first.url).toBe(at('plain.mp4'))
  expect(asked.map((one) => one.url)).not.toContain(at('packed.mkv'))
  expect(
    await site({ capabilities, failedFiles: [first.fileId] }),
  ).toMatchObject({ url: at('packed.mkv') })
})

test.each(['link', 'debrid'])(
  'a known codec cannot displace declared German on an equal %s (#3778)',
  async (kind) => {
    const direct = kind === 'link'
    const { device, rd, asked } = await casa(
      useFixture(),
      direct
        ? [
            link('named.mp4', { title: 'Film German' }),
            link('other.mp4', { title: 'Film H.264' }),
          ]
        : [],
      direct
        ? {}
        : {
            held: [
              ['1', { name: 'Film German 1080p' }],
              ['2', { name: 'Film H.264 1080p' }],
            ],
          },
    )
    if (rd) {
      holds(rd, '12')
      rd.hooks.set('read', () => new Response('unreadable'))
    }
    const played = await device({
      audio: 'de',
      capabilities: { video: ['H.264'], skipUnplayable: true },
    })
    expect(played.url).toBe(direct ? at('named.mp4') : cdn('1'))
    const opens = rd
      ? opensOf(rd)
      : asked.filter(({ method }) => method === 'HEAD').length
    expect(opens).toBe(1)
  },
)

test.each([
  ['hvc1.1.6.L93.B0', 'hev1.1.6.L93.B0', 'other.mp4'],
  ['hvc1.1.6.L93.B0', 'avc1.4d401f', 'list.m3u8'],
  ['hvc1.1.6.L93.B0', '', 'list.m3u8'],
  ['hvc1.1.6.L93.B0', 'unknown', 'list.m3u8'],
])(
  'an HLS master with %s and %s is checked once after intent without an audio request',
  async (first, second, winner) => {
    const variant = (codec: string) =>
      '#EXT-X-STREAM-INF:BANDWIDTH=500000' +
      (codec ? ',CODECS="' + codec + ',mp4a.40.2"' : '') +
      '\nchild.m3u8'
    const { device, asked } = await casa(
      useFixture(),
      [link('list.m3u8'), link('other.mp4', { name: '720p' })],
      {
        probe: playlists({
          'list.m3u8': ['#EXTM3U', variant(first), variant(second)].join('\n'),
        }),
      },
    )
    const request = {
      avoidAudio: 'en',
      capabilities: {
        linkHeaders: true,
        video: ['H.264'],
        skipUnplayable: true,
      },
    }
    await device({ ...request, list: true })
    expect(asked).toEqual([])
    expect((await device(request)).url).toBe(at(winner))
    expect(
      (
        await device({
          ...request,
          capabilities: { ...request.capabilities, video: ['HEVC'] },
        })
      ).url,
    ).toBe(at('list.m3u8'))
    expect(
      asked.filter(({ method }) => method === 'GET').map(({ url }) => url),
    ).toEqual([at('list.m3u8')])
  },
)

test('an original-only play cancels a slow probe and takes a verified direct file once', async () => {
  const limit = nextHeaderDeadline()
  const probe = mkvs({ 'original.mkv': inMkv('eng', 'por') })
  const { device, asked } = await casa(
    useFixture(),
    [
      link('slow.mkv'),
      link('slow.mkv'),
      link('original.mkv', { title: 'Filme', name: '720p' }),
    ],
    {
      probe: (request, signal) => {
        if (request.method === 'GET' && request.url === at('slow.mkv')) {
          limit.abort()
          signal.throwIfAborted()
        }
        return probe(request, signal)
      },
    },
  )
  const only = { audio: 'original', acceptedAudio: ['original'] }
  expect(await device(only)).toMatchObject({
    url: at('original.mkv'),
    audio: ['en', 'pt'],
  })
  expect(headersRead(asked)).toEqual([at('slow.mkv'), at('original.mkv')])
})
