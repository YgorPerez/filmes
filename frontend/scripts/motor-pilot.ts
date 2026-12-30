// Opt-in, offline comparison. Run with node frontend/scripts/motor-pilot.ts <motor-pilot executable>.
// Only the private browser page can reach the pipe. No listener or installed service.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, type Page } from 'playwright'
import { control, type Action } from './motor-control.ts'

const binary = resolve(process.argv[2]!)
const cwd = join(tmpdir(), 'motor-pilot-' + randomUUID())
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
      'testsrc2=size=320x180:rate=24',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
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
      '10',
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

function motor(data: Buffer, absent: boolean) {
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
      PILOT_WINDOW: process.argv.includes('--window') ? '1' : '0',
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
  let cue = false
  let rate = 0
  let previous = 0
  async function command(action: Action) {
    child.stdin.write(key + ' ' + ++sequence + ' ' + action + '\n')
    const timeout = AbortSignal.timeout(8000)
    const reply = await Promise.race([
      replies.next(),
      new Promise<never>((_, reject) =>
        timeout.addEventListener('abort', () => reject(timeout.reason)),
      ),
    ])
    if (reply.done) throw new Error('closed')
    const [status, value, audio, subtitle] = reply.value.split(' ')
    if (status === 'pending') return previous
    if (status !== 'ok' || !Number.isFinite(Number(value))) {
      console.warn('pilot response', status, Number(value))
      throw new Error('rejected')
    }
    cue ||= subtitle === '1'
    rate = Number(audio)
    previous = Number(value)
    return previous
  }
  return {
    command,
    rate: () => rate,
    cue: () => cue,
    crash: () => child.kill(),
    async release() {
      child.stdin.end(key + ' ' + ++sequence + ' stop\n')
      const timer = setTimeout(() => child.kill(), 1000)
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

async function trial(
  page: Page,
  data: Buffer,
  mode: 'absent' | 'crash' | 'stop' | 'html',
) {
  await page.setContent('<video muted></video>')
  await page.locator('video').evaluate(
    (video: HTMLVideoElement, src) => {
      video.src = src
    },
    'data:video/webm;base64,' + data.toString('base64'),
  )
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

  let transfers = 0
  const start = performance.now()
  const native = motor(data, mode === 'absent')
  const player = control({
    ...native,
    async web(position) {
      transfers++
      await web(page, position)
    },
  })
  try {
    await page.exposeBinding('motor', ({ frame }, action: Action) => {
      assert.equal(frame, page.mainFrame())
      assert.ok(
        ['play', 'position', 'pause', 'seek', 'resume', 'stop'].includes(
          action,
        ),
      )
      return player(action)
    })
    const send = (action: Action) =>
      page.evaluate((name) => {
        const host = window as Window & {
          motor?: (value: Action) => Promise<number | undefined>
        }
        return host.motor!(name)
      }, action)
    await send('play')
    async function until(min: number) {
      for (let i = 0; i < 150; i++) {
        const value = await send('position')
        assert.ok(value !== undefined)
        if (value >= min) return value
        await delay(40)
      }
      throw new Error('position timeout')
    }
    if (mode !== 'absent') {
      await until(0.04)
      console.log(
        mode,
        'first advancing position ms',
        Math.round(performance.now() - start),
        'Hz',
        native.rate(),
      )
      assert.equal(native.rate(), 48000)
      await send('pause')
      await delay(100)
      const paused = await send('position')
      await delay(150)
      assert.equal(await send('position'), paused)
      await send('seek')
      const sought = await until(3.95)
      assert.ok(sought < 4.1)
      await send('resume')
      const last = await until(4.25)
      console.log(mode, 'subtitle text observed', native.cue())
      assert.equal(await time(), 0)
      if (mode === 'stop') {
        await send('stop')
        assert.equal(await send('position'), undefined)
        assert.equal(transfers, 0)
        return
      }
      native.crash()
      await send('position')
      assert.ok(Math.abs((await time()) - last) < 0.5)
    }
    assert.equal(transfers, 1)
    await page.waitForFunction(() => !document.querySelector('video')!.paused)
    console.log(mode, 'HTML resumed at', await time())
  } finally {
    await player('stop')
  }
}

mkdirSync(cwd, { mode: 0o700 })
try {
  const data = fixture()
  const browser = await chromium.launch({ headless: true })
  try {
    for (const mode of ['html', 'stop', 'crash', 'html', 'absent'] as const) {
      const page = await browser.newPage({ offline: true })
      try {
        await trial(page, data, mode)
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
