import { directOrPeerFile } from './debrid-playback'
import { resolveAddon, torrentSources } from './real-debrid'
import { beforeEach, expect, test, vi } from 'vite-plus/test'
import { inMkv } from '../test/direct-http'
import { firstAnswering, forgetDirectLinks } from './direct-probe'
import { playbackFile } from './playback-file'

// Which link plays, and how long it takes, when none of a list says its language
// (#6078). Every mix runs on the same false clock, side by side.

type Outcome =
  /** It opens, and its tracks have her language. */
  | 'answers'
  /** It opens, and its tracks do not come in time. */
  | 'tracks late'
  | 'link late'
  | 'dead'
  /** It answers after that many milliseconds. */
  | `after ${number}`
  /** It opens, and nobody can read its tracks. */
  | 'unreadable'
const OUTCOMES: Outcome[] = ['answers', 'tracks late', 'link late', 'dead']

/** A list like the one of the report: only the server can tell the language. */
const HEIGHTS = [1080, 1080, 1080, 1080, 720, 480]
/** The most a play waited for these six links, all of them silent. */
const MOST_MS = 7000

type Listed = Parameters<typeof firstAnswering>[0][number]
type Asked = Parameters<typeof firstAnswering>[1]

// A public address, so no name is looked up.
const HOST = 'https://93.184.215.14'
const spoken = inMkv('por')
let infos: string[]
let asked: string[]
/** How many requests are open, and the most that ever were. */
let open: { now: number; most: number }

beforeEach(() => {
  forgetDirectLinks()
  infos = []
  asked = []
  open = { now: 0, most: 0 }
  vi.useFakeTimers({
    toFake: [
      'Date',
      'performance',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
    ],
  })
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const stop = new AbortController()
    setTimeout(() => stop.abort(), ms)
    return stop.signal
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation((...line: unknown[]) => {
    infos.push(line.join(' '))
  })
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit) => {
    open.most = Math.max(open.most, ++open.now)
    const over = new AbortController()
    const closes = () => open.now--
    init.signal!.addEventListener('abort', closes, {
      once: true,
      signal: over.signal,
    })
    try {
      return await answer(new URL(input), init)
    } finally {
      if (!init.signal!.aborted) closes()
      over.abort()
    }
  })
  return () => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

const silence = ({ signal }: RequestInit) =>
  new Promise<Response>((_, reject) =>
    signal!.addEventListener('abort', () => reject(signal!.reason as Error)),
  )

const video = { 'content-type': 'video/x-matroska' }

/** What `after-<ms>` says of a head: it comes once that passed. */
async function headOf(outcome: string, init: RequestInit) {
  const wait = Number(/^after-(\d+)$/.exec(outcome)?.[1] ?? 0)
  if (wait)
    await Promise.race([
      silence(init),
      new Promise((resolve) => setTimeout(resolve, wait)),
    ])
  return new Response(null, { headers: video })
}

function tracksOf(outcome: string, init: RequestInit) {
  if (outcome === 'tracks-late') return silence(init)
  if (outcome === 'unreadable')
    return new Response('no tracks', { status: 206 })
  return new Response(spoken, {
    status: 206,
    headers: {
      ...video,
      'content-range': `bytes 0-${spoken.length - 1}/${spoken.length}`,
    },
  })
}

async function answer({ pathname }: URL, init: RequestInit) {
  const [, name, outcome] = pathname.split('/')
  const head = init.method === 'HEAD'
  if (head) asked.push(name!)
  if (outcome === 'dead') return new Response(null, { status: 404 })
  if (outcome === 'link-late') return silence(init)
  return head ? headOf(outcome!, init) : tracksOf(outcome!, init)
}

const listOf = (
  outcomes: readonly Outcome[],
  name = 'one',
  heights: readonly number[] = HEIGHTS,
) =>
  outcomes.map(
    (outcome, i) =>
      ({
        hash: `${name}-${i}`,
        resolution: heights[i],
        audio: [] as string[],
        unstatedAudio: true,
        filename: 'file.mkv',
        direct: {
          url: `${HOST}/${name}-${i}/${outcome.replace(' ', '-')}/file.mkv`,
          showsAddon: () => false,
        },
      }) as unknown as Listed,
  )

/** What plays of `files`, by its place, and when. */
async function plays(files: readonly Listed[], more: Partial<Asked> = {}) {
  const began = Date.now()
  const { file, link } = await firstAnswering(files, {
    language: 'pt-BR',
    ...more,
  } as Asked)
  return { place: link ? files.indexOf(file!) : -1, ms: Date.now() - began }
}

async function played(files: readonly Listed[], more?: Partial<Asked>) {
  const playing = plays(files, more)
  await vi.advanceTimersByTimeAsync(60_000)
  return playing
}

const mixes = Array.from(
  { length: OUTCOMES.length ** HEIGHTS.length },
  (_, n) => HEIGHTS.map((_height, i) => OUTCOMES[Math.floor(n / 4 ** i) % 4]!),
)

/** The best picture that opens: of its files, one that proves the language, or
 * else the first one that nobody could read. */
function bestOf(mix: readonly Outcome[]) {
  const opens = mix.findIndex(
    (one) => one === 'answers' || one === 'tracks late',
  )
  if (opens < 0) return -1
  const proven = mix.findIndex(
    (one, i) => one === 'answers' && HEIGHTS[i] === HEIGHTS[opens],
  )
  return proven < 0 ? opens : proven
}

test('no mix of six silent listings ends below a better file that would have played, nor takes longer than its limit (#6078)', async () => {
  expect(mixes).toHaveLength(4096)
  const playing = Promise.all(
    mixes.map((mix, n) => plays(listOf(mix, String(n)))),
  )
  await vi.advanceTimersByTimeAsync(60_000)
  const all = await playing
  const wrong = all.flatMap(({ place }, n) =>
    place === bestOf(mixes[n]!) ? [] : [{ mix: mixes[n], place }],
  )
  expect(wrong).toEqual([])
  expect(Math.max(...all.map(({ ms }) => ms))).toBeLessThanOrEqual(MOST_MS)
  // The first or the second answers in time: nothing is waited for beyond it.
  const early = all.filter((_, n) => mixes[n]![0] === 'answers')
  expect(Math.max(...early.map(({ ms }) => ms))).toBe(0)
  const second = all.filter(
    (_, n) => mixes[n]![0] !== 'answers' && mixes[n]![1] === 'answers',
  )
  // Half a second alone, and the time that a better one has to come after it.
  expect(Math.max(...second.map(({ ms }) => ms))).toBeLessThanOrEqual(1250)
})

const late3: Outcome[] = ['tracks late', 'link late', 'tracks late']

test('the fourth 1080p plays after three late ones (#6078)', async () => {
  const mix: Outcome[] = [...late3, 'answers', 'answers', 'answers']
  expect(await played(listOf(mix))).toMatchObject({ place: 3 })
})

test('the log says that a link was set aside unasked, and not which (#6078)', async () => {
  // The fifth names her language: the fourth leaves it the place, and plays
  // once that one is dead.
  const mix: Outcome[] = [...late3, 'answers', 'dead', 'answers']
  const files = listOf(mix, 'told', [1080, 1080, 1080, 1080, 1080, 480])
  Object.assign(files[4]!, { audio: ['pt-BR'], unstatedAudio: undefined })
  expect(await played(files)).toMatchObject({ place: 3 })
  expect(infos).toContain(
    'Finder resolver direct set aside unasked enough tried',
  )
  expect(infos.filter((line) => /told-|https?:|file\.mkv/.test(line))).toEqual(
    [],
  )
})

test('the best of the last files at one height plays, and not the last one unproven (#6078)', async () => {
  const heights = [1080, 1080, 1080, 1080, 1080]
  const mix: Outcome[] = ['dead', 'dead', 'dead', 'answers', 'tracks late']
  expect(await played(listOf(mix, 'even', heights))).toMatchObject({ place: 3 })
})

test('a late 1080p plays before a 480p whose listing names her language, and after a 1080p that does (#6078)', async () => {
  for (const [height, place] of [
    [480, 0],
    [1080, 1],
  ] as const) {
    const files = listOf(['tracks late', 'answers'], `at${height}`, [
      1080,
      height,
    ])
    Object.assign(files[1]!, { audio: ['pt-BR'], unstatedAudio: undefined })
    expect(await played(files)).toMatchObject({ place })
  }
})

test('where only proof will do, the better ones have their turn and a late one waits for the lower that proves (#6078)', async () => {
  const last: Outcome[] = [...late3, 'dead', 'dead', 'answers']
  const fourth: Outcome[] = [...late3, 'answers', 'dead', 'answers']
  const rules: [string, Partial<Asked>][] = [
    ['only', { onlyAudio: true }],
    ['original', { verifyOriginal: true }],
    ['picked', { requestedAudio: 'pt-BR', language: 'de' }],
  ]
  for (const [name, rule] of rules) {
    const fallen = await played(listOf(last, `${name}-last`), rule)
    const kept = await played(listOf(fourth, `${name}-fourth`), rule)
    expect({ name, fallen: fallen.place, kept: kept.place }).toEqual({
      name,
      fallen: 5,
      kept: 3,
    })
  }
})

test('a remembered quality is the best one: a late link of it plays before a higher one that proves (#6078)', async () => {
  const files = () => listOf(['tracks late', 'answers'], 'kept', [720, 1080])
  expect(await played(files(), { exactQuality: 720 })).toMatchObject({
    place: 0,
  })
  forgetDirectLinks()
  expect(await played(files())).toMatchObject({ place: 1 })
})

/** `files` with the one at `at` saying `audio`, and "Dual" when it is unsure. */
function saying(files: Listed[], at: number, audio = ['pt-BR'], dual = false) {
  Object.assign(files[at]!, {
    audio,
    unstatedAudio: undefined,
    ...(dual && { saysMulti: true }),
  })
  return files
}

test('the language of the profile that the app asks for is no voice picked by hand: a late 1080p plays before a 480p that proves it (#6078)', async () => {
  const mix = [...HEIGHTS.slice(1).map((): Outcome => 'tracks late'), 'answers']
  const files = (name: string) => listOf(mix as Outcome[], name)
  const requestedAudio = 'pt-BR'
  const plays = async (name: string, more: Partial<Asked>) =>
    (await played(files(name), { requestedAudio, ...more })).place
  expect(await plays('app', {})).toBe(0)
  expect(await plays('picked', { language: 'de' })).toBe(5)
  expect(await plays('only', { onlyAudio: true })).toBe(5)
})

test('a link that nobody can read waits for every lower one that names the language, "Dual" too, and goes before the others (#3778, #6078)', async () => {
  const heights = [1080, 720, 480]
  const later = saying(
    listOf(['unreadable', 'tracks late', 'answers'], 'later', heights),
    2,
  )
  // The 720p opened late: it goes before the 480p, and the MP4 does not.
  expect(await played(later)).toMatchObject({ place: 1 })
  const dual = saying(
    listOf(['unreadable', 'answers'], 'dual', heights),
    1,
    ['pt-BR'],
    true,
  )
  expect(await played(dual)).toMatchObject({ place: 1 })
  const none = listOf(['unreadable', 'answers'], 'none', heights)
  expect(await played(none)).toMatchObject({ place: 0 })
  const gone = saying(
    listOf(['unreadable', 'answers', 'dead'], 'gone', heights),
    2,
  )
  await played(gone.slice(2))
  expect(await played(gone)).toMatchObject({ place: 0 })
})

test('links known to be dead take no turn from the ones that may play (#6078)', async () => {
  const mix: Outcome[] = [
    ...Array.from({ length: 7 }, (): Outcome => 'dead'),
    'answers',
    'answers',
  ]
  const heights = [...Array.from({ length: 8 }, () => 1080), 480]
  const files = listOf(mix, 'rested', heights)
  await played(files.slice(3, 7))
  expect(await played(files)).toMatchObject({ place: 7 })
})

test('of several that nobody could tell, the best one plays (#6078)', async () => {
  const mix: Outcome[] = ['unreadable', 'tracks late', 'unreadable']
  const files = listOf(mix, 'equal', [1080, 1080, 1080])
  expect(await played(files)).toMatchObject({ place: 0 })
})

test('at the end of a list, one set aside that proves the language plays before one that nobody read (#6078)', async () => {
  const mix: Outcome[] = [...late3, 'answers', 'dead']
  const files = saying(
    listOf(
      mix,
      'end',
      HEIGHTS.map(() => 1080),
    ),
    4,
  )
  expect(await played(files)).toMatchObject({ place: 3 })
})

const silent = (count: number, name: string) =>
  listOf(
    Array.from({ length: count }, (): Outcome => 'link late'),
    name,
    Array.from({ length: count }, (_, i) => (i < count / 2 ? 1080 : 720)),
  )
const over = { enough: AbortSignal.abort() }

test('a list of any length keeps its limit, and a lower one that names the language waits for no more than 1 s (#6078)', async () => {
  // Before the links set aside had a turn: 8.5 s, and 12.5 s with the time of the
  // search over.
  for (const count of [12, 30]) {
    const files = silent(count, `long${count}`)
    expect((await played(files)).ms).toBeLessThanOrEqual(9500)
    const late = silent(count, `over${count}`)
    expect((await played(late, over)).ms).toBeLessThanOrEqual(9500)
  }
  const withLast = (name: string) => {
    const [last] = listOf(['answers'], `${name}-last`, [480])
    return saying([...silent(12, name), last!], 12)
  }
  // 3.5 s before.
  const named = await played(withLast('named'))
  expect(named.place).toBe(12)
  expect(named.ms).toBeLessThan(4600)
  // Its time is not theirs any more (#3778).
  expect(await played(withLast('spent'), over)).toEqual({ place: 12, ms: 0 })
})

test('the ones set aside have their turn with the time of the search over, when none names the language (#6078)', async () => {
  const files = listOf(['answers', 'answers'], 'free', [1080, 480])
  expect(await played(files, over)).toMatchObject({ place: 0 })
})

test('a play that rejects each file asks each link once (#6078)', async () => {
  const slow: Outcome[] = ['after 1500', 'answers', 'after 700', 'tracks late']
  const mix = Array.from({ length: 8 }, (_, i) => slow[i % 4]!)
  let files = listOf(mix, 'again', HEIGHTS.concat(480, 480))
  const more = { play: 'p'.repeat(16) }
  const gone: Listed[] = []
  for (;;) {
    const { place } = await played(files, more)
    if (place < 0) break
    gone.push(...files.slice(place, place + 1))
    files = files.filter((_, i) => i !== place)
  }
  expect(asked.toSorted()).toEqual([...new Set(asked)].toSorted())
  expect(gone).toHaveLength(7)
})

test('one play asks for at most nine links that name no language, over all its requests (#6078)', async () => {
  const heights = [...Array.from({ length: 12 }, () => 1080), 480]
  const dead = heights.map((): Outcome => 'dead')
  for (const name of ['first', 'second', 'third'])
    await played(listOf(dead, name, heights), { play: 'p'.repeat(16) })
  expect(asked).toHaveLength(9)
})

test('a better link has 0.75 s to come once one of its height proved the language, and all its time beside a lower one (#6078)', async () => {
  const cases: [Outcome, number, number][] = [
    ['after 1200', 1080, 0],
    ['after 1300', 1080, 1],
    ['after 2400', 720, 0],
  ]
  for (const [first, height, place] of cases) {
    const name = `${first.replace(' ', '-')}-${height}`
    const files = listOf([first, 'answers'], name, [1080, height])
    expect({ first, ...(await played(files)) }).toMatchObject({ first, place })
  }
})

test('the last file she watched keeps all its time: nothing passes it (#2705, #6078)', async () => {
  const files = listOf(['after 2400', 'answers'], 'watched')
  const preferredFile = playbackFile(files[0]!)
  expect(await played(files, { preferredFile })).toMatchObject({ place: 0 })
})

test('no more than four links are asked for at once, whether or not their listings name a language (#5009, #6078)', async () => {
  for (const name of ['unstated', 'stated']) {
    asked.length = 0
    const files = silent(6, name)
    if (name === 'stated') files.forEach((_, i) => saying(files, i))
    const playing = plays(files)
    await vi.advanceTimersByTimeAsync(2400)
    expect(asked).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await playing).toMatchObject({ place: -1 })
  }
})

/** What a client asks for, by how it asks. */
const askedBy = (kind: string): Partial<Asked> => ({
  ...(kind.includes('play') && { play: 'p'.repeat(16) }),
  ...(kind.includes('over') && over),
  ...(kind.includes('app') && { requestedAudio: 'pt-BR' }),
  ...(kind.includes('picked') && { requestedAudio: 'pt-BR', language: 'de' }),
  ...(kind.includes('ahead') && { ahead: { giveUp: () => {} } }),
})

/** The files that play one after the other for a client that rejects each, `pause`
 * after it got it, the time each took, and how often each link was asked for. */
async function session(
  list: string,
  name: string,
  more: Partial<Asked>,
  pause = 0,
) {
  const said = list.split(', ').map((one) => /^(\d+)([USED]) (.+)$/.exec(one)!)
  const files = listOf(
    said.map(([, , , outcome]) => outcome as Outcome),
    name,
    said.map(([, height]) => Number(height)),
  )
  said.forEach(([, , kind], i) => {
    if (kind === 'S') saying(files, i)
    if (kind === 'E') saying(files, i, ['en'])
    if (kind === 'D') Object.assign(files[i]!, { direct: undefined })
  })
  const places: number[] = []
  const times: number[] = []
  let left: Listed[] = files
  for (;;) {
    const began = Date.now()
    const { file } = await firstAnswering(left, {
      language: 'pt-BR',
      ...more,
    } as Asked)
    places.push(file ? files.indexOf(file) : -1)
    times.push(Math.round((Date.now() - began) / 50) * 50)
    if (!file || !more.play) break
    left = left.filter((one) => one !== file)
    await new Promise((resolve) => setTimeout(resolve, pause))
  }
  const heads = files.map(
    ({ hash }) => asked.filter((one) => one === hash).length,
  )
  return {
    places: places.join(' '),
    times: times.join(' '),
    heads: heads.join(''),
  }
}

/** The smallest list that shows each rule: U states no language, S states hers, E
 * another, and D is a file of the debrid. The client rejects each file `pause`
 * milliseconds after it got it. */
const RULES: [
  string,
  string,
  number,
  string,
  Awaited<ReturnType<typeof session>>,
][] = [
  [
    'no file of the debrid is passed to ask for a link behind it',
    'over',
    0,
    '1080U after 700, 720D answers, 720U answers',
    { places: '0', times: '700', heads: '100' },
  ],
  [
    'the ones set aside are asked for together',
    'over',
    0,
    '1080U unreadable, 480U answers',
    { places: '0', times: '0', heads: '11' },
  ],
  [
    'one of the four places is for the file after the ones set aside',
    'over',
    0,
    '1080U link late, 720U link late, 720U link late, 480U link late',
    { places: '-1', times: '3500', heads: '1111' },
  ],
  [
    'a lower one that names the language is no reason to wait',
    'play',
    1000,
    '1080U after 1500, 720U tracks late, 720U after 2200, 720U after 2200, 480S after 2200',
    { places: '0 2 3 1 4 -1', times: '1500 2700 0 0 0 0', heads: '11211' },
  ],
  [
    'one that names it and is asked for already leaves room for the next',
    'picked',
    0,
    '1080S tracks late, 720S answers, 720S link late, 720U unreadable',
    { places: '0', times: '2500', heads: '1111' },
  ],
  [
    'one that names another language is none of the ones set aside',
    'picked',
    0,
    '1080S link late, 1080U link late, 1080U link late, 720S link late, 720S link late, 720U link late, 720U link late, 720E answers, 720U link late',
    { places: '-1', times: '6000', heads: '111111100' },
  ],
  [
    'one still on its way when another plays is not asked for again',
    'play',
    0,
    '1080U after 2200, 1080U after 700',
    { places: '1 0 -1', times: '1950 250 0', heads: '11' },
  ],
  [
    'one that opened already plays with no other request',
    'play',
    0,
    '720U tracks late, 480U tracks late',
    { places: '0 1 -1', times: '2500 500 0', heads: '11' },
  ],
  [
    'one that answered costs nothing and is not set aside',
    'play over',
    1000,
    '1080S tracks late, 1080U after 2200, 480S unreadable',
    { places: '0 1 2 -1', times: '2500 0 0 0', heads: '111' },
  ],
  [
    'one that was silent is asked for again only at its turn',
    'play over',
    1000,
    '1080U answers, 1080U link late, 720S tracks late, 720U link late',
    { places: '2 0 -1', times: '2500 0 3500', heads: '1212' },
  ],
  [
    'one that lost its place is asked for again only at its turn',
    'play over',
    0,
    '1080U after 1500, 1080U answers, 720U after 700, 720U link late, 720U link late',
    { places: '1 0 2 -1', times: '750 750 0 3500', heads: '11122' },
  ],
  [
    'the silent ones of the request before leave their places',
    'play over',
    0,
    '1080U tracks late, 720U link late, 480U after 1500',
    { places: '0 2 -1', times: '1000 2500 0', heads: '122' },
  ],
  [
    'one known to be dead is not asked for beside',
    'play',
    0,
    '1080E after 1500, 1080E tracks late, 1080E link late, 720U dead',
    { places: '0 1 -1', times: '1500 1500 2500', heads: '1131' },
  ],
  [
    'the first five of a play have all their time at the end',
    'play',
    0,
    '1080S answers, 1080U answers, 1080U after 700, 720U after 1500, 480U dead',
    { places: '0 1 2 3 -1', times: '0 0 700 1500 0', heads: '11121' },
  ],
  [
    'one set aside has all its time at the end, as one of the five',
    'over',
    0,
    '1080U link late, 720U link late, 480S link late, 480S link late, 480U link late',
    { places: '-1', times: '5500', heads: '11111' },
  ],
  [
    'the one set aside has no more than its time, last or not',
    'over app',
    0,
    '1080S link late, 1080U link late, 1080U link late, 1080U link late, 1080U link late, 1080U answers, 720U link late, 720U link late, 480S link late',
    { places: '-1', times: '6000', heads: '111110001' },
  ],
  [
    'the time of the ones set aside is one for all of them',
    'play',
    3000,
    '1080U link late, 1080U after 2200, 1080U link late, 1080U link late, 480U link late, 480U link late',
    { places: '1 -1', times: '2700 5000', heads: '112211' },
  ],
  [
    'no more than four are set aside and asked for',
    'play over',
    3000,
    '1080U link late, 1080U dead, 720S after 700, 720U tracks late, 720U tracks late, 720U answers, 480U unreadable',
    { places: '2 3 5 4 6 -1', times: '700 1000 0 0 0 0', heads: '1111111' },
  ],
  [
    'one of the same height is no reason for those set aside to go first',
    'over',
    0,
    '1080S dead, 480U tracks late, 480E after 1500',
    { places: '1', times: '2500', heads: '111' },
  ],
  [
    'the ones set aside go before one in another language',
    'over',
    0,
    '720U after 700, 720E answers, 480U after 2200',
    { places: '0', times: '700', heads: '111' },
  ],
  [
    'one that failed at the end is not asked for again',
    'play over',
    0,
    '1080U link late, 720U link late, 720U link late, 480U answers',
    { places: '3 -1', times: '1000 1500', heads: '1111' },
  ],
  [
    'one asked for already takes no turn from another',
    'play over',
    0,
    '1080U after 1500, 1080U after 1500, 720U after 1500, 720U after 1500, 720U after 1500, 480U after 1500, 480U after 1500',
    {
      places: '0 1 2 6 5 3 4 -1',
      times: '2250 0 0 1000 500 0 1500 0',
      heads: '1111111',
    },
  ],
  [
    'a play that asked for its five asks for no other',
    'ahead',
    0,
    '1080S dead, 1080S dead, 1080U dead, 1080U dead, 1080U dead, 1080U dead, 720U dead, 720U after 2200, 480U dead',
    { places: '-1', times: '0', heads: '111111101' },
  ],
  [
    'the better one that is open has 0.75 s from the proof, asked for before or not',
    'app',
    0,
    '1080U tracks late, 1080U after 2200, 1080U answers',
    { places: '2', times: '1750', heads: '111' },
  ],
  [
    'one that lost its place says nothing of the one that took it',
    'play over',
    0,
    '1080S after 700, 1080U link late, 1080U answers',
    { places: '0 2 -1', times: '700 750 1750', heads: '121' },
  ],
  [
    'one silent before makes room at its turn, and the rest keep their time',
    'play',
    1000,
    '1080S tracks late, 1080U link late, 1080U link late, 1080U link late, 1080U link late, 1080U link late, 1080U tracks late, 720U link late, 720U link late, 480E link late, 480U tracks late',
    { places: '0 6 10 -1', times: '2500 6000 2500 5000', heads: '12223211121' },
  ],
  [
    'one set aside has its turn though the last is dead',
    'play over',
    3000,
    '1080S after 2200, 1080U link late, 1080U dead',
    { places: '0 -1', times: '2200 2500', heads: '121' },
  ],
  [
    'one whose listing names the language plays unread after a better one that nobody can read',
    'app',
    0,
    '1080U unreadable, 720S unreadable',
    { places: '1', times: '0', heads: '11' },
  ],
  [
    'one that failed at the end is not asked for twice',
    'play over',
    0,
    '1080U link late, 1080U link late, 1080U link late, 720D answers, 480U link late, 480D link late, 480U link late',
    { places: '3 5 -1', times: '1000 1000 3500', heads: '1110101' },
  ],
  [
    'the longest list ends at its limit',
    'over',
    0,
    '1080S link late, 1080U link late, 1080U link late, 1080U link late, 1080U link late, 1080U unreadable, 720S link late, 720U link late, 720U link late, 480S link late, 480U link late, 480U link late',
    { places: '-1', times: '9500', heads: '111110100101' },
  ],
  [
    'at the end an open one plays before one that did not answer',
    'over',
    0,
    '480U link late, 480U tracks late, 480U unreadable',
    { places: '1', times: '1000', heads: '111' },
  ],
  [
    'the ones set aside end with the whole',
    'over app',
    0,
    '1080S link late, 1080U link late, 1080U link late, 1080U link late, 1080U link late, 1080U link late, 720S link late, 720U answers, 720U tracks late, 480S link late, 480S link late, 480U link late',
    { places: '7', times: '9500', heads: '111111110110' },
  ],
  [
    'at the end a play asks beside for what is left of its five',
    'play',
    0,
    '1080U dead, 1080U tracks late, 1080U tracks late, 720U link late, 480U dead',
    { places: '1 2 -1', times: '3000 0 2500', heads: '11121' },
  ],
  [
    'at the end the ones left are asked for beside each other',
    'over',
    0,
    '1080U link late, 1080U link late, 1080U link late, 720U link late, 480S link late',
    { places: '-1', times: '6500', heads: '11111' },
  ],
  [
    'the ones asked for beside count among the five of the end',
    'play over',
    0,
    '1080U link late, 1080U link late, 720U link late, 720U link late, 480U link late, 480U link late',
    { places: '-1', times: '6000', heads: '111101' },
  ],
  [
    'one at its turn takes the place of the last one asked for',
    'play',
    1000,
    '1080U link late, 1080U after 1500, 1080U link late, 720U link late, 720U link late, 720U link late, 480S after 1500, 480U tracks late, 480U link late',
    { places: '1 6 7 -1', times: '2500 3500 5000 0', heads: '112221112' },
  ],
  [
    'the last one that may have the language has all its time',
    'play',
    0,
    '1080S after 1500, 1080U dead, 1080U after 1500, 720U after 1500, 480U after 1500, 480U after 1500',
    {
      places: '0 2 3 4 5 -1',
      times: '1500 1500 1500 1500 0 0',
      heads: '112232',
    },
  ],
  [
    'the ones set aside have the time that the dead ones left',
    '',
    0,
    '1080U dead, 1080U dead, 1080U dead, 1080U after 1500, 480U answers',
    { places: '3', times: '1500', heads: '11111' },
  ],
  [
    'and not with one as good open',
    '',
    0,
    '1080U unreadable, 1080U dead, 1080U dead, 1080U after 1500, 480U answers',
    { places: '0', times: '1000', heads: '11111' },
  ],
  [
    'nor with the time of the search over',
    'over',
    0,
    '1080U after 1500, 480U answers',
    { places: '1', times: '1000', heads: '11' },
  ],
  [
    'and one as good that proved it goes first',
    '',
    0,
    '1080U dead, 1080U dead, 1080U dead, 1080U after 1500, 1080U answers, 480U answers',
    { places: '4', times: '750', heads: '111111' },
  ],
  [
    'one that proves it after its time has its turn again before any lower one',
    'over',
    0,
    '1080U after 1500, 720U link late, 480U link late',
    { places: '0', times: '2250', heads: '111' },
  ],
  [
    'past the five of a play, the ones set aside have no more than their time',
    'play',
    1000,
    '1080U answers, 1080E tracks late, 1080U link late, 1080U link late, 1080U link late, 720S link late, 480E link late',
    { places: '0 1 -1', times: '0 2500 3500', heads: '1122121' },
  ],
]

test.each(RULES)('%s (%s, #6078)', async (_, kind, pause, list, expected) => {
  const playing = session(list, 'row', askedBy(kind), pause)
  await vi.advanceTimersByTimeAsync(300_000)
  expect(await playing).toEqual(expected)
  expect(open.most).toBeLessThanOrEqual(4)
})

test('what was passed over is told best first, over the requests of a play, and not in the app, where it proved nothing (#6078)', async () => {
  const heights = [1080, 1080, 1080, 720, 480, 480]
  const mix = heights.map((): Outcome => 'link late')
  for (const kind of ['play over', 'play app']) {
    const files = listOf(mix, kind.replace(' ', '-'), heights)
    for (const at of [3, 5]) Object.assign(files[at]!, { direct: undefined })
    const more = askedBy(kind)
    const told: number[][] = []
    const asksTwice = async () => {
      for (const left of [files, files.filter((_, i) => i !== 3)]) {
        const asking = { language: 'pt-BR', ...more } as Asked
        const { behind } = await firstAnswering(left, asking)
        told.push(behind.map((one) => files.indexOf(one)))
      }
    }
    const asking = asksTwice()
    await vi.advanceTimersByTimeAsync(60_000)
    await asking
    expect(told).toEqual(
      kind === 'play app'
        ? [[], []]
        : [
            [0, 1, 2],
            [0, 1, 2, 4],
          ],
    )
  }
})

test('one set aside behind a file of the debrid is told, and not in the app, where it proved nothing (#6078)', async () => {
  const mix: Outcome[] = ['dead', 'dead', 'dead', 'answers', 'answers']
  for (const [kind, behind] of [
    ['', [3]],
    ['app', []],
  ] as const) {
    const heights = [1080, 1080, 1080, 1080, 1080, 480]
    const files = listOf([...mix, 'answers'], `aside-${kind}`, heights)
    Object.assign(files[4]!, { direct: undefined })
    const asking = { language: 'pt-BR', ...askedBy(kind) } as Asked
    const playing = firstAnswering(files, asking)
    await vi.advanceTimersByTimeAsync(60_000)
    const found = await playing
    expect(files.indexOf(found.file!)).toBe(4)
    expect(found.behind.map((one) => files.indexOf(one))).toEqual(behind)
  }
})

test('of the ones that nobody could tell, one set aside keeps its place (#6078)', async () => {
  const mix: Outcome[] = ['dead', 'dead', 'dead', 'unreadable', 'unreadable']
  const heights = [1080, 1080, 1080, 1080, 1080, 480]
  const files = listOf([...mix, 'dead'], 'place', heights)
  saying(files, 4, ['en'], true)
  expect(await played(files, askedBy('app'))).toMatchObject({ place: 3 })
})

test('a listing that has to be checked is no proof: the ones set aside still have their turn (#6078)', async () => {
  const files = listOf(['answers', 'answers'], 'claims', [1080, 480])
  Object.assign(files[1]!, { audio: ['pt-BR'] })
  const more = { ...over, verifyOriginal: true }
  expect(await played(files, more)).toMatchObject({ place: 0 })
})

test('what a link answered serves its play for five minutes (#6078)', async () => {
  const files = listOf(['answers'], 'old')
  const more = { play: 'p'.repeat(16) }
  for (const [wait, times] of [
    [0, 1],
    [3 * 60_000, 1],
    [6 * 60_000, 2],
  ] as const) {
    await vi.advanceTimersByTimeAsync(wait)
    expect(await played(files, more)).toMatchObject({ place: 0 })
    expect(asked).toHaveLength(times)
  }
})

test('nothing more is asked for once whoever asked is gone (#6078)', async () => {
  const leaves = new AbortController()
  const files = silent(6, 'left')
  const playing = plays(files, { signal: leaves.signal, play: 'p'.repeat(16) })
  const ended = playing.catch((error: unknown) => error)
  await vi.advanceTimersByTimeAsync(2400)
  leaves.abort(new Error('gone'))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await ended).toEqual(new Error('gone'))
  expect(asked).toHaveLength(4)
})

test('with the last dead already, the ones set aside still have their turn in the app (#6078)', async () => {
  const mix: Outcome[] = ['dead', 'dead', 'dead', 'answers', 'dead']
  const files = saying(listOf(mix, 'rests', [1080, 1080, 1080, 1080, 480]), 4)
  await played(files.slice(4))
  expect(await played(files, askedBy('app'))).toMatchObject({ place: 3 })
})

test('a late link whose picture the device cannot decode does not go before a lower one (#5014, #6078)', async () => {
  const files = saying(
    listOf(['tracks late', 'answers'], 'deep', [1080, 480]),
    1,
  )
  Object.assign(files[0]!, { codec: 'HEVC', hdr: ['HDR10'] })
  const more = {
    capabilities: {
      skipUnplayable: true as const,
      video: ['H.264', 'HEVC'],
      tenBits: [],
    },
  }
  expect(await played(files, more)).toMatchObject({ place: 1 })
})

/** Two requests of one play for the same files, the second `after` a while. */
async function twoOf(
  files: readonly Listed[],
  after: number,
  signal?: AbortSignal,
) {
  const play = 'p'.repeat(16)
  const first = plays(files, { play, signal }).catch((error: unknown) => error)
  await vi.advanceTimersByTimeAsync(after)
  const second = plays(files, { play }).catch((error: unknown) => error)
  return { first, second }
}

test('a request that is gone stops no link that another of its play waits for (#6078)', async () => {
  const files = listOf(
    ['after 1500', 'after 1600', 'answers'],
    'shared',
    [1080, 1080, 480],
  )
  const leaves = new AbortController()
  const { first, second } = await twoOf(files, 300, leaves.signal)
  await vi.advanceTimersByTimeAsync(300)
  const left = Date.now()
  leaves.abort(new Error('gone'))
  // It ends at once, and does not wait for what the other goes on with.
  expect(await first).toEqual(new Error('gone'))
  expect(Date.now()).toBe(left)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await second).toEqual({ place: 0, ms: 1200 })
  expect(asked.filter((name) => name === 'shared-0')).toHaveLength(1)
})

test('a request that needs a place takes none from a link that another of its play waits for (#5009, #6078)', async () => {
  const files = silent(4, 'taken').concat(
    listOf(['answers'], 'taken-last', [1080]),
  )
  files.forEach((_, i) => saying(files, i))
  const { first, second } = await twoOf(files, 100)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await first).toMatchObject({ place: 4 })
  expect(await second).toMatchObject({ place: 4 })
  expect(open.most).toBe(4)
})

test('with the four places taken by another request of its play, one waits for a place (#5009, #6078)', async () => {
  const theirs = silent(4, 'theirs')
  theirs.forEach((_, i) => saying(theirs, i))
  const play = 'p'.repeat(16)
  const first = plays(theirs, { play })
  await vi.advanceTimersByTimeAsync(1600)
  expect(open.now).toBe(4)
  const [hers] = listOf(['answers'], 'hers')
  const second = plays([hers!], { play })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await first).toMatchObject({ place: -1 })
  // The first of theirs is over at 2.5 s.
  expect(await second).toEqual({ place: 0, ms: 900 })
  expect(open.most).toBe(4)
})

test('one that waits for a place is not asked for once its request is gone (#6078)', async () => {
  const play = 'p'.repeat(16)
  const theirs = silent(4, 'busy')
  theirs.forEach((_, i) => saying(theirs, i))
  void plays(theirs, { play })
  await vi.advanceTimersByTimeAsync(1600)
  const leaves = new AbortController()
  const hers = plays(listOf(['answers'], 'waiting'), {
    play,
    signal: leaves.signal,
  }).catch((error: unknown) => error)
  await vi.advanceTimersByTimeAsync(100)
  leaves.abort(new Error('gone'))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await hers).toEqual(new Error('gone'))
  expect(asked).not.toContain('waiting-0')
})

test('a request of no play stops what it leaves on its way, and one of a play does not (#6078)', async () => {
  for (const [more, left] of [
    [{}, 0],
    [{ play: 'p'.repeat(16) }, 1],
  ] as const) {
    const files = listOf(['after 700', 'link late'], `ends-${left}`)
    const playing = plays(files, more)
    await vi.advanceTimersByTimeAsync(800)
    expect(await playing).toEqual({ place: 0, ms: 700 })
    expect(open.now).toBe(left)
  }
})

function preparedLinks(
  outcomes: Outcome[],
  width: 1 | 2 | 3,
  signal?: AbortSignal,
  customize?: (files: Listed[]) => void,
) {
  const files = listOf(outcomes).map((file, index) => ({
    ...file,
    addons: ['links'],
    resolution: 1080,
    seeds: 10 - index,
  }))
  customize?.(files)
  const samples: unknown[] = []
  const play = resolveAddon(
    { film: 'tt0063350', from: 0 },
    [],
    {
      language: 'pt-BR',
      original: ['pt-BR'],
      pressed: true,
      signal,
      preparationWidth: width,
      onPreparation: (sample) => samples.push(sample),
    },
    async () => null,
    [{ name: 'links', streams: async () => files }],
  )
  return { play, samples }
}

test('a third prepared link starts immediately while two stay silent', async () => {
  const { play, samples } = preparedLinks(
    ['link late', 'link late', 'answers'],
    3,
  )
  await vi.advanceTimersByTimeAsync(0)
  expect(asked).toEqual(['one-0', 'one-1', 'one-2'])
  expect(await play).toMatchObject({ next: 3 })
  expect(open).toEqual({ now: 0, most: 3 })
  expect(samples).toEqual([
    { width: 3, peak: 3, started: 3, elapsedMs: 0, outcome: 'ready' },
  ])
})

test.each([1, 2, 3] as const)(
  'preparation width %i refills refusals and reports only anonymous work',
  async (width) => {
    const { play, samples } = preparedLinks(
      ['dead', 'after 30', 'after 50'],
      width,
    )
    await vi.advanceTimersByTimeAsync(30)
    expect(await play).toMatchObject({ next: 2 })
    expect(open.now).toBe(0)
    expect(samples).toEqual([
      {
        width,
        peak: width,
        started: width === 1 ? 2 : 3,
        elapsedMs: 30,
        outcome: 'ready',
      },
    ])
  },
)

test('the earlier ready link wins in reverse completion order', async () => {
  const { play } = preparedLinks(['after 90', 'after 20'], 2)
  await vi.advanceTimersByTimeAsync(20)
  expect(await play).toMatchObject({ next: 2 })
  expect(open.now).toBe(0)
})

test('cancelling preparation leaves no work and no stale winner', async () => {
  const stop = new AbortController()
  const { play, samples } = preparedLinks(
    ['after 90', 'after 20', 'answers'],
    2,
    stop.signal,
  )
  await vi.advanceTimersByTimeAsync(10)
  stop.abort()
  await vi.advanceTimersByTimeAsync(100)
  expect(await play).toMatchObject({ error: 'provider_unavailable' })
  expect(samples).toEqual([
    { width: 2, peak: 2, started: 2, elapsedMs: 10, outcome: 'cancelled' },
  ])
  expect(asked).toEqual(['one-0', 'one-1'])
  expect(open.now).toBe(0)
})

test('equally ranked links prefer independent origins and retain original rank on simultaneous success', async () => {
  const { play } = preparedLinks(
    ['answers', 'answers', 'answers'],
    2,
    undefined,
    (files) => {
      files[2]!.direct!.url = 'https://93.184.215.15/one-2/answers/file.mkv'
    },
  )
  await vi.advanceTimersByTimeAsync(0)
  expect(asked).toEqual(['one-0', 'one-2'])
  expect(await play).toMatchObject({ next: 1 })
})

test('720p waits for a higher option to fail, while ready 1080p does not wait for UHD', async () => {
  const { play } = preparedLinks(
    ['link late', 'after 5', 'answers'],
    3,
    undefined,
    (files) => {
      files[0]!.resolution = 2160
      files[2]!.resolution = 720
    },
  )
  await vi.advanceTimersByTimeAsync(5)
  expect(asked).toEqual(['one-0', 'one-1'])
  expect(await play).toMatchObject({ resolution: 1080 })
})

test('a direct link beats silent inventory without opening a debrid download', async () => {
  const hash = '4'.repeat(40)
  const requests: string[] = []
  const direct = listOf(['answers'])[0]!
  const controller = new AbortController()
  const fetchLink = globalThis.fetch
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (url.host !== 'api.real-debrid.com') return fetchLink(input, init)
    requests.push(url.pathname)
    if (url.pathname.endsWith('/torrents'))
      return Response.json([{ hash, id: 'held', status: 'downloaded' }])
    init.signal!.addEventListener('abort', () => controller.abort())
    return silence(init)
  })
  const answer = await resolveAddon(
    { film: 'tt0063350', from: 0 },
    'mixed',
    {
      language: 'pt-BR',
      original: ['pt-BR'],
      pressed: true,
      preparationWidth: 2,
    },
    async () => null,
    [
      {
        name: 'mixed',
        streams: async () => [
          {
            hash,
            index: 0,
            audio: ['pt-BR'],
            resolution: 1080,
            addons: ['mixed'],
          },
          { ...direct, addons: ['mixed'] },
        ],
      },
    ],
  )
  expect(answer).toMatchObject({ link: { url: direct.direct!.url } })
  expect(requests).toEqual([
    '/rest/1.0/torrents',
    '/rest/1.0/torrents/info/held',
  ])
  expect(controller.signal.aborted).toBe(true)
})

test('without a debrid account, the same environment width starts the ready original', async () => {
  vi.stubEnv('FILMES_PREPARATION_WIDTH', '2')
  try {
    const files = listOf(['link late', 'answers']).map((file) => ({
      ...file,
      addons: ['links'],
    }))
    const options = {
      language: 'pt-BR',
      original: ['pt-BR'],
      pressed: true as const,
    }
    const { choices } = await torrentSources(
      { film: 'tt0063350', from: 0 },
      options,
      [{ name: 'links', streams: async () => files }],
    )
    if (!choices) throw new Error('No direct candidates')
    const play = directOrPeerFile(choices, options)
    await vi.advanceTimersByTimeAsync(0)
    expect(await play).toMatchObject({ linked: { next: 2 } })
    expect(open).toEqual({ now: 0, most: 2 })
  } finally {
    vi.unstubAllEnvs()
  }
})

test('a denied grant starts no preparation', async () => {
  const denied = new Response(null, { status: 403 })
  const files = listOf(['answers', 'answers']).map((file) => ({
    ...file,
    addons: ['links'],
  }))
  const result = await resolveAddon(
    { film: 'tt0063350', from: 0 },
    [],
    {
      language: 'pt-BR',
      original: ['pt-BR'],
      preparationWidth: 2,
      pressed: true,
    },
    async () => denied,
    [{ name: 'links', streams: async () => files }],
  )
  expect(result).toBe(denied)
  expect(asked).toEqual([])
})
