import {
  stepped,
  recovering,
  idOf,
  urlOf,
  viaTorBox,
  byHand,
  sequence,
  type File,
  casa,
  held,
  lower,
  abc,
  HALF,
  ALL,
  said,
  picks4K,
  bothKeys,
  english,
  silentAndRefused,
  ORDERS,
  HELD_720,
  picks720,
  sd,
  hd,
} from '../../test/slow-file-playback'
import { expect, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { forgetKeyFailures } from '../../server/key-rests'
import { hashOf, rejected } from '../../test/real-debrid'

// Only a quality she picked for this very play is searched to the end.
test('a quality kept from another play goes on to her other language when the time ends, for a client with no steps', async () => {
  const hers = ['1', '2', '3', '4', 'a', 'c', 'd', 'e', 'f']
  const { rd, asked, silent, device } = await casa(
    useFixture(),
    {
      ...Object.fromEntries(hers.map((letter) => [letter, hd])),
      b: { ...english, quality: '720p' },
    },
    { services: ['real-debrid', 'torbox'] },
  )
  rd.hooks.set('unrestrict/link', () =>
    asked.at(-1) === 'link b' ? undefined : rejected(451, 35),
  )
  silent.add('torbox requestdl')
  const { anyAudio: _, ...kept } = HELD_720
  const body = { ...kept, marksAudio: true, audio: 'pt-BR' }
  const answer = await device({ ...body, acceptedAudio: ['pt-BR', 'en'] })
  expect(answer).toMatchObject({ status: 200, url: urlOf('b') })
  expect(await device(body)).not.toHaveProperty('left')
})

test('when the time ends on a slow file after another one failed, a file to download is still left', async () => {
  const files = { a: bothKeys, b: { quality: '720p' } }
  const { box, device } = await silentAndRefused(useFixture(), files, {
    first: 'silent',
  })
  expect(await device(recovering)).toMatchObject({
    status: 202,
    ms: ALL,
    advance: { fileId: idOf('a'), slow: true, remaining: 1 },
  })
  expect(box.fetched).toEqual([])
  for (const body of [stepped, {}]) {
    sequence.made++
    const fresh = await silentAndRefused(useFixture(), files, {
      first: 'silent',
    })
    expect(await fresh.device(body)).toMatchObject({
      ms: HALF,
      url: urlOf('b'),
    })
  }
})

test('neither key is blamed for a file that one is slow with and the other refused', async () => {
  const files = { a: bothKeys, b: bothKeys, c: held }
  const { rd, device } = await silentAndRefused(useFixture(), files, {
    first: 'refused',
  })
  rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  const slow = (letter: string) => ({
    status: 404,
    ms: ALL,
    failures: { [idOf(letter)]: 'file_stalled' },
  })
  // The refusal is remembered: that key is not asked about the file again.
  expect(await device(byHand('a'))).toMatchObject(slow('a'))
  const again = await device(byHand('a'))
  expect(again).toMatchObject(slow('a'))
  expect(again.asked).not.toContain('link a')
  expect(await device(byHand('b'))).toMatchObject(slow('b'))
  expect(said('account_down')).toEqual([])
})

test.each(ORDERS)(
  'her settings allow another language, %s: it plays by itself',
  async (_, order, ms) => {
    const { device } = await silentAndRefused(
      useFixture(),
      { a: bothKeys, b: english },
      order,
    )
    expect(await device({ ...stepped, audio: 'pt-BR' })).toMatchObject({
      status: 200,
      ms,
      url: urlOf('b'),
      failures: { [idOf('a')]: 'file_stalled' },
    })
  },
)

test.each(
  ORDERS.flatMap(([order, how]) =>
    (
      [
        ['the file', byHand('a')],
        [
          'the file last time',
          { ...stepped, preferredFile: idOf('a'), pickedFile: true },
        ],
        ['a language', { ...stepped, requestedAudio: 'pt' }],
      ] as const
    ).map(([what, pick]) => [what, order, how, pick] as const),
  ),
)('she picked %s, %s: nothing else is opened', async (_, _order, how, pick) => {
  const files = { a: { ...bothKeys, quality: '2160p' }, b: english }
  const { device } = await silentAndRefused(useFixture(), files, how)
  const { asked, ms, ...answer } = await device(pick)
  expect(answer).toMatchObject({
    status: 404,
    error: 'no_source',
    failures: { [idOf('a')]: 'file_stalled' },
  })
  expect(answer.asks).toBeUndefined()
  expect(ms).toBeLessThanOrEqual(ALL)
  // Its entry may be read beside hers, which opens nothing.
  expect(asked).not.toContain('link b')
})

// Its copies had their turn: the next request goes down from it.
test.each(
  ORDERS.flatMap(([order, how]) =>
    (
      [
        ['a quality', picks4K],
        ['a quality after another file failed', { ...picks4K, ...recovering }],
      ] as const
    ).map(([what, pick]) => [what, order, how, pick] as const),
  ),
)(
  'she picked %s, %s: nothing else is opened in its time',
  async (_, _order, how, pick) => {
    const files = { a: { ...bothKeys, quality: '2160p' }, b: english }
    const { device } = await silentAndRefused(useFixture(), files, how)
    const { asked, ms, ...answer } = await device(pick)
    expect(answer).toMatchObject({
      status: 202,
      advance: { fileId: idOf('a'), slow: true, remaining: 1 },
    })
    expect(answer.asks).toBeUndefined()
    expect(ms).toBeLessThanOrEqual(ALL)
    expect(asked).not.toContain('link b')
  },
)

test('when no key answers about the last file, it is an outage', async () => {
  const { silent, device } = await silentAndRefused(
    useFixture(),
    { a: bothKeys },
    { first: 'silent' },
  )
  silent.add('info').add('add').add('torbox')
  expect(await device()).toMatchObject({
    status: 502,
    error: 'provider_unavailable',
  })
})

const other = { held: true, name: 'Film English 1080p' }
test.each<[string, Record<string, File>, object, string[]]>([
  ['the only one', { a: held }, stepped, []],
  [
    'the only one left',
    abc,
    { step: true, failedFiles: [idOf('b'), idOf('c')] },
    [],
  ],
  ['the one she picked', abc, byHand('a'), []],
  [
    'the one she picked last time',
    abc,
    { ...stepped, preferredFile: idOf('a'), pickedFile: true },
    [],
  ],
  [
    'the only one in her language, with nothing else ready,',
    { a: held, b: { name: other.name } },
    stepped,
    [],
  ],
  [
    'the only one in the language she asks for in the player',
    { a: held, b: other },
    { ...stepped, requestedAudio: 'pt' },
    [],
  ],
  [
    'the only one within the limit of the device',
    { a: lower, b: { held: true, quality: '2160p' } },
    { ...stepped, maxResolution: 1080 },
    [],
  ],
])('a slow file that is %s has all the time', async (_, files, body) => {
  const { silent, slow, device } = await casa(useFixture(), files)
  silent.add('info a')
  expect(await device(body)).toMatchObject({
    status: 502,
    ms: ALL,
    error: 'provider_unavailable',
    asked: ['torrents', 'info a'],
  })
  silent.clear()
  slow.set('info a', 14_000)
  forgetKeyFailures()
  expect(await device(body)).toMatchObject({ ms: 14_000, url: urlOf('a') })
})

test.each([
  ['one by one', stepped, ['info a', 'info b']],
  ['two together', recovering, ['info a', 'info b', 'info c', 'info d']],
])(
  'a service silent about every file, asked %s, fails when the time ends, and is not asked about each',
  async (_, body, requests) => {
    const { silent, device } = await casa(useFixture(), {
      ...abc,
      d: lower,
      e: lower,
    })
    silent.add('info')
    const answer = await device(body)
    expect(answer).toMatchObject({
      status: 502,
      ms: ALL,
      error: 'provider_unavailable',
      asked: ['torrents', ...requests],
    })
    expect(answer.failures).toBeUndefined()
    expect(said('household key account_down')).toHaveLength(1)
  },
)

test('a service that says it is down ends the play at once', async () => {
  const { rd, device } = await casa(useFixture(), abc)
  rd.hooks.set('unrestrict/link', () => rejected(503, 25))
  expect(await device()).toMatchObject({
    status: 502,
    ms: 0,
    asked: ['torrents', 'info a', 'link a'],
  })
  expect(said('file stalled')).toEqual([])
})

test.each([
  ['before its half is over', 1000, ['info a']],
  ['while the next one is asked for', HALF + 1000, ['info a', 'info b']],
])('a tab closed %s asks for nothing more', async (_, ms, requests) => {
  const { silent, asked, stuck, site } = await casa(useFixture(), abc)
  silent.add('info')
  const tab = new AbortController()
  const playing = site(stepped, tab.signal)
  await stuck()
  for (let gone = 0; gone < ms; gone += 500) {
    await vi.advanceTimersByTimeAsync(500)
    await stuck()
  }
  tab.abort()
  expect(await playing).toMatchObject({ error: 'provider_unavailable' })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(asked).toEqual(['torrents', ...requests])
  expect(said('account_down:')).toEqual([])
})

test('a slow file that answers once another one plays changes nothing', async () => {
  const { silent, slow, deaf, asked, answerLate, device } = await casa(
    useFixture(),
    abc,
  )
  silent.add('link a')
  deaf.add('link a')
  slow.set('link b', 3000)
  expect(await device()).toMatchObject({ url: urlOf('b'), fileId: idOf('b') })
  answerLate('link a')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(asked).toEqual(['torrents', 'info a', 'link a', 'info b', 'link b'])
})

test('another key that has the slow file opens it in the other half', async () => {
  const { silent, device } = await casa(
    useFixture(),
    { a: { held: true, cached: true }, b: lower },
    { services: ['real-debrid', 'torbox'] },
  )
  silent.add('info a')
  for (const body of [stepped, byHand('a')])
    expect(await device(body)).toMatchObject({ ms: HALF, url: viaTorBox('a') })
  expect(said('account_down')).toEqual([])
})

test('no download starts for a file that is only slow', async () => {
  const { box, slow, device } = await casa(
    useFixture(),
    { a: held, b: { quality: '720p' } },
    { services: ['torbox', 'real-debrid'] },
  )
  // Real-Debrid holds the first alone, and TorBox would have to fetch the other.
  slow.set('info a', 14_000)
  expect(await device()).toMatchObject({ ms: 14_000, url: urlOf('a') })
  expect(box.fetched).toEqual([])
})

test('a link and the peers of the device take the place of a slow file too', async () => {
  const at = 'https://vod.example/film.mp4'
  for (const body of [stepped, recovering]) {
    sequence.made++
    const { silent, device } = await casa(
      useFixture(),
      { a: held },
      { links: [at] },
    )
    silent.add('info a')
    expect(await device(body)).toMatchObject({
      ms: HALF,
      url: at,
      failures: { [idOf('a')]: 'file_stalled' },
    })
    sequence.made++
    const peers = await casa(useFixture(), { a: held, b: { quality: '720p' } })
    peers.silent.add('info a')
    expect(await peers.device({ ...body, torrents: true })).toMatchObject({
      ms: HALF,
      torrent: { infoHash: hashOf('b') },
      failures: { [idOf('a')]: 'file_stalled' },
    })
  }
})

test('the Chave do Finder leaves a slow file to the next, and nothing in its account', async () => {
  const { slow, asked, lend, device } = await casa(
    useFixture(),
    { a: {}, b: { quality: '720p' } },
    { services: [] },
  )
  await lend()
  slow.set('add a', 9000)
  const { ms, url } = await device()
  expect(url).toBe(urlOf('b'))
  expect(ms).toBeLessThan(9000)
  // Its add was not cancelled: the entry it made goes away.
  await vi.advanceTimersByTimeAsync(2000)
  while (!asked.some((name) => name.startsWith('delete')))
    await new Promise(setImmediate)
  expect(asked.filter((name) => /a$|^delete/.test(name))).toEqual([
    'add a',
    expect.stringMatching(/^delete/),
  ])
})

test('a play that waits for the add of another goes on when that one gives up', async () => {
  const { silent, asked, stuck, asking } = await casa(useFixture(), {
    a: {},
    b: { quality: '720p' },
  })
  silent.add('add a')
  const first = asking()
  await stuck()
  const second = asking(byHand('a'))
  await vi.advanceTimersByTimeAsync(HALF - 1)
  silent.clear()
  await vi.advanceTimersByTimeAsync(1)
  expect(await first).toMatchObject({ url: urlOf('b') })
  expect(await second).toMatchObject({ url: urlOf('a') })
  expect(asked.filter((name) => name === 'add a')).toHaveLength(2)
  expect(said('account_down')).toEqual([])
})

/** Three files that both keys hold, and the requests Real-Debrid got. */
async function twoKeys(fixture: Fixture) {
  const both = { held: true, cached: true }
  const made = await casa(
    fixture,
    { a: both, b: both, c: both },
    { services: ['real-debrid', 'torbox'] },
  )
  return {
    ...made,
    play: async (letter: string) => {
      const { asked, ms, url } = await made.device(byHand(letter))
      const slow = asked.filter((name) => !name.startsWith('torbox'))
      const all = asked.length
      return { ms, url, asked: slow, all }
    },
  }
}
const files = (asked: string[]) => asked.filter((name) => name !== 'torrents')

test('a key silent about two files in a row rests, and the plays after them skip it', async () => {
  const { silent, play } = await twoKeys(useFixture())
  silent.add('info').add('add')
  const plays = [await play('a'), await play('b'), await play('c')]
  expect(plays.map(({ ms, url }) => [ms, url])).toEqual([
    [HALF, viaTorBox('a')],
    [HALF, viaTorBox('b')],
    [0, viaTorBox('c')],
  ])
  expect(plays.map(({ asked }) => files(asked))).toEqual([
    ['info a'],
    ['info b'],
    [],
  ])
  expect(said('account_down: timeout')).toHaveLength(1)
  // As long as after any other outage.
  silent.clear()
  vi.setSystemTime(Date.now() + 59_000)
  expect((await play('c')).url).toBe(viaTorBox('c'))
  vi.setSystemTime(Date.now() + 1000)
  expect((await play('c')).url).toBe(urlOf('c'))
})

test('one slow file never rests a key, however many times it is played', async () => {
  const { silent, play } = await twoKeys(useFixture())
  silent.add('info a')
  for (let i = 0; i < 3; i++)
    expect(await play('a')).toMatchObject({ ms: HALF, url: viaTorBox('a') })
  expect(await play('b')).toMatchObject({ ms: 0, url: urlOf('b') })
  expect(said('account_down')).toEqual([])
})

test('two slow files do not rest a key that answered about another between them', async () => {
  const { rd, silent, play } = await twoKeys(useFixture())
  silent.add('info a').add('info c')
  await play('a')
  // It answers that it refuses the file: an answer all the same.
  rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  expect(await play('b')).toMatchObject({ ms: 0, url: viaTorBox('b') })
  rd.hooks.clear()
  expect(await play('c')).toMatchObject({ ms: HALF, url: viaTorBox('c') })
  silent.clear()
  expect(await play('a')).toMatchObject({ ms: 0, url: urlOf('a') })
  expect(said('account_down')).toEqual([])
})

test('two slow files read together do not rest a key that opens the third', async () => {
  const { silent, device } = await casa(useFixture(), abc)
  silent.add('info a').add('info b')
  expect(await device(recovering)).toMatchObject({ url: urlOf('c') })
  silent.clear()
  expect(await device()).toMatchObject({ ms: 0, url: urlOf('a') })
  // Then the silence before counts no more.
  silent.add('info a')
  expect(await device()).toMatchObject({ url: urlOf('b') })
  expect(await device(byHand('c'))).toMatchObject({ ms: 0, url: urlOf('c') })
})

// With the source classification (#4772): what does not play here by any route
// is spent, and what nobody could tell or was slow is not.
const H264 = {
  capabilities: { video: ['H.264'], audio: [], skipUnplayable: true },
}
const x264 = 'Filme Dublado x264'
const hevc = {
  held: true,
  quality: '720p',
  videoCodec: 'V_MPEGH/ISO/HEVC',
} as const

test.each<[string, File]>([
  ['by its name', { ...hevc, name: 'Filme Dublado x265' }],
  ['by its header', hevc],
])(
  'a picked quality whose one copy does not play here, %s, goes down, and up only with nothing below',
  async (_, copy) => {
    const above = { held: true, name: x264 }
    const below = { ...sd, name: x264 }
    const picks = { ...picks720, ...H264, sources: true }
    const down = await casa(useFixture(), { a: copy, b: above, c: below })
    expect(await down.device(picks)).toMatchObject({ url: urlOf('c') })
    sequence.made++
    const up = await casa(useFixture(), { a: copy, b: above })
    const played = await up.device(picks)
    expect(played).toMatchObject({ url: urlOf('b') })
    expect(
      played.sourceDetails!.find(({ fileId }) => fileId === idOf('a')),
    ).toMatchObject({ unplayable: true })
    // Nor does a later request go back to it.
    const later = await up.device({ ...picks, failedFiles: [idOf('b')] })
    expect(later).toMatchObject({ status: 404, error: 'no_source' })
    expect(later.asked).not.toContain('link a')
  },
)

test('a file that does not play here is not one of those left', async () => {
  const dead = { ...hevc, name: 'Filme Dublado x265' }
  const files = { a: { refused: true, name: x264 }, b: dead, c: sd }
  const { device } = await casa(useFixture(), files)
  expect(await device({ ...stepped, ...H264 })).toMatchObject({
    status: 202,
    advance: { fileId: idOf('a'), remaining: 1 },
  })
})

test('a slow copy of a picked quality beside one that does not play here still has its turn', async () => {
  const files = {
    a: { ...lower, name: x264 },
    b: { ...hevc, name: 'Filme Dublado x265' },
    c: { held: true, name: x264 },
    d: { ...sd, name: x264 },
  }
  const { slow, device } = await casa(useFixture(), files)
  slow.set('info a', 9000)
  const { asked, ...played } = await device({ ...picks720, ...H264 })
  expect(played).toMatchObject({ ms: 9000, url: urlOf('a') })
  expect(asked).toEqual(['torrents', 'info a', 'link a'])
})

test('a copy whose codec nobody could tell plays when no other of the quality is left', async () => {
  const { rd, device } = await casa(useFixture(), {
    a: lower,
    b: { held: true, name: x264 },
  })
  rd.hooks.set('read', () => new Response('not a film'))
  expect(await device({ ...picks720, ...H264 })).toMatchObject({
    url: urlOf('a'),
  })
})

test('a header moves the file to the key that plays it, which may be slow with it: the next file has its turn', async () => {
  const files = {
    a: {
      ...bothKeys,
      filename: 'a.1080p.mp4',
      videoCodec: 'V_MPEGH/ISO/HEVC',
    },
    b: { ...lower, name: x264 },
  } as const
  const { silent, device } = await casa(useFixture(), files, {
    services: ['torbox', 'real-debrid'],
  })
  silent.add('link a')
  const { asked, ...played } = await device({
    ...stepped,
    browser: true,
    context: { device: 'tv', network: 'unknown' },
    capabilities: {
      ...H264.capabilities,
      nativeContainers: ['mp4'],
      convertLinks: true,
    },
  })
  expect(asked.filter((what) => /requestdl|link/.test(what))).toEqual([
    'torbox requestdl',
    'link a',
    'link b',
  ])
  expect(played).toMatchObject({
    ms: HALF,
    url: urlOf('b'),
    failures: { [idOf('a')]: 'file_stalled' },
  })
})
test.each([
  ['the silent key first', 'silent', ALL],
  ['the refusing key first', 'refused', ALL],
] as const)(
  'with "Só estes" the slow copy of a picked quality has its time once, however many languages and heights are looked in, %s',
  async (_, first, ms) => {
    const picks = {
      ...picks720,
      audio: 'pt-BR',
      acceptedAudio: ['pt-BR', 'en'],
    }
    const failures = { [idOf('a')]: 'file_stalled' }
    const a = { ...bothKeys, quality: '720p' }
    const alone = await silentAndRefused(useFixture(), { a }, { first })
    expect(await alone.device(picks)).toMatchObject({
      status: 404,
      ms,
      failures,
    })
    for (const quality of ['480p', '1080p']) {
      sequence.made++
      const b = { ...english, quality }
      const more = await silentAndRefused(useFixture(), { a, b }, { first })
      expect(await more.device(picks)).toMatchObject({
        ms,
        url: urlOf('b'),
        failures,
      })
    }
  },
)
