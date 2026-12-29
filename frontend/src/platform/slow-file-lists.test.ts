import {
  idOf,
  urlOf,
  viaTorBox,
  sequence,
  type File,
  casa,
  held,
  lower,
  ALL,
  said,
  english,
  HELD_720,
} from '../../test/slow-file-playback'
import { expect, test, vi } from 'vite-plus/test'
import { type DebridService } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { forgetKeptLists } from '../../server/kept-list'
import { rejected } from '../../test/real-debrid'
import { refusedBy } from '../../test/torbox'

// The whole list of the account, which a play that nobody pressed reads before it
// adds a file, has 7.5 s in all (#4669). Decision of the Owner, 2026-12-28: "Após 7,5
// segundos, pular o arquivo só nessa reprodução e tentar outros no idioma preferido
// antes de outro idioma permitido. Em contas grandes e lentas, isso pode impedir a
// adição automática."
const LIST = 7500
const byItself = {
  audio: 'pt-BR',
  waits: true,
  failedFiles: [] as string[],
  play: 'play-one',
}
const HOW: [string, object][] = [
  ['in steps', { step: true }],
  ['with no steps', {}],
]
/** The only key, or beside a TorBox that takes no more downloads. */
const KEYS: DebridService[][] = [
  ['real-debrid'],
  ['real-debrid', 'torbox'],
  ['torbox', 'real-debrid'],
]
let plays = 0
type Asked = { play?: string; failedFiles: string[]; step?: boolean }
/** `lists` begins with the second list: the first only orders the files. */
async function unlisted(
  fixture: Fixture,
  files: Record<string, File>,
  lists: (made: Awaited<ReturnType<typeof casa>>) => void,
  services: DebridService[] = ['real-debrid'],
) {
  const made = await casa(fixture, files, { services })
  const { box, rd, asked } = made
  box.hooks.set('torrents/createtorrent', refusedBy(403, 'ACTIVE_LIMIT'))
  let first = true
  rd.hooks.set('torrents', () => {
    if (first) lists(made)
    first = false
  })
  const turn = plays++
  let listed = 0
  const adds: string[] = []
  return {
    ...made,
    device: async ({ play, ...body }: Asked) => {
      // No play of another test has the same name.
      const named = play && { play: play + String(turn) }
      const answer = await made.device({ ...body, ...named })
      listed += answer.asked.filter((name) => name === 'torrents').length
      adds.push(...answer.asked.filter((name) => name.startsWith('add ')))
      return answer
    },
    /** In every request, and what was asked after the last one. */
    added: () => {
      const last = asked.filter((name) => name.startsWith('add '))
      return adds.length > last.length ? adds : last
    },
    /** The entries that nobody but this play put there. */
    left: () => [...rd.torrents.keys()].filter((id) => !id.startsWith('KEPT')),
    lists: () => listed - 1,
  }
}
const silently = ({ silent }: { silent: Set<string> }) =>
  void silent.add('torrents')

test.each(
  KEYS.flatMap((services) =>
    HOW.flatMap(([how, body]) =>
      [true, false].map((neverReady) => ({ services, how, body, neverReady })),
    ),
  ),
)(
  'when the list says nothing for 7.5 s her file is passed over and English plays: $services, $how, to download: $neverReady',
  async ({ services, body, neverReady }) => {
    const files = { a: { neverReady }, b: english }
    const { left, lists, device } = await unlisted(
      useFixture(),
      files,
      silently,
      services,
    )
    expect(await device({ ...byItself, ...body })).toMatchObject({
      status: 200,
      ms: LIST,
      url: urlOf('b'),
    })
    expect(lists()).toBe(1)
    expect(left()).toEqual([])
    expect(said('account_down')).toEqual([])
  },
)

test.each(HOW)(
  'after a list that says nothing, what is ready in her language goes before English: %s',
  async (_, body) => {
    const files = { a: {}, b: english, c: lower }
    const { left, device } = await unlisted(useFixture(), files, silently)
    const answer = await device({ ...byItself, ...body })
    expect(answer).toMatchObject({ ms: LIST, url: urlOf('c') })
    expect(left()).toEqual([])
  },
)

test.each(HOW)(
  'after a list that fails, the next to download in her language goes before English: %s',
  async (_, body) => {
    const files = {
      a: { neverReady: true },
      b: english,
      c: { quality: '720p', neverReady: true },
    }
    const { rd, added, device } = await unlisted(useFixture(), files, () =>
      rd.hooks.set('torrents', () => {
        rd.hooks.delete('torrents')
        return rejected(503, 25)
      }),
    )
    const answer = await device({ ...byItself, ...body })
    expect(answer.advance?.fileId ?? answer.fileId).toBe(idOf('c'))
    expect(answer.advance?.reason ?? answer.error).toBe('preparing')
    expect(added()).toEqual(['add c'])
  },
)

test.each([
  // Two pages, read twice.
  { page: 1800, ms: 7200, url: urlOf('a'), adds: ['add a'] },
  { page: 1900, ms: LIST, url: urlOf('b'), adds: [] },
])(
  'the pages of a long account share the 7.5 s: $page ms each',
  async ({ page, ms, url, adds }) => {
    const files = { a: {}, b: english }
    const { added, device } = await unlisted(
      useFixture(),
      files,
      ({ rd, slow }) => {
        rd.hooks.set('torrents', () => void (rd.others = 5000))
        slow.set('torrents', page)
      },
    )
    expect(await device(byItself)).toMatchObject({ ms, url })
    expect(added()).toEqual(adds)
  },
)

test.each(['the only page', 'one of two'])(
  'a list that answers late, on %s, starts nothing',
  async (which) => {
    const files = { a: {}, b: english }
    const { asked, left, device } = await unlisted(
      useFixture(),
      files,
      ({ rd, slow, deaf }) => {
        if (which === 'one of two')
          rd.hooks.set('torrents', () => void (rd.others = 5000))
        // Its answer comes though nobody waits for it any more.
        deaf.add('torrents')
        slow.set('torrents', which === 'one of two' ? 4100 : 9000)
      },
    )
    expect(await device(byItself)).toMatchObject({ ms: LIST, url: urlOf('b') })
    const before = asked.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked.slice(before).filter((name) => name !== 'torrents')).toEqual(
      [],
    )
    expect(left()).toEqual([])
  },
)

test.each(
  HOW.flatMap(([how, body]) => [
    { how, body, only: 'with "Só estes"', more: { acceptedAudio: ['pt-BR'] } },
    {
      how,
      body,
      only: 'a voice picked by hand',
      more: { requestedAudio: 'pt' },
    },
  ]),
)(
  'with nothing else that may play, the end says what kind of failure it was: $only, $how',
  async ({ body, more }) => {
    const files = { a: {}, b: english }
    const { asked, left, device } = await unlisted(
      useFixture(),
      files,
      silently,
    )
    const answer = await device({ ...byItself, ...body, ...more })
    expect(answer).toMatchObject({ ms: LIST })
    expect(answer.advance ?? answer).toMatchObject(
      answer.advance
        ? { fileId: idOf('a'), reason: 'no_source', slow: true }
        : { error: 'no_source', failures: { [idOf('a')]: 'file_stalled' } },
    )
    expect(left()).toEqual([])
    expect(asked).not.toContain('link b')
  },
)

test.each(HOW)(
  'the same play asks no more for a file that was passed over, though its player does not say so, and the next play has it: %s',
  async (_, body) => {
    const files = { a: {}, b: english }
    const { silent, left, lists, device } = await unlisted(
      useFixture(),
      files,
      silently,
    )
    const play = { ...byItself, ...body }
    expect(await device(play)).toMatchObject({ ms: LIST, url: urlOf('b') })
    silent.clear()
    // English broke: that is all that this player tells.
    const broken = { ...play, failedFiles: [idOf('b')] }
    expect(await device(broken)).toMatchObject({ ms: 0, error: 'no_source' })
    expect(await device(play)).toMatchObject({ ms: 0, url: urlOf('b') })
    expect(lists()).toBe(1)
    expect(left()).toEqual([])
    const next = { ...play, play: 'play-two' }
    expect(await device(next)).toMatchObject({ ms: 0, url: urlOf('a') })
  },
)

/** An app from before it named its plays, which leaves out what each answer names. */
const OLD_APP = { audio: 'pt-BR', step: true }
const leavesOut = (
  out: string[],
  {
    failures = {},
    advance,
    fileId = '',
  }: {
    failures?: Record<string, string>
    advance?: { fileId: string }
    fileId?: string
  },
) => [...out, ...Object.keys(failures), advance?.fileId ?? fileId]

test('an app that names no play leaves the file out by the answer, and its play ends', async () => {
  const files = { a: {}, b: english }
  const { left, lists, device } = await unlisted(useFixture(), files, silently)
  const first = await device({ ...OLD_APP, failedFiles: [] })
  expect(first).toMatchObject({
    ms: LIST,
    url: urlOf('b'),
    failures: { [idOf('a')]: 'file_stalled' },
  })
  // English broke.
  const second = { ...OLD_APP, failedFiles: leavesOut([], first) }
  expect(await device(second)).toMatchObject({ ms: 0, error: 'no_source' })
  expect(lists()).toBe(1)
  expect(left()).toEqual([])
})

test('nor does it ask for that file again at each look at a download', async () => {
  const files = {
    a: {},
    b: english,
    c: { quality: '720p', neverReady: true },
  }
  const { rd, asked, asking } = await unlisted(useFixture(), files, () =>
    rd.hooks.set('torrents', () => {
      rd.hooks.delete('torrents')
      return rejected(503, 25)
    }),
  )
  let out: string[] = []
  for (let n = 0; n < 4; n++) {
    asked.length = 0
    const look = asking({ ...OLD_APP, failedFiles: out })
    // The server answers it when its next look is due.
    for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(1000)
    const answer = await look
    expect(answer.advance).toMatchObject({ reason: 'preparing' })
    expect(asked).not.toContain('add a')
    // One orders the files, once in a while.
    const lists = asked.filter((name) => name === 'torrents').length
    expect(lists).toBeLessThanOrEqual(n ? 1 : 3)
    out = leavesOut(out, answer)
  }
})

test.each(HOW)(
  'a file that is picked, or that she presses for, is asked for all the same: %s',
  async (_, body) => {
    const files = { a: {}, b: english }
    const { left, lists, device } = await unlisted(
      useFixture(),
      files,
      silently,
    )
    const play = { ...byItself, ...body }
    expect(await device(play)).toMatchObject({ url: urlOf('b') })
    const pressed = { ...play, pressed: true }
    expect(await device(pressed)).toMatchObject({ ms: 0, url: urlOf('a') })
    expect(lists()).toBe(1)
    expect(left()).toHaveLength(1)
  },
)

const UNHEARD: [string, number, () => Response | undefined][] = [
  ['says nothing', LIST, () => undefined],
  ['fails', 0, () => rejected(503, 25)],
  ['is no list', 0, () => Response.json({ odd: true })],
]
test.each(
  UNHEARD.flatMap(([how, ms, answer]) =>
    (
      [
        ['real-debrid', 'torbox'],
        ['torbox', 'real-debrid'],
      ] as DebridService[][]
    ).flatMap((services) =>
      HOW.map(([steps, body]) => ({ how, ms, answer, services, steps, body })),
    ),
  ),
)(
  'a list that $how passes over its key, and one with room downloads her file: $services, $steps',
  async ({ services, ms, answer, body }) => {
    const files = { a: { neverReady: true }, b: english }
    const { box, rd, silent, left, device } = await unlisted(
      useFixture(),
      files,
      () => {
        if (ms) silent.add('torrents')
        else rd.hooks.set('torrents', () => answer())
      },
      services,
    )
    box.hooks.clear()
    const waited = services[0] === 'real-debrid' ? ms : 0
    const play = { ...byItself, ...body }
    for (const wait of [waited, 0, 0]) {
      const look = await device(play)
      expect(look).toMatchObject({ ms: wait })
      expect(look.advance?.reason ?? look.error).toBe('preparing')
      expect(look.advance?.fileId ?? look.fileId).toBe(idOf('a'))
    }
    expect(box.fetched).toEqual(['a'])
    expect(left()).toEqual([])
    box.prepares('a', 'ready')
    expect(await device(play)).toMatchObject({ url: viaTorBox('a') })
  },
)

/** One of her files after another is refused, and each needs the list again. */
const refusedInTurn = {
  a: { refused: true },
  c: { refused: true, quality: '720p' },
  d: { refused: true, quality: '480p' },
  e: { quality: '360p' },
}
test('the 7.5 s of an account are of the whole play: a slow list that does come has no more, however many files are refused', async () => {
  const files = { ...refusedInTurn, b: english }
  const { added, lists, device } = await unlisted(
    useFixture(),
    files,
    ({ slow }) => void slow.set('torrents', 3000),
  )
  let failedFiles: string[] = []
  let waited = 0
  let url: string | undefined
  for (let n = 0; n < 8 && !url; n++) {
    const answer = await device({
      ...byItself,
      step: true,
      failedFiles,
    })
    waited += answer.ms
    url = answer.url
    failedFiles = leavesOut(failedFiles, answer)
  }
  // Two lists came, and the third had what was left.
  expect({ waited, url }).toEqual({ waited: LIST, url: urlOf('b') })
  expect(lists()).toBe(3)
  expect(added()).toEqual(['add a', 'add c'])
})

test('an account that listed itself once in 6.9 s and then says nothing has only the rest, and it has none after a pause of the film', async () => {
  const files = {
    ...refusedInTurn,
    b: english,
    f: { ...english, quality: '720p' },
  }
  const { slow, silent, added, device } = await unlisted(
    useFixture(),
    files,
    ({ slow }) => void slow.set('torrents', 6900),
  )
  const play = { ...byItself, step: true }
  const first = await device(play)
  expect(first).toMatchObject({ ms: 6900 })
  slow.clear()
  silent.add('torrents')
  let failedFiles = leavesOut([], first)
  const second = await device({ ...play, failedFiles })
  expect(second).toMatchObject({ ms: LIST - 6900, url: urlOf('b') })
  // English breaks, now and then much later: the account is asked for no list.
  for (const minutes of [1, 10]) {
    failedFiles = leavesOut(failedFiles, second)
    vi.setSystemTime(Date.now() + minutes * 61_000)
    forgetKeptLists()
    silent.clear()
    const next = await device({ ...play, failedFiles })
    expect(next).toMatchObject({ ms: 0, url: urlOf('f') })
  }
  expect(added()).toEqual(['add a'])
  // Another play has its own time, and a turn for each of them.
  const next = { play: 'play-two', failedFiles: ['a', 'c', 'd'].map(idOf) }
  expect(await device({ ...play, ...next })).toMatchObject({
    ms: 0,
    url: urlOf('e'),
  })
})

test.each(HOW)(
  'the time of one account is taken from no other: TorBox downloads the next file of hers, before English: %s',
  async (_, body) => {
    const files = {
      a: { refused: true },
      b: english,
      c: { quality: '720p', neverReady: true },
    }
    const { box, added, device } = await unlisted(
      useFixture(),
      files,
      ({ slow }) => void slow.set('torrents', 6900),
      ['real-debrid', 'torbox'],
    )
    box.hooks.clear()
    const play = { ...byItself, ...body }
    let answer = await device(play)
    let waited = answer.ms
    if (answer.advance && answer.advance.reason !== 'preparing') {
      const failedFiles = leavesOut([], answer)
      answer = await device({ ...play, failedFiles })
      waited += answer.ms
    }
    expect(answer.advance?.fileId ?? answer.fileId).toBe(idOf('c'))
    expect(waited).toBe(LIST)
    expect(added()).toEqual(['add a'])
    expect(box.fetched).toEqual(['c'])
  },
)

test('a player with no steps that names no play has the limit in each request alone, and the file has a turn in the next one', async () => {
  const files = { a: {}, b: english }
  const { silent, lists, device } = await unlisted(
    useFixture(),
    files,
    silently,
  )
  const { play: _, ...unnamed } = byItself
  expect(await device(unnamed)).toMatchObject({ ms: LIST, url: urlOf('b') })
  // Nobody can tell whether this is the same play: it waits again.
  expect(await device(unnamed)).toMatchObject({ ms: LIST, url: urlOf('b') })
  expect(lists()).toBe(2)
  silent.clear()
  expect(await device(unnamed)).toMatchObject({ ms: 0, url: urlOf('a') })
})

test('once no key is left that can bring it, the file is passed over for the play', async () => {
  const files = { a: { neverReady: true }, b: english }
  const { box, device } = await unlisted(useFixture(), files, silently, [
    'real-debrid',
    'torbox',
  ])
  box.hooks.set('torrents/createtorrent', refusedBy(400, 'DOWNLOAD_TOO_LARGE'))
  expect(await device(byItself)).toMatchObject({ ms: LIST, url: urlOf('b') })
  box.hooks.clear()
  expect(await device(byItself)).toMatchObject({ ms: 0, url: urlOf('b') })
  expect(box.fetched).toEqual([])
})

test('the list has its 7.5 s after a file that took 3 s', async () => {
  const files = { d: held, a: { quality: '720p' }, b: english }
  const { rd, slow, left, device } = await unlisted(
    useFixture(),
    files,
    silently,
  )
  slow.set('link d', 3000)
  rd.hooks.set('unrestrict/link', () => {
    rd.hooks.delete('unrestrict/link')
    return rejected(451, 35)
  })
  expect(await device(byItself)).toMatchObject({
    ms: 3000 + LIST,
    url: urlOf('b'),
  })
  expect(left()).toEqual([])
})

test.each([
  // What is left of the request is more than that, and then less.
  { spent: 3000, ms: 3000 + LIST },
  { spent: 9000, ms: ALL },
])(
  'the list has its 7.5 s, or what is left of the request after $spent ms',
  async ({ spent, ms }) => {
    for (const [, body] of HOW) {
      sequence.made++
      const { slow, left, device } = await unlisted(
        useFixture(),
        { a: {}, b: english },
        (at) => {
          at.slow.clear()
          silently(at)
        },
      )
      slow.set('torrents', spent)
      const play = { ...byItself, ...body }
      const first = await device(play)
      expect(first.ms).toBe(ms)
      expect(
        first.failures ?? { [first.advance!.fileId]: 'file_stalled' },
      ).toEqual({
        [idOf('a')]: 'file_stalled',
      })
      // In steps the next request has it when the time of this one is over.
      const last = first.url
        ? first
        : await device({ ...play, failedFiles: [idOf('a')] })
      expect(last).toMatchObject({ url: urlOf('b') })
      expect(left()).toEqual([])
    }
  },
)

test.each([
  ['English ready', english],
  ['another of hers ready', lower],
])(
  'a list that comes whole just as the time ends has one outcome alone: %s',
  async (_, b) => {
    for (const [pages, page] of [
      [1, LIST],
      [4, LIST / 4],
    ] as const) {
      sequence.made++
      const files = { a: {}, b }
      const { added, left, device } = await unlisted(
        useFixture(),
        files,
        ({ rd, slow }) => {
          if (pages > 1) rd.hooks.set('torrents', () => void (rd.others = 5000))
          slow.set('torrents', page)
        },
      )
      const answer = await device(byItself)
      expect(answer).toMatchObject({ ms: LIST, status: 200 })
      const plays = answer.url === urlOf('a')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(added()).toEqual(plays ? ['add a'] : [])
      expect(left()).toHaveLength(plays ? 1 : 0)
    }
  },
)

test('an add that began in time is a slow file as any other, and nothing is added after it', async () => {
  for (const [b, answer] of [
    // It takes the place of a slow file of hers only as the time ends (#4669).
    [english, { status: 200, ms: ALL, url: urlOf('b') }],
    [{ name: english.name }, { status: 502, ms: ALL }],
    [lower, { status: 200, ms: LIST, url: urlOf('b') }],
  ] as const) {
    sequence.made++
    const files = { a: {}, b }
    const { added, left, device } = await unlisted(
      useFixture(),
      files,
      ({ slow, silent }) => {
        slow.set('torrents', 7000)
        silent.add('add a')
      },
    )
    expect(await device(byItself)).toMatchObject(answer)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(added()).toEqual(['add a'])
    expect(left()).toEqual([])
  }
})

test.each(HOW)(
  'one play waits 7.5 s in all for an account that says nothing, however many files and heights need its list: %s',
  async (_, body) => {
    const quality = '720p'
    const files = {
      a: { quality },
      c: { quality },
      d: { quality: '480p' },
      e: { quality: '360p' },
      b: { ...english, quality },
    }
    const { left, lists, device } = await unlisted(
      useFixture(),
      files,
      silently,
    )
    const picked = {
      ...byItself,
      ...body,
      ...HELD_720,
      browser: undefined,
      step: 'step' in body || undefined,
      marksAudio: true,
    }
    let failedFiles: string[] = []
    let waited = 0
    let url: string | undefined
    for (let n = 0; n < 8 && !url; n++) {
      const answer = await device({ ...picked, failedFiles })
      waited += answer.ms
      url = answer.url
      failedFiles = leavesOut(failedFiles, answer)
    }
    expect({ waited, url }).toEqual({ waited: LIST, url: urlOf('b') })
    expect(lists()).toBe(1)
    expect(left()).toEqual([])
  },
)

test('what one play passed over is not left out of another one: another person, another title or no name', async () => {
  const files = { a: {}, b: english }
  const { silent, device } = await unlisted(useFixture(), files, silently)
  expect(await device(byItself)).toMatchObject({ url: urlOf('b') })
  silent.clear()
  expect(await device(byItself)).toMatchObject({ url: urlOf('b') })
  const { play: _, ...unnamed } = byItself
  for (const other of [
    { ...byItself, attendees: ['iara'] },
    { ...byItself, film: 'tt9000101' },
    unnamed,
  ])
    expect(await device(other)).toMatchObject({ ms: 0, url: urlOf('a') })
})

type Lists = () => Response | Promise<Response>
const FAILED: [string, Lists][] = [
  ['fails', () => rejected(503, 25)],
  ['is refused for too many requests', () => rejected(429, 34)],
  ['gets no answer', () => Promise.reject(new TypeError('no route'))],
  ['is no list', () => Response.json({ odd: true })],
  ['names an entry with no id', () => Response.json([{ hash: 'x' }])],
]
test.each(
  FAILED.flatMap(([how, lists]) =>
    HOW.map(([steps, body]) => ({ how, lists, steps, body })),
  ),
)(
  'a list that $how is as one that says nothing, at once: $steps',
  async ({ lists, body }) => {
    const files = { a: {}, b: english }
    const { left, device, rd, asked } = await unlisted(
      useFixture(),
      files,
      () => rd.hooks.set('torrents', lists),
    )
    const play = { ...byItself, ...body }
    expect(await device(play)).toMatchObject({
      status: 200,
      ms: 0,
      url: urlOf('b'),
      failures: { [idOf('a')]: 'file_stalled' },
    })
    expect(left()).toEqual([])
    expect(await device(play)).toMatchObject({ url: urlOf('b') })
    expect(asked).not.toContain('torrents')
  },
)

// The end of the search among the files that name no language (#4864) meets the
// 7.5 s: 9 seconds and six files for the whole play.
test.each(HOW)(
  'a silent list takes its 7.5 s once from the 9 s of the files that name no language, and English plays: %s',
  async (_, body) => {
    const unstated = { name: 'Filme 1080p', language: 'por' }
    const files = { a: unstated, c: unstated, d: unstated, b: english }
    const { left, lists, device } = await unlisted(
      useFixture(),
      files,
      silently,
    )
    let spent = 0
    const failedFiles: string[] = []
    let answer
    for (let asked = 0; asked < 9; asked++) {
      answer = await device({ ...byItself, ...body, failedFiles })
      spent += answer.ms
      if (!answer.advance) break
      failedFiles.push(answer.advance.fileId)
    }
    expect(answer).toMatchObject({ url: urlOf('b') })
    expect(spent).toBe(LIST)
    expect(lists()).toBe(1)
    expect(left()).toEqual([])
  },
)
