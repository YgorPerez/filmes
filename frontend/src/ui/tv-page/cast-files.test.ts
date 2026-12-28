import type { SourceDetail } from '@filmes/finder/source-details'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { CAST_CAPABILITIES, castPlays } from './cast-files'
import { titleSources } from './converted-sources'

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
    { release: 'Filme.1080p.x264.10bit.AAC' },
    { release: 'Filme.1080p.60fps.x264.AAC' },
    { release: 'Filme.1080p.x264.DDP5.1' },
    { release: 'Filme.1080p.x264.AC3' },
    { release: 'Filme.1080p.BluRay.x264.DTS-HD' },
  ])
    expect([more, verdict(more)]).toEqual([more, 'convert'])
  expect(verdict({}, true)).toBe('convert')
})

test('a name that does not say enough is not trusted', () => {
  expect(verdict({ release: 'Filme.1080p.x264' })).toBe('ask')
  expect(verdict({ codec: undefined })).toBe('ask')
  expect(verdict({ resolution: undefined })).toBe('ask')
})

type File = Partial<SourceDetail> & { download?: string; converts?: false }
/** What the Chromecast opens of these files, one after another. */
async function opens(files: File[], converter = 200) {
  const asked: string[] = []
  const sources = titleSources(
    async (action, body) => {
      if (action === 'conversao') {
        const { download } = body as { download: string }
        asked.push(download)
        return { status: converter, body: { download } }
      }
      const { from } = body as { from: number }
      const file = files[from]
      if (!file) return { status: 404, body: { error: 'no_source' } }
      const { download, converts, ...detail } = file
      const next = from + 1
      return {
        status: 200,
        body: {
          url: `file-${next}`,
          next,
          download,
          converts,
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

test('after a converted file that gave nothing the next one has less time, until one plays (#4173)', async () => {
  type Given = {
    patience?: () => number | undefined
    works?: () => void
  }
  const given: Given[] = []
  const sources = titleSources(
    async (action, body) => {
      if (action === 'conversao') return { status: 200, body: {} }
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
        if (action === 'conversao') return { status, body: {} }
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
      if (action === 'conversao') return { status, body: {} }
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
