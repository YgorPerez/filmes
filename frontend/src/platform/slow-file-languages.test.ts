import {
  stepped,
  recovering,
  idOf,
  urlOf,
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
  bothKeys,
  english,
} from '../../test/slow-file-playback'
import { expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { hashOf, rejected } from '../../test/real-debrid'

// Every file takes longer than half of the time, as with a slow connection to the
// debrid (#4669): the first one is not let go of when the next one begins, and the
// first that opens plays.
const ASKS: [string, object][] = [
  ['the app', stepped],
  ['the site', { ...stepped, browser: true }],
  ['the page of a TV and Cast', { browser: true, pressed: true, waits: true }],
  ['an older client', {}],
  ['a player after another file failed', recovering],
]
const linksOf = (asked: readonly string[]) =>
  asked.filter((name) => name.startsWith('link'))

test.each(
  ASKS.flatMap(([who, body]) =>
    [8000, 10_000, 14_000].map((ms) => ({ who, body, ms })),
  ),
)(
  'every link takes $ms ms: $who plays the best file as soon as it opens',
  async ({ body, ms }) => {
    for (const files of [{ a: held, b: lower }, abc]) {
      sequence.made++
      const { slow, device } = await casa(useFixture(), files)
      for (const letter of 'abc') slow.set(`link ${letter}`, ms)
      const answer = await device(body)
      expect(answer).toMatchObject({ status: 200, ms, url: urlOf('a') })
      expect(answer.failures).toBeUndefined()
      // The third has no turn: the second takes all that is left.
      expect(linksOf(answer.asked)).toEqual(['link a', 'link b'])
    }
  },
)

test('one file that two keys are slow with plays through the first that opens it', async () => {
  const { slow, device } = await casa(
    useFixture(),
    { a: bothKeys },
    { services: ['real-debrid', 'torbox'] },
  )
  slow.set('link a', 10_000)
  slow.set('torbox requestdl', 10_000)
  expect(await device()).toMatchObject({ ms: 10_000, url: urlOf('a') })
})

test('the second of two slow files plays when it opens first, and each is asked for once', async () => {
  const { rd, slow, device } = await casa(useFixture(), abc)
  slow.set('link a', 12_000)
  slow.set('link b', 3000)
  const played = await device()
  expect(played).toMatchObject({
    ms: HALF + 3000,
    url: urlOf('b'),
    failures: { [idOf('a')]: 'file_stalled' },
  })
  const each = ['torrents', 'info a', 'link a', 'info b', 'link b']
  expect(played.asked).toEqual(each)
  expect([...rd.torrents.keys()]).toEqual(['KEPTa', 'KEPTb', 'KEPTc'])
})

test('the file that loses changes nothing in the account, and is neither refused nor held against its key', async () => {
  const { rd, slow, deaf, asked, answerLate, device } = await casa(
    useFixture(),
    { a: {}, b: { quality: '720p' } },
  )
  for (const letter of 'ab') slow.set(`link ${letter}`, 10_000)
  // It does not hear that nobody waits, and answers then.
  deaf.add('link b')
  expect(await device()).toMatchObject({ ms: 10_000, url: urlOf('a') })
  const account = () =>
    [...rd.torrents].map(([id, { hash, selected }]) => [id, hash, selected])
  // The second was added as its turn came, as ever, and stays.
  const before = account()
  expect(before.map(([, hash]) => hash)).toEqual([hashOf('a'), hashOf('b')])
  answerLate('link b')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(account()).toEqual(before)
  const adds = asked.filter((name) => name.startsWith('add'))
  expect(adds).toEqual(['add a', 'add b'])
  expect(asked.some((name) => name.startsWith('delete'))).toBe(false)
  expect(said('account_down')).toEqual([])
  slow.clear()
  expect(await device(byHand('b'))).toMatchObject({ ms: 0, url: urlOf('b') })
})

const PT = { audio: 'pt-BR' }
test.each([
  ['after the error', lower, undefined],
  ['after the error, one of them held back', english, undefined],
  ['after she leaves', lower, 9000],
  ['after she leaves, one of them held back', english, 9000],
] as const)('files that open %s change nothing', async (_, other, leaves) => {
  const { rd, silent, deaf, asked, answerLate, stuck, site } = await casa(
    useFixture(),
    { a: held, b: other },
  )
  for (const letter of 'ab') {
    silent.add(`link ${letter}`)
    deaf.add(`link ${letter}`)
  }
  const tab = new AbortController()
  const asking = site({ ...stepped, ...PT }, tab.signal).catch(() => 'left')
  await stuck()
  await vi.advanceTimersByTimeAsync(HALF)
  while (!asked.includes('link b')) await new Promise(setImmediate)
  await vi.advanceTimersByTimeAsync((leaves ?? ALL) - HALF)
  if (leaves) tab.abort()
  for (let turns = 0; turns < 40; turns++) await new Promise(setImmediate)
  for (const letter of 'ab') answerLate(`link ${letter}`)
  expect(await asking).not.toMatchObject({ status: 200 })
  const [entries, times] = [[...rd.torrents.keys()], asked.length]
  await vi.advanceTimersByTimeAsync(60_000)
  expect(asked).toHaveLength(times)
  expect([...rd.torrents.keys()]).toEqual(entries)
})

test.each(ASKS.slice(0, 4))(
  'hers never opens and one in another language is ready: %s has that one as the time ends, and not before',
  async (_, body) => {
    const { silent, slow, asked, answerLate, device } = await casa(
      useFixture(),
      { a: held, b: english },
    )
    silent.add('link a')
    slow.set('link b', 3000)
    const answer = await device({ ...body, ...PT })
    expect(answer).toMatchObject({
      status: 200,
      ms: ALL,
      url: urlOf('b'),
      failures: { [idOf('a')]: 'file_stalled' },
    })
    expect(linksOf(answer.asked)).toEqual(['link a', 'link b'])
    // Hers comes when the other one plays.
    answerLate('link a')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked).toEqual(answer.asked)
  },
)

test('hers wins over one in another language that opened before it, until the last moment', async () => {
  const next = { held: true, refused: true, quality: '720p' }
  const each: Record<string, File>[] = [
    { a: held, b: english },
    // The next of hers fails at once, and English has its turn.
    { a: held, c: next, b: english },
  ]
  for (const files of each) {
    sequence.made++
    const { refuses, slow, asked, device } = await casa(useFixture(), files)
    refuses.add('link c')
    slow.set('link a', 14_900)
    const body = { browser: true, ...PT }
    expect(await device(body)).toMatchObject({ ms: 14_900, url: urlOf('a') })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked.some((name) => name.startsWith('delete'))).toBe(false)
  }
})

test('one in another language that is not ready as the time ends has no more', async () => {
  const { silent, slow, device } = await casa(useFixture(), {
    a: held,
    b: english,
  })
  silent.add('link a')
  slow.set('link b', 9000)
  expect(await device({ ...stepped, ...PT })).toMatchObject({
    status: 502,
    ms: ALL,
    error: 'provider_unavailable',
  })
})

test.each([
  ['she picked a voice', { ...stepped, requestedAudio: 'pt-BR' }, english],
  ['she picked the file', byHand('a'), english],
  [
    'she picked the file last time',
    { ...stepped, preferredFile: idOf('a'), pickedFile: true },
    english,
  ],
  ['the account lacks it', stepped, { name: 'Film English 1080p' }],
])(
  'no other language is opened beside hers when %s',
  async (_, body, other) => {
    const { silent, device } = await casa(useFixture(), { a: held, b: other })
    silent.add('link a')
    const { asked, ms } = await device({ ...PT, ...body })
    expect(ms).toBe(ALL)
    expect(asked.filter((name) => name.endsWith(' b'))).toEqual([])
  },
)

// What the debrid downloads (#5084) beside a slow file.
const COMING = {
  status: 'downloading',
  selected: [1],
  progress: 40,
  speed: 9e6,
}
test('one in another language that the debrid still downloads is not what she waits for', async () => {
  const { rd, silent, device } = await casa(useFixture(), {
    a: held,
    b: english,
  })
  rd.torrents.set('KEPTb', { hash: hashOf('b'), ...COMING })
  silent.add('link a')
  for (const body of [stepped, { browser: true, waits: true, pressed: true }]) {
    const answer = await device({
      ...body,
      ...PT,
      play: `coming-${sequence.made}`,
    })
    expect(answer).toMatchObject({
      status: 502,
      ms: ALL,
      error: 'provider_unavailable',
    })
    expect(JSON.stringify(answer)).not.toContain(idOf('b'))
  }
})

test('one in another language that the debrid still downloads is waited for once hers was refused', async () => {
  const { rd, slow, device } = await casa(useFixture(), { a: held, b: english })
  rd.torrents.set('KEPTb', { hash: hashOf('b'), ...COMING })
  slow.set('link a', 9000)
  rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  const body = { browser: true, waits: true, pressed: true, ...PT }
  expect(await device(body)).toMatchObject({
    status: 409,
    ms: 9000,
    error: 'preparing',
    fileId: idOf('b'),
  })
})

test.each([
  ['its state', 'info a', { status: 409, error: 'preparing' }],
  // It is there, and slow to open: the answer says why, as ever.
  ['its link', 'link a', { status: 502, error: 'provider_unavailable' }],
])(
  'a file of hers that she waits for is waited for still when %s has no answer, and none in another language plays',
  async (_, hangs, answer) => {
    const { rd, silent, device } = await casa(useFixture(), {
      a: held,
      b: english,
    })
    const play = {
      browser: true,
      waits: true,
      ...PT,
      play: `waits-${sequence.made}`,
    }
    rd.torrents.set('KEPTa', { hash: hashOf('a'), ...COMING })
    const waits = { status: 409, error: 'preparing', fileId: idOf('a') }
    expect(await device({ ...play, pressed: true })).toMatchObject(waits)
    rd.torrents.set('KEPTa', {
      hash: hashOf('a'),
      status: 'downloaded',
      selected: [1],
    })
    silent.add(hangs)
    expect(await device({ ...play, waiting: true })).toMatchObject(answer)
  },
)

const STEPLESS = { browser: true, pressed: true, waits: true }
test.each([
  ['hang', undefined],
  ['take 16 s', 16_000],
] as const)(
  'two of hers that %s: the one in another language that is ready plays as the time ends',
  async (_, ms) => {
    for (const [, body] of ASKS.slice(0, 4)) {
      sequence.made++
      const { silent, slow, device } = await casa(useFixture(), {
        a: held,
        b: lower,
        c: english,
      })
      for (const letter of 'ab')
        if (ms) slow.set(`link ${letter}`, ms)
        else silent.add(`link ${letter}`)
      const answer = await device({ ...body, ...PT })
      expect(answer).toMatchObject({ status: 200, ms: ALL, url: urlOf('c') })
      expect(answer.failures).toMatchObject({ [idOf('a')]: 'file_stalled' })
      expect(linksOf(answer.asked).toSorted()).toEqual([
        'link a',
        'link b',
        'link c',
      ])
    }
  },
)

test('three of hers that hang: the one in another language that is ready plays', async () => {
  const files = { a: held, b: lower, c: lower, d: english }
  const { silent, device } = await casa(useFixture(), files)
  for (const letter of 'abc') silent.add(`link ${letter}`)
  // The third has no turn: the time of the request is over.
  for (const body of [stepped, STEPLESS])
    expect(await device({ ...body, ...PT })).toMatchObject({
      status: 200,
      ms: ALL,
      url: urlOf('d'),
    })
})

test('one of the two of hers is refused early, and the other hangs: the one in another language plays as the time ends', async () => {
  for (const letter of ['a', 'b']) {
    sequence.made++
    const { refuses, silent, device } = await casa(useFixture(), {
      a: held,
      b: lower,
      c: english,
    })
    refuses.add(`link ${letter}`)
    silent.add(letter === 'a' ? 'link b' : 'link a')
    const answer = await device({ ...STEPLESS, ...PT })
    expect(answer).toMatchObject({ status: 200, ms: ALL, url: urlOf('c') })
  }
})

test('the second of hers that opens before the time ends wins over one held back', async () => {
  const { silent, slow, device } = await casa(useFixture(), {
    a: held,
    b: lower,
    c: english,
  })
  silent.add('link a')
  slow.set('link b', 7000)
  for (const body of [stepped, STEPLESS])
    expect(await device({ ...body, ...PT })).toMatchObject({
      ms: HALF + 7000,
      url: urlOf('b'),
    })
})

test('the next one that is ready is held back when the first was refused', async () => {
  const { refuses, silent, device } = await casa(useFixture(), {
    a: held,
    b: english,
    c: { ...english, quality: '720p' },
  })
  silent.add('link a')
  refuses.add('link b')
  const answer = await device({ ...stepped, ...PT })
  expect(answer).toMatchObject({ status: 200, ms: ALL, url: urlOf('c') })
  expect(linksOf(answer.asked)).toEqual(['link a', 'link b', 'link c'])
})

test('one of hers that is refused after its share of the time was refused, and not slow', async () => {
  const { refuses, slow, device } = await casa(useFixture(), {
    a: held,
    b: english,
  })
  slow.set('link a', 9000)
  refuses.add('link a')
  const answer = await device({ ...STEPLESS, ...PT })
  expect(answer).toMatchObject({
    status: 200,
    ms: 9000,
    url: urlOf('b'),
    rejectedFiles: [idOf('a')],
  })
  expect(answer.failures).toBeUndefined()
})

test('a quality kept from an earlier play gives way to another language as the time ends', async () => {
  const { silent, device } = await casa(useFixture(), { a: held, b: english })
  silent.add('link a')
  const kept = { ...stepped, ...PT, exactQuality: 1080 }
  expect(await device(kept)).toMatchObject({ ms: ALL, url: urlOf('b') })
  const picked = { ...kept, anyAudio: true }
  expect(await device(picked)).not.toMatchObject({ status: 200 })
})

test("the device's own peers bring hers before another language plays, which comes at once when they do not", async () => {
  const { silent, slow, device } = await casa(useFixture(), {
    a: held,
    b: english,
  })
  silent.add('link a')
  slow.set('link b', 3000)
  const app = { ...stepped, ...PT, torrents: true }
  const first = await device(app)
  expect(first).toMatchObject({
    status: 200,
    ms: ALL,
    torrent: { infoHash: hashOf('a') },
  })
  expect(first.asked).not.toContain('link b')
  // They did not.
  const next = await device({
    ...app,
    pressed: undefined,
    failedFiles: [idOf('a')],
  })
  expect(next).toMatchObject({ status: 200, ms: 3000, url: urlOf('b') })
})
