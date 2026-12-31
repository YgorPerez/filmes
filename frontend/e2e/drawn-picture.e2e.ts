import { devices, type Locator, type Page } from '@playwright/test'
import { LEFT, RIGHT } from './hdr-clip'
import {
  audioGroup,
  COMMENTARY,
  ENGLISH,
  expectClipColors,
  expectColor,
  expectDolbyColors,
  expectDolbyFrame,
  expectMoving,
  expectPictureOf,
  expectTone,
  GERMAN,
  listen,
  pauseAt,
  playFile,
  position,
  serveEpisodes,
  sleeper,
  withHevc,
  withoutHevc,
} from './embedded-audio-support'
import {
  browseSeason,
  startTheCut,
  watchForGaps,
  openPlayerPanel,
  serveLoopedEpisode,
} from './playback-support'
import { barPointer, pickVersion } from './playback-steps'
import { expect, loginAsBruno, reactHydrated, test } from './support'

// A picture the browser cannot decode, which the page decodes itself: HEVC
// converted to H.264 (#2878), HDR and Dolby Vision drawn over the player (spec
// #3157). Only a computer does it, so the phone's run says it is one.

test.use({ userAgent: devices['Desktop Chrome'].userAgent })

test('an HEVC file the browser cannot decode plays converted by the page, with its sound, seeks and the other track (#2878)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hevc-tracks.mkv', {
    language: 'de',
    position: 5000,
    remux: true,
    startsWithin: 15_000,
  })
  await expect(video).toHaveAttribute('src', /^blob:/)
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  // A drag on the bar converts from where she lets go (#3762).
  const pointer = await barPointer(page, video, false)
  await pointer.press(5)
  await pointer.move(10)
  await pointer.move(15)
  await expect(pointer.bar.locator('[data-seek-mark]')).toBeVisible()
  await pointer.release()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(14)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  const english = (await audioGroup(page)).getByRole('radio', {
    name: /^Inglês/,
  })
  await english.click()
  await expect(english).toBeChecked()
  await expectTone(page, ENGLISH)
  await expectMoving(video)
})

test('an HEVC file in HDR the browser cannot decode plays in the colours of an ordinary screen (#3138)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-tracks.mkv', {
    language: 'de',
    position: 3000,
    remux: true,
  })
  await expect(video).toHaveAttribute('src', /^blob:/)
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  await expectClipColors(video)
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 9))
  await expectTone(page, GERMAN)
  await expectMoving(video)
  await expectClipColors(video)
  // It goes on to the film's end.
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 18.5))
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.ended))
    .toBe(true)
  await expectPictureOf(video, 20)
})

test('a film in HLG has the colours of an ordinary screen (#3159)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hlg-tracks.mkv', {
    language: 'de',
    remux: true,
  })
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  await expectClipColors(video)
})

for (const [name, file] of [
  ['profile 8 over HDR10', 'dv81-tracks.mkv'],
  ['profile 8 over HLG', 'dv84-tracks.mkv'],
  ['profile 7, as a disc has it,', 'dv7-tracks.mkv'],
])
  test(`a film in Dolby Vision ${name} plays from its base layer in the right colours (#3160)`, async ({
    page,
  }) => {
    await withoutHevc(page)
    await loginAsBruno(page)
    const video = await playFile(page, file!, { language: 'de', remux: true })
    await listen(video)
    await expectTone(page, GERMAN)
    await expectMoving(video)
    await pauseAt(video, 4, true)
    await expectClipColors(video)
  })

/** The browser never gets a file it would show in green and purple. */
function filesPlayed(page: Page) {
  const played: string[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'media') played.push(request.url())
  })
  return (file: string) => played.filter((url) => url.endsWith(file))
}

/** Dolby Vision the page cannot draw goes to the next source. */
async function expectRefused(page: Page, file: string) {
  const played = filesPlayed(page)
  await loginAsBruno(page)
  const video = await playFile(page, file, {
    language: 'de',
    remux: true,
    next: 'fixture.webm',
  })
  await expect(video).toHaveAttribute('src', /fixture\.webm$/)
  expect(played(file)).toEqual([])
}

test.describe('Dolby Vision with no base layer', () => {
  for (const [name, file, prepare] of [
    ['with no HEVC decoder', 'dv5-tracks.mkv', withoutHevc],
    ['that decodes HEVC', 'dv5-tracks.mkv', withHevc],
    [
      'that decodes Dolby Vision, from a file that does not say it,',
      'dv5-silent.mkv',
      (page: Page) => withHevc(page, true),
    ],
  ] as const)
    test(`a browser ${name} shows it in the right colours, before and after its metadata changes (#3161)`, async ({
      page,
    }) => {
      const played = filesPlayed(page)
      await prepare(page)
      await loginAsBruno(page)
      const video = await playFile(page, file, { language: 'de', remux: true })
      await listen(video)
      await expectTone(page, GERMAN)
      await expectMoving(video)
      await pauseAt(video, 1, true)
      for (const time of [1.52, 4.23, 2.98, 3.02])
        await expectDolbyFrame(video, time)
      expect(played(file)).toEqual([])
    })

  test('each frame of a film that plays has its own metadata (#3161)', async ({
    page,
  }) => {
    await withoutHevc(page)
    await loginAsBruno(page)
    const video = await playFile(page, 'dv5-mixed.mkv', {
      language: 'de',
      remux: true,
    })
    const ended = () => video.evaluate((v: HTMLVideoElement) => v.ended)
    while (!(await ended())) await expectDolbyColors(video)
  })

  test('each frame sought has its own metadata, also one shown before the keyframe it comes after (#3161)', async ({
    page,
  }) => {
    await withoutHevc(page)
    await loginAsBruno(page)
    const video = await playFile(page, 'dv5-mixed.mkv', {
      language: 'de',
      remux: true,
    })
    await pauseAt(video, 0.5, true)
    // Frames 21 to 23 and 45 to 47 come after the keyframe they go before.
    for (const frame of [22, 47, 26, 58, 45, 73, 25, 0])
      await expectDolbyFrame(video, (frame + 0.5) / 24)
  })

  for (const [name, file, prepare] of [
    ['an MP4 tagged for it', 'dv5-tracks.mp4', withHevc],
    ['a file whose metadata is broken', 'dv5-broken.mkv', withHevc],
    ['a file whose metadata breaks midway', 'dv5-breaks.mkv', withoutHevc],
  ] as const)
    test(`${name} is never shown: the next source plays (#3161)`, async ({
      page,
    }) => {
      await prepare(page)
      await expectRefused(page, file)
    })

  // The MP4 says what it is after its film.
  for (const file of ['dv5-tracks.mkv', 'dv5-late.mp4'])
    test(`a browser that decodes it keeps the film, ${file} (#3160)`, async ({
      page,
    }) => {
      await withHevc(page, true)
      await loginAsBruno(page)
      const video = await playFile(page, file, { language: 'de', remux: true })
      await expect(video).toHaveAttribute('src', new RegExp(file + '$'))
    })
})

test.describe('Dolby Vision with no base layer, on a phone', () => {
  test.use({ userAgent: devices['Pixel 7'].userAgent })

  test('it is never shown, even where the browser decodes HEVC: the next source plays (#3161)', async ({
    page,
  }) => {
    await withHevc(page)
    await expectRefused(page, 'dv5-tracks.mkv')
  })
})

test('a paused HDR film shows the frame of each seek, and changes its audio and its speed at the same point (#3159)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-tracks.mkv', {
    language: 'de',
    position: 5000,
    remux: true,
  })
  await listen(video)
  await pauseAt(video, 13.5, true)
  await expectPictureOf(video, 13.5)
  for (const time of [4.25, 16, 15.5, 7]) {
    await video.evaluate((v: HTMLVideoElement, to) => {
      v.currentTime = to
    }, time)
    await expectPictureOf(video, time)
  }
  await expectClipColors(video)
  const before = await video.getAttribute('src')
  const english = (await audioGroup(page)).getByRole('radio', {
    name: /^Inglês/,
  })
  await english.click()
  await expect(video).not.toHaveAttribute('src', before!)
  await expect(english).toBeChecked()
  await expect.poll(() => position(video)).toEqual({ paused: true, time: 7 })
  await expectPictureOf(video, 7)
  await page.keyboard.press('Escape')
  // The bar of a phone has no room for it.
  await openPlayerPanel(page, 'Opções')
  await page
    .getByRole('dialog', { name: 'Opções' })
    .getByRole('button', { name: /^Velocidade/ })
    .click()
  const faster = page.getByRole('radio', { name: '1,5×' })
  await faster.click()
  await expect(faster).toBeChecked()
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expectTone(page, ENGLISH)
  await expectMoving(video)
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.playbackRate),
    'the speed she chose',
  ).toBe(1.5)
})

/** A blue block in the left quarter, tall enough for the controls to lift. */
const BLUE_BLOCK = [
  '[Script Info]',
  'ScriptType: v4.00+',
  'PlayResX: 640',
  'PlayResY: 360',
  '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Default,Arial,20,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1',
  '[Events]',
  'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:07.00,0:00:19.00,Default,,0,0,0,,{\\pos(40,80)\\p1\\c&HFF0000&}m 0 0 l 80 0 80 200 0 200',
].join('\n')

test('an HDR film fills the screen in its proportions, with a styled subtitle over it and no floating window (#3159)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-tracks.mkv', {
    language: 'de',
    position: 5000,
    remux: true,
    styledSubtitles: BLUE_BLOCK,
  })
  await listen(video)
  await expectTone(page, GERMAN)
  await openPlayerPanel(page, 'Legenda')
  await page.getByRole('radio', { name: /Português.*com estilo/ }).click()
  await page.keyboard.press('Escape')
  const square = [80 / 640, 180 / 360] as const
  await expectColor(video, square, LEFT)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 9
  })
  const showsSquare = async () => {
    await expect(async () => {
      await expectColor(video, square, [0, 0, 255])
    }).toPass()
    // Its edges, in the picture's own proportions.
    await expectColor(video, [30 / 640, 0.5], LEFT)
    await expectColor(video, [130 / 640, 0.5], LEFT)
  }
  await showsSquare()
  await page.keyboard.press('Escape')
  await openPlayerPanel(page, 'Opções')
  await expect(
    page
      .getByRole('dialog', { name: 'Opções' })
      .getByRole('button', { name: /^Velocidade/ }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Janela flutuante' }),
  ).toHaveCount(0)
  await page.keyboard.press('Escape')
  // A phone turned on its side: the screen has the picture's proportions.
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect
    .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(true)
  await showsSquare()
  await expectPictureOf(video, 9)
  await expectClipColors(video)
})

test('an HDR film goes on in a hidden tab, and shows the frame of its time once back (#3159)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-tracks.mkv', {
    language: 'de',
    remux: true,
  })
  await listen(video)
  await expectTone(page, GERMAN)
  // A tab of a headless Chrome is never hidden: the page is told it is.
  const hide = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        value: hidden,
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  const before = await time()
  await hide(true)
  await expect.poll(time).toBeGreaterThan(before + 2)
  await expectTone(page, GERMAN)
  await hide(false)
  await expectMoving(video)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await expectPictureOf(video, await time())
})

const BLACK = [0, 0, 0] as const

/** The film goes to `time`. */
const seek = (video: Locator, time: number) =>
  video.evaluate((v: HTMLVideoElement, to) => {
    v.currentTime = to
  }, time)

const ended = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => v.ended)

test('an HDR film sought past what was read, again and again on a slow connection, shows the frame of each seek (#3157)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  // Some six times as fast as the film: each seek leaves before the packets up
  // to the next keyframe came.
  const video = await playFile(page, 'hdr-long.mkv?rate=60000', {
    language: 'de',
    remux: true,
  })
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  for (const time of [30.5, 40.5, 50.5, 60.5, 70.5]) {
    await seek(video, time)
    await expectPictureOf(video, time)
  }
})

test('an HDR film goes on after the computer slept (#3157)', async ({
  page,
}) => {
  const sleep = await sleeper(page)
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-tracks.mkv', {
    language: 'de',
    remux: true,
    next: 'fixture.webm',
  })
  await expectMoving(video)
  const drawn = await video.getAttribute('src')
  await sleep()
  await expectMoving(video)
  await expectClipColors(video)
  await pauseAt(video, 9, true)
  await expectPictureOf(video, 9)
  expect(await video.getAttribute('src')).toBe(drawn)
})

test('an HDR film with every frame a keyframe plays to its end (#3157)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-intra.mkv', {
    language: 'de',
    remux: true,
  })
  await expectMoving(video)
  await seek(video, 34.5)
  await expect.poll(() => ended(video)).toBe(true)
  await expectPictureOf(video, 36)
})

test('an HDR film goes on after its sound ends, and to the end of a sound that is longer (#3157)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-long.mkv', {
    language: 'en',
    position: 38_000,
    remux: true,
  })
  await listen(video)
  await expectTone(page, ENGLISH)
  // The sound ends at 40 s and the picture at 80 s.
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(41)
  await expectMoving(video)
  await pauseAt(video, 60.5, true)
  await expectPictureOf(video, 60.5)
  // A track is tried at a point where only it has sound.
  await (await audioGroup(page)).getByRole('radio', { name: /^Alemão/ }).click()
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expectTone(page, GERMAN)
  await expectMoving(video)
  // The other way around: this sound goes on for 36 s after the picture.
  await seek(video, 78.5)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(80.5)
  await expectPictureOf(video, 80)
  await expectTone(page, GERMAN)
})

test('the DTS, TrueHD and Dolby sounds of a disc play with an HDR picture (#3157)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-disc.mkv', {
    language: 'de',
    remux: true,
  })
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  const picks = [
    [
      async () => {
        const audio = await audioGroup(page)
        await audio.getByRole('radio', { name: /^Inglês/ }).click()
      },
      ENGLISH,
    ],
    [
      async () => {
        await audioGroup(page)
        await pickVersion(page, 'Alemão', /faixa 3$/)
      },
      COMMENTARY,
    ],
  ] as const
  for (const [pick, tone] of picks) {
    await pauseAt(video, 2, true)
    const before = await video.getAttribute('src')
    await pick()
    await expect(video).not.toHaveAttribute('src', before!)
    await page.keyboard.press('Escape')
    await expectPictureOf(video, 2)
    await video.evaluate((v: HTMLVideoElement) => v.play())
    await expectTone(page, tone)
    await expectMoving(video)
    await expectClipColors(video)
  }
})

test('an HDR film starts at the frame where she stopped, and saves where she stops again (#3157)', async ({
  page,
}) => {
  await withoutHevc(page)
  // The browser starts nothing by itself, so the first frame stays.
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () =>
      Promise.reject(new DOMException('No gesture', 'NotAllowedError'))
  })
  const saved: number[] = []
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/tv/posicao')) return
    const { position } = request.postDataJSON() as { position?: number }
    if (position !== undefined) saved.push(position)
  })
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-tracks.mkv', {
    language: 'de',
    position: 7250,
    remux: true,
  })
  await expectPictureOf(video, 7.25)
  await pauseAt(video, 12.5, true)
  await expectPictureOf(video, 12.5)
  await page.goto('/')
  await expect.poll(() => saved.at(-1)).toBe(12_500)
})

test('an HDR film keeps its proportions in a window of any other (#3157)', async ({
  page,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-tracks.mkv', {
    language: 'de',
    remux: true,
  })
  await pauseAt(video, 9, true)
  await page.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect
    .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(true)
  const shows = (colors: [number, number, readonly number[]][]) =>
    expect(async () => {
      for (const [x, y, color] of colors)
        await expectColor(video, [x, y], color)
    }).toPass()
  // Taller than the film: an eighth of it black above, and below.
  await page.setViewportSize({ width: 1200, height: 900 })
  await shows([
    [0.25, 0.18, BLACK],
    [0.25, 0.23, LEFT],
    [0.01, 0.86, LEFT],
    [0.99, 0.86, RIGHT],
    [0.25, 0.89, BLACK],
  ])
  // Wider: an eighth of it black on each side.
  await page.setViewportSize({ width: 1280, height: 540 })
  await shows([
    [0.11, 0.5, BLACK],
    [0.14, 0.5, LEFT],
    [0.14, 0.99, LEFT],
    [0.86, 0.5, RIGHT],
    [0.89, 0.5, BLACK],
  ])
})

for (const [way, first, second] of [
  ['into', 'fixture.webm', 'hdr-episode.mkv'],
  ['out of', 'hdr-episode.mkv', 'fixture.webm'],
] as const)
  test(`the next episode starts ${way} a film the page draws (#3157)`, async ({
    page,
  }) => {
    await withoutHevc(page)
    await serveLoopedEpisode(page)
    await serveEpisodes(page, { tt9050732: first, tt9050733: second })
    await loginAsBruno(page)
    await page.goto('/serie/tt9050703')
    await browseSeason(page, 1)
    const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
    await reactHydrated(start)
    await start.click()
    const plays = async (video: Locator, file: string) => {
      const drawn = file === 'hdr-episode.mkv'
      await expect(video).toHaveAttribute(
        'src',
        drawn ? /^blob:/ : /fixture\.webm$/,
      )
      if (drawn) {
        await expectMoving(video)
        await expectClipColors(video)
        return
      }
      // Its picture is one colour, which does not move: indigo, with a green
      // of 0 on Linux and of 15 on Windows.
      await expectColor(video, [0.5, 0.5], [75, 8, 130])
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeGreaterThan(0)
    }
    await plays(page.getByLabel('Reprodução de T1E2'), first)
    await page.locator('[data-player]').hover()
    await page.getByRole('button', { name: 'Próximo episódio' }).click()
    await plays(page.getByLabel('Reprodução de T2E1'), second)
  })

test('an HDR film whose graphics card is lost after a change of audio is not drawn again (#3157)', async ({
  page,
  context,
}) => {
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-tracks.mkv', {
    language: 'de',
    remux: true,
    next: 'fixture.webm',
  })
  const german = await video.getAttribute('src')
  const english = (await audioGroup(page)).getByRole('radio', {
    name: /^Inglês/,
  })
  await english.click()
  await expect(video).not.toHaveAttribute('src', german!)
  await expect(english).toBeChecked()
  await expectMoving(video)
  const cdp = await context.browser()!.newBrowserCDPSession()
  await cdp.send('Browser.crashGpuProcess')
  await expect(video).toHaveAttribute('src', /fixture\.webm$/)
})

test('a picture nobody here decodes is not played as sound alone: the next source plays (#3157)', async ({
  page,
}) => {
  await loginAsBruno(page)
  const video = await playFile(page, 'mpeg2-tracks.mkv', {
    language: 'de',
    remux: true,
    next: 'fixture.webm',
  })
  await expect(video).toHaveAttribute('src', /fixture\.webm$/)
})

/** An HDR film whose sound is ready, with what draws its picture held; gives
 * the plays the page timed, and what lets the drawing go. */
async function heldDrawing(page: Page) {
  const { promise, resolve } = Promise.withResolvers<'draws' | 'breaks'>()
  await page.context().route('**/show-worker*.js', async (route) =>
    (await promise) === 'draws'
      ? route.continue()
      : route.fulfill({
          contentType: 'text/javascript',
          body: 'throw new Error("no picture")',
        }),
  )
  const plays: { stages: Record<string, number> }[] = []
  await page.route('**/api/tv/desfecho', (route) => {
    const body = route.request().postDataJSON() as (typeof plays)[number]
    if (body.stages) plays.push(body)
    return route.fulfill({ status: 204 })
  })
  await withoutHevc(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'hdr-tracks.mkv', {
    language: 'de',
    remux: true,
    next: 'fixture.webm',
    starts: false,
  })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThanOrEqual(3)
  return { video, plays, release: resolve }
}

test('the game stays until the first frame the page draws, and the play is timed to it (#3250)', async ({
  page,
}) => {
  const { video, plays, release } = await heldDrawing(page)
  const game = page.locator('[data-cut-marker]')
  await startTheCut(page)
  await expect(page.locator('[data-cut-area]')).toContainText(
    'Preparando vídeo',
  )
  expect(plays).toEqual([])
  release('draws')
  await expect(game).toHaveCount(0)
  await expectMoving(video)
  await expect.poll(() => plays.length).toBe(1)
  const { firstFrame, playerReady } = plays[0]!.stages
  expect(firstFrame).toBeGreaterThan(playerReady!)
})

test('a drawing that breaks before its first frame keeps the game until the next source shows (#3250)', async ({
  page,
}) => {
  const { video, plays, release } = await heldDrawing(page)
  await startTheCut(page)
  // The next source's own first frame waits too.
  const asked = Promise.withResolvers<void>()
  const next = Promise.withResolvers<void>()
  await page.route(/fixture\.webm$/u, async (route) => {
    asked.resolve()
    await next.promise
    await route.continue()
  })
  const gaps = await watchForGaps(page)
  release('breaks')
  await asked.promise
  expect(await gaps()).toBe(0)
  expect(plays).toEqual([])
  next.resolve()
  await expect(video).toHaveAttribute('src', /fixture\.webm$/)
  await expect(page.locator('[data-cut-marker]')).toHaveCount(0)
  await expect.poll(() => plays.length).toBe(1)
  expect(plays[0]!.stages).toHaveProperty('firstFrame')
})
