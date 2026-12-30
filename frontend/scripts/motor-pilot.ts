// Opt-in, offline comparison. Run with node frontend/scripts/motor-pilot.ts <motor-pilot executable>.
// Linux functional replay without the native binary: node frontend/scripts/motor-pilot.ts --fallback-only
// Only the private browser page can reach the pipe. No listener or installed service.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, type Page } from 'playwright'
import { build } from 'vite'
import { pilotModes, type Action } from './motor-control.ts'

const binary = resolve(process.argv[2]!)
const cwd = join(tmpdir(), 'motor-pilot-' + randomUUID())
const resources = process.argv.includes('--resources')
const compare =
  (process.argv.includes('--compare') || resources) &&
  !process.argv.includes('--fallback-only')
const capture = process.argv.includes('--capture')
const captions = !process.argv.includes('--no-captions')

function fixture() {
  writeFileSync(
    join(cwd, 'pt.vtt'),
    'WEBVTT\n\n00:00:00.000 --> 00:00:08.000\nTeste de legenda\n',
  )
  execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      capture
        ? "testsrc2=size=320x162:rate=24[base];color=black:s=320x18:r=24,geq=lum='if(lt(X,32*T),235,16)':cb=128:cr=128[bar];[bar][base]vstack,format=yuv420p"
        : 'testsrc2=size=320x180:rate=24',
      '-f',
      'lavfi',
      '-i',
      compare
        ? 'sine=frequency=440,volume=0:enable=gte(mod(t\\,60)\\,0.25)'
        : 'sine=frequency=440',
      ...(captions
        ? [
            '-i',
            'pt.vtt',
            '-c:s',
            'webvtt',
            '-metadata:s:s:0',
            'language=pt-BR',
          ]
        : []),
      '-t',
      compare ? '620' : '10',
      '-c:v',
      'libvpx',
      '-threads',
      '2',
      '-deadline',
      'realtime',
      '-c:a',
      'libopus',
      '-metadata:s:a:0',
      'language=por',
      'fixture.webm',
    ],
    { cwd, windowsHide: true },
  )
  return readFileSync(join(cwd, 'fixture.webm'))
}

function bounded<T>(operation: Promise<T>) {
  const timeout = AbortSignal.timeout(8000)
  return Promise.race([
    operation,
    new Promise<never>((_, reject) =>
      timeout.addEventListener('abort', () => reject(timeout.reason)),
    ),
  ])
}

function motor(data: Buffer, absent: boolean, visible: boolean) {
  const key = randomUUID()
  const child = spawn(absent ? join(cwd, 'absent') : binary, [], {
    cwd,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'inherit'],
    env: {
      ...process.env,
      PILOT_KEY: key,
      PILOT_DIGEST: createHash('sha256').update(data).digest('hex'),
      PILOT_CAPTIONS: captions ? '1' : '0',
      PILOT_CAPTURE: capture && visible ? '1' : '0',
      PILOT_WINDOW: visible ? '1' : '0',
    },
  })
  const closed = new Promise<void>((done) => child.once('close', () => done()))
  child.on('error', (err: NodeJS.ErrnoException) =>
    console.warn('spawn', err.code),
  )
  child.stdin.on('error', (err: NodeJS.ErrnoException) =>
    console.warn('pipe', err.code),
  )
  const replies = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]()
  let sequence = 0
  const frames = new Set<string>()
  let overlay = false
  let cue = false
  let rate = 0
  let previous = 0
  async function command(action: Action) {
    child.stdin.write(key + ' ' + ++sequence + ' ' + action + '\n')
    const reply = await bounded(replies.next())
    if (reply.done) throw new Error('closed')
    const [status, value, audio, subtitle, frame, painted] =
      reply.value.split(' ')
    if (status === 'pending') return previous
    if (status !== 'ok' || !Number.isFinite(Number(value))) {
      console.warn('pilot response', status, Number(value))
      throw new Error('rejected')
    }
    if (frame && frame !== '0') frames.add(frame)
    if (
      action === 'position' &&
      previous === Number(value) &&
      frame !== '0' &&
      painted !== '0'
    )
      overlay ||= frame !== painted
    cue ||= subtitle === '1'
    rate = Number(audio)
    previous = Number(value)
    return previous
  }
  let released = false
  return {
    command,
    frames,
    rate: () => rate,
    cue: () => cue,
    overlay: () => overlay,
    crash: () => child.kill(),
    async release() {
      if (released) return closed
      released = true
      child.stdin.end(key + ' ' + ++sequence + ' stop\n')
      const timer = setTimeout(() => child.kill(), capture ? 5000 : 1000)
      await closed
      clearTimeout(timer)
    },
  }
}

async function web(page: Page, position: number) {
  await page.evaluate(async (seconds) => {
    const video = document.querySelector('video')!
    video.currentTime = seconds
    await video.play()
    await new Promise<void>((resolve) =>
      video.requestVideoFrameCallback(() => resolve()),
    )
  }, position)
}

async function bundle() {
  const output = await build({
    configFile: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    logLevel: 'error',
    resolve: { dedupe: ['react', 'react-dom'] },
    build: {
      write: false,
      lib: {
        entry: join(import.meta.dirname, 'motor-page.ts'),
        name: 'Pilot',
        formats: ['iife'],
      },
    },
  })
  const result = Array.isArray(output) ? output[0] : output
  if (!result || !('output' in result)) throw new Error('bundle')
  return result.output[0].code
}

// A repeated time is an observation at two polls, not a buffering event.
// Report the actual span and longest poll gap alongside the media delta.
async function observe(sample: () => Promise<number>, name: string) {
  const first = await sample()
  const duration = resources ? 30_000 : 600_000
  if (resources) console.log('measure ' + name)
  const start = performance.now()
  let previous = first
  let last = start
  let longest = 0
  let stationary = 0
  let samples = 0
  let minute = 1
  while (last - start < duration) {
    await delay(Math.min(500, start + duration - last))
    const next = await sample()
    const now = performance.now()
    longest = Math.max(longest, now - last)
    if (next === previous) stationary++
    samples++
    previous = next
    last = now
    if (resources) {
      if (now - start < duration) console.log('sample')
      else {
        console.log('end')
        console.log(
          name,
          'elapsed ms',
          Math.round(now - start),
          'advanced ms',
          Math.round((next - first) * 1000),
        )
      }
    } else if (now - start >= minute * 60_000) {
      console.log(name, {
        minute,
        elapsedMs: Math.round(now - start),
        advancedMs: Math.round((next - first) * 1000),
        samples,
        stationary,
        longestGapMs: Math.round(longest),
      })
      minute++
    }
  }
}

async function trial(
  script: string,
  page: Page,
  data: Buffer,
  mode:
    | 'absent'
    | 'crash'
    | 'stop'
    | 'html'
    | 'pending'
    | 'revoke'
    | 'download',
) {
  if (mode === 'html') {
    await page.setContent('<video muted></video>')
    await page.locator('video').evaluate(
      (video: HTMLVideoElement, src) => {
        video.src = src
      },
      'data:video/webm;base64,' + data.toString('base64'),
    )
  }
  const time = () =>
    page
      .locator('video')
      .evaluate((video: HTMLVideoElement) => video.currentTime)
  if (mode === 'html') {
    const start = performance.now()
    await web(page, 0)
    console.log(
      mode,
      'first frame callback ms',
      Math.round(performance.now() - start),
    )
    await page.waitForFunction(
      () => document.querySelector('video')!.currentTime >= 0.04,
    )
    console.log(
      mode,
      'first advancing position ms',
      Math.round(performance.now() - start),
    )
    return
  }

  const downloading = Promise.withResolvers<void>()
  let revision = 0
  let saved = 0
  await page.route('**/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== 'https://pilot.invalid') return route.abort()
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<html data-profile="pilot"><main></main><video muted></video></html>',
      })
    if (url.pathname === '/fixture.webm') {
      if (mode === 'download') {
        downloading.resolve()
        return
      }
      return route.fulfill({ contentType: 'video/webm', body: data })
    }
    if (request.headers()['x-finder-profile'] !== 'pilot')
      return route.fulfill({ status: 403 })
    if (url.pathname === '/api/tv/resolver')
      return route.fulfill({
        json: {
          url: 'https://pilot.invalid/fixture.webm',
          fileId: 'fixture',
          originalAudio: ['pt-BR'],
          audio: ['pt-BR'],
          selfSufficient: true,
          next: 1,
          sources: [1],
          sourceDetails: [{ next: 1, resolution: 180 }],
        },
      })
    if (url.pathname === '/api/tv/posicao') {
      const body = request.postDataJSON()
      assert.equal(body.person, 'pilot')
      if (typeof body.position === 'number') {
        assert.deepEqual(body.revisions, [revision])
        revision++
        saved = body.position
      }
      return route.fulfill({ json: { position: saved, revisions: [revision] } })
    }
    return route.fulfill({ json: {} })
  })
  await page.goto('https://pilot.invalid/')
  const start = performance.now()
  const absent = mode !== 'crash' && mode !== 'stop'
  const visible = mode === 'stop' && process.argv.includes('--window')
  const native = motor(data, absent, visible)
  const spawned = performance.now()
  try {
    await page.exposeBinding('command', ({ frame }, action: Action) => {
      assert.equal(frame, page.mainFrame())
      assert.equal(frame.url(), 'https://pilot.invalid/')
      assert.ok(
        ['play', 'position', 'pause', 'seek', 'resume'].includes(action),
      )
      return native.command(action)
    })
    await page.exposeBinding('release', () => native.release())
    await page.addScriptTag({ content: script })
    await page.waitForFunction(() => 'motor' in window, null, { timeout: 5000 })
    const transfers = () =>
      page.evaluate(
        () => (window as Window & { transfers?: number }).transfers ?? 0,
      )
    const send = (action: Action) =>
      page.evaluate((name) => {
        const host = window as Window & {
          motor?: (value: Action) => Promise<number | undefined>
        }
        return host.motor!(name)
      }, action)
    if (mode === 'download') {
      const [result] = await Promise.all([
        send('play'),
        downloading.promise.then(() => send('stop')),
      ])
      assert.equal(result, undefined)
      assert.equal(await transfers(), 0)
      return
    }
    if (mode === 'pending') {
      // Hold the first frame notification while the real element starts.
      await page.locator('video').evaluate((video: HTMLVideoElement) => {
        video.requestVideoFrameCallback = () => {
          video.dataset.waiting = 'yes'
          return 1
        }
        video.cancelVideoFrameCallback = (id) => {
          if (id === 1) delete video.dataset.waiting
        }
      })
      const [result] = await Promise.all([
        send('play'),
        page
          .waitForSelector('video[data-waiting]', {
            state: 'attached',
            timeout: 3000,
          })
          .then(async () => {
            await send('stop')
            assert.equal(await page.locator('video[data-waiting]').count(), 0)
          }),
      ])
      assert.equal(result, undefined)
      assert.equal(await transfers(), 1)
      return
    }
    const intent = performance.now()
    await send('play')
    const acknowledged = performance.now()
    console.log(
      mode,
      'spawn call ms',
      Math.round(spawned - start),
      'page setup ms',
      Math.round(intent - spawned),
      'play reply ms',
      Math.round(acknowledged - intent),
    )
    async function until(min: number) {
      for (let i = 0; i < 150; i++) {
        const value = await send('position')
        assert.ok(value !== undefined)
        if (value >= min) return value
        await delay(40)
      }
      throw new Error('position timeout')
    }
    if (compare) {
      const sample = absent
        ? time
        : async () => {
            const value = await send('position')
            assert.ok(value !== undefined)
            return value
          }
      if (absent) {
        await page.waitForFunction(
          () => document.querySelector('video')!.currentTime >= 0.04,
        )
      } else await until(0.04)
      console.log(
        mode,
        'intent to observed advancement ms',
        Math.round(performance.now() - intent),
      )
      await observe(sample, absent ? 'HTML' : 'Motor')
      if (absent) {
        const quality = await page
          .locator('video')
          .evaluate((video: HTMLVideoElement) => {
            const { totalVideoFrames, droppedVideoFrames } =
              video.getVideoPlaybackQuality()
            return { totalVideoFrames, droppedVideoFrames }
          })
        console.log('HTML', quality)
      } else {
        console.log(
          'Motor',
          'distinct sampled frames',
          native.frames.size,
          'audio rate',
          native.rate(),
          'cue',
          native.cue(),
        )
      }
      await send('stop')
      assert.equal(await transfers(), absent ? 1 : 0)
      return
    }
    if (!absent) {
      await until(0.04)
      console.log(
        mode,
        'intent to observed advancement ms',
        Math.round(performance.now() - intent),
      )
      console.log(
        mode,
        'first advancing position ms',
        Math.round(performance.now() - start),
        'Hz',
        native.rate(),
      )
      assert.equal(native.rate(), 48000)
      if (visible) await delay(3000)
      await send('pause')
      await delay(100)
      const paused = await send('position')
      await delay(visible ? 1800 : 150)
      assert.equal(await send('position'), paused)
      await send('seek')
      const sought = await until(3.95)
      assert.ok(sought < 4.1)
      if (visible) await delay(1600)
      await send('resume')
      const last = await until(4.25)
      if (visible) await delay(4000)
      console.log(mode, 'subtitle text observed', native.cue())
      console.log('distinct decoded frames', native.frames.size)
      assert.ok(native.frames.size >= 2)
      assert.equal(native.cue(), captions)
      console.log('paused overlay difference', native.overlay())
      assert.equal(native.overlay(), captions)
      assert.equal(await time(), 0)
      if (mode === 'stop') {
        await send('stop')
        assert.equal(await send('position'), undefined)
        assert.equal(await transfers(), 0)
        return
      }
      assert.equal(saved, Math.round(last * 1000))
      native.crash()
      await send('position')
      console.log('handoff', last, await time(), saved)
      assert.ok(Math.abs((await time()) - last) < 0.5)
    }
    assert.equal(await transfers(), 1)
    await page.waitForFunction(
      () => !document.querySelector('video')!.paused,
      null,
      { timeout: 3000 },
    )
    console.log(mode, 'HTML resumed at', await time())
    const before = saved
    await page.waitForFunction(
      (ms) => document.querySelector('video')!.currentTime * 1000 > ms + 200,
      before,
      { timeout: 3000 },
    )
    if (mode === 'revoke') {
      const writes = revision
      await page.evaluate(() => {
        document.documentElement.dataset.profile = 'other'
      })
      await page.waitForFunction(
        () => document.querySelector('video')!.paused,
        null,
        { timeout: 1500 },
      )
      assert.equal(await send('play'), undefined)
      assert.equal(revision, writes)
      assert.equal(await transfers(), 1)
      return
    }
    const checkpoint = page.waitForResponse('**/api/tv/posicao', {
      timeout: 3000,
    })
    await Promise.all([send('stop'), checkpoint])
    assert.ok(
      await page
        .locator('video')
        .evaluate((video: HTMLVideoElement) => video.paused),
    )
    const final = Math.round((await time()) * 1000)
    assert.ok(saved > before)
    assert.equal(saved, final)
    console.log('HTML checkpoint ms', saved)
  } finally {
    await native.release()
  }
}

mkdirSync(cwd, { mode: 0o700 })
try {
  const script = await bundle()
  const data = fixture()
  if (compare)
    console.log(
      'synthetic bytes',
      data.length,
      'sha256',
      createHash('sha256').update(data).digest('hex'),
    )
  const browser = await chromium.launch({ headless: true })
  try {
    for (const mode of pilotModes(process.argv)) {
      const page = await browser.newPage({ offline: true })
      page.on('pageerror', (error) => console.warn('page', error.name))
      try {
        const run = trial(script, page, data, mode)
        if (mode === 'download' || mode === 'pending') await bounded(run)
        else await run
        if (capture) {
          const directory = cwd + '-evidence'
          const source = join(cwd, 'capture')
          const manifest = JSON.parse(
            readFileSync(join(source, 'manifest.json'), 'utf8'),
          )
          assert.ok(
            manifest !== null &&
              typeof manifest === 'object' &&
              'frames' in manifest &&
              Array.isArray(manifest.frames) &&
              manifest.frames.length &&
              'audio' in manifest &&
              Array.isArray(manifest.audio) &&
              'closedAtMs' in manifest &&
              typeof manifest.closedAtMs === 'number' &&
              manifest.audio.length &&
              manifest.closedAtMs,
          )
          renameSync(source, directory)
          console.log('private capture', directory)
        }
        console.log(mode, 'passed')
      } finally {
        await page.close()
      }
    }
  } finally {
    await browser.close()
  }
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
