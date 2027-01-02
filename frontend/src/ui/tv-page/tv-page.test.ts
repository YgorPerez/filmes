import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'acorn'
import { build } from 'vite-plus'
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { LIVE_CLOSE } from '@filmes/finder/live'
import { MKV_PROBE } from '@filmes/finder/native-containers'
import { type Action, receiver } from '@filmes/finder/receiver'
import { newerThan } from '../../../test/newer-than'
import { tempFolder } from '../../../../packages/engine/test/temp-folder.ts'
import { liveLink } from './live-link'
import { pairing } from './pairing'
import type { Code, NoCode } from './site'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

/** The sockets the page opened, each as the server sees it. */
function server() {
  const sockets: {
    said: { type: string }[]
    hears: (frame: object) => void
    falls: (code: number) => void
    closed: boolean
  }[] = []
  const connect = () => {
    const socket: Partial<WebSocket> = {
      readyState: 1,
      send: (data) =>
        void entry.said.push(JSON.parse(data as string) as { type: string }),
      close: () => void (entry.closed = true),
    }
    const entry = {
      said: [] as { type: string }[],
      closed: false,
      hears: (frame: object) =>
        socket.onmessage?.call(
          socket as WebSocket,
          new MessageEvent('message', { data: JSON.stringify(frame) }),
        ),
      falls: (code: number) =>
        socket.onclose?.call(
          socket as WebSocket,
          { code } as unknown as CloseEvent,
        ),
    }
    sockets.push(entry)
    queueMicrotask(() =>
      socket.onopen?.call(socket as WebSocket, new Event('open')),
    )
    return socket as WebSocket
  }
  return { sockets, connect }
}
function followed(stillIn = async () => true) {
  const { sockets, connect } = server()
  const changed = vi.fn<() => void>()
  const tv = receiver('casa-do-bruno')
  let end: string | undefined
  const act = vi.fn<(action: Action) => void>()
  const link = liveLink({ connect, receiver: tv, stillIn, changed, act })
  void link.ended.then((why) => (end = why))
  const open = async () => {
    await vi.advanceTimersByTimeAsync(0)
    sockets.at(-1)!.hears({ type: 'opened', id: 'aa', remotes: [] })
  }
  return { sockets, open, ended: () => end, tv, act, say: link.say }
}
const types = (said: readonly { type: string }[]) => said.map((f) => f.type)

test('the connection says what the receiver says, and stays warm', async () => {
  const { sockets, open } = followed()
  await open()
  const [socket] = sockets
  expect(types(socket!.said)).toEqual(['open', 'screen', 'invite'])
  socket!.hears({ type: 'invite', code: 'ABCDEFGH', url: '', expiresIn: 300 })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(types(socket!.said).slice(3)).toEqual(['screen', 'screen'])
})

test('what the receiver heard is done after it is answered, and nothing is said to nobody', async () => {
  const { sockets, open, act, say } = followed()
  await open()
  const remotes = [{ id: 'bb', name: 'Celular', connected: true }]
  sockets[0]!.hears({ type: 'remotes', remotes })
  sockets[0]!.hears({
    type: 'title',
    film: 'tt9000101',
    chooser: 'bruno',
    controller: 'bb',
  })
  expect(act.mock.calls).toEqual([[{ do: 'look', person: 'bruno' }]])
  sockets[0]!.falls(1006)
  const { length } = sockets[0]!.said
  say([{ type: 'viewing', attendees: [] }])
  expect(sockets[0]!.said).toHaveLength(length)
})

test('a drop is followed by another try, later each time, and soon again once it opened', async () => {
  const { sockets, open, ended } = followed()
  await open()
  for (const wait of [3000, 6000, 12_000]) {
    const tries = sockets.length
    sockets.at(-1)!.falls(1006)
    await vi.advanceTimersByTimeAsync(wait - 1)
    expect(sockets).toHaveLength(tries)
    await vi.advanceTimersByTimeAsync(1)
    expect(sockets).toHaveLength(tries + 1)
  }
  await open()
  sockets.at(-1)!.falls(LIVE_CLOSE.again)
  await vi.advanceTimersByTimeAsync(3000)
  expect(sockets).toHaveLength(5)
  expect(ended()).toBeUndefined()
})

test('a revoked connection ends only when the site says the TV is out', async () => {
  let member = true
  const { sockets, open, ended } = followed(async () => member)
  await open()
  sockets[0]!.falls(LIVE_CLOSE.revoked)
  await vi.advanceTimersByTimeAsync(3000)
  expect(sockets).toHaveLength(2)
  await open()
  member = false
  sockets[1]!.falls(LIVE_CLOSE.revoked)
  await vi.advanceTimersByTimeAsync(120_000)
  expect(ended()).toBe('out')
  expect(sockets).toHaveLength(2)
})

test('a TV open in another tab does not take itself back', async () => {
  const { sockets, open, ended } = followed()
  await open()
  sockets[0]!.falls(LIVE_CLOSE.taken)
  await vi.advanceTimersByTimeAsync(120_000)
  expect(ended()).toBe('taken')
  expect(sockets).toHaveLength(1)
})

test('a connection that went quiet is left for another, and its end is not heard', async () => {
  const { sockets, open, tv } = followed()
  await open()
  // The code it asked for never comes.
  await vi.advanceTimersByTimeAsync(25_000)
  expect(sockets[0]!.closed).toBe(true)
  await vi.advanceTimersByTimeAsync(3000)
  await open()
  sockets[0]!.falls(LIVE_CLOSE.revoked)
  expect(tv.state().open).toBe(true)
  await vi.advanceTimersByTimeAsync(3000)
  expect(sockets).toHaveLength(2)
})

const code: Code = {
  code: 'ABCDEFGH',
  pollToken: 'poll',
  qrSvg: '<svg/>',
  expiresIn: 600,
  interval: 5,
}
/** One pairing against these answers, with what it showed and waited. */
async function paired(
  codes: (Code | NoCode)[],
  answers: ('waiting' | 'confirmed' | 'expired')[],
) {
  const log: unknown[] = []
  const end = await pairing(
    {
      code: async () => codes.shift()!,
      confirmed: async () => answers.shift()!,
    },
    {
      code: ({ code: shown }) => void log.push(shown),
      trouble: (why) => void log.push(why),
      awake: (on) => void log.push(on ? 'awake' : 'asleep'),
    },
    async (ms) => void log.push(ms),
  )
  return { end, log }
}

test('a code is shown, with the screen kept on, until it is confirmed or runs out', async () => {
  expect(await paired([code], ['waiting', 'confirmed'])).toEqual({
    end: 'confirmed',
    log: ['ABCDEFGH', 'awake', 5000, 5000, 'asleep'],
  })
  expect(await paired([code], ['expired'])).toEqual({
    end: 'expired',
    log: ['ABCDEFGH', 'awake', 5000, 'asleep'],
  })
})

test('with no code to show it says why, and asks again, letting the screen dim', async () => {
  const { log } = await paired(
    ['offline', 'service', 'busy', code],
    ['confirmed'],
  )
  expect(log).toEqual([
    'offline',
    5e3,
    'service',
    5e3,
    'busy',
    6e4,
    'ABCDEFGH',
    'awake',
    5e3,
    'asleep',
  ])
})

test('the page loads on a browser from before `Intl.DisplayNames` and `AbortSignal.any`', async () => {
  vi.useRealTimers()
  vi.resetModules()
  vi.stubGlobal('Intl', { getCanonicalLocales: Intl.getCanonicalLocales })
  vi.stubGlobal('AbortSignal', undefined)
  onTestFinished(() => void vi.unstubAllGlobals())
  const loaded = await Promise.all([
    import('./stage'),
    import('./screens'),
    import('./converted-film'),
    import('./cast'),
  ])
  expect(loaded).toHaveLength(4)
})

/** The page's own methods, which are named as a later one of the browser's,
 * and what `languageName`, or `watchFilm`, asks for before it uses it. */
const GUARDED = [
  '.changed()',
  '.cancelVideoFrameCallback()',
  '.lost()',
  '.requestVideoFrameCallback()',
  '.retry()',
  '.seek()',
  '.stopped()',
  'Intl.DisplayNames',
]

// Only the optional WebCodecs chunk uses Mediabunny. Its own methods
// share browser names, its disposal helpers check the symbols and supply
// a fallback error, and the canvas read hint is an optional dictionary key.
// Keep the full list local to that chunk. The entry may only check
// the two constructors before the dynamic import. Neither Cast nor
// conversion can acquire an unguarded dependency on WebCodecs.
const DECODER_CHECKS = ['OffscreenCanvas', 'VideoDecoder']
const DECODER_METHODS = [
  ...DECODER_CHECKS,
  '.allocationSize()',
  '.at()',
  '.configure()',
  '.flatMap()',
  '.getType()',
  'AudioData',
  'AudioDecoder',
  'AudioDecoder.isConfigSupported',
  'EncodedAudioChunk',
  'EncodedVideoChunk',
  'FinalizationRegistry',
  'Object.fromEntries',
  'OffscreenCanvasRenderingContext2D',
  'VideoDecoder.isConfigSupported',
  'VideoFrame',
  'Worker({ name })',
  'queueMicrotask',
  '.dispose()',
  '.draw()',
  '.getName()',
  '.getContext({ willReadFrequently })',
  'SuppressedError',
  'Symbol.asyncDispose',
  'Symbol.dispose',
]

test('what came after a browser is found by its data, whoever has it', () => {
  const found = (code: string) => newerThan(68, code)
  expect(
    found(`Object.hasOwn(a, b); Array.fromAsync(a); Promise.any(a)
      structuredClone(a); new WeakRef(a); window.queueMicrotask(a)
      new Intl.ListFormat('pt'); AbortSignal.timeout(1); a.at(-1)`),
  ).toEqual([
    '.at()',
    'AbortSignal.timeout',
    'Array.fromAsync',
    'Intl.ListFormat',
    'Object.hasOwn',
    'Promise.any',
    'WeakRef',
    'queueMicrotask',
    'structuredClone',
  ])
  expect(
    found(`new ResizeObserver(a).observe(b, { box: 'border-box' })
      a.addEventListener('b', c, { once: true, signal: d })
      new Error('a', { cause: b }); new Intl.DateTimeFormat('pt', { dateStyle: 'short' })`),
  ).toEqual([
    '.addEventListener({ signal })',
    '.observe({ box })',
    'Error({ cause })',
    'Intl.DateTimeFormat({ dateStyle })',
  ])
  expect(
    found(`Object.assign({}, a); a.includes(b); new AbortController().abort()
      fetch(a, { signal: b, keepalive: true }); a.finally(b)
      crypto.getRandomValues(a); new ResizeObserver(a).observe(b)`),
  ).toEqual([])
})

test('the build is one script Chromium 68 reads, lazy conversion, Chromecast and alignment parts, and one plain CSS file', async () => {
  vi.useRealTimers()
  const folder = tempFolder('tv-page-')
  await build({
    configFile: join(import.meta.dirname, '../../../vite.tv.config.ts'),
    root: join(import.meta.dirname, '../../..'),
    logLevel: 'silent',
    build: { outDir: join(folder, 'public') },
  })
  const assets = join(folder, 'public/assets')
  const { script, style, parts } = JSON.parse(
    readFileSync(join(folder, 'server/tv-page.json'), 'utf8'),
  ) as { script: string; style: string; parts: string[] }
  expect(parts).toHaveLength(3)
  for (const part of ['converted-film', 'cast', 'decode-alignment'])
    expect(parts).toContainEqual(
      expect.stringContaining('tv-page-' + part + '-'),
    )
  expect(readdirSync(assets).map((file) => '/assets/' + file)).toEqual(
    expect.arrayContaining([script, style, ...parts]),
  )
  expect(readdirSync(assets)).toHaveLength(5)
  const code = (file: string) =>
    readFileSync(join(folder, 'public', file), 'utf8')
  expect(code(script)).not.toContain('MediaSource')
  expect(code(script)).toMatch(
    /\bimport\(["'`][^"'`]*tv-page-decode-alignment-/,
  )
  // The Cast receiver's (#4029), which a TV's browser never loads.
  expect(code(script)).not.toContain('urn:x-cast')
  for (const file of [script, ...parts]) {
    // ES2019 is all of Chromium 68's syntax: `?.` and `??` came with 80. It
    // has `import()` too, which ES2020 brought.
    // Chromium 67 also reads BigInt literals. Normalize only those and
    // import() for Acorn's ES2019 grammar, retaining all other checks.
    const decoder = file.includes('tv-page-decode-alignment-')
    const read = () =>
      parse(
        code(file)
          .replaceAll(/\bimport\(/g, 'load(')
          .replaceAll(/\b(\d+|0x[\da-f]+)n\b/gi, '$1'),
        {
          ecmaVersion: 2019,
          sourceType: 'module',
        },
      )
    expect(read).not.toThrow()
    // Nor does the build add what came after it.
    // Only typeof checks are safe before the optional import.
    const checked =
      file === script
        ? code(file).replaceAll(
            /\btypeof (VideoDecoder|OffscreenCanvas)\b/g,
            'typeof capability',
          )
        : code(file)
    expect(
      newerThan(68, checked).filter((name) => !GUARDED.includes(name)),
    ).toEqual(decoder ? [...DECODER_METHODS].sort() : [])
    expect(code(file)).not.toContain('import.meta')
    // Only the TV browser gets a probe, in its document.
    expect(code(file)).not.toContain(MKV_PROBE)
  }
  // It drops a whole rule, or a whole block, for one of these.
  expect(code(style)).not.toMatch(
    /@layer|@property|@container|:has\(|:is\(|:where\(|:focus-visible|color-mix|oklch|\binset:|[^-]gap:|\d[ds]vh/,
  )
})
