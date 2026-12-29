// The list of a quality she picked (#4669), which the page of a TV's browser and
// the Cast receiver share. Only Cast has the pick today.
import type { SourceDetail } from '@filmes/finder/source-details'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { CAST_CAPABILITIES, castPlays } from './cast-files'
import { titleSources } from './converted-sources'
import { QualitySearch } from './quality-search'
import type { Found } from './sources'

beforeEach(() => {
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
})

const TV = {
  capabilities: { video: ['H.264'], nativeContainers: ['mp4'] },
  judge: undefined,
}
const CAST = { capabilities: CAST_CAPABILITIES, judge: castPlays }
type Device = typeof TV | typeof CAST
const DEVICES: [string, Device][] = [
  ['the page of a TV', TV],
  ['Cast', CAST],
]
const german = Array.from({ length: 12 }, (_, at) => `de-${at + 1}`)
const film = {
  start: () => undefined,
  stop: () => undefined,
  voices: {
    names: [],
    on: () => 0,
    language: () => 'de',
    hear: () => undefined,
  },
} satisfies Found['film']

/** The files of a title, her language first, as the server gives them to a
 * device; `packed` ones play only converted. */
function listOf(
  { capabilities, judge }: Device,
  {
    files = [...german, 'en-1'],
    packed = [],
    unsure = [],
    direct = [],
    refused = [],
    converts = () => 200,
    held = true,
    again = false,
    prepares = 0,
  }: {
    files?: string[]
    packed?: string[]
    /** Their names do not say what they are, and the converter has them. */
    unsure?: string[]
    /** They open as they are, and the converter has them too. */
    direct?: string[]
    refused?: string[]
    converts?: () => number
    held?: boolean
    /** The server goes on naming a file that is left out. */
    again?: boolean
    /** For how many requests the first file is still being prepared. */
    prepares?: number
  } = {},
) {
  const search = new QualitySearch()
  const converted: string[] = []
  let asked = 0
  const bodies: { failedFiles: string[]; pressed?: unknown }[] = []
  const details = files.map((fileId, index) => ({
    next: index + 1,
    fileId,
    resolution: 720,
    codec: packed.includes(fileId) ? 'HEVC' : 'H.264',
    release: unsure.includes(fileId)
      ? 'Film.720p.x264'
      : 'Film.720p.x264.AAC2.0',
    channels: '2.0',
  })) satisfies SourceDetail[]
  function opens(body: object) {
    asked += 1
    bodies.push(body as (typeof bodies)[number])
    if (asked <= prepares)
      return {
        status: 409,
        body: {
          error: 'preparing',
          fileId: files[0],
          failures: { [files[0]!]: 'preparing' },
        },
      }
    const { from, failedFiles } = body as {
      from: number
      failedFiles: string[]
    }
    const left = details.find(
      ({ fileId, next }) =>
        next > from &&
        !refused.includes(fileId) &&
        !failedFiles.includes(fileId),
    )
    const file = left ?? (again ? details[0] : undefined)
    if (!file) return { status: 404, body: { error: 'no_source' } }
    const { fileId, next } = file
    return {
      status: 200,
      body: {
        url: fileId,
        fileId,
        next,
        download: [...packed, ...unsure, ...direct].includes(fileId)
          ? fileId
          : undefined,
        sourceDetails: details,
      },
    }
  }
  const sources = titleSources(
    async (action, body) => {
      if (action !== 'conversao') return opens(body)
      converted.push((body as { download: string }).download)
      return { status: converts(), body: {} }
    },
    {
      audio: 'de',
      fallback: 'en',
      capabilities,
      pressed: true,
      ...(held && { held: { quality: 720, failed: [], search } }),
    },
    async () => () => film,
    judge,
  )
  return {
    search,
    converted,
    asked: () => asked,
    bodies,
    again: (skip?: string) => sources.again!(skip),
    next: () => sources.next(),
    /** What opens, each time the one before did not play. */
    async all() {
      const opened: string[] = []
      for (;;) {
        const file = await sources.next()
        if ('error' in file) return { opened, error: file.error }
        opened.push((file.film ? 'converted ' : '') + file.url)
      }
    },
  }
}

test.each(DEVICES)(
  'every file in her language comes before the other one, past eight, on %s',
  async (_, device) => {
    const list = listOf(device)
    expect(await list.all()).toEqual({
      opened: [...german, 'en-1'],
      error: 'no_source',
    })
    expect(list.search.unfinished).toBe(false)
  },
)

test.each(DEVICES)(
  'files that the server skips cost no turn on %s',
  async (_, device) => {
    const list = listOf(device, { refused: german.slice(1, 9) })
    const { opened } = await list.all()
    expect(opened).toEqual(['de-1', ...german.slice(9), 'en-1'])
    expect(list.asked()).toBe(6)
  },
)

test.each([
  [451, []],
  [503, german.slice(0, 9)],
])(
  'the converter is asked once for each file it does not give, however many: after a %i, the next try has %o back',
  async (status, back) => {
    const packed = german.slice(0, 9)
    const list = listOf(CAST, { packed, converts: () => status })
    const { opened } = await list.all()
    expect(opened).toEqual([...german.slice(9), 'en-1'])
    expect(list.converted).toEqual(packed)
    list.search.again()
    expect(list.search.back()).toEqual(back)
  },
)

// Every way to play a file in her language comes before another one (#4669).
test('a file that may play here is tried as it is once its conversion fails, before the next one, in a quality she picked', async () => {
  const unsure = ['de-1', 'de-2', 'de-3', 'de-4']
  const files = [...unsure, 'en-1']
  const failing = { files, unsure, converts: () => 503 }
  expect((await listOf(CAST, failing).all()).opened).toEqual(files)
  // As it was in the automatic list (#4783).
  const automatic = listOf(CAST, { ...failing, held: false })
  expect((await automatic.all()).opened).toEqual(['en-1', ...unsure])
  // Also once what the converter gave did not play.
  const given = listOf(CAST, { files, unsure: ['de-1'] })
  expect((await given.all()).opened).toEqual(['converted de-1', ...files])
  const refused = listOf(CAST, { ...failing, converts: () => 451 })
  expect((await refused.all()).opened).toEqual(['en-1'])
})

test.each(DEVICES)(
  'a file that opened as it is and broke has its conversion before the next one, however many, in a quality she picked on %s',
  async (_, device) => {
    const direct = german.slice(0, 5)
    const files = [...direct, 'en-1']
    const list = listOf(device, { files, direct })
    expect((await list.all()).opened).toEqual([
      ...direct.flatMap((file) => [file, 'converted ' + file]),
      'en-1',
    ])
    // The automatic list converts them last, and three at most (#4783).
    const automatic = listOf(device, { files, direct, held: false })
    expect((await automatic.all()).opened).toEqual([
      ...files,
      ...direct.slice(0, 3).map((file) => 'converted ' + file),
    ])
  },
)

test.each(DEVICES)(
  'a list that brings only files already seen ends on %s',
  async (_, device) => {
    const list = listOf(device, { files: german, again: true })
    expect(await list.all()).toEqual({ opened: german, error: 'no_source' })
    expect(await list.all()).toEqual({ opened: [], error: 'no_source' })
  },
)

test.each(
  DEVICES.flatMap(([who, device]) =>
    [true, false].map((held) => ({ who, device, held })),
  ),
)(
  'a file being prepared spends no turn and still has its own on $who (a quality she picked: $held)',
  async ({ device, held }) => {
    const list = listOf(device, { held, prepares: 10 })
    for (let wait = 0; wait < 10; wait++)
      expect(await list.next()).toMatchObject({ error: 'preparing' })
    const { opened } = await list.all()
    expect(opened).toEqual(held ? [...german, 'en-1'] : german.slice(0, 8))
  },
)

test.each(DEVICES)(
  'her press covers a copy for as long as it is waited for, on %s, and "Próxima fonte" leaves it for the next try',
  async (_, device) => {
    const list = listOf(device, { prepares: 3 })
    for (let wait = 0; wait < 3; wait++) await list.next()
    expect(list.bodies.map(({ pressed }) => pressed)).toEqual([
      true,
      'de-1',
      'de-1',
    ])
    expect(list.bodies.flatMap(({ failedFiles }) => failedFiles)).toEqual([])
    list.again('de-1')
    const { opened } = await list.all()
    expect(opened).toEqual([...german.slice(1), 'en-1'])
    expect(list.bodies.slice(3, 5)).toMatchObject([
      { failedFiles: ['de-1'], pressed: true },
      { failedFiles: ['de-1', 'de-2'], pressed: undefined },
    ])
    list.search.again()
    expect(list.search.back()).toEqual(['de-1'])
  },
)

test.each(DEVICES)(
  'a search that is not for a picked quality stops at eight on %s (#4783)',
  async (_, device) => {
    const { opened } = await listOf(device, { held: false }).all()
    expect(opened).toEqual(german.slice(0, 8))
  },
)
