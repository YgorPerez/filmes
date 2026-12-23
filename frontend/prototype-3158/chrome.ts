// PROTOTYPE (#3158), throwaway. Builds the page, serves it with the clips by
// range, and drives a Chrome of its own over CDP. No Playwright: it keeps
// every page visible (focus emulation), and one gate needs a hidden tab.

import { spawn } from 'node:child_process'
import { createReadStream, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
// Not a dependency of the frontend by name; a throwaway may reach for it.
import { rolldown } from '../../node_modules/.pnpm/rolldown@1.3.3/node_modules/rolldown/dist/index.mjs'

const here = import.meta.dirname
export const CLIPS = process.env.CLIPS ?? 'C:/projects/ygor/scratch-3158/clips'

export async function serve() {
  const out = join(here, '.out')
  for (const [entry, name] of [['page.ts', 'page.js'], ['draw-worker.ts', 'draw-worker.js']] as const) {
    const bundle = await rolldown({ input: join(here, entry), platform: 'browser', logLevel: 'silent' })
    await bundle.write({ dir: out, entryFileNames: name, chunkFileNames: '[name]-[hash].js', minify: true })
    await bundle.close()
  }
  const real = realpathSync(join(here, '../node_modules/@hevcjs/mediabunny-plugin'))
  const core = realpathSync(join(real, '..', 'core'))
  const find = (path: string) => {
    if (path === '/') return join(here, 'page.html')
    if (path === '/hevc/decode-worker.js') return join(real, 'dist/decode-worker.js')
    if (path.startsWith('/hevc/')) return join(core, 'wasm', path.slice(6))
    if (path.startsWith('/clips/')) return join(CLIPS, path.slice(7))
    if (path.startsWith('/e2e/')) return join(here, '../e2e', path.slice(5))
    return join(out, path)
  }
  const types: Record<string, string> = { js: 'text/javascript', html: 'text/html', wasm: 'application/wasm', mkv: 'video/x-matroska' }
  const server = createServer((request, response) => {
    const file = find(decodeURIComponent(new URL(request.url!, 'http://x').pathname))
    let size: number
    try {
      size = statSync(file).size
    } catch {
      return void response.writeHead(404).end()
    }
    const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? '')
    const from = range ? Number(range[1]) : 0
    const to = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    response.writeHead(range ? 206 : 200, {
      'content-type': types[file.split('.').at(-1)!] ?? 'application/octet-stream',
      'content-length': to - from + 1,
      'accept-ranges': 'bytes',
      ...(range && { 'content-range': `bytes ${from}-${to}/${size}` }),
    })
    const stream = createReadStream(file, { start: from, end: to })
    stream.pipe(response)
    response.on('close', () => stream.destroy())
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => server.close() }
}

/** The HEVC decoder hidden, as `withoutHevc` of the e2e does. */
const HIDE = `(() => {
  const hevc = /h(?:vc|ev)1/
  const supported = MediaSource.isTypeSupported.bind(MediaSource)
  MediaSource.isTypeSupported = (type) => !hevc.test(type) && supported(type)
  const decodes = VideoDecoder.isConfigSupported.bind(VideoDecoder)
  VideoDecoder.isConfigSupported = async (config) =>
    hevc.test(config.codec) ? { supported: false, config } : decodes(config)
})()`

export const SOFTWARE = [
  '--disable-gpu',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-accelerated-video-decode',
  '--disable-accelerated-video-encode',
]

export type Page = Awaited<ReturnType<Awaited<ReturnType<typeof chrome>>['open']>>

/** Always headless: the owner works on this computer. */
export async function chrome(args: string[]) {
  const profile = mkdtempSync(join(tmpdir(), 'prototype-3158-'))
  const child = spawn(
    process.platform === 'win32'
      ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
      : 'google-chrome',
    [
      '--headless=new',
      ...(process.platform === 'win32' ? [] : ['--no-sandbox']),
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1280,800',
      ...args,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
  )
  const address = await new Promise<string>((done, fail) => {
    let text = ''
    child.stderr.on('data', (data) => {
      text += data
      const found = /DevTools listening on (ws:\S+)/.exec(text)
      if (found) done(found[1]!)
    })
    child.on('exit', () => fail(new Error('Chrome ended: ' + text)))
  })
  const socket = new WebSocket(address)
  await new Promise((done) => socket.addEventListener('open', done))
  let id = 0
  const waiting = new Map<number, { done: (v: any) => void; fail: (e: Error) => void }>()
  const sessions = new Map<string, (method: string, params: any) => void>()
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data as string)
    if (message.id) {
      const w = waiting.get(message.id)!
      waiting.delete(message.id)
      if (message.error) w.fail(new Error(JSON.stringify(message.error)))
      else w.done(message.result)
    } else sessions.get(message.sessionId)?.(message.method, message.params)
  })
  const send = (method: string, params: object = {}, sessionId?: string) =>
    new Promise<any>((done, fail) => {
      waiting.set(++id, { done, fail })
      socket.send(JSON.stringify({ id, method, params, sessionId }))
    })
  return {
    pid: child.pid,
    send,
    host: new URL(address).host,
    async attach(targetId: string) {
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      return (method: string, params: object = {}) => send(method, params, sessionId)
    },
    async open(url: string, { hide = true } = {}) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      const on = (method: string, params: object = {}) => send(method, params, sessionId)
      let loaded = () => {}
      sessions.set(sessionId, (method, params) => {
        if (method === 'Page.loadEventFired') loaded()
        if (method === 'Runtime.exceptionThrown')
          console.log('  page error:', params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
        if (method === 'Runtime.consoleAPICalled')
          console.log('  page:', ...params.args.map((a: any) => a.value ?? a.description))
      })
      await on('Page.enable')
      await on('Runtime.enable')
      if (hide) await on('Page.addScriptToEvaluateOnNewDocument', { source: HIDE })
      const load = new Promise<void>((done) => (loaded = done))
      await on('Page.navigate', { url })
      await load
      return {
        targetId,
        on,
        detach: () => send('Target.detachFromTarget', { sessionId }),
        async run<T>(script: string): Promise<T> {
          const { result, exceptionDetails } = await on('Runtime.evaluate', {
            expression: script,
            awaitPromise: true,
            returnByValue: true,
            userGesture: true,
          })
          if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
          return result.value
        },
        close: () => send('Target.closeTarget', { targetId }),
      }
    },
    async close() {
      const gone = new Promise((done) => child.on('exit', done))
      await send('Browser.close').catch(() => undefined)
      const late = setTimeout(() => child.kill(), 5000)
      await gone
      clearTimeout(late)
      await sleep(300)
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      } catch {
        // Windows may still hold a file.
      }
    },
  }
}

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

const ticks = () =>
  cpus().reduce(
    (sum, { times }) => {
      const all = times.user + times.sys + times.irq + times.idle + times.nice
      return { all: sum.all + all, busy: sum.busy + all - times.idle }
    },
    { all: 0, busy: 0 },
  )
/** The whole computer's load, in percent, until the function it gives is called. */
export function load() {
  const from = ticks()
  return () => {
    const to = ticks()
    return Math.round((100 * (to.busy - from.busy)) / (to.all - from.all || 1))
  }
}
/** The computer's load at rest, over `ms`. */
export async function idle(ms = 1000) {
  const read = load()
  await sleep(ms)
  return read()
}
export const median = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b)
  return s.length % 2 ? s[s.length >> 1]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2
}
