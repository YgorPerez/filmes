import type { Locator, Page } from '@playwright/test'
import { GOOGLE_PORT } from './servers'
import {
  audioGroup,
  COMMENTARY,
  ENGLISH,
  expectMoving,
  expectTone,
  GERMAN,
  listen,
  pauseAt,
  playFile,
  position,
  type Tone,
} from './embedded-audio-support'
import { openTechnical, pickVersion } from './playback-steps'
import { clearOfControls, shownSubtitle } from './playback-support'
import { expect, loginAsBruno, onMobileData, snap, test } from './support'

// Chrome plays an MKV's first audio track and lists none (#2570, map #2567),
// as Brave on Android does. The fixtures carry H.264 and three AAC tracks,
// each a tone of its own (fake-google.ts): what the speaker gets tells which
// track plays, not the menu.

test(
  'a hidden German track plays from the file at the same point, paused and with the same subtitle, and the picture keeps moving',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    const video = await playFile(page, 'audio-tracks.mkv')
    await listen(video)
    await pauseAt(video, 8, true)
    const audio = await audioGroup(page)
    const english = audio.getByRole('radio', {
      name: /^Inglês$/,
    })
    const german = audio.getByRole('radio', {
      name: /^Alemão$/,
    })
    await expect(english).toBeChecked()
    // One line per language: the commentary is behind the arrow.
    await expect(audio.getByRole('radio')).toHaveCount(2)
    await snap(page, info, 'embedded-tracks', video.locator('..'))
    await german.click()
    await expect(page.getByText('Áudio: Alemão', { exact: true })).toBeVisible()
    await expect(german).toBeChecked()
    await expect(video).toHaveAttribute('src', /^blob:/)
    await expect.poll(() => position(video)).toEqual({ paused: true, time: 8 })
    await expect(video).toHaveAttribute('data-original', 'yes')
    await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
    await page.keyboard.press('Escape')
    await video.evaluate((v: HTMLVideoElement) => v.play())
    await expectTone(page, GERMAN)
    await expectMoving(video)

    // A seek back keeps the German track.
    await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 2))
    await expectTone(page, GERMAN)
    await expectMoving(video)

    // From one track read from the file to another: the commentary, with
    // the subtitle off.
    await video.evaluate((v: HTMLVideoElement) => {
      v.pause()
      for (const track of Array.from(v.textTracks)) track.mode = 'disabled'
    })
    await expect.poll(() => shownSubtitle(video)).toBe(undefined)
    const time = (await position(video)).time
    const germanStream = await video.getAttribute('src')
    await audioGroup(page)
    await pickVersion(page, 'Alemão', /comentário/)
    // The list marks the track as soon as she taps it: the switch is over
    // once the element has the new stream.
    await expect(video).not.toHaveAttribute('src', germanStream!)
    await expect(
      (await audioGroup(page)).getByRole('radio', { name: /comentário/ }),
    ).toBeChecked()
    await expect.poll(() => position(video)).toEqual({ paused: true, time })
    await expect.poll(() => shownSubtitle(video)).toBe(undefined)
    await page.keyboard.press('Escape')
    await video.evaluate((v: HTMLVideoElement) => v.play())
    await expectTone(page, COMMENTARY)
    await expectMoving(video)

    // The technical name of what plays is in Detalhes (#3185).
    await expect(
      (await openTechnical(page)).getByText(
        'Faixa 3 · Alemão · mono · AAC · Kommentar · comentário',
      ),
    ).toBeVisible()
    await snap(page, info, 'embedded-details', video.locator('..'))
  },
)

/** The marked clip plays a tone per 5-second mark: English from 400 Hz to
 * 1100 Hz, German from 1300 Hz to 2000 Hz (sustained-clip.ts). */
async function expectGermanMark(page: Page) {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Tone).tone()), {
      timeout: 10_000,
    })
    .toBeGreaterThan(1250)
}

test('a switch well into the film, past the stretch the page buffers ahead, plays the German track there (#2617)', async ({
  page,
}) => {
  await loginAsBruno(page)
  const video = await playFile(page, 'sustained.mkv')
  await listen(video)
  await pauseAt(video, 41, true)
  const audio = await audioGroup(page)
  const german = audio.getByRole('radio', { name: /^Alemão(\s*mono)?$/ })
  await german.click()
  await expect(german).toBeChecked()
  await expect(video).toHaveAttribute('src', /^blob:/)
  await expect.poll(() => position(video)).toEqual({ paused: true, time: 41 })
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expectGermanMark(page)
  await expectMoving(video)
})

test('in the reversed file the second track is English, and a switch the browser cannot play keeps the video as it was', async ({
  page,
}) => {
  await loginAsBruno(page)
  const video = await playFile(page, 'audio-tracks-reversed.mkv')
  await listen(video)
  await pauseAt(video, 6, false)
  const audio = await audioGroup(page)
  await expect(audio.getByRole('radio', { name: /^Alemão$/ })).toBeChecked()
  // This browser, for once, cannot play AAC in fragmented MP4.
  await page.evaluate(() => {
    const supported = MediaSource.isTypeSupported.bind(MediaSource)
    Object.assign(window, { supported })
    MediaSource.isTypeSupported = (type) =>
      !type.includes('mp4a') && supported(type)
  })
  const english = audio.getByRole('radio', { name: /^Inglês$/ })
  await english.click()
  await expect(audio.getByRole('alert')).toContainText(
    'O navegador não reproduz esta faixa. O áudio anterior continua.',
  )
  await expect(audio.getByRole('radio', { name: /^Alemão$/ })).toBeChecked()
  await expect(video).toHaveAttribute('src', /audio-tracks-reversed\.mkv$/)
  await expect(video).toHaveAttribute('data-original', 'yes')
  expect(await position(video)).toEqual({ paused: true, time: 6 })

  await page.evaluate(() => {
    MediaSource.isTypeSupported = (
      window as unknown as { supported: typeof MediaSource.isTypeSupported }
    ).supported
  })
  await english.click()
  await expect(english).toBeChecked()
  await expect(audio.getByRole('alert')).toHaveCount(0)
  await expect.poll(() => position(video)).toEqual({ paused: true, time: 6 })
  await expect.poll(() => shownSubtitle(video)).toBe(undefined)
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expectTone(page, ENGLISH)
  await expectMoving(video)

  // Back to the file's own first track: the element plays the file again.
  await english.page().keyboard.press('Escape')
  await (
    await audioGroup(page)
  )
    .getByRole('radio', { name: /^Alemão$/ })
    .click()
  await expect(video).toHaveAttribute('src', /audio-tracks-reversed\.mkv$/)
  // Its pixels are another origin's: the clock says it plays.
  const time = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(time + 0.5)
})

// Dolby tracks this Chrome cannot play, as Brave cannot (#2572): the device
// decodes them and encodes them again, the video copied as it is.

/** The chunk of the AC-3 decoder: what the page fetches of it. */
function decoderLoads(page: Page) {
  const loads: string[] = []
  page.on('request', (request) => {
    if (/mediabunny-ac3/.test(request.url())) loads.push(request.url())
  })
  return loads
}

/** Seconds buffered past the playhead, and where the buffer ends. */
const ahead = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => {
    const ranges = v.buffered
    const end = ranges.length ? ranges.end(ranges.length - 1) : 0
    return { ahead: end - v.currentTime, end, duration: v.duration }
  })

test('a German AC-3 track and an E-AC-3 commentary play converted on the device, buffered a stretch at a time, through seeks', async ({
  page,
}) => {
  const loads = decoderLoads(page)
  await onMobileData(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'dolby-tracks.mkv')
  await listen(video)
  await pauseAt(video, 4, true)
  const audio = await audioGroup(page)
  const german = audio.getByRole('radio', {
    name: /^Alemão\s*mono$/,
  })
  await expect(audio.getByRole('radio', { name: /^Inglês$/ })).toBeChecked()
  // Listing the tracks does not load the decoder; choosing one does.
  expect(loads).toEqual([])
  await german.click()
  await expect(german).toBeChecked()
  expect(loads.length).toBeGreaterThan(0)
  await expect(video).toHaveAttribute('src', /^blob:/)
  await expect.poll(() => position(video)).toEqual({ paused: true, time: 4 })
  await expect(video).toHaveAttribute('data-original', 'yes')
  await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expectTone(page, GERMAN)
  await expectMoving(video)

  // The conversion stops some 30 s ahead of the playhead on mobile data,
  // short of the end.
  await expect.poll(async () => (await ahead(video)).ahead).toBeGreaterThan(20)
  const buffered = await ahead(video)
  expect(buffered.ahead).toBeLessThan(36)
  expect(buffered.end).toBeLessThan(buffered.duration - 3)

  // A seek past the buffer starts the conversion again there.
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 38))
  await expectTone(page, GERMAN)
  await expectMoving(video)
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 1))
  await expectTone(page, GERMAN)
  await expectMoving(video)

  // From one converted track to another, paused where it was.
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const time = (await position(video)).time
  await audioGroup(page)
  await pickVersion(page, 'Alemão', /comentário · estéreo$/)
  await expect(
    (await audioGroup(page)).getByRole('radio', { name: /comentário/ }),
  ).toBeChecked()
  await expect.poll(() => position(video)).toEqual({ paused: true, time })
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expectTone(page, COMMENTARY)
  await expectMoving(video)
})

test('an MKV with German DTS sound starts converted, and its TrueHD commentary plays too, each with its own decoder (#3128)', async ({
  page,
}) => {
  const loads: string[] = []
  page.on('request', (request) => {
    const decoder = /mediabunny-(ac3|dts|truehd)/.exec(request.url())
    if (decoder) loads.push(decoder[1]!)
  })
  await loginAsBruno(page)
  const resolver = page.waitForRequest('**/api/tv/resolver')
  const video = await playFile(page, 'dts-tracks.mkv', {
    language: 'de',
    position: 4000,
    remux: true,
  })
  // The server ranks such a file with the ones that open here.
  expect((await resolver).postDataJSON()).toMatchObject({
    capabilities: {
      convertAudio: expect.arrayContaining(['DTS', 'TrueHD']) as string[],
    },
  })
  await expect(video).toHaveAttribute('src', /^blob:/)
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  expect(new Set(loads)).toEqual(new Set(['dts']))
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 1))
  await expectTone(page, GERMAN)
  const dts = await video.getAttribute('src')
  const audio = await audioGroup(page)
  await expect(
    audio.getByRole('radio', { name: /^Alemão\s*mono$/ }),
  ).toBeChecked()
  await pickVersion(page, 'Alemão', /comentário · estéreo$/)
  await expect(video).not.toHaveAttribute('src', dts!)
  await page.keyboard.press('Escape')
  await expectTone(page, COMMENTARY)
  await expectMoving(video)
  expect(new Set(loads)).toEqual(new Set(['dts', 'truehd']))
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 14))
  await expectTone(page, COMMENTARY)
  await expectMoving(video)
})

test('a film she plays at the moment its voice changes goes on (#3502)', async ({
  page,
}) => {
  await loginAsBruno(page)
  const video = await playFile(page, 'dolby-tracks.mkv')
  await listen(video)
  await pauseAt(video, 4, true)
  // She plays it in the task that gives the element its new stream, the one
  // after the trial's: the browser drops the old stream's `play` event.
  await video.evaluate((v: HTMLVideoElement) => {
    const create = URL.createObjectURL.bind(URL)
    let streams = 0
    URL.createObjectURL = (media) => {
      if (media instanceof MediaSource && ++streams === 2)
        void v.play().catch(() => undefined)
      return create(media)
    }
  })
  await (
    await audioGroup(page)
  )
    .getByRole('radio', { name: /^Alemão\s*mono$/ })
    .click()
  await expect(video).toHaveAttribute('src', /^blob:/)
  await expectTone(page, GERMAN)
  await expectMoving(video)
})

/** Chooses the German AC-3 track and expects `message`, with the file still
 * on the element, paused where it was. */
async function expectKept(page: Page, video: Locator, message: string) {
  const audio = await audioGroup(page)
  await audio.getByRole('radio', { name: /^Alemão\s*mono$/ }).click()
  await expect(audio.getByRole('alert')).toContainText(message)
  await expect(audio.getByRole('radio', { name: /^Inglês$/ })).toBeChecked()
  await expect(video).toHaveAttribute('src', /dolby-tracks\.mkv$/)
  await expect(video).toHaveAttribute('data-original', 'yes')
  expect(await position(video)).toEqual({ paused: true, time: 5 })
}

test('a Dolby track the device cannot convert, a video MSE refuses or a full buffer keep the video as it was', async ({
  page,
}) => {
  const loads = decoderLoads(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'dolby-tracks.mkv')
  await pauseAt(video, 5, true)

  // MSE refuses the picture: no decoder loads, and another source is the way.
  await page.evaluate(() => {
    const supported = MediaSource.isTypeSupported.bind(MediaSource)
    Object.assign(window, { supported })
    MediaSource.isTypeSupported = (type) =>
      !type.startsWith('video/') && supported(type)
  })
  await expectKept(
    page,
    video,
    'Este navegador só reproduz o vídeo deste arquivo com o áudio original. Para ouvir esta faixa, escolha outra fonte.',
  )
  expect(loads).toEqual([])

  // The browser's buffer is full.
  await page.evaluate(() => {
    MediaSource.isTypeSupported = (
      window as unknown as { supported: typeof MediaSource.isTypeSupported }
    ).supported
    const append = Object.getOwnPropertyDescriptor(
      SourceBuffer.prototype,
      'appendBuffer',
    )
    Object.assign(window, { append })
    SourceBuffer.prototype.appendBuffer = () => {
      throw new DOMException('Full', 'QuotaExceededError')
    }
  })
  await expectKept(
    page,
    video,
    'O navegador ficou sem memória para trocar o áudio.',
  )

  // No encoder whose audio MSE plays. Mediabunny remembers it could encode:
  // the encoder turns it down as it starts.
  await page.evaluate(() => {
    Object.defineProperty(
      SourceBuffer.prototype,
      'appendBuffer',
      (window as unknown as { append: PropertyDescriptor }).append,
    )
    AudioEncoder.isConfigSupported = (config) =>
      Promise.resolve({ supported: false, config })
  })
  await expectKept(
    page,
    video,
    'Este navegador não consegue converter o áudio desta faixa.',
  )
})

// A file the server says a browser may not open plays from its start, read
// by the page, with no Motor on the computer (#2764).

/** The chunk that reads the file: what the page fetches of it. */
function readerLoads(page: Page) {
  const loads: string[] = []
  page.on('request', (request) => {
    if (/embedded-audio-stream/.test(request.url())) loads.push(request.url())
  })
  return loads
}

test('an MKV with German Dolby sound starts converted where she stopped, with seeks, the audio list and the subtitle, and no Motor', async ({
  page,
}) => {
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  await loginAsBruno(page)
  const video = await playFile(page, 'dolby-tracks.mkv', {
    language: 'de',
    position: 12_000,
    remux: true,
  })
  await expect(video).toHaveAttribute('src', /^blob:/)
  expect((await position(video)).time).toBeGreaterThanOrEqual(12)
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 36))
  await expectTone(page, GERMAN)
  await expectMoving(video)

  await pauseAt(video, 6, true)
  const german = (await audioGroup(page)).getByRole('radio', {
    name: /^Alemão(\s*mono)?$/,
  })
  const english = (await audioGroup(page)).getByRole('radio', {
    name: /^Inglês$/,
  })
  await expect(german).toBeChecked()
  await english.click()
  await expect(english).toBeChecked()
  await expect.poll(() => position(video)).toEqual({ paused: true, time: 6 })
  await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
  await german.click()
  await expect(german).toBeChecked()
  await expect.poll(() => position(video)).toEqual({ paused: true, time: 6 })
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expectTone(page, GERMAN)
  await expectMoving(video)
})

test('a file whose host lets no page read it starts converted through the Finder, and says nothing of it (#3619)', async ({
  page,
}) => {
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  const read: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (/dolby-tracks|api\/video/.test(pathname) && request.headers().range)
      read.push(pathname)
  })
  await loginAsBruno(page)
  const video = await playFile(page, 'no-cors/dolby-tracks.mkv', {
    language: 'de',
    position: 12_000,
    remux: true,
    proxied: true,
  })
  await expect(video).toHaveAttribute('src', /^blob:/)
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  await expect(page.getByRole('alert')).toHaveCount(0)
  // Its host is asked first.
  expect(read[0]).toBe('/no-cors/dolby-tracks.mkv')
  expect(read).toContain('/api/video/e2e')
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 36))
  await expectTone(page, GERMAN)
  await expectMoving(video)
})

test('a converter that says nothing gives way to the Finder after 7 s, before its 15 s are over (#5751)', async ({
  page,
}) => {
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  // It takes the request and never answers.
  const pieces: { asked: number; left?: number }[] = []
  let finder: number | undefined
  await page.route('**/converted/**', () => {
    pieces.push({ asked: performance.now() })
  })
  page.on('requestfailed', (request) => {
    if (request.url().includes('/converted/'))
      pieces.at(-1)!.left = performance.now()
  })
  page.on('request', (request) => {
    if (request.url().includes('/api/video/')) finder ??= performance.now()
  })
  await loginAsBruno(page)
  const video = await playFile(page, 'no-cors/dolby-tracks.mkv', {
    language: 'de',
    position: 12_000,
    converted: ['en', 'de'],
    proxied: true,
    startsWithin: 14_000,
  })
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(pieces).toHaveLength(1)
  const [{ asked, left }] = pieces as [{ asked: number; left: number }]
  expect(finder! - asked).toBeGreaterThan(6500)
  expect(finder! - asked).toBeLessThan(12_000)
  // The two never read at once.
  expect(left).toBeLessThanOrEqual(finder!)
})

test('a seek to just before the stretch the page holds reads the film there (reported failure 568)', async ({
  page,
}) => {
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  await loginAsBruno(page)
  const video = await playFile(page, 'no-cors/dolby-tracks.mkv', {
    language: 'de',
    position: 28_000,
    remux: true,
    proxied: true,
  })
  await expect(video).toHaveAttribute('src', /^blob:/)
  await listen(video)
  const seek = (time: number) =>
    video.evaluate((v: HTMLVideoElement, to) => (v.currentTime = to), time)
  const starts = () =>
    video.evaluate((v: HTMLVideoElement) =>
      v.seeking || !v.buffered.length ? undefined : v.buffered.start(0),
    )
  // The clip has a keyframe every 2 s: what the page holds begins at one.
  await seek(20.1)
  await expect.poll(starts).toBeCloseTo(20, 1)
  await seek(19.7)
  await expect.poll(starts).toBeCloseTo(18, 1)
  await expectTone(page, GERMAN)
  await expectMoving(video)
})

test('the site gives a video only to who is signed in, and none by a token nobody was given (#3619)', async ({
  page,
}) => {
  const path = '/api/video/' + 'A'.repeat(43)
  for (const method of ['GET', 'HEAD'])
    expect((await page.request.fetch(path, { method })).status()).toBe(401)
  await loginAsBruno(page)
  for (const method of ['GET', 'HEAD']) {
    const reply = await page.request.fetch(path, { method })
    expect(reply.status()).toBe(404)
    expect(reply.headers()['cache-control']).toBe('no-store')
  }
})

test('an MKV the browser plays by itself stays with it, and one it refuses is read by the page', async ({
  page,
}) => {
  await loginAsBruno(page)
  const video = await playFile(page, 'audio-tracks.mkv', {
    language: 'en',
    remux: true,
  })
  await expect(video).toHaveAttribute('src', /audio-tracks\.mkv$/)

  // A browser that opens no MKV.
  await page.addInitScript(() => {
    Element.prototype.setAttribute = new Proxy(
      Reflect.get(Element.prototype, 'setAttribute') as (
        name: string,
        value: string,
      ) => void,
      {
        apply(set, element: Element, [name, value]: [string, string]) {
          if (name === 'src' && value.endsWith('.mkv'))
            element.dispatchEvent(new Event('error'))
          else Reflect.apply(set, element, [name, value])
        },
      },
    )
  })
  const read = await playFile(page, 'audio-tracks.mkv', {
    language: 'en',
    position: 7000,
    remux: true,
  })
  await expect(read).toHaveAttribute('src', /^blob:/)
  await listen(read)
  await expectTone(page, ENGLISH)
  await expectMoving(read)
})

test('a film resumed past its start is not taken for a silent file before its sound arrives', async ({
  page,
}) => {
  await loginAsBruno(page)
  // A phone's decoder counts its first sound only once the film moves.
  await page.addInitScript(() => {
    const name = 'webkitAudioDecodedByteCount'
    const { prototype } = HTMLMediaElement
    const count = Reflect.get(
      Object.getOwnPropertyDescriptor(prototype, name)!,
      'get',
    ) as (this: HTMLMediaElement) => number
    Object.defineProperty(prototype, name, {
      get(this: HTMLMediaElement) {
        const { played } = this
        const moved = played.length > 0 && played.end(0) - played.start(0) > 0.5
        return moved ? count.call(this) : 0
      },
    })
  })
  let searches = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/resolver')) searches++
  })
  const video = await playFile(page, 'audio-tracks.mkv', {
    language: 'en',
    position: 7000,
    remux: true,
  })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(10)
  expect(searches).toBe(1)
})

test('a file that plays as it is loads no converter', async ({ page }) => {
  const loads = readerLoads(page)
  await loginAsBruno(page)
  await playFile(page, 'audio-tracks.mkv')
  expect(loads).toEqual([])
})

// A Real-Debrid link plays in the page but sends no CORS header, so its other
// tracks came from nowhere but the Motor. Its converted version is readable,
// in pieces of some seconds (#2879).

/** The seconds asked of the converter, by track. */
function piecesAsked(page: Page) {
  const asked: string[] = []
  page.on('request', (request) => {
    const piece = /converted\/(\w+)\/.*t=(\d+)/.exec(request.url())
    if (piece) asked.push(`${piece[1]} ${piece[2]}`)
  })
  return asked
}

test('a Real-Debrid link starts in German from its second track, goes on past the end of a piece and seeks (#2879)', async ({
  page,
}) => {
  const asked = piecesAsked(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'no-cors/audio-tracks.mkv', {
    language: 'de',
    position: 5000,
    remux: true,
    converted: ['en', 'de'],
  })
  await expect(video).toHaveAttribute('src', /^blob:/)
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  // One request for the start, the next from where that piece ended.
  await expect.poll(() => asked.length).toBeGreaterThan(1)
  expect(asked[0]).toBe('ger1 5')
  expect(asked.filter((piece) => piece === 'ger1 5')).toHaveLength(1)
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 14.5))
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(17)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  // Back before the start: another piece.
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 1))
  await expectTone(page, GERMAN)
  await expectMoving(video)
  // The film ends by itself.
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 38))
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.ended), {
      timeout: 15_000,
    })
    .toBe(true)
})

test('a link the addons name in one language plays at once, and the menu switches it to German (#2879)', async ({
  page,
}) => {
  const asked = piecesAsked(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'no-cors/audio-tracks.mkv', {
    language: 'en',
    remux: true,
    converted: ['en'],
  })
  await expect(video).toHaveAttribute('src', /audio-tracks\.mkv$/)
  expect(asked).toEqual([])
  await pauseAt(video, 8, true)
  const audio = await audioGroup(page)
  const german = audio.getByRole('radio', { name: /^Alemão(\s*mono)?$/ })
  await german.click()
  await expect(german).toBeChecked()
  await expect(video).toHaveAttribute('src', /^blob:/)
  await expect.poll(() => position(video)).toEqual({ paused: true, time: 8 })
  await page.keyboard.press('Escape')
  await listen(video)
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expectTone(page, GERMAN)
  await expectMoving(video)
})

test('while the converter is out, the link plays as the browser plays it once she says so, and the converter is left alone (#2879)', async ({
  page,
}) => {
  const asked = piecesAsked(page)
  await loginAsBruno(page)
  await page.route('**/converted/**', (route) =>
    route.fulfill({
      status: 503,
      headers: { 'access-control-allow-origin': '*' },
      json: { error: 'transcoding_error' },
    }),
  )
  let searches = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/resolver')) searches++
  })
  const video = await playFile(page, 'no-cors/audio-tracks.mkv', {
    language: 'de',
    remux: true,
    converted: ['en', 'de'],
    asks: true,
  })
  await expect(video).toHaveAttribute('src', /audio-tracks\.mkv$/)
  expect(asked).toHaveLength(1)
  // The file did not fail: no other is searched for (#2904).
  expect(searches).toBe(1)
  await expect(page.getByText(/alemão/i).first()).toBeVisible()
})

test('a converter that answers once with no film is asked again, and the film starts in German (#2936)', async ({
  page,
}) => {
  const asked = piecesAsked(page)
  await loginAsBruno(page)
  await page.route(
    '**/converted/**',
    (route) =>
      route.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'video/mp4',
        body: '',
      }),
    { times: 1 },
  )
  const video = await playFile(page, 'no-cors/audio-tracks.mkv', {
    language: 'de',
    position: 5000,
    remux: true,
    converted: ['en', 'de'],
  })
  await expect(video).toHaveAttribute('src', /^blob:/)
  expect(asked.slice(0, 2)).toEqual(['ger1 5', 'ger1 5'])
  await listen(video)
  await expectTone(page, GERMAN)
})

test(
  'a converter out at the start still lists German, and is offered once it is back, at the same point (#2936)',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    let out = true
    await page.route('**/converted/**', (route) =>
      out
        ? route.fulfill({
            status: 503,
            headers: { 'access-control-allow-origin': '*' },
          })
        : route.fallback(),
    )
    const video = await playFile(page, 'no-cors/audio-tracks.mkv', {
      language: 'de',
      remux: true,
      converted: ['en', 'de'],
      asks: true,
    })
    await expect(video).toHaveAttribute('src', /audio-tracks\.mkv$/)
    const audio = await audioGroup(page)
    await expect(audio.getByRole('radio', { name: /^Inglês$/ })).toBeChecked()
    await expect(
      audio.getByRole('radio', { name: /^Alemão(\s*mono)?$/ }),
    ).toBeVisible()
    await page.keyboard.press('Escape')
    await pauseAt(video, 8, true)
    out = false
    const change = page.getByRole('button', { name: 'Trocar para alemão' })
    await expect(change).toBeVisible({ timeout: 15_000 })
    await snap(page, info, 'language-back', video.locator('../..'))
    await change.click()
    await expect(video).toHaveAttribute('src', /^blob:/)
    await expect(change).toHaveCount(0)
    await expect.poll(() => position(video)).toEqual({ paused: true, time: 8 })
    await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
    await listen(video)
    await video.evaluate((v: HTMLVideoElement) => v.play())
    await expectTone(page, GERMAN)
  },
)

test(
  'with the converter out, each text says so, and the notice covers no control (#3004)',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.route('**/converted/**', (route) =>
      route.fulfill({
        status: 503,
        headers: { 'access-control-allow-origin': '*' },
      }),
    )
    const video = await playFile(page, 'no-cors/audio-tracks.mkv', {
      language: 'de',
      remux: true,
      converted: ['en', 'de'],
      asks: true,
    })
    await expect(video).toHaveAttribute('src', /audio-tracks\.mkv$/)
    await pauseAt(video, 8, true)
    await expect(page.getByText('Alemão não toca aqui.')).toBeVisible()
    const phone = info.project.name === 'mobile'
    await clearOfControls(
      page,
      page.getByRole('link', {
        name: phone ? 'Abrir no app' : 'Instalar a extensão',
      }),
    )
    await snap(page, info, 'converter-out', video.locator('../..'))
    const audio = await audioGroup(page)
    await expect(page.getByText(/^O áudio em alemão depende/)).toBeVisible()
    await audio.getByRole('radio', { name: /^Alemão(\s*mono)?$/ }).click()
    await expect(
      page.getByText(/^Esta faixa depende do conversor do Real-Debrid/),
    ).toBeVisible({ timeout: 15_000 })
    await snap(page, info, 'converter-out-voice')
  },
)

for (const converted of [undefined, ['en']])
  test(`a link no page may read is fetched by the browser alone, never by the service worker (${converted ? 'Real-Debrid' : 'any other'})`, async ({
    page,
    context,
  }) => {
    // The browser refuses the middle of such a file to a page whose service
    // worker fetched its start (Opaque Response Blocking).
    const media = 'https://media.example/audio-tracks.mkv'
    const readers: string[] = []
    await context.route(media, async (route) => {
      const request = route.request()
      const by = request.serviceWorker() ? 'worker' : request.resourceType()
      readers.push(by)
      if (by !== 'media') return route.abort()
      const response = await route.fetch({
        url: `http://localhost:${GOOGLE_PORT}/no-cors/audio-tracks.mkv`,
      })
      await route.fulfill({ response })
    })
    await loginAsBruno(page)
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    const video = await playFile(page, media, {
      language: 'en',
      position: 7000,
      remux: true,
      converted,
    })
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(9)
    expect(readers).toContain('media')
    expect(readers).not.toContain('worker')
  })

for (const converted of [undefined, ['en', 'de']])
  test(`a seek made while another language opens is kept, ${converted ? 'from the converter' : 'from the file'} (#3223)`, async ({
    page,
  }) => {
    await loginAsBruno(page)
    const asked = piecesAsked(page)
    // A readable original takes precedence and ends at 20 s, before this resume.
    const file = converted ? 'no-cors/audio-tracks.mkv' : 'dolby-tracks.mkv'
    const video = await playFile(page, file, {
      language: 'de',
      position: 30_000,
      remux: true,
      converted,
    })
    await expect(video).toHaveAttribute('src', /^blob:/)
    await listen(video)
    await expectTone(page, GERMAN)
    if (converted) expect(asked[0]).toBe('ger1 30')
    // As the new stream takes the element, before it has any of the film.
    await video.evaluate((v: HTMLVideoElement) => {
      new MutationObserver((_, observer) => {
        observer.disconnect()
        v.currentTime = 10
      }).observe(v, { attributeFilter: ['src'] })
    })
    const audio = await audioGroup(page)
    await audio.getByRole('radio', { name: /^Inglês$/ }).click()
    await expectTone(page, ENGLISH)
    await expectMoving(video)
    const { time } = await position(video)
    expect(time).toBeGreaterThanOrEqual(10)
    expect(time).toBeLessThan(25)
    if (converted) expect(asked).toContain('eng1 10')
  })

test('an empty resume piece recovers German from before the requested point without playing early (#4785)', async ({
  page,
}) => {
  const asked = piecesAsked(page)
  await loginAsBruno(page)
  await page.addInitScript(() => {
    document.addEventListener(
      'playing',
      ({ target }) => {
        if (target instanceof HTMLVideoElement)
          target.dataset.firstPlay ??= String(target.currentTime)
      },
      true,
    )
  })
  await page.route(/\/converted\/.*\?t=5$/, (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'video/mp4',
      body: '',
    }),
  )
  const video = await playFile(page, 'no-cors/audio-tracks.mkv', {
    language: 'de',
    position: 5750,
    remux: true,
    converted: ['en', 'de'],
  })
  expect(asked.slice(0, 3)).toEqual(['ger1 5', 'ger1 5', 'ger1 2'])
  await expect(video).toHaveAttribute('data-first-play', /./)
  const first = Number(await video.getAttribute('data-first-play'))
  expect(first).toBeGreaterThanOrEqual(5.75)
  expect(first).toBeLessThan(6)
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
})
