import type { SourceDetail } from '@filmes/finder/source-details'
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { CAST_CAPABILITIES, castPlays } from './cast-files'
import { type Judge, titleSources } from './converted-sources'
import { QualitySearch } from './quality-search'
import type { Asking } from './site'
import type { HeldQuality } from './sources'
import { whyNot, readMessages } from './words'
import type { Troubles } from './trouble'

beforeEach(() => {
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
})

const plain = {
  resolution: 1080,
  codec: 'H.264',
  release: 'Filme.2020.1080p.WEB.H264.AAC2.0',
  channels: '2.0',
} satisfies Partial<SourceDetail>
const verdict = (more: Partial<SourceDetail>, packed = false) =>
  castPlays(
    { converts: { never: false, packed, original: [] } },
    { ...plain, ...more },
  )

test('only H.264 up to 1080p with AAC in stereo plays as it is', () => {
  expect(verdict({})).toBe('plays')
  expect(verdict({ resolution: 720, channels: undefined })).toBe('plays')
  for (const more of [
    { resolution: 2160 },
    { codec: 'HEVC' },
    { codec: 'AV1' },
    { hdr: ['HDR10'] },
    { channels: '5.1' },
    { audioCodec: 'DTS' },
    { audioCodec: 'Opus' },
    { release: 'Film.H264.AAC.mkv' },
    { release: 'Film.H264.AAC.webm' },
    { release: 'Filme.1080p.x264.10bit.AAC' },
    { release: 'Filme.1080p.60fps.x264.AAC' },
    { release: 'Filme.1080p.x264.DDP5.1' },
    { release: 'Filme.1080p.x264.AC3' },
    { release: 'Filme.1080p.BluRay.x264.DTS-HD' },
  ])
    expect([more, verdict(more)]).toEqual([more, 'convert'])
  expect(verdict({}, true)).toBe('convert')
  expect(verdict({ release: 'Film', audioCodec: 'AAC' })).toBe('plays')
})

test('a name that does not say enough is not trusted', () => {
  expect(verdict({ release: 'Filme.1080p.x264' })).toBe('ask')
  expect(verdict({ codec: undefined })).toBe('ask')
  expect(verdict({ resolution: undefined })).toBe('ask')
})

type File = Partial<SourceDetail> & {
  download?: string
  converts?: false
  converterDown?: true
}
/** What the Chromecast opens of these files, one after another. */
async function opens(files: File[], converter = 200) {
  const asked: string[] = []
  const sources = titleSources(
    async (action, body) => {
      if (action === 'conversao') {
        const { download } = body as { download: string }
        asked.push(download)
        return { status: converter, body: { download, audio: [] } }
      }
      const { from } = body as { from: number }
      const file = files[from]
      if (!file) return { status: 404, body: { error: 'no_source' } }
      const { download, converts, converterDown, ...detail } = file
      const next = from + 1
      return {
        status: 200,
        body: {
          url: `file-${next}`,
          next,
          download,
          converts,
          converterDown,
          sourceDetails: [{ next, ...detail }],
        },
      }
    },
    { audio: 'pt-BR', fallback: 'en', capabilities: CAST_CAPABILITIES },
    async () => () => ({
      start: () => undefined,
      stop: () => undefined,
      voices: {
        names: [],
        on: () => 0,
        language: () => 'pt',
        hear: () => undefined,
      },
    }),
    castPlays,
  )
  const played: string[] = []
  for (;;) {
    const found = await sources.next()
    if ('error' in found) return { played, asked, error: found.error }
    played.push(found.film ? `converted ${found.url}` : found.url)
  }
}

test('a file outside of it goes to the converted version, and not to the player first', async () => {
  const hevc = { ...plain, codec: 'HEVC', download: 'a' }
  expect(await opens([hevc, { ...plain, download: 'b' }])).toMatchObject({
    // The one that did play is there converted too, in case it did not open.
    played: ['converted file-1', 'file-2', 'converted file-2'],
    asked: ['a', 'b'],
  })
})

test('where nothing converts, one that may play is tried and one that cannot is not', async () => {
  const unsaid = { ...plain, release: 'Filme.1080p.x264' }
  const never = { converts: false as const }
  expect(
    await opens([
      { ...plain, codec: 'HEVC', ...never },
      { ...unsaid, ...never },
    ]),
  ).toEqual({ played: ['file-2'], asked: [], error: 'no_conversion' })
})

test('a converter that is down is left alone, and what plays by itself still does', async () => {
  const hevc = { ...plain, codec: 'HEVC' }
  const files = ['a', 'b', 'c', 'd'].map((download) => ({ ...hevc, download }))
  const { played, asked } = await opens([...files, plain], 503)
  expect(asked).toEqual(['a', 'b', 'c'])
  expect(played).toEqual(['file-5'])
})

test('a file whose name does not say enough opens as it is once nothing converted plays', async () => {
  const unsaid = { ...plain, release: 'Filme.1080p.x264' }
  const hevc = { ...plain, codec: 'HEVC' }
  // The converter is out.
  expect(
    await opens(
      [
        { ...unsaid, download: 'a' },
        { ...hevc, download: 'b' },
      ],
      503,
    ),
  ).toEqual({ played: ['file-1'], asked: ['a', 'b'], error: 'conversion' })
  // Three were tried before it.
  const three = ['a', 'b', 'c'].map((download) => ({ ...hevc, download }))
  expect(
    await opens([...three, { ...unsaid, download: 'd' }, plain], 503),
  ).toEqual({
    played: ['file-5', 'file-4'],
    asked: ['a', 'b', 'c'],
    error: 'conversion',
  })
  // Its converted version came, and the player did not open it.
  expect(await opens([{ ...unsaid, download: 'a' }])).toMatchObject({
    played: ['converted file-1', 'file-1'],
  })
})

test('with the converter known to be down, a file that may open is tried before it, and converted only after (#4917)', async () => {
  const vague = { ...plain, release: 'Filme.1080p', download: 'vague' }
  expect(await opens([{ ...vague, converterDown: true }])).toMatchObject({
    played: ['file-1', 'converted file-1'],
  })
})

test('after a converted file that gave nothing the next one has less time, until one plays (#4173)', async () => {
  type Given = {
    patience?: () => number | undefined
    works?: () => void
  }
  const given: Given[] = []
  const sources = titleSources(
    async (action, body) => {
      if (action === 'conversao') return { status: 200, body: { audio: [] } }
      const next = (body as { from: number }).from + 1
      const detail = { ...plain, next, codec: 'HEVC' }
      return {
        status: 200,
        body: { url: 'file', next, download: 'a', sourceDetails: [detail] },
      }
    },
    { audio: 'pt-BR', fallback: 'en', capabilities: CAST_CAPABILITIES },
    async () => (_, more) => {
      given.push(more)
      return {
        start: () => undefined,
        stop: () => undefined,
        voices: {
          names: [],
          on: () => 0,
          language: () => 'pt',
          hear: () => undefined,
        },
      }
    },
    castPlays,
  )
  const waits = () => given.at(-1)!.patience!()
  await sources.next()
  expect(waits()).toBeUndefined()
  await sources.next()
  expect(waits()).toBe(8000)
  given.at(-1)!.works!()
  expect(waits()).toBeUndefined()
  await sources.next()
  expect(waits()).toBeUndefined()
})

test('automatic recovery skips a new link to the same failed conversion and an incompatible file', async () => {
  const first = { ...plain, fileId: 'a', codec: 'HEVC', download: 'first' }
  expect(
    await opens([
      first,
      { ...plain, fileId: 'a', download: 'alias' },
      { ...plain, fileId: 'b', unplayable: true },
      { ...plain, fileId: 'c' },
    ]),
  ).toMatchObject({
    played: ['converted file-1', 'file-4'],
    asked: ['first'],
  })
})

test.each([451, 503])(
  'a manual alias respects a conversion refusal but can retry a transient failure (%i)',
  async (status) => {
    const alias = { ...plain, next: 2, fileId: 'a' }
    const sources = titleSources(
      async (action, body) => {
        if (action === 'conversao') return { status, body: { audio: [] } }
        const { manual, from, failedFiles } = body as {
          manual?: boolean
          from: number
          failedFiles?: string[]
        }
        if (manual)
          return {
            status: 200,
            body: {
              url: 'alias',
              fileId: 'a',
              next: 2,
              sourceDetails: [alias],
            },
          }
        if (from !== 0) return { status: 404, body: { error: 'no_source' } }
        return {
          status: 200,
          body: {
            url: 'first',
            fileId: failedFiles && 'a',
            next: 1,
            download: 'converted',
            sourceDetails: [{ ...plain, next: 1, codec: 'HEVC' }, alias],
          },
        }
      },
      { audio: 'en', fallback: 'pt', capabilities: CAST_CAPABILITIES },
      undefined,
      castPlays,
    )
    expect(await sources.next()).toMatchObject({ error: 'conversion' })
    const picked = await sources.pick(alias, undefined, new AbortController())
    expect(typeof picked === 'object' ? picked.url : picked).toBe(
      status === 451 ? 'file_restricted' : 'alias',
    )
  },
)

// A slow file did not open: it is not one the queue already gave (#4669).
test('another row of a file the debrid was slow with has its turn', async () => {
  const rows = ['a', 'b', 'a'].map((fileId, index) => ({
    ...plain,
    fileId,
    next: index + 1,
  }))
  const sources = titleSources(
    async (_, body) => {
      const { from } = body as { from: number }
      // The first one was too slow, and the second one opened.
      const file = rows[from || 1]
      if (!file) return { status: 404, body: { error: 'no_source' } }
      return {
        status: 200,
        body: {
          url: `file-${file.next}`,
          fileId: file.fileId,
          next: file.next,
          sourceDetails: rows,
          ...(!from && { failures: { a: 'file_stalled' } }),
        },
      }
    },
    { audio: 'en', fallback: 'pt', capabilities: CAST_CAPABILITIES },
    undefined,
    castPlays,
  )
  expect(await sources.next()).toMatchObject({ url: 'file-2' })
  expect(await sources.next()).toMatchObject({ url: 'file-3' })
  expect(await sources.next()).toMatchObject({ error: 'no_source', tried: 2 })
})

test('a file whose conversion went silent is asked again when she picks it by hand', async () => {
  const detail = { ...plain, next: 1, fileId: 'a', codec: 'HEVC' }
  let status = 503
  const sources = titleSources(
    async (action, body) => {
      if (action === 'conversao') return { status, body: { audio: [] } }
      if ((body as { from: number }).from)
        return { status: 404, body: { error: 'no_source' } }
      return {
        status: 200,
        body: {
          url: 'film',
          fileId: 'a',
          next: 1,
          download: 'converted',
          sourceDetails: [detail],
        },
      }
    },
    { audio: 'en', fallback: 'pt', capabilities: CAST_CAPABILITIES },
    async () => () => ({
      start: () => undefined,
      stop: () => undefined,
      voices: {
        names: [],
        on: () => 0,
        language: () => 'en',
        hear: () => undefined,
      },
    }),
    castPlays,
  )
  const picks = () => sources.pick(detail, undefined, new AbortController())
  expect(await sources.next()).toMatchObject({ error: 'conversion' })
  expect(await picks()).toBeUndefined()
  status = 200
  expect(await picks()).toMatchObject({ url: 'film' })
})

/** A film from the converter, and what the page counts of it (#4758). */
async function converting(
  files: File[],
  cast = true,
  judge: Judge = cast ? castPlays : () => 'convert',
  held?: HeldQuality,
) {
  const counts: object[] = []
  const told: { trouble?: string }[] = []
  const stop = vi.fn<() => void>()
  let isMute = false
  let heard: Parameters<ReturnType<typeof filmOf>>[1] | undefined
  function filmOf() {
    return (_: object, given: { works?: () => void; trouble: Troubles }) => {
      heard = given
      return {
        start: (
          _video: HTMLVideoElement,
          _at: number,
          lost: (reason: string) => void,
        ) => void (ends = lost),
        stop,
        voices: {
          names: [],
          on: () => 0,
          language: () => 'en',
          hear: () => undefined,
        },
      }
    }
  }
  let ends: (reason: string) => void = () => {}
  const answer: Asking = async (action, body) => {
    if (action === 'desfecho') {
      const { conversion } = body as { conversion?: object }
      if (conversion) counts.push(conversion)
      else told.push(body)
      // A lost count.
      return null
    }
    if (action === 'conversao') return { status: 200, body: { audio: [] } }
    const { from, failedFiles = [] } = body as {
      from: number
      failedFiles?: string[]
    }
    const at = files.findIndex(
      ({ fileId = '' }, index) =>
        index >= from && !failedFiles.includes(fileId),
    )
    const file = files[at]
    if (!file) return { status: 404, body: { error: 'no_source' } }
    const { download, ...detail } = file
    const next = at + 1
    return {
      status: 200,
      body: {
        url: 'f',
        fileId: detail.fileId,
        next,
        download,
        sourceDetails: [{ next, ...detail }],
      },
    }
  }
  const sources = titleSources(
    (...asked) => {
      if (isMute) throw new TypeError()
      return answer(...asked)
    },
    {
      audio: 'en',
      fallback: 'en',
      capabilities: cast ? CAST_CAPABILITIES : {},
      held,
    },
    async () => filmOf(),
    judge,
  )
  const lost = vi.fn<(reason: string) => void>()
  const video = { error: null } as HTMLVideoElement
  /** Opens the next film, past the files that did not open as they are. */
  async function opens() {
    let found = await sources.next()
    while (!('error' in found) && !found.film) found = await sources.next()
    if ('error' in found) throw new Error('Expected a film')
    found.film!.start(video, 0, lost)
    return found
  }
  const first = await opens()
  const firstTrouble = heard!.trouble
  return {
    counts,
    told,
    stop,
    mute: () => void (isMute = true),
    sources,
    first,
    firstTrouble,
    opens,
    again: () => first.film!.start(video, 0, lost),
    lost,
    works: () => heard!.works!(),
    trouble: (...said: Parameters<Troubles>) => heard!.trouble(...said),
    lose: () => ends('media_stalled'),
    beside: () => sources.beside!(first, new AbortController()),
  }
}
const hevc = { ...plain, codec: 'HEVC', audio: ['en'], download: 'a' }

test.each([
  [{ status: 451 }, 'recusou este arquivo'],
  [{ reason: 'no_answer' }, 'demorou demais'],
  [{ reason: 'type_error' }, 'Confira a conexão'],
] as const)(
  'the TV explains a failed conversion (%j) without claiming an outage',
  async (cause, text) => {
    const film = await converting([hevc])
    film.trouble('first_byte', cause)
    film.lose()
    const last = await film.sources.next()
    if (!('error' in last)) throw new Error('Expected a failure')
    const words = whyNot(last, readMessages, { episode: false })
    expect(words).toContain(text)
    expect(words).not.toContain('fora do ar')
  },
)

test('a converted film that recovers leaves no old diagnosis on the next failure', async () => {
  const film = await converting([hevc, { ...hevc, download: 'second' }])
  film.trouble('first_byte', { reason: 'no_answer' })
  film.lose()
  await film.opens()
  film.works()
  film.firstTrouble('first_byte', { reason: 'no_answer' })
  film.lose()
  const last = await film.sources.next()
  expect(last).toMatchObject({ error: 'conversion' })
  expect(last).not.toHaveProperty('conversionMessage')
})

test('a conversion counts the time to its first film, once (#4758)', async () => {
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  const { counts, works, first } = await converting([hevc])
  await vi.advanceTimersByTimeAsync(9000)
  works()
  works()
  first.film!.stop()
  expect(counts).toEqual([
    { mode: 'cast', ended: 'answered', ms: 9000, wait: 20, waiting: false },
  ])
  const browser = await converting([hevc], false)
  browser.works()
  expect(browser.counts).toMatchObject([{ mode: 'browser' }])
})

test.each([
  ['silent', { reason: 'no_answer' }],
  ['refused', { status: 503 }],
  ['failed', { reason: 'empty' }],
] as const)(
  'a conversion that ends %s says so, and the player goes on',
  async (ended, why) => {
    const { counts, trouble, lose, lost, first } = await converting([hevc])
    trouble('first_byte', why)
    trouble('converted_film', { reason: 'error' })
    lose()
    first.film!.stop()
    // Why it is lost tells a slow file from one that broke (#4669).
    expect(lost.mock.calls).toEqual([['media_stalled']])
    expect(counts).toMatchObject([{ ended }])
  },
)

test('a film she left is told from one that another file replaced', async () => {
  const left = await converting([hevc])
  left.first.film!.stop()
  expect(left.counts).toMatchObject([{ ended: 'left' }])
  const direct = { ...plain, audio: ['en'] }
  const beaten = await converting([hevc, direct])
  const winner = await beaten.beside()
  beaten.sources.take!(winner!)
  beaten.first.film!.stop()
  expect(beaten.counts).toMatchObject([{ ended: 'replaced', waiting: false }])
})

test('a piece that was not asked for again counts nothing', async () => {
  const { counts, trouble, lose, lost } = await converting([hevc])
  trouble('converted_film', { reason: 'error' })
  lose()
  expect(lost).toHaveBeenCalledOnce()
  expect(counts).toEqual([])
})

test.each([
  ['the same voice', { ...hevc, download: 'b' }, true],
  [
    'one of two voices',
    { ...hevc, download: 'b', audio: ['pt', 'en'], ambiguousAudio: true },
    true,
  ],
  [
    'an assumed voice',
    { ...hevc, download: 'b', ambiguousAudio: true, assumedAudio: true },
    false,
  ],
  ['another voice', { ...hevc, download: 'b', audio: ['fr'] }, false],
  ['the same download', hevc, false],
  ['no converted version', { ...hevc, download: undefined }, false],
  ['a camera', { ...hevc, download: 'b', camera: true }, false],
  ['a direct file', { ...plain, download: 'b', audio: ['en'] }, false],
])(
  'a copy waits only when the converter could give it: %s',
  async (_, next, waiting) => {
    const { counts, beside, works } = await converting([hevc, next as File])
    await beside()
    works()
    expect(counts).toMatchObject([{ waiting }])
  },
)

test('a file that did not open as it is waits for the converter too', async () => {
  const file = { ...plain, audio: ['en'] }
  const files = [
    { ...file, download: 'a' },
    { ...file, download: 'b' },
  ]
  const { counts, works } = await converting(files, false, () => 'plays')
  works()
  expect(counts).toMatchObject([{ waiting: true }])
})

test('the wait that a conversion had is counted with it', async () => {
  const { counts, trouble, lose, opens } = await converting([
    hevc,
    { ...hevc, download: 'b' },
  ])
  trouble('first_byte', { reason: 'no_answer' })
  lose()
  await opens()
  trouble('first_byte', { reason: 'no_answer' })
  lose()
  expect(counts).toMatchObject([{ wait: 20 }, { wait: 8 }])
})

test('past eight files of a quality she picked, each conversion is counted once, also when she picks one of them again', async () => {
  const files = Array.from({ length: 10 }, (_, at) => ({
    ...hevc,
    fileId: `file-${at}`,
    download: `download-${at}`,
  }))
  const held = { quality: 720, failed: [], search: new QualitySearch() }
  const film = await converting(files, true, castPlays, held)
  const goesSilent = () => {
    film.trouble('first_byte', { reason: 'no_answer' })
    film.lose()
  }
  goesSilent()
  for (const _ of files.slice(1)) {
    await film.opens()
    goesSilent()
  }
  const waits = [20, ...files.slice(1).map(() => 8)]
  expect(film.counts).toMatchObject(
    waits.map((wait) => ({ ended: 'silent', wait })),
  )
  const detail = { ...plain, ...files[3], next: 4 }
  const again = await film.sources.pick(
    detail,
    undefined,
    new AbortController(),
  )
  if (typeof again !== 'object') throw new Error('Expected a film')
  again.film!.start({ error: null } as HTMLVideoElement, 0, () => undefined)
  film.works()
  expect(film.counts).toHaveLength(10)
})

test.each([
  [19_000, 'left'],
  [20_000, 'silent'],
])('a film stopped after %i ms with nothing is %s', async (ms, ended) => {
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  const { counts, first } = await converting([hevc])
  await vi.advanceTimersByTimeAsync(ms)
  first.film!.stop()
  expect(counts).toMatchObject([{ ended, ms }])
})

test('a film started again counts only what it asked for', async () => {
  const { counts, trouble, lose, again } = await converting([hevc])
  trouble('first_byte', { reason: 'no_answer' })
  lose()
  again()
  lose()
  expect(counts).toHaveLength(1)
})

test.each(['lost', 'stop', 'works'] as const)(
  'a count that breaks never reaches the film: %s',
  async (moment) => {
    for (const isMute of [false, true]) {
      const film = await converting([hevc, { ...hevc, download: 'b' }])
      await film.beside()
      film.first.film!.voices.language = () => {
        throw new TypeError()
      }
      const { lose, works, lost, stop } = film
      if (moment === 'lost') film.trouble('first_byte', { reason: 'empty' })
      const act = { lost: lose, works, stop: () => film.first.film!.stop() }
      if (isMute) film.mute()
      expect(act[moment]).not.toThrow()
      await Promise.resolve()
      expect(lost).toHaveBeenCalledTimes(moment === 'lost' ? 1 : 0)
      expect(stop).toHaveBeenCalledTimes(moment === 'stop' ? 1 : 0)
      expect(film.counts).toEqual([])
      const broke = { trouble: 'conversion_count', reason: 'type_error' }
      expect(
        film.told.filter((said) => said.trouble === broke.trouble),
      ).toEqual(isMute ? [] : [broke])
    }
  },
)
