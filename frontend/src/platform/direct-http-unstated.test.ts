import {
  link,
  at,
  video,
  type Answer,
  type Probe,
  logged,
  later,
  casa,
  found,
  dubbed,
  inMkv,
  mkvs,
  reader,
  holds,
  opensOf,
  cdn,
  dual,
  unstated,
  lower,
} from '../../test/direct-http'
import { expect, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { forgetDirectLinks } from '../../server/direct-probe'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetAddonAnswers } from '../../server/sources'
import { hashOf, realDebrid, type Listed } from '../../test/real-debrid'

/** What the list says of the audio of each file, by its letter. */
const audioListed = ({ sourceDetails }: Answer) =>
  sourceDetails.map(({ audio, audioEvidence, ambiguousAudio, assumedAudio }) =>
    [audio.join(), audioEvidence, ambiguousAudio, assumedAudio].filter(
      (said) => said !== undefined,
    ),
  )

test('an unstated 4K file of the debrid is read before it plays: with her language it plays ahead of a 720p that names it (#3778)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-has',
    held: [
      ['1', unstated('por')],
      ['2', lower],
    ],
  })
  // As the app asks on every play of its own.
  for (const body of [{ requestedAudio: 'pt-BR' }, {}]) {
    const played = await device({ ...body, title: true })
    expect(played).toMatchObject({ url: cdn('1'), audio: ['pt'] })
    expect(audioListed(played)).toEqual([
      ['pt', 'confirmed'],
      ['pt-BR', 'advertised'],
    ])
  }
  expect(rd!.reads).toEqual(['1'])
})

test('the website plays the unstated 4K file found to have her language, and skips the one found not to (#3778)', async () => {
  const { site, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-site',
    held: [
      ['1', unstated('eng')],
      ['2', unstated('por')],
      ['3', lower],
    ],
  })
  // The debrid has the lower one ready.
  holds(rd!, '3')
  const played = await site({ capabilities: reader })
  expect(played).toMatchObject({ url: cdn('2'), audio: ['pt'] })
  expect(audioListed(played)).toEqual([
    ['en', 'confirmed'],
    ['pt', 'confirmed'],
    ['pt-BR', 'advertised'],
  ])
})

test('of two files the debrid has ready, the unstated 4K is read before the 1080p that names her language (#3778)', async () => {
  for (const [i, language] of ['por', 'eng'].entries()) {
    const { device, site, rd } = await casa(useFixture(), [], {
      key: 'fake-key-unstated-ready' + i,
      held: [
        ['1', unstated(language)],
        ['2', dubbed],
      ],
    })
    holds(rd!, '12')
    const plays = { url: cdn(i ? '2' : '1') }
    expect(await device()).toMatchObject(plays)
    // The one that plays unread is read beside the answer.
    expect(rd!.reads).toEqual(i ? ['1', '2'] : ['1'])
    closeFileTracks()
    expect(await site({ capabilities: reader })).toMatchObject(plays)
    closeFileTracks()
  }
})

test('an unstated 4K file without her language is skipped, and is not opened again (#3778)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-lacks',
    held: [
      ['1', unstated('eng')],
      ['2', lower],
    ],
  })
  holds(rd!, '2')
  const played = await device()
  expect(played).toMatchObject({ url: cdn('2') })
  // It works, and only speaks another language.
  expect(played.rejectedFiles).toBeUndefined()
  expect(audioListed(played)).toEqual([
    ['en', 'confirmed'],
    ['pt-BR', 'advertised'],
  ])
  expect(opensOf(rd!)).toBe(2)
  const again = await device({ requestedAudio: 'pt-BR' })
  expect(again).toMatchObject({ url: cdn('2') })
  // Now the 720p ranks first.
  expect(audioListed(again)[0]).toEqual(['pt-BR', 'advertised'])
  expect(opensOf(rd!)).toBe(3)
})

test('an unstated file that nobody can read waits behind the one that names her language, and plays when nothing else does (#3778)', async () => {
  // A track that states no language, and a start that does not come.
  for (const [i, reads] of [true, false].entries()) {
    const { device, rd } = await casa(useFixture(), [], {
      key: 'fake-key-unstated-unread' + i,
      held: [
        ['1', unstated()],
        ['2', lower],
      ],
    })
    holds(rd!, '12')
    if (!reads) rd!.hooks.set('read', () => new Response(null, { status: 503 }))
    for (const body of [{}, { requestedAudio: 'pt-BR' }]) {
      const played = await device(body)
      expect(played).toMatchObject({ url: cdn('2') })
      expect(played.rejectedFiles).toBeUndefined()
      expect(
        await device({ ...body, failedFiles: [played.fileId] }),
      ).toMatchObject({ url: cdn('1'), audio: [] })
    }
    closeFileTracks()
  }
})

test('after six unstated files are read, the one that names her language plays before the seventh (#3778)', async () => {
  const languages = ['hin', 'eng', 'fre', 'spa', 'ita', 'jpn']
  const read = languages.map((language, i): [string, Listed] => [
    String(i + 1),
    unstated(language),
  ])
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-seven',
    held: [...read, ['7', unstated('kor')], ['8', lower]],
  })
  holds(rd!, '8')
  const played = await device({ requestedAudio: 'pt-BR' })
  expect(played).toMatchObject({ url: cdn('8') })
  expect(rd!.reads).toEqual(['1', '2', '3', '4', '5', '6', '8'])
  // Without it, the one nobody read goes before those that lack hers.
  expect(await device({ failedFiles: [played.fileId] })).toMatchObject({
    url: cdn('7'),
  })
})

test('the time for unstated files ends before the search does: the one that names her language plays (#3778)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-slow',
    held: [
      ['1', unstated('por')],
      ['2', unstated('por')],
      ['3', lower],
    ],
  })
  holds(rd!, '3')
  const over = new AbortController()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 9000 ? over.signal : timeout(ms),
  )
  const slow = rd!.gate()
  // The first one never gets to open.
  rd!.hooks.set('torrents/addMagnet', async () => {
    over.abort(new DOMException('', 'TimeoutError'))
    await slow.promise
  })
  const playing = device()
  await vi.waitFor(() => expect(rd!.log).toContain('torrents/addMagnet'))
  slow.release()
  expect(await playing).toMatchObject({ url: cdn('3') })
  expect(rd!.reads).toEqual(['3'])
  expect(rd!.log.filter((path) => path === 'torrents/addMagnet')).toHaveLength(
    1,
  )
})

test('among unstated files alone, the one found to have her language plays, else the best that nobody could tell (#3778)', async () => {
  const has = await casa(useFixture(), [], {
    key: 'fake-key-unstated-alone',
    held: [
      ['1', unstated('eng')],
      ['2', unstated()],
      ['3', unstated('por', '1080p')],
    ],
  })
  expect(await has.device()).toMatchObject({ url: cdn('3'), audio: ['pt'] })
  closeFileTracks()
  const none = await casa(useFixture(), [], {
    key: 'fake-key-unstated-none',
    held: [
      ['1', unstated('eng')],
      ['2', unstated()],
      ['3', unstated('eng', '1080p')],
    ],
  })
  expect(await none.device()).toMatchObject({ url: cdn('2'), audio: [] })
})

test("an unstated file the debrid does not have ready goes to the device's own peers only behind the ones that name her language (#3778)", async () => {
  const unready = { ...unstated('eng'), neverReady: true }
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-peers',
    held: [
      ['1', unready],
      ['2', lower],
    ],
  })
  holds(rd!, '2')
  const played = await device()
  expect(played).toMatchObject({ url: cdn('2') })
  expect(played.rejectedFiles).toBeUndefined()
  const rest = { failedFiles: [played.fileId] }
  expect(await device(rest)).toMatchObject({
    torrent: { infoHash: hashOf('1') },
  })
  // Nobody can tell that it has the language she asked for.
  expect(await device({ ...rest, requestedAudio: 'pt-BR' })).toMatchObject({
    status: 404,
    error: 'no_source',
  })
})

test('a title opened again goes back to its unstated file or link while nobody can tell its language, and not once its tracks lack hers (#3778, #2705)', async () => {
  const debrid = await casa(useFixture(), [], {
    key: 'fake-key-unstated-last',
    held: [
      ['1', unstated()],
      ['2', unstated('eng')],
      ['3', lower],
    ],
  })
  holds(debrid.rd!, '123')
  const { sourceDetails } = await debrid.device({ list: true })
  const fileOf = (n: number) => sourceDetails[n]!.fileId
  for (let i = 0; i < 2; i++)
    expect(await debrid.device({ preferredFile: fileOf(0) })).toMatchObject({
      url: cdn('1'),
    })
  expect(await debrid.device({ preferredFile: fileOf(1) })).toMatchObject({
    url: cdn('3'),
  })
  forgetAddonAnswers()
  const links = await casa(useFixture(), [
    link('unstated.mp4', { name: '2160p', title: 'Filme' }),
    link('pt.mp4', { name: '720p' }),
  ])
  const listed = await links.device({ list: true })
  expect(
    await links.device({ preferredFile: listed.sourceDetails[0]!.fileId }),
  ).toMatchObject({ url: at('unstated.mp4') })
})

test('a play asks the debrid for no more than six unstated files, ready or not (#3778)', async () => {
  const unready = [1, 2, 3, 4, 5, 6, 7, 8].map((n): [string, Listed] => [
    String(n),
    { ...unstated('eng'), neverReady: true },
  ])
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-unready',
    held: [...unready, ['9', lower]],
  })
  holds(rd!, '9')
  expect(await device()).toMatchObject({ url: cdn('9') })
  expect(rd!.log.filter((path) => path === 'torrents/addMagnet')).toHaveLength(
    6,
  )
})

/** What the log says of `one`, tried before a 720p that names her language. */
async function leaves(
  fixture: Fixture,
  name: string,
  one: Listed,
  stage: (rd: ReturnType<typeof realDebrid>) => void = () => undefined,
) {
  logged.length = 0
  closeFileTracks()
  const { device, rd } = await casa(fixture, [], {
    key: 'fake-key-unstated-log-' + name,
    held: [
      ['1', one],
      ['2', lower],
    ],
  })
  holds(rd!, '2')
  stage(rd!)
  expect(await device()).toMatchObject({ url: cdn('2') })
  return logged.filter((line) => line.includes('debrid tracks'))
}

test('the log says why an unstated file was left: what its tracks do not say, a start that did not come, one not ready or refused, or the time (#3778)', async () => {
  const left = 'Finder resolver debrid tracks '
  expect(await leaves(useFixture(), 'unsaid', unstated())).toEqual([
    left + 'no language',
  ])
  expect(
    await leaves(useFixture(), 'unread', unstated(), (rd) =>
      rd.hooks.set('read', () => new Response(null, { status: 503 })),
    ),
  ).toEqual([left + 'unread'])
  expect(
    await leaves(useFixture(), 'unready', { ...unstated(), neverReady: true }),
  ).toEqual([left + 'not ready'])
  // The time for such files is over while Real-Debrid still answers.
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  let over = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 9000 ? over.signal : timeout(ms),
  )
  const end = () => over.abort(new DOMException('', 'TimeoutError'))
  expect(
    await leaves(useFixture(), 'late', unstated(), (rd) =>
      rd.hooks.set('torrents/addMagnet', end),
    ),
  ).toEqual([left + 'time over'])
  over = new AbortController()
  const refusal = new ReadableStream<Uint8Array>(
    {
      pull(stream) {
        end()
        stream.enqueue(new TextEncoder().encode('{"error_code":35}'))
        stream.close()
      },
    },
    { highWaterMark: 0 },
  )
  expect(
    await leaves(useFixture(), 'refused', unstated(), (rd) =>
      rd.hooks.set(
        'torrents/addMagnet',
        () => new Response(refusal, { status: 451 }),
      ),
    ),
  ).toEqual([left + 'refused, status 451 code 35'])
})

test('the six unstated files are those of the whole play, however many requests the browser makes of it (#3778)', async () => {
  const unready = [1, 2, 3, 4, 5, 6, 7, 8].map((n): [string, Listed] => [
    String(n),
    { ...unstated('eng'), neverReady: true },
  ])
  const { site, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-requests',
    held: [...unready, ['9', lower]],
  })
  const failedFiles: string[] = []
  const play = {
    play: 'unstated-requests',
    waits: true,
    capabilities: reader,
    failedFiles,
  }
  /** Goes on from each file that the debrid does not have ready. */
  async function untilOneOpens() {
    for (;;) {
      const answer = await site(play)
      if (!answer.advance) return answer
      failedFiles.push(answer.advance.fileId)
    }
  }
  // A background check that discarded its entry cannot promise a download.
  const ready = await site(play)
  expect(ready).toMatchObject({ url: cdn('9') })
  expect(ready.advance).toBeUndefined()
  expect(adds({ rd })).toBe(7)
  failedFiles.push(ready.fileId)
  const afterFailure = await site(play)
  expect(afterFailure.advance).toMatchObject({
    reason: 'preparing',
    remaining: 1,
  })
  expect(adds({ rd })).toBe(8)
  failedFiles.push(afterFailure.advance!.fileId)
  const wait = await site(play)
  expect(wait.advance).toMatchObject({ reason: 'preparing', remaining: 0 })
  expect(adds({ rd })).toBe(9)
  failedFiles.push(wait.advance!.fileId)
  // Only a caller that skips every download reaches the six discarded checks.
  expect(await untilOneOpens()).toMatchObject({ status: 404 })
  expect(new Set(failedFiles).size).toBe(9)
  expect(adds({ rd })).toBe(6 + 9)
})

/** Real-Debrid refuses each unstated file, and an English one is ready. */
const refusing = (letters: string): [string, Listed][] => [
  ...Array.from(letters, (letter): [string, Listed] => [
    letter,
    { ...unstated(), refused: true },
  ]),
  ['f', { name: 'Film English', quality: '1080p' }],
]
type Casa = Awaited<ReturnType<typeof casa>>
const adds = ({ rd }: Pick<Casa, 'rd'>) =>
  rd!.log.filter((path) => path === 'torrents/addMagnet').length

/** Goes on from each file that did not open, as every player does. */
async function untilAnswered(
  ask: Casa['device'],
  body: { failedFiles: string[] } & Record<string, unknown>,
) {
  for (let asked = 1; ; asked++) {
    const answer = await ask(body)
    body.failedFiles.push(...Object.keys(answer.failures ?? {}))
    if (!answer.advance) return { ...answer, asked }
    body.failedFiles.push(answer.advance.fileId)
  }
}

/** Time that only passes when told: the limits end with it. */
function clock() {
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  const limits: { until: number; end: AbortController }[] = []
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    if (ms > 9000 || ms === 2500) return timeout(ms)
    const end = new AbortController()
    limits.push({ until: Date.now() + ms, end })
    return end.signal
  })
  return (ms: number) => {
    later(ms)
    for (const { until, end } of limits)
      if (until <= Date.now()) end.abort(new DOMException('', 'TimeoutError'))
  }
}

test.each([
  ['no file set aside', false],
  ['the only file said to have it set aside', true],
])(
  'the app stops looking for her language after six unstated files that Real-Debrid refuses, with %s, and the next language plays (#4864)',
  async (_, remembers) => {
    const letters = '0123456789ab'
    const watched = await casa(useFixture(), [], {
      key: 'fake-key-bound-' + String(remembers),
      held: [
        ...(remembers ? [['e', dubbed] as [string, Listed]] : []),
        ...refusing(letters),
      ],
    })
    holds(watched.rd!, 'ef')
    const failedFiles: string[] = []
    if (remembers) {
      const { sourceDetails } = await watched.device({ list: true })
      failedFiles.push(
        sourceDetails.find(({ audio }) => audio.includes('pt-BR'))!.fileId,
      )
    }
    const play = { play: 'bound-' + String(remembers), failedFiles }
    const over = await untilAnswered(watched.device, {
      ...play,
      requestedAudio: 'pt-BR',
    })
    expect(over).toMatchObject({ status: 404, error: 'no_source' })
    expect(adds(watched)).toBe(6)
    // What the app asks once her language ran out.
    const next = await untilAnswered(watched.device, play)
    expect(next).toMatchObject({ url: cdn('f'), asked: 1 })
    expect(adds(watched)).toBe(6)
  },
)

test('the website stops at six unstated files too, with "Só estes" and without, and the next language plays (#4864)', async () => {
  for (const [i, more] of [{}, { acceptedAudio: ['pt-BR', 'en'] }].entries()) {
    const watched = await casa(useFixture(), [], {
      key: 'fake-key-bound-site' + i,
      held: refusing('0123456789ab'),
    })
    holds(watched.rd!, 'f')
    const played = await untilAnswered(watched.site, {
      play: 'bound-site-' + i,
      capabilities: reader,
      failedFiles: [],
      ...more,
    })
    expect(played).toMatchObject({ url: cdn('f') })
    expect(adds(watched)).toBe(6)
  }
})

test('with nothing else in the title, the unstated files left are still tried once her language ran out (#4864)', async () => {
  const watched = await casa(useFixture(), [], {
    key: 'fake-key-bound-only',
    held: [...refusing('0123456').slice(0, -1), ['8', unstated('por')]],
  })
  const play = { play: 'bound-only', failedFiles: [] }
  expect(
    await untilAnswered(watched.device, { ...play, requestedAudio: 'pt-BR' }),
  ).toMatchObject({ status: 404 })
  expect(await untilAnswered(watched.device, play)).toMatchObject({
    url: cdn('8'),
  })
})

test('an unstated file with her language still plays as the sixth, and one she picks by hand after the end (#4864)', async () => {
  const watched = await casa(useFixture(), [], {
    key: 'fake-key-bound-sixth',
    held: [
      ...refusing('01234').slice(0, -1),
      ['5', unstated('por')],
      ['6', unstated('por')],
    ],
  })
  const play = {
    play: 'bound-sixth',
    requestedAudio: 'pt-BR',
    failedFiles: [] as string[],
  }
  const sixth = await untilAnswered(watched.device, play)
  expect(sixth).toMatchObject({ url: cdn('5'), audio: ['pt'] })
  play.failedFiles.push(sixth.fileId)
  const { fileId, next } = sixth.sourceDetails.find(
    (file) => !play.failedFiles.includes(file.fileId),
  )!
  expect(await watched.device(play)).toMatchObject({ status: 404 })
  expect(
    await watched.device({
      ...play,
      manual: true,
      from: next - 1,
      expectedFile: fileId,
      failedFiles: undefined,
      requestedAudio: undefined,
    }),
  ).toMatchObject({ url: cdn('6') })
})

test('the entries of an account that cannot be read count too, after a failure (#4864)', async () => {
  const letters = '0123456789'
  const watched = await casa(useFixture(), [], {
    key: 'fake-key-bound-held',
    held: refusing(letters),
  })
  holds(watched.rd!, letters + 'f')
  for (const letter of letters)
    watched.rd!.hooks.set('torrents/info/H' + letter, () =>
      Response.json({ status: 'dead' }),
    )
  const play = { play: 'bound-held', failedFiles: ['e'.repeat(64)] }
  expect(
    await untilAnswered(watched.device, { ...play, requestedAudio: 'pt-BR' }),
  ).toMatchObject({ status: 404 })
  const looked = watched.rd!.log.filter((path) => path.startsWith('torrents/i'))
  expect(new Set(looked).size).toBe(6)
  expect(await watched.device(play)).toMatchObject({ url: cdn('f') })
})

test('the 9 seconds for unstated files are those of the whole play (#4864)', async () => {
  const watched = await casa(useFixture(), [], {
    key: 'fake-key-bound-time',
    held: refusing('0123456789ab'),
  })
  holds(watched.rd!, 'f')
  const pass = clock()
  watched.rd!.hooks.set('torrents/addMagnet', () => pass(5000))
  const play = { play: 'bound-time', failedFiles: [] }
  expect(
    await untilAnswered(watched.device, { ...play, requestedAudio: 'pt-BR' }),
  ).toMatchObject({ status: 404, error: 'no_source' })
  expect(adds(watched)).toBe(2)
  expect(await untilAnswered(watched.device, play)).toMatchObject({
    url: cdn('f'),
  })
  expect(adds(watched)).toBe(2)
})

test.each([
  ['an add', 'torrents/addMagnet', { status: 404, error: 'no_source' }],
  [
    'an entry it has',
    'torrents/info/H1',
    { status: 202, advance: { remaining: 0 } },
  ],
])(
  'an answer does not wait past the 9 seconds for a debrid that says nothing on %s (#4864)',
  async (name, path, says) => {
    const watched = await casa(useFixture(), [], {
      key: 'fake-key-bound-silent ' + name,
      held: [['1', unstated('por')], ...refusing('')],
    })
    if (path.endsWith('H1')) holds(watched.rd!, '1')
    const pass = clock()
    const silent = watched.rd!.gate()
    watched.rd!.hooks.set(path, () => {
      setTimeout(() => pass(9000), 5)
      return silent.promise
    })
    const answer = await watched.device({
      play: 'bound-silent-' + path.length,
      requestedAudio: 'pt-BR',
      // After a failure, the entries it has are looked at first.
      failedFiles: ['f'.repeat(64)],
      torrents: undefined,
    })
    silent.release()
    expect(answer).toMatchObject(says)
    expect(logged).toContain('Finder resolver debrid tracks time over')
  },
)

// "Continua tentando o idioma que pediu até esgotar as opções" (#4669): the end
// of #4864 is for a play by itself.
test.each([
  { ends: '6 files', ms: 0, anyAudio: false, tried: 6 },
  { ends: '6 files', ms: 0, anyAudio: true, tried: 12 },
  { ends: '9 seconds', ms: 5000, anyAudio: false, tried: 2 },
  { ends: '9 seconds', ms: 5000, anyAudio: true, tried: 12 },
])(
  'the end of $ends holds for a quality kept from another title, and not for one she picks: $anyAudio, $tried files before English',
  async ({ ms, anyAudio, tried }) => {
    const watched = await casa(useFixture(), [], {
      key: `fake-key-bound-picked-${ms}-${anyAudio}`,
      held: refusing('0123456789ab'),
    })
    holds(watched.rd!, 'f')
    const pass = clock()
    watched.rd!.hooks.set('torrents/addMagnet', () => pass(ms))
    const played = await untilAnswered(watched.device, {
      play: `bound-picked-${ms}-${anyAudio}`,
      exactQuality: 2160,
      anyAudio,
      marksAudio: anyAudio,
      failedFiles: [],
    })
    expect(played).toMatchObject({ url: cdn('f') })
    expect(adds(watched)).toBe(tried)
  },
)

test('the looks at a download, 10 s apart, take none of the 9 seconds (#4669)', async () => {
  const watched = await casa(useFixture(), [], {
    key: 'fake-key-bound-looks',
    held: [
      ['e', { ...dubbed, neverReady: true }],
      ['1', { ...unstated(), quality: '480p', refused: true }],
      ['2', { ...unstated('por'), quality: '480p' }],
    ],
  })
  const pass = clock()
  const { sourceDetails } = await watched.device({ list: true })
  const [hers, first, second] = sourceDetails.map(({ fileId }) => fileId)
  const ask = (...failedFiles: (string | undefined)[]) =>
    watched.device({
      play: 'bound-looks',
      requestedAudio: 'pt-BR',
      failedFiles,
      torrents: undefined,
    })
  // The search began.
  expect(await ask(hers, second)).toMatchObject({ advance: { fileId: first } })
  for (let look = 0; look < 4; look++) {
    expect(await ask(first, second)).toMatchObject({
      advance: { fileId: hers, reason: 'preparing' },
    })
    pass(10_000)
  }
  expect(await ask(hers, first)).toMatchObject({ url: cdn('2') })
})

test('an unstated file that TorBox still has to fetch waits behind a 720p in her language (#3778)', async () => {
  const { device } = await casa(useFixture(), [], {
    // No other test had a file refused to this account.
    key: 'fake-key-direct-unstated',
    files: [
      ['a', { name: 'Filme 2160p' }],
      ['b', { name: 'Filme Dublado 720p' }],
    ],
  })
  const only = { torrents: undefined }
  const { sourceDetails } = await device({ ...only, list: true })
  expect(sourceDetails.map(({ audio }) => audio)).toEqual([['pt-BR'], []])
})

test('on a film in English an unstated file is still a guess, until its tracks are known (#3778)', async () => {
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-english',
    held: [
      ['1', unstated('eng')],
      ['2', { ...dual, quality: '1080p', language: 'por' }],
      ['3', lower],
    ],
  })
  holds(rd!, '123')
  const film = 'tt9000201'
  const guess = ['en', 'advertised', true, true]
  const first = await device({ film })
  expect(first).toMatchObject({ url: cdn('2'), audio: ['pt'] })
  // What only the addon called "Dual" is told by its tracks as well.
  expect(audioListed(first)).toEqual([
    ['pt', 'confirmed'],
    ['pt-BR', 'advertised'],
    guess,
  ])
  expect(rd!.reads).toEqual(['2'])
  expect(await device({ film, audio: 'original' })).toMatchObject({
    url: cdn('1'),
    audio: ['en'],
  })
})

test('an unstated link is read too: it plays ahead of a lower one that names her language, and gives way without it or unread (#3778)', async () => {
  const lowerLink = link('pt.mp4', { name: '720p' })
  const probe = mkvs({ 'has.mkv': inMkv('por'), 'lacks.mkv': inMkv('eng') })
  const links: [path: string, plays: string, told: string[]][] = [
    ['has.mkv', 'has.mkv', ['pt', 'confirmed']],
    ['lacks.mkv', 'pt.mp4', ['en', 'confirmed']],
    ['unread.mp4', 'pt.mp4', ['']],
  ]
  for (const [path, plays, told] of links)
    for (const body of [{}, { requestedAudio: 'pt-BR' }]) {
      forgetAddonAnswers()
      forgetDirectLinks()
      const best = link(path, { name: '2160p', title: 'Filme' })
      const { device } = await casa(useFixture(), [lowerLink, best], { probe })
      const played = await device(body)
      expect(played).toMatchObject({ url: at(plays) })
      expect(audioListed(played)[0]).toEqual(told)
    }
})

test('the app names the language of the profile on every play: a 2160p whose tracks come late still plays before a lower link that proves it, and not for a voice she picked (#6078)', async () => {
  const late: Probe = (one, signal) =>
    one.method === 'HEAD' || !one.url.endsWith('late.mkv')
      ? mkvs({ 'late.mkv': inMkv(), 'pt.mkv': inMkv('por') })(one, signal)
      : new Promise((_, reject) =>
          signal.addEventListener('abort', () =>
            reject(signal.reason as Error),
          ),
        )
  const links = [
    link('late.mkv', { name: '2160p', title: 'Filme' }),
    link('pt.mkv', { name: '720p', title: 'Filme' }),
  ]
  const { device } = await casa(useFixture(), links, { probe: late })
  const plays = async (audio: string) => {
    forgetDirectLinks()
    return (await device({ audio, requestedAudio: 'pt-BR' })).url
  }
  expect(await plays('pt-BR')).toBe(at('late.mkv'))
  expect(await plays('de')).toBe(at('pt.mkv'))
})

function firstEvaluation(reply: Response) {
  const evidence = JSON.parse(
    reply.headers.get('Finder-Discovery') ?? 'null',
  ) as {
    providers: { evaluation: unknown }[]
  }
  return evidence.providers[0]?.evaluation
}

test('a direct fallback counts its wrong language once on both fresh and cached tracks (#5809)', async () => {
  const { deviceResponse } = await casa(useFixture(), [link('other.mkv')], {
    files: [],
    probe: mkvs({ 'other.mkv': inMkv('eng') }),
  })
  for (const play of ['fresh', 'cached']) {
    const reply = await deviceResponse({ play })
    expect(await reply.json()).toMatchObject({ url: at('other.mkv') })
    expect(firstEvaluation(reply)).toMatchObject({
      wrongLanguage: 1,
      missedInspection: 0,
    })
  }
})

const unstatedLinks = (count = 5) => [
  ...Array.from({ length: count }, (_, i) => i + 1).map((n) =>
    link(`unstated${n}.mp4`, { name: '2160p', title: 'Filme' }),
  ),
  link('pt.mp4', { name: '720p' }),
]

test('the inspection limit counts skipped links without counting extra attempts (#5809)', async () => {
  const { deviceResponse } = await casa(useFixture(), unstatedLinks(9), {
    files: [],
  })
  const reply = await deviceResponse({ play: 'limited-links' })
  expect(await reply.json()).toMatchObject({ url: at('pt.mp4') })
  // Three, the four that have their turn before a lower one (#6078), and that one.
  expect(firstEvaluation(reply)).toMatchObject({
    attempted: 8,
    missedInspection: 9,
    wrongLanguage: 0,
  })
})

test('unstated links leave enough of what a play asks for to the one that names her language, and the best of them plays without it (#3778)', async () => {
  const { device, hooks } = await casa(useFixture(), unstatedLinks(), {})
  expect(await device({ play: 'unstated-links' })).toMatchObject({
    url: at('pt.mp4'),
  })
  hooks.probe = ({ url }) =>
    url.endsWith('/pt.mp4') ? found({ status: 404 }) : video()
  expect(await device()).toMatchObject({ url: at('unstated1.mp4') })
})

test('a link that names her language goes ahead of an unstated file of the same height, and behind an unstated 4K (#3778)', async () => {
  for (const [quality, plays] of [
    ['1080p', at('pt.mp4')],
    ['2160p', cdn('1')],
  ]) {
    const { device } = await casa(useFixture(), [link('pt.mp4')], {
      key: 'fake-key-unstated-' + quality,
      held: [['1', unstated('por', quality)]],
    })
    expect(await device()).toMatchObject({ url: plays })
    closeFileTracks()
  }
})

test('the last unstated file of a debrid is not exempt from the limit: a 480p does not play past the better ones left (#6078)', async () => {
  const letters = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
  // Six are read and say nothing, two are left unasked, and the 480p is last.
  const held = letters.map((letter, i): [string, Listed] => [
    letter,
    unstated(i < 6 ? undefined : 'por', i < 8 ? '1080p' : '480p'),
  ])
  const { device, rd } = await casa(useFixture(), [], {
    key: 'fake-key-unstated-limit',
    held,
  })
  const played = await device({ play: 'p'.repeat(16) })
  expect(played).toMatchObject({ status: 200, url: cdn('1') })
  expect(rd!.reads).toEqual(['1', '2', '3', '4', '5', '6'])
})
