import {
  names,
  link,
  torrent,
  at,
  type Probe,
  video,
  logged,
  later,
  casa,
  found,
  redirect,
  dubbed,
  inMkv,
  mkvs,
  headersRead,
  playlists,
  reader,
  holds,
  opensOf,
  cdn,
  dual,
} from '../../test/direct-http'
import { expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetAddonAnswers } from '../../server/sources'
import { audioTrack, matroska } from '../../test/matroska'
import { hashOf, type Listed } from '../../test/real-debrid'

test('Japanese and English are both advertised on dual links and torrents (#5347)', async () => {
  const { device } = await casa(useFixture(), [
    link('first.mp4', { name: '2160p' }),
    link('dual.mp4', { title: 'Dual Audio Japanese English' }),
    { ...torrent('a'), title: 'Dual.Audio.JPN-ENG 👤 40' },
  ])
  const { sourceDetails } = await device()
  expect(sourceDetails.slice(1)).toMatchObject([
    { audio: ['en', 'ja'], ambiguousAudio: true, audioEvidence: 'advertised' },
    { audio: ['en', 'ja'], ambiguousAudio: true, audioEvidence: 'advertised' },
  ])
})

test.each([
  'English Audio | Subtitles: JPN / 🇯🇵',
  'ENG Dub • Japanese Signs & Songs',
  'Audio: 🇬🇧 • Signs: 🇯🇵',
  'ENG [Japanese Subs]',
  'Audio: English | Signs & Songs: JPN',
  'Audio: English | Subs: JPN-ENG',
  'Audio: English | Subs: 🇯🇵🇬🇧',
  'English Audio • JPNfans • NonJapanese',
])('only English is advertised for %s (#5347)', async (title) => {
  const { device } = await casa(useFixture(), [
    link('first.mp4', { name: '2160p' }),
    link('other.mp4', { title }),
    { ...torrent('a'), title },
  ])
  const { sourceDetails } = await device()
  expect(sourceDetails.slice(1).map(({ audio }) => audio)).toEqual([
    ['en'],
    ['en'],
  ])
})

test('Japanese inspection skips a dub and exhausts unreadable audio (#5347)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [
      link('dub.mkv', { title: 'Dual Audio Japanese English' }),
      link('original.mkv', { title: 'Dual Audio 🇯🇵 🇺🇸' }),
      multi('unknown.mp4'),
    ],
    { probe: mkvs({ 'dub.mkv': inMkv('eng'), 'original.mkv': inMkv('jpn') }) },
  )
  const request = { film: 'tt9115502', requestedAudio: 'ja' }
  const played = await device(request)
  expect(played).toMatchObject({ url: at('original.mkv'), audio: ['ja'] })
  expect(headersRead(asked)).toEqual([at('dub.mkv'), at('original.mkv')])
  expect(
    await device({ ...request, failedFiles: [played.fileId] }),
  ).toMatchObject({
    status: 404,
    error: 'no_source',
  })
})

const multi = (path: string) => link(path, { title: 'Filme Multi' })

test('a "Multi" MKV without the original language gives way to the next one, which comes with its tracks (#3661)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [multi('en.mkv'), multi('pt.mkv')],
    { probe: mkvs({ 'en.mkv': inMkv('eng'), 'pt.mkv': inMkv('hin', 'por') }) },
  )
  const played = await device({ audio: 'original' })
  expect(played).toMatchObject({
    status: 200,
    url: at('pt.mkv'),
    originalAudio: ['pt'],
    audio: ['hi', 'pt'],
    tracks: [
      { language: 'hi', codec: 'aac', role: 'main' },
      { language: 'pt', codec: 'aac', role: 'main' },
    ],
  })
  // It works, and only speaks another language.
  expect(played.rejectedFiles).toBeUndefined()
  expect(
    asked
      .filter(({ method }) => method === 'GET')
      .map(({ url, headers }) => [url, headers.range]),
  ).toEqual([
    [at('en.mkv'), 'bytes=0-262143'],
    [at('pt.mkv'), 'bytes=0-262143'],
  ])
})

test('the list tells what a link was found to have, and not what its addon says (#3661)', async () => {
  const { device } = await casa(
    useFixture(),
    [multi('en.mkv'), link('pt.mkv'), link('other.mp4')],
    { probe: mkvs({ 'pt.mkv': inMkv('hin', 'por') }) },
  )
  const { sourceDetails } = await device()
  expect(
    sourceDetails.map(({ audio, audioEvidence }) => [audio, audioEvidence]),
  ).toEqual([
    [['hi', 'pt'], 'confirmed'],
    [['pt-BR'], 'advertised'],
    // It names no language, and the film is not in English (#3778).
    [[], undefined],
  ])
})

test('a second play asks whether the link is there, and does not read its header again for two hours', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [multi('en.mkv'), multi('pt.mkv')],
    { probe: mkvs({ 'en.mkv': inMkv('eng'), 'pt.mkv': inMkv('por') }) },
  )
  await device()
  asked.length = 0
  expect(await device()).toMatchObject({
    url: at('pt.mkv'),
    tracks: [{ language: 'pt' }],
  })
  // The one known to be in English is not even asked for.
  expect(asked.map(({ method, url }) => [method, url])).toEqual([
    ['HEAD', at('pt.mkv')],
  ])
  later(121 * 60_000)
  await device()
  expect(headersRead(asked)).toEqual([at('en.mkv'), at('pt.mkv')])
})

test('a link without her language still plays when nothing has it, before the peers that do not either', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [
      multi('en.mkv'),
      multi('fr.mkv'),
      { ...torrent('a'), title: 'Film English 👤 40' },
    ],
    { probe: mkvs({ 'en.mkv': inMkv('eng'), 'fr.mkv': inMkv('fre') }) },
  )
  expect(await device()).toMatchObject({
    url: at('en.mkv'),
    audio: ['en'],
  })
  expect(headersRead(asked)).toEqual([at('en.mkv'), at('fr.mkv')])
})

test('a link without her language waits behind the peers that have it, and is there once they fail', async () => {
  const { device } = await casa(
    useFixture(),
    [link('en.mkv', { title: 'Filme Dublado Multi' }), torrent('a')],
    { probe: mkvs({ 'en.mkv': inMkv('eng') }) },
  )
  const peers = await device()
  expect(peers.torrent?.infoHash).toBe(hashOf('a'))
  expect(peers.rejectedFiles).toBeUndefined()
  expect(await device({ failedFiles: [peers.fileId] })).toMatchObject({
    url: at('en.mkv'),
  })
})

test('with a debrid, a link without her language leaves the file to the peers that have it', async () => {
  const { device } = await casa(
    useFixture(),
    [link('en.mkv', { title: 'Filme Dublado Multi' })],
    {
      held: [['c', { ...dubbed, neverReady: true }]],
      probe: mkvs({ 'en.mkv': inMkv('eng') }),
    },
  )
  expect(await device()).toMatchObject({ torrent: { infoHash: hashOf('c') } })
})

test('with the language she picked in the player, no link without it plays; one she picks by hand does', async () => {
  const { device } = await casa(
    useFixture(),
    [link('en.mkv', { title: 'Filme Dublado Multi' })],
    { probe: mkvs({ 'en.mkv': inMkv('eng') }) },
  )
  expect(await device({ requestedAudio: 'pt' })).toMatchObject({
    status: 404,
    error: 'no_source',
  })
  expect(
    await device({ step: undefined, failedFiles: undefined, manual: true }),
  ).toMatchObject({ url: at('en.mkv'), audio: ['en'] })
})

test('a "Multi" link is read for the language she picked, and only one found to have it plays (#3660)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [multi('en.mkv'), multi('unread.mp4'), multi('de.mkv')],
    { probe: mkvs({ 'en.mkv': inMkv('eng'), 'de.mkv': inMkv('eng', 'ger') }) },
  )
  const played = await device({ requestedAudio: 'de' })
  expect(played).toMatchObject({
    status: 200,
    url: at('de.mkv'),
    audio: ['en', 'de'],
  })
  // They work, and only do not prove to have it.
  expect(played.rejectedFiles).toBeUndefined()
  expect(headersRead(asked)).toEqual([at('en.mkv'), at('de.mkv')])
  expect(
    await device({ requestedAudio: 'de', failedFiles: [played.fileId] }),
  ).toMatchObject({ status: 404, error: 'no_source' })
})

test('a link found to have the language she picked plays, whatever its title names (#3660)', async () => {
  const { device } = await casa(useFixture(), [link('one.mkv')], {
    probe: mkvs({ 'one.mkv': inMkv('por', 'ger') }),
  })
  expect(await device({ requestedAudio: 'de' })).toMatchObject({ status: 404 })
  await device()
  expect(await device({ requestedAudio: 'de' })).toMatchObject({
    url: at('one.mkv'),
    audio: ['pt', 'de'],
  })
})

test('with a debrid, a "Multi" link is read for the language she picked too (#3660)', async () => {
  const { device } = await casa(
    useFixture(),
    [multi('en.mkv'), multi('de.mkv')],
    {
      held: [['c', dubbed]],
      probe: mkvs({ 'en.mkv': inMkv('eng'), 'de.mkv': inMkv('ger') }),
    },
  )
  expect(await device({ requestedAudio: 'de' })).toMatchObject({
    url: at('de.mkv'),
  })
})

test('a link that is only bytes is read as an MKV, unless its name says another format (#3660)', async () => {
  const bytes = 'application/octet-stream'
  const { device, asked } = await casa(
    useFixture(),
    [
      multi('opaque'),
      link('named', { title: 'Filme Multi', filename: 'Filme.mp4' }),
      multi('pt'),
    ],
    {
      probe: mkvs(
        { opaque: inMkv('eng'), named: inMkv('eng'), pt: inMkv('por') },
        bytes,
      ),
    },
  )
  expect(await device()).toMatchObject({ url: at('pt') })
  expect(headersRead(asked)).toEqual([at('opaque'), at('pt')])
  forgetAddonAnswers()
  const other = await casa(useFixture(), [link('text')], {
    probe: ({ method }) =>
      new Response(method === 'HEAD' ? null : 'no Matroska', {
        headers: { 'content-type': bytes },
      }),
  })
  expect(await other.device()).toMatchObject({ url: at('text') })
})

test('audio the server confirmed is no longer called ambiguous (#3660)', async () => {
  const { device } = await casa(
    useFixture(),
    [multi('pt.mkv'), multi('other.mp4')],
    { probe: mkvs({ 'pt.mkv': inMkv('por') }) },
  )
  const { sourceDetails } = await device()
  expect(
    sourceDetails.map(({ audioEvidence, ambiguousAudio }) => [
      audioEvidence,
      ambiguousAudio,
    ]),
  ).toEqual([
    ['confirmed', undefined],
    [undefined, true],
  ])
})

test('a link in European Portuguese gives way to one in Brazilian; Portuguese alone may be either (#3660)', async () => {
  const { device } = await casa(
    useFixture(),
    [link('pt-pt.mkv'), link('pt.mkv')],
    { probe: mkvs({ 'pt-pt.mkv': inMkv('pt-PT'), 'pt.mkv': inMkv('por') }) },
  )
  expect(await device()).toMatchObject({ url: at('pt.mkv') })
  expect(await device({ audio: 'original' })).toMatchObject({
    url: at('pt-pt.mkv'),
  })
})

test('a track without a language, or a commentary in another, proves nothing against a link', async () => {
  const unstated = await casa(useFixture(), [link('one.mkv')], {
    probe: mkvs({ 'one.mkv': inMkv('eng', undefined) }),
  })
  expect(await unstated.device()).toMatchObject({ url: at('one.mkv') })
  const commentary = matroska([
    audioTrack({ codec: 'A_AAC', language: 'eng' }),
    audioTrack({ codec: 'A_AAC', language: 'por', commentary: true }),
  ])
  forgetAddonAnswers()
  const { device } = await casa(
    useFixture(),
    [link('two.mkv'), link('three.mkv')],
    { probe: mkvs({ 'two.mkv': commentary, 'three.mkv': inMkv('por') }) },
  )
  expect(await device()).toMatchObject({ url: at('three.mkv') })
})

test('a header nobody can read leaves the link to play, and the log says only how it failed', async () => {
  const names = ['status', 'fails', 'moved', 'broken', 'page', 'later']
  const probe: Probe = ({ method, url }) => {
    if (method === 'HEAD') return video()
    if (url.endsWith('status.mkv')) return found({ status: 403 })
    if (url.endsWith('fails.mkv')) throw new TypeError('SECRET refused')
    if (url.endsWith('moved.mkv'))
      return redirect('https://192.168.0.1/SECRET.mkv')
    if (url.endsWith('later.mkv'))
      return new Response('x', {
        status: 206,
        headers: { 'content-range': 'bytes 5-5/9' },
      })
    return new Response('SECRET, no Matroska')
  }
  const lines: string[] = []
  for (const name of names) {
    forgetAddonAnswers()
    logged.length = 0
    const { device, asked } = await casa(useFixture(), [link(name + '.mkv')], {
      probe,
    })
    const played = await device()
    expect(played).toMatchObject({ status: 200, url: at(name + '.mkv') })
    expect(played).not.toHaveProperty('tracks')
    expect(asked.map(({ url }) => url)).toEqual(
      Array.from({ length: 2 }, () => at(name + '.mkv')),
    )
    lines.push(...logged.filter((line) => line.includes('direct tracks')))
  }
  expect(lines).toEqual([
    'Finder resolver direct tracks status 403',
    'Finder resolver direct tracks unreachable TypeError',
    'Finder resolver direct tracks unsafe',
    'Finder resolver direct tracks unreadable',
    'Finder resolver direct tracks unreadable',
    'Finder resolver direct tracks status 206',
  ])
})

test('no more than 256 KB of a file is read, with only the headers that may be sent, and none of an MP4', async () => {
  let sent = 0
  let left = false
  const { device, asked } = await casa(
    useFixture(),
    [
      link('one.mkv', {
        headers: { Referer: 'https://site.example/', Cookie: 'SECRET' },
      }),
      link('two.mp4'),
    ],
    {
      // A host that ignores the range and sends the whole file.
      probe: ({ method }) =>
        method === 'HEAD'
          ? video()
          : new Response(
              new ReadableStream({
                pull(controller) {
                  sent += 65_536
                  controller.enqueue(new Uint8Array(65_536))
                },
                cancel() {
                  left = true
                },
              }),
            ),
    },
  )
  const { fileId } = await device()
  expect(left).toBe(true)
  expect(sent).toBeLessThanOrEqual(6 * 65_536)
  expect(asked[1]).toEqual({
    method: 'GET',
    url: at('one.mkv'),
    headers: {
      referer: 'https://site.example/',
      range: 'bytes=0-262143',
      'accept-encoding': 'identity',
    },
  })
  asked.length = 0
  expect(await device({ failedFiles: [fileId] })).toMatchObject({
    url: at('two.mp4'),
  })
  expect(asked.map(({ method }) => method)).toEqual(['HEAD'])
})

test('a browser that would play another track first has the page read the file; one that starts in her language plays it alone', async () => {
  const { site } = await casa(
    useFixture(),
    [multi('second.mkv'), multi('first.mkv')],
    {
      probe: mkvs({
        'second.mkv': inMkv('hin', 'por'),
        'first.mkv': inMkv('por', 'hin'),
      }),
    },
  )
  const capabilities = {
    video: ['H.264'],
    audio: [],
    nativeContainers: ['mp4', 'webm', 'mkv'],
    repackage: ['mkv'],
    proxy: true,
  }
  const second = await site({ capabilities })
  expect(second).toMatchObject({ url: at('second.mkv'), remux: true })
  expect(second).not.toHaveProperty('selfSufficient')
  const first = await site({ capabilities, failedFiles: [second.fileId] })
  expect(first).toMatchObject({ url: at('first.mkv'), selfSufficient: true })
  expect(first).not.toHaveProperty('remux')
})

const master = (...declared: string[]) =>
  [
    '#EXTM3U',
    ...declared.map(
      (attributes) =>
        `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="1, main",${attributes}`,
    ),
    '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="Sub",LANGUAGE="pt"',
    '#EXT-X-STREAM-INF:BANDWIDTH=5000000,AUDIO="a"',
    'https://vod.example/SECRET/1080p.m3u8',
  ].join('\r\n')
const spoken = (language: string) => `LANGUAGE="${language}",URI="a.m3u8"`

const pieces = (count: number, end = '#EXT-X-ENDLIST') =>
  [
    '#EXTM3U',
    '#EXT-X-TARGETDURATION:6',
    ...Array.from({ length: count }, (_, i) => `#EXTINF:6.0,\n${i}.ts`),
    end,
  ].join('\n')

test("an addon's one-minute notice in place of the title gives way to the next link (#5130)", async () => {
  const { device } = await casa(
    useFixture(),
    [link('notice.m3u8'), link('title.m3u8')],
    {
      probe: playlists({
        'notice.m3u8': pieces(10),
        'title.m3u8': pieces(400),
      }),
    },
  )
  const played = await device({})
  expect(played).toMatchObject({ status: 200, url: at('title.m3u8') })
})

test('a short list that goes on is not a notice (#5130)', async () => {
  const { device } = await casa(useFixture(), [link('open.m3u8')], {
    probe: playlists({ 'open.m3u8': pieces(3, '') }),
  })
  expect(await device({})).toMatchObject({ status: 200, url: at('open.m3u8') })
})

test('a playlist that does not declare the original language gives way to one that does (#3662)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [link('en.m3u8'), multi('none.m3u8'), multi('pt.m3u8')],
    {
      probe: playlists({
        'en.m3u8': master(spoken('eng'), spoken('de-DE')),
        'none.m3u8': master(),
        'pt.m3u8': master(spoken('en'), spoken('por')),
      }),
    },
  )
  const played = await device({ audio: 'original' })
  expect(played).toMatchObject({
    status: 200,
    url: at('pt.m3u8'),
    audio: ['en', 'pt'],
    tracks: [{ language: 'en' }, { language: 'pt' }],
  })
  // They work, and only speak another language.
  expect(played.rejectedFiles).toBeUndefined()
  expect(headersRead(asked).toSorted()).toEqual([
    at('en.m3u8'),
    at('none.m3u8'),
    at('pt.m3u8'),
  ])
})

test('a playlist is read once in two hours, and one without her language plays when nothing has it', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [multi('none.m3u8'), link('en.m3u8')],
    {
      probe: playlists({
        'none.m3u8': master(),
        'en.m3u8': master(spoken('en')),
      }),
    },
  )
  const first = await device()
  expect(first.status).toBe(200)
  expect(headersRead(asked)).toHaveLength(2)
  asked.length = 0
  expect((await device()).url).toBe(first.url)
  expect(asked.map(({ method, url }) => [method, url])).toEqual([
    ['HEAD', first.url],
  ])
  later(121 * 60_000)
  await device()
  expect(headersRead(asked)).toHaveLength(2)
})

test('only a "Multi" playlist is doubted for declaring no language; dialogue alone counts as one', async () => {
  const pieces = '#EXTM3U\n#EXTINF:6,\none.ts\n'
  const bodies = [
    pieces,
    pieces + '#EXTINF:6,\ntwo.ts\n'.repeat(5000),
    master(),
    master('DEFAULT=YES'),
    master(spoken('und')),
  ]
  for (const [i, body] of bodies.entries()) {
    const list = `list${i}.m3u8`
    const probe = playlists({ [list]: body })
    forgetAddonAnswers()
    const named = await casa(useFixture(), [link(list), link('b.mp4')], {
      probe,
    })
    expect((await named.device()).url).toBe(at(list))
    forgetAddonAnswers()
    const doubted = await casa(
      useFixture(),
      [link(list, { title: 'Filme Dublado Multi' }), link('b.mp4')],
      { probe },
    )
    expect((await doubted.device()).url).toBe(at('b.mp4'))
  }
  forgetAddonAnswers()
  const plain = await casa(
    useFixture(),
    [link('plain.m3u8', { title: 'Film' })],
    { probe: playlists({ 'plain.m3u8': master() }) },
  )
  expect(await plain.device({ requestedAudio: 'en' })).toMatchObject({
    url: at('plain.m3u8'),
  })
  forgetAddonAnswers()
  const { device } = await casa(
    useFixture(),
    [link('described.m3u8'), link('b.mp4')],
    {
      probe: playlists({
        'described.m3u8': master(
          spoken('en'),
          spoken('pt') +
            ',CHARACTERISTICS="public.accessibility.describes-video"',
        ),
      }),
    },
  )
  expect((await device()).url).toBe(at('b.mp4'))
})

test('no more than 64 KB of a playlist is read, with only the headers that may be sent', async () => {
  let sent = 0
  let left = false
  const { device, asked } = await casa(
    useFixture(),
    [
      multi('gone.mp4'),
      link('long.m3u8', {
        title: 'Filme Dublado Multi',
        headers: { Referer: 'https://site.example/', Cookie: 'SECRET' },
      }),
    ],
    {
      probe: ({ method, url }) => {
        if (url.endsWith('gone.mp4')) return found({ status: 404 })
        if (method === 'HEAD') return video()
        const line = new TextEncoder().encode(
          (master(spoken('en')) + '\n').padEnd(16_384, '#'),
        )
        return new Response(
          new ReadableStream({
            pull(controller) {
              sent += line.length
              controller.enqueue(line)
            },
            cancel() {
              left = true
            },
          }),
        )
      },
    },
  )
  // What was cut short proves nothing.
  expect(await device()).toMatchObject({ status: 200, url: at('long.m3u8') })
  expect(left).toBe(true)
  expect(sent).toBeLessThanOrEqual(6 * 16_384)
  expect(asked.find(({ method }) => method === 'GET')).toEqual({
    method: 'GET',
    url: at('long.m3u8'),
    headers: {
      referer: 'https://site.example/',
      'accept-encoding': 'identity',
    },
  })
  // Neither is it read again.
  asked.length = 0
  await device()
  expect(headersRead(asked)).toEqual([])
})

test('a playlist nobody can read leaves the link to play, and the log says only how it failed', async () => {
  names.set('inside.example', ['10.0.0.1'])
  const answers: [string, () => Response][] = [
    ['status 403', () => found({ status: 403 })],
    ['unsafe', () => redirect('https://192.168.0.1/SECRET.m3u8')],
    ['unsafe', () => redirect('https://inside.example/SECRET.m3u8')],
    [
      'unreachable TypeError',
      () => {
        throw new TypeError('SECRET refused')
      },
    ],
    ['unreadable', () => new Response('SECRET, no playlist')],
  ]
  for (const [i, [line, answer]] of answers.entries()) {
    forgetAddonAnswers()
    logged.length = 0
    const { device } = await casa(useFixture(), [multi(`list${i}.m3u8`)], {
      probe: ({ method }) => (method === 'HEAD' ? video() : answer()),
    })
    const played = await device()
    expect(played).toMatchObject({ status: 200, url: at(`list${i}.m3u8`) })
    expect(played).not.toHaveProperty('tracks')
    expect(logged.filter((one) => one.includes('direct tracks'))).toEqual([
      'Finder resolver direct tracks ' + line,
    ])
  }
})

test('a 1080p debrid file and a 1080p link both go ahead of a 720p the debrid holds in a browser (#3660, #3735)', async () => {
  const { site, rd } = await casa(useFixture(), [link('one.mp4')], {
    held: [
      ['1', { name: 'Filme Dublado', quality: '720p' }],
      ['2', dubbed],
    ],
  })
  holds(rd!, '1')
  const order: string[] = []
  const failedFiles: string[] = []
  for (let i = 0; i < 3; i++) {
    const { url, fileId } = await site({ capabilities: reader, failedFiles })
    order.push(url!)
    failedFiles.push(fileId)
  }
  expect(order).toEqual([cdn('2'), at('one.mp4'), cdn('1')])
})

test('a "Dual" file of the debrid without her language gives way to a link that has it, and is not opened again (#3660)', async () => {
  const { device, rd } = await casa(useFixture(), [link('pt.mkv')], {
    held: [['3', { ...dual, language: 'hin' }]],
    probe: mkvs({ 'pt.mkv': inMkv('por') }),
  })
  const played = await device({ audio: 'original' })
  expect(played).toMatchObject({ status: 200, url: at('pt.mkv') })
  // It works, and only speaks another language.
  expect(played.rejectedFiles).toBeUndefined()
  expect(opensOf(rd!)).toBe(1)
  expect(await device()).toMatchObject({ url: at('pt.mkv') })
  expect(opensOf(rd!)).toBe(1)
  // Once the player failed on the link, it is what is left.
  expect(await device({ failedFiles: [played.fileId] })).toMatchObject({
    url: cdn('3'),
  })
})

test('a "Dual" file of the debrid gives way to the next one it holds, after a failure and for a client that does not go file by file too (#3660)', async () => {
  const held: [string, Listed][] = [
    ['4', { ...dual, language: 'hin' }],
    ['5', { ...dual, language: 'eng' }],
    ['6', { ...dual, language: 'por' }],
  ]
  const older = await casa(useFixture(), [], { held })
  expect(await older.download()).toMatchObject({ url: cdn('6') })
  closeFileTracks()
  const { device, rd } = await casa(useFixture(), [], { held })
  holds(rd!, '456')
  expect(await device({ failedFiles: ['f'.repeat(64)] })).toMatchObject({
    url: cdn('6'),
  })
})

test('a "Dual" file without her language still plays when nothing has it, opened once, before what does not either (#3660)', async () => {
  const { device, rd } = await casa(
    useFixture(),
    [link('gone.mp4'), link('en.mp4', { title: 'Film English' })],
    {
      held: [['7', { ...dual, language: 'hin' }]],
      probe: ({ url }) =>
        url.endsWith('gone.mp4') ? found({ status: 404 }) : video(),
    },
  )
  const played = await device()
  expect(played).toMatchObject({ status: 200, url: cdn('7') })
  expect(played.rejectedFiles).toHaveLength(1)
  expect(opensOf(rd!)).toBe(1)
})

test('with the language she picked in the player, no "Dual" file without it plays; one she picks by hand does (#3660)', async () => {
  const { device } = await casa(useFixture(), [], {
    held: [['8', { ...dual, language: 'hin' }]],
  })
  // No peers of its own: it has only the debrid.
  const only = { torrents: undefined }
  for (let i = 0; i < 2; i++)
    expect(await device({ ...only, requestedAudio: 'pt' })).toMatchObject({
      status: 404,
      error: 'no_source',
    })
  const byHand = await device({
    ...only,
    step: undefined,
    failedFiles: undefined,
    manual: true,
    requestedAudio: 'pt',
  })
  expect(byHand).toMatchObject({ status: 200, url: cdn('8') })
  // Her last file, picked by hand, too.
  const again = { preferredFile: byHand.sourceDetails[0]!.fileId }
  expect(await device({ ...only, ...again, pickedFile: true })).toMatchObject({
    url: cdn('8'),
  })
})

test('a "Dual" file whose tracks do not prove it lacks her language plays (#3660)', async () => {
  const unstated = await casa(useFixture(), [link('one.mp4')], {
    held: [['9', dual]],
  })
  expect(await unstated.device()).toMatchObject({ url: cdn('9') })
  closeFileTracks()
  const { device, rd } = await casa(useFixture(), [link('one.mp4')], {
    held: [['0', { ...dual, language: 'hin' }]],
  })
  rd!.hooks.set('read', () => new Response(null, { status: 503 }))
  expect(await device()).toMatchObject({ url: cdn('0') })
})

test('a file of the debrid that does not say "Dual" is not waited for by a play (#3660)', async () => {
  const { device, rd } = await casa(useFixture(), [link('one.mp4')], {
    held: [['e', { ...dubbed, language: 'hin' }]],
  })
  // It is read beside the answer, which does not wait (#5010).
  const release = rd!.hold('read')
  expect(await device()).toMatchObject({ url: cdn('e') })
  expect(rd!.reads).toEqual(['e'])
  release()
})

test("Real-Debrid's own list of tracks proves it too, when the start of the file cannot be read (#3660)", async () => {
  const { device, rd } = await casa(useFixture(), [link('one.mp4')], {
    held: [['f', dual]],
  })
  rd!.repeats = true
  rd!.hooks.set('read', () => new Response(null, { status: 503 }))
  rd!.hooks.set('streaming/mediaInfos/DOWNLOADf1', () =>
    Response.json({
      details: {
        video: { und1: { codec: 'h264' } },
        audio: {
          hin1: { lang_iso: 'hin', codec: 'aac', channels: 2 },
          eng1: { lang_iso: 'eng', codec: 'aac', channels: 2 },
        },
      },
    }),
  )
  expect(await device()).toMatchObject({ url: at('one.mp4') })
})

test('a 1080p "Multi" link goes ahead of a 720p "Dual" debrid file that claims her language (#3660)', async () => {
  const { site, rd } = await casa(useFixture(), [multi('hdhub.mkv')], {
    held: [
      ['a', { name: 'Filme Dublado Dual', quality: '720p', language: 'hin' }],
    ],
    probe: mkvs({ 'hdhub.mkv': inMkv('hin', 'eng', 'por') }),
  })
  holds(rd!, 'a')
  const first = await site({ capabilities: reader, audio: 'pt-BR' })
  expect(first).toMatchObject({ status: 200, url: at('hdhub.mkv'), next: 1 })
  expect(opensOf(rd!)).toBe(0)
  // Once its tracks are learned, it still ranks ahead of the 720p torrent.
  const second = await site({ capabilities: reader, audio: 'pt-BR' })
  expect(second).toMatchObject({ status: 200, url: at('hdhub.mkv'), next: 1 })
})

test('a "Dual" debrid file without fileIdx still has its tracks checked before playing (#3660)', async () => {
  const { device, rd } = await casa(useFixture(), [multi('pt.mkv')], {
    held: [['b', { ...dual, language: 'hin' }]],
    probe: mkvs({ 'pt.mkv': inMkv('por') }),
  })
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const reply = await inner(input, init)
    if (new URL(input).host !== 'torrentio.test') return reply
    const data = (await reply.json()) as { streams: Record<string, unknown>[] }
    return Response.json({
      streams: data.streams.map((stream) => ({
        ...stream,
        fileIdx: undefined,
      })),
    })
  })
  holds(rd!, 'b')
  expect(await device({ audio: 'pt-BR' })).toMatchObject({
    status: 200,
    url: at('pt.mkv'),
  })
})

test('up to six "Dual" debrid files without her language are inspected and skipped (#3736)', async () => {
  const { device, rd } = await casa(useFixture(), [link('pt.mkv')], {
    key: 'fake-key-dual-four',
    held: [
      ['1', { ...dual, language: 'hin' }],
      ['2', { ...dual, language: 'eng' }],
      ['3', { ...dual, language: 'fre' }],
      ['4', { ...dual, language: 'spa' }],
    ],
    probe: mkvs({ 'pt.mkv': inMkv('por') }),
  })
  const played = await device({ audio: 'original' })
  expect(played).toMatchObject({ status: 200, url: at('pt.mkv') })
  expect(rd!.reads).toEqual(['1', '2', '3', '4'])
  closeFileTracks()
  const capped = await casa(useFixture(), [link('pt.mkv')], {
    key: 'fake-key-dual-cap',
    held: [
      ['1', { ...dual, language: 'hin' }],
      ['2', { ...dual, language: 'eng' }],
      ['3', { ...dual, language: 'fre' }],
      ['4', { ...dual, language: 'spa' }],
      ['5', { ...dual, language: 'ita' }],
      ['6', { ...dual, language: 'jpn' }],
      ['7', { ...dual, language: 'kor' }],
    ],
    probe: mkvs({ 'pt.mkv': inMkv('por') }),
  })
  expect(await capped.device({ audio: 'original' })).toMatchObject({
    status: 200,
    url: cdn('7'),
  })
  // The seventh is read only beside the answer.
  expect(capped.rd!.reads).toEqual(['1', '2', '3', '4', '5', '6', '7'])
  closeFileTracks()
  const none = await casa(
    useFixture(),
    [link('en.mp4', { title: 'Film English' })],
    {
      key: 'fake-key-dual-none',
      held: [
        ['1', { ...dual, language: 'hin' }],
        ['2', { ...dual, language: 'eng' }],
        ['3', { ...dual, language: 'fre' }],
        ['4', { ...dual, language: 'spa' }],
      ],
    },
  )
  expect(
    await none.device({ audio: 'original', torrents: undefined }),
  ).toMatchObject({
    status: 200,
    url: cdn('4'),
  })
})
