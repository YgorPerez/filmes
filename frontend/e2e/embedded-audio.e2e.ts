import type { Locator, Page } from '@playwright/test'
import { GOOGLE_PORT } from './servers'
import { shownSubtitle } from './playback-support'
import { expect, loginAsBruno, reactHydrated, snap, test } from './support'

// Chrome plays an MKV's first audio track and lists none (#2570, map #2567),
// as Brave on Android does. The fixtures carry H.264 and three AAC tracks,
// each a tone of its own (fake-google.ts): what the speaker gets tells which
// track plays, not the menu.

const ENGLISH = 440
const GERMAN = 880
const COMMENTARY = 1320

/** The film plays `file` from the stand-in server; nothing she does here is
 * saved, so the phone and the desktop runs share no position. */
async function playFile(page: Page, file: string) {
  await page.route('**/api/tv/posicao', (route) => {
    const sample = route.request().postDataJSON() as { position?: number }
    return route.fulfill({
      json: { position: sample.position ?? 0, revisions: [] },
    })
  })
  await page.route('**/api/tv/assistida', (route) =>
    route.fulfill({ json: {} }),
  )
  await page.route('**/api/tv/resolver', async (route) => {
    const original = (await (await route.fetch()).json()) as object
    await route.fulfill({
      json: {
        ...original,
        url: `http://localhost:${GOOGLE_PORT}/${file}`,
        remux: false,
        sourceDetails: undefined,
      },
    })
  })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await video.waitFor({ state: 'visible' })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  return video
}

/** Paused at `time`, with the subtitle the profile shows (Portuguese) or
 * with none, turned off by hand. */
async function pauseAt(video: Locator, time: number, subtitle: boolean) {
  await video.evaluate((v: HTMLVideoElement, time) => {
    v.pause()
    v.currentTime = time
    v.dataset.original = 'yes'
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  }, time)
  await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
  if (subtitle) return
  await video.evaluate((v: HTMLVideoElement) => {
    for (const track of Array.from(v.textTracks)) track.mode = 'disabled'
  })
  await expect.poll(() => shownSubtitle(video)).toBe(undefined)
}

async function audioGroup(page: Page) {
  const panel = page.getByRole('dialog', { name: 'Áudio e legendas' })
  if (!(await panel.isVisible()))
    await page.getByRole('button', { name: 'Áudio e legendas' }).click()
  return panel.getByRole('group', { name: 'Áudio' })
}

/** Listens to the element from here on: an analyser behind it, its louder
 * frequency read on demand (`window.tone()`). */
async function listen(video: Locator) {
  await video.evaluate((v: HTMLVideoElement) => {
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 8192
    context.createMediaElementSource(v).connect(analyser)
    analyser.connect(context.destination)
    void context.resume()
    const bins = new Float32Array(analyser.frequencyBinCount)
    Object.assign(window, {
      tone() {
        analyser.getFloatFrequencyData(bins)
        let loudest = 0
        for (let index = 1; index < bins.length; index++)
          if (bins[index]! > bins[loudest]!) loudest = index
        if (bins[loudest]! < -90) return 0
        return Math.round((loudest * context.sampleRate) / analyser.fftSize)
      },
    })
  })
}

/** The frequency the speaker gets, within the analyser's resolution. */
async function expectTone(page: Page, frequency: number) {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Tone).tone()), {
      timeout: 10_000,
    })
    .toBeGreaterThan(frequency - 20)
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Tone).tone()))
    .toBeLessThan(frequency + 20)
}
type Tone = { tone(): number }

/** The picture moves: two frames a half second apart differ, and the
 * clock goes on. */
async function expectMoving(video: Locator) {
  const frame = () =>
    video.evaluate((v: HTMLVideoElement) => {
      const canvas = document.createElement('canvas')
      canvas.width = 48
      canvas.height = 27
      const context = canvas.getContext('2d')!
      context.drawImage(v, 0, 0, canvas.width, canvas.height)
      return Array.from(
        context.getImageData(0, 0, canvas.width, canvas.height).data,
      ).join()
    })
  const time = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  const first = await frame()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(time + 0.5)
  expect(await frame()).not.toBe(first)
}

const position = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => ({
    paused: v.paused,
    time: Math.round(v.currentTime),
  }))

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
      name: /^Faixa 1 · Inglês · mono · AAC$/,
    })
    const german = audio.getByRole('radio', {
      name: /^Faixa 2 · Alemão · mono · AAC$/,
    })
    const commentary = audio.getByRole('radio', {
      name: /^Faixa 3 · Alemão · mono · AAC · Kommentar · comentário$/,
    })
    await expect(english).toBeChecked()
    await expect(commentary).toBeVisible()
    await snap(page, info, 'embedded-tracks', video.locator('..'))
    await german.click()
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
    await (
      await audioGroup(page)
    )
      .getByRole('radio', { name: /^Faixa 3/ })
      .click()
    await expect(
      (await audioGroup(page)).getByRole('radio', { name: /^Faixa 3/ }),
    ).toBeChecked()
    await expect.poll(() => position(video)).toEqual({ paused: true, time })
    await expect.poll(() => shownSubtitle(video)).toBe(undefined)
    await page.keyboard.press('Escape')
    await video.evaluate((v: HTMLVideoElement) => v.play())
    await expectTone(page, COMMENTARY)
    await expectMoving(video)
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
  const german = audio.getByRole('radio', { name: /^Faixa 2 · Alemão/ })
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
  await expect(
    audio.getByRole('radio', { name: /^Faixa 1 · Alemão · mono/ }),
  ).toBeChecked()
  // This browser, for once, cannot play AAC in fragmented MP4.
  await page.evaluate(() => {
    const supported = MediaSource.isTypeSupported.bind(MediaSource)
    Object.assign(window, { supported })
    MediaSource.isTypeSupported = (type) =>
      !type.includes('mp4a') && supported(type)
  })
  const english = audio.getByRole('radio', { name: /^Faixa 2 · Inglês/ })
  await english.click()
  await expect(audio.getByRole('alert')).toContainText(
    'O navegador não reproduz esta faixa. O áudio anterior continua.',
  )
  await expect(
    audio.getByRole('radio', { name: /^Faixa 1 · Alemão · mono/ }),
  ).toBeChecked()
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
    .getByRole('radio', { name: /^Faixa 1 · Alemão · mono/ })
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
  await loginAsBruno(page)
  const video = await playFile(page, 'dolby-tracks.mkv')
  await listen(video)
  await pauseAt(video, 4, true)
  const audio = await audioGroup(page)
  const german = audio.getByRole('radio', {
    name: /^Faixa 2 · Alemão · mono · AC-3$/,
  })
  const commentary = audio.getByRole('radio', {
    name: /^Faixa 3 · Alemão · estéreo · E-AC-3 · Kommentar · comentário$/,
  })
  await expect(
    audio.getByRole('radio', { name: /^Faixa 1 · Inglês · mono · AAC$/ }),
  ).toBeChecked()
  await expect(commentary).toBeVisible()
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

  // The conversion stops some 30 s ahead of the playhead, short of the end.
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
  await (
    await audioGroup(page)
  )
    .getByRole('radio', { name: /^Faixa 3/ })
    .click()
  await expect(
    (await audioGroup(page)).getByRole('radio', { name: /^Faixa 3/ }),
  ).toBeChecked()
  await expect.poll(() => position(video)).toEqual({ paused: true, time })
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expectTone(page, COMMENTARY)
  await expectMoving(video)
})

/** Chooses the German AC-3 track and expects `message`, with the file still
 * on the element, paused where it was. */
async function expectKept(page: Page, video: Locator, message: string) {
  const audio = await audioGroup(page)
  await audio.getByRole('radio', { name: /^Faixa 2 · Alemão/ }).click()
  await expect(audio.getByRole('alert')).toContainText(message)
  await expect(
    audio.getByRole('radio', { name: /^Faixa 1 · Inglês/ }),
  ).toBeChecked()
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
