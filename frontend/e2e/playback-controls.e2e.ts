// The player's bar, its panels, the phone's layout, and what the Casa's viewers record.
import {
  browseSeason,
  expectApart,
  holdResolver,
  keepPositionsInPage,
  openPlayerPanel,
  playerChoices,
  serveLoopedEpisode,
} from './playback-support'
import type { Locator, Page, TestInfo } from '@playwright/test'
import {
  editSessionAttendees,
  removeHouseholdMember,
  pairTv,
  tvPosition,
  personRate,
  personView,
  sessionTonight,
} from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'
import {
  advancingVideo,
  barPointer,
  choosePlaying,
  closeDuringPause,
  enterCasa,
  expectPlaying,
  filmPage,
  holdClock,
  inFullscreen,
  openSources,
  sourceRadio,
  playbackRequests,
  startFilm,
  subtitlesPanel,
  switchSource,
  vlcLink,
  pickVersion,
} from './playback-steps'

test.describe.configure({ mode: 'default' })
test.beforeEach(({ isMobile }, info) =>
  test.skip(
    Boolean(isMobile) && !info.tags.includes('@layout'),
    'The two projects share Bruno’s saved positions and viewings',
  ),
)

/** The bar (#2043): Qualidade, Voz, Legenda, Velocidade, Opções and Tela cheia
 * on the right; up top, the title, Detalhes and the × (#3780). */
async function expectBar(
  page: Page,
  info: TestInfo,
  row: Locator,
  video: Locator,
) {
  const top = page.locator('[data-controls-top]')
  await expect(top.getByText('O Farol de Areia')).toBeVisible()
  await expect(row.getByText('O Farol de Areia')).toHaveCount(0)
  for (const name of ['Detalhes', 'Fechar o player'])
    await expect(top.getByRole('button', { name, exact: true })).toBeVisible()
  const right = [
    'Qualidade: 48p',
    'Voz',
    'Legenda',
    'Velocidade',
    'Opções',
    'Tela cheia',
  ]
  const names = await row
    .getByRole('button')
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => button.getClientRects().length > 0)
        .map((button) => button.getAttribute('aria-label')),
    )
  expect(names.slice(-right.length)).toEqual(right)
  for (const moved of ['Janela flutuante', 'Transmitir', 'Detalhes'])
    await expect(row.getByRole('button', { name: moved })).toHaveCount(0)
  await snap(page, info, 'bar', video.locator('..'))
}

/** Under a mouse, a panel is a window over its button, inside the player's
 * frame, and scrolls when it is taller (#3647). */
async function expectWindow(panel: Locator, opener: Locator, frame: Locator) {
  const button = (await opener.boundingBox())!
  const box = (await panel.boundingBox())!
  const picture = (await frame.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(button.y)
  expect(box.x).toBeLessThanOrEqual(button.x)
  expect(box.x + box.width).toBeGreaterThanOrEqual(button.x + button.width)
  expect(box.x + box.width).toBeLessThanOrEqual(picture.x + picture.width)
  expect(box.y).toBeGreaterThanOrEqual(picture.y)
  await expect(panel).toHaveCSS('overflow-y', 'auto')
}

/** Opções (#2043): two taps to Velocidade, its value on the row, back to the
 * same row, and the keyboard down the menu, into a list and back. */
async function walkOptions(
  page: Page,
  info: TestInfo,
  row: Locator,
  video: Locator,
) {
  // Two taps to Velocidade, its value on the row, back to the same row.
  const opener = row.getByRole('button', { name: 'Opções' })
  await opener.click()
  const menu = page.getByRole('dialog', { name: 'Opções' })
  // Both are in the quality button's panel (#3652).
  await expect(
    menu.getByRole('button', { name: /^(Fonte|Qualidade)/ }),
  ).toHaveCount(0)
  await expectWindow(menu, opener, video.locator('..'))
  const speed = menu.getByRole('button', { name: /^Velocidade/ })
  await expect(speed).toContainText('Normal')
  await expect(
    menu.getByRole('button', { name: /^Janela flutuante/ }),
  ).toBeVisible()
  // Her preferences are one tap out of the player (#2052).
  await expect(
    menu.getByRole('link', { name: 'Você › Reprodução' }),
  ).toHaveAttribute('href', '/reproducao')
  await snap(page, info, 'options', video.locator('..'))
  await speed.click()
  const speeds = page.getByRole('dialog', { name: 'Velocidade' })
  await expect(speeds.getByRole('radio', { name: 'Normal' })).toBeFocused()
  await snap(page, info, 'options-speed', video.locator('..'))
  await speeds.getByRole('radio', { name: '1,5×' }).click()
  await expect(video).toHaveJSProperty('playbackRate', 1.5)
  await speeds.getByRole('button', { name: 'Voltar ao menu' }).click()
  await expect(speed).toBeFocused()
  await expect(speed).toContainText('1,5×')

  // The keyboard reaches every row: down the menu, right into a list, left back.
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('button', { name: /^Imagem/ })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowRight')
  await expect(speeds.getByRole('radio', { name: '1,5×' })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(speed).toBeFocused()
  await expect(video).toHaveJSProperty('paused', true)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(opener).toBeFocused()
  return { opener, menu, speeds }
}

/** Qualidade, from the bar's button, which says the quality playing now. */
async function openQualities(page: Page, now: string) {
  await page.getByRole('button', { name: 'Qualidade: ' + now }).click()
  return page.getByRole('dialog', { name: 'Qualidade' })
}

test('Qualidade plays the exact quality from the paused time, and keeps it for this film (#3652)', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000106')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await expect(video).toHaveAttribute('src', /fixture-wide-2160.webm$/)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 18
  })
  await openPlayerPanel(page, 'Opções')
  await expect(video).toHaveCSS('object-fit', 'contain')
  await expect(video).toHaveCSS('background-color', 'rgb(0, 0, 0)')
  await page.getByRole('button', { name: /^Imagem.*Ajustar/ }).click()
  await page.getByRole('radio', { name: 'Preencher' }).click()
  await expect(video).toHaveCSS('object-fit', 'cover')
  await page.keyboard.press('Escape')
  const list = await openQualities(page, '4K')
  await expect(list.getByRole('radio')).toHaveCount(3)
  await expect(
    list.getByRole('radio', { name: 'Automática agora em 4K' }),
  ).toBeChecked()
  await snap(page, info, 'quality', video.locator('..'))
  const request = page.waitForRequest('**/api/tv/resolver')
  await list.getByRole('radio', { name: '720p' }).click()
  const asked = (await request).postDataJSON() as Record<string, unknown>
  expect(asked).toMatchObject({ exactQuality: 720, anyAudio: true, from: 0 })
  // The file that played last does not come back in its place (#3240).
  expect(asked).not.toHaveProperty('preferredFile')
  await expect(video).toHaveAttribute('src', /fixture-wide-720.webm$/)
  await expect(video).toHaveJSProperty('videoWidth', 1280)
  await expect(video).toHaveCSS('object-fit', 'cover')
  await expect(video).toHaveJSProperty('currentTime', 18)
  await expect(video).toHaveJSProperty('paused', true)
  const picked = await openQualities(page, '720p')
  await expect(picked.getByRole('radio', { name: '720p' })).toBeChecked()

  // Automática lets it go.
  const back = page.waitForRequest('**/api/tv/resolver')
  await picked.getByRole('radio', { name: 'Automática' }).click()
  expect((await back).postDataJSON()).not.toHaveProperty('exactQuality')
  await expect(video).toHaveAttribute('src', /fixture-wide-2160.webm$/)
  // The ceiling stays in Ajustes.
  await page.goto('/reproducao')
  await expect(
    page.getByRole('combobox', { name: 'Qualidade', exact: true }),
  ).toHaveValue('0')
})

test('a quality answers at once, and the film goes on until its file is ready (#3914)', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  await page.goto('/filme/tt9000106')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await expect(video).toHaveAttribute('src', /fixture-wide-2160.webm$/)
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 18
    v.dataset.original = 'yes'
  })
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  const frame = page.locator('[data-player]')
  let answer = await holdResolver(page)
  const pick = async (now: string, quality: string) => {
    await frame.hover()
    const list = await openQualities(page, now)
    await list.getByRole('radio', { name: quality }).click()
    await page.keyboard.press('Escape')
  }
  await pick('4K', '720p')
  const changing = page.getByRole('button', {
    name: 'Qualidade: 720p, mudando',
  })
  await expect(changing).toBeVisible()
  // The loading mark stands still for who asked for less motion.
  const turning = () =>
    changing
      .locator('[data-changing]')
      .evaluate((mark) => mark.getAnimations({ subtree: true }).length)
  expect(await turning()).toBeGreaterThan(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await turning()).toBe(0)
  await page.emulateMedia({ reducedMotion: null })
  const notice = frame
    .getByRole('status')
    .filter({ hasText: 'Mudando para 720p…' })
  await expect(notice).toHaveCount(1)
  const before = await time()
  await expect.poll(time).toBeGreaterThan(before)
  await expect(video).toHaveAttribute('data-original', 'yes')
  await snap(page, info, 'quality-changing', frame)

  // A tap on what plays: the answer to the first pick changes nothing.
  await pick('720p, mudando', '4K')
  await expect(frame.getByText('Continua em 4K.')).toBeVisible()
  answer()
  await expect(
    page.getByRole('button', { name: 'Qualidade: 4K', exact: true }),
  ).toBeVisible()
  await expect(video).toHaveAttribute('data-original', 'yes')

  answer = await holdResolver(page)
  await pick('4K', '720p')
  await expect(changing).toBeVisible()
  const left = await time()
  answer()
  await expect(video).toHaveAttribute('src', /fixture-wide-720.webm$/)
  await expect(video).toHaveJSProperty('videoWidth', 1280)
  await expect(frame.getByText('Tocando em 720p.')).toBeVisible()
  await expect(video).toHaveJSProperty('paused', false)
  expect(await time()).toBeGreaterThanOrEqual(left)
  await snap(page, info, 'quality-changed', frame)
})

test('a quality picked in an episode is there in the next one, from the same place (#3652)', async ({
  page,
}) => {
  await serveLoopedEpisode(page)
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  // The curated episode files list only their heights. Model the original
  // language on both so either one is eligible for a fixed quality.
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const result = (await response.json()) as { sourceDetails?: object[] }
    const audio = ['pt']
    const sourceDetails = result.sourceDetails?.map((file) => ({
      ...file,
      audio,
    }))
    await route.fulfill({ response, json: { ...result, audio, sourceDetails } })
  })
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const first = page.getByLabel('Reprodução de T1E2')
  await advancingVideo(first, 0)
  await expect(first).toHaveAttribute('src', /fixture.webm$/)
  await first.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 18
  })
  const list = await openQualities(page, '48p')
  await list.getByRole('radio', { name: '96p' }).click()
  await expect(first).toHaveAttribute('src', /fixture-96.webm$/)
  await expect(first).toHaveJSProperty('currentTime', 18)

  const request = page.waitForRequest('**/api/tv/resolver')
  await page.locator('[data-player]').hover()
  await page.getByRole('button', { name: 'Próximo episódio' }).click()
  const asked = (await request).postDataJSON() as Record<string, unknown>
  expect(asked).toMatchObject({ exactQuality: 96 })
  expect(asked).not.toHaveProperty('anyAudio')
  await expect(page.getByLabel('Reprodução de T2E1')).toHaveAttribute(
    'src',
    /fixture-96.webm$/,
  )
  const kept = await openQualities(page, '96p')
  await expect(kept.getByRole('radio', { name: '96p' })).toBeChecked()
})

test('the bar at the top has the title and Opções opens a menu whose rows show their value and open their own list', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await expectInView(page, video.locator('..'), 0)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const row = page.getByRole('group', { name: 'Controles' })
  await expectBar(page, info, row, video)

  const { opener, menu, speeds } = await walkOptions(page, info, row, video)

  // The bar's Velocidade is the same list in one tap.
  await row.getByRole('button', { name: 'Velocidade' }).click()
  await speeds.getByRole('radio', { name: 'Normal' }).click()
  await expect(video).toHaveJSProperty('playbackRate', 1)
  await page.keyboard.press('Escape')

  // Janela flutuante works from Opções.
  await opener.click()
  await menu.getByRole('button', { name: /^Janela flutuante/ }).click()
  await expect
    .poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement)))
    .toBe(true)
  await page.evaluate(() => document.exitPictureInPicture())

  // On a phone, Velocidade is in Opções alone, still two taps away.
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(row.getByRole('button', { name: 'Velocidade' })).toBeHidden()
  await snap(page, info, 'bar-390', video.locator('..'))
  await openPlayerPanel(page, 'Opções')
  await snap(page, info, 'options-390', video.locator('..'))
  await menu.getByRole('button', { name: /^Velocidade/ }).click()
  await expect(speeds.getByRole('radio', { name: 'Normal' })).toBeChecked()
})

/** The color of the screen at one point, as the eye sees it. */
async function pixelAt(page: Page, x: number, y: number) {
  const clip = { x: Math.round(x), y: Math.round(y), width: 1, height: 1 }
  const png = await page.screenshot({ clip })
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const canvas = new OffscreenCanvas(1, 1)
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3)
  }, png.toString('base64'))
}

/** WCAG's contrast of white over a color. */
function contrastWithWhite(rgb: number[]) {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 1.05 / (0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05)
}

/** The page around the player looks the same playing and paused (#2950). */
async function expectPageUnchanged(page: Page, video: Locator) {
  const box = (await video.boundingBox())!
  const around = () => pixelAt(page, 4, box.y + box.height / 2)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused))
    .toBe(false)
  const playing = await around()
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await expect.poll(around).toEqual(playing)
  await expect(page.locator('[data-player]')).toHaveCSS('outline-style', 'none')
}

/** Over a white picture, the controls sit on dark bands at the top and the
 * foot, with the middle clear: Voltar, Tela cheia and the time keep WCAG's
 * 3:1 for an icon (4.5:1 for the time) (#2052). The progress is in the
 * aisle light, not the velvet. */
async function expectBands(page: Page, frame: Locator, video: Locator) {
  // The paused video's slider still needs animation frames after the seek.
  await page.clock.resume()
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.style.filter = 'brightness(0) invert(1)'
    await new Promise<void>((resolve) => {
      v.addEventListener('seeked', () => resolve(), { once: true })
      v.currentTime = v.duration / 2
    })
  })
  const box = (await frame.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const close = frame.getByRole('button', { name: 'Fechar o player' })
  await expect(close).toBeVisible()
  const corner = async (control: Locator) => {
    const at = (await control.boundingBox())!
    return pixelAt(page, at.x + 2, at.y + 2)
  }
  const time = (await frame
    .getByText(/^\d+:\d\d$/)
    .first()
    .boundingBox())!
  await expect
    .poll(async () => contrastWithWhite(await corner(close)))
    .toBeGreaterThanOrEqual(3)
  const fullscreen = frame.getByRole('button', { name: 'Tela cheia' })
  expect(contrastWithWhite(await corner(fullscreen))).toBeGreaterThanOrEqual(3)
  const beside = await pixelAt(page, time.x - 4, time.y + time.height / 2)
  expect(contrastWithWhite(beside)).toBeGreaterThanOrEqual(4.5)
  const middle = await pixelAt(page, box.x + 8, box.y + box.height / 2)
  expect(Math.min(...middle)).toBeGreaterThan(240)
  // Half played: the fill runs past a third of the frame.
  const row = time.y + time.height / 2
  await expect
    .poll(() => pixelAt(page, box.x + box.width / 3, row))
    .toEqual([255, 181, 71])
}

test('while the film plays the page stays as it was, and the controls keep their contrast over a white picture', async ({
  page,
}, info) => {
  await page.clock.install()
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await holdClock(page)
  await snap(page, info, 'playing', undefined)
  await expectPageUnchanged(page, video)
  const frame = video.locator('..')
  await expectBands(page, frame, video)
  await snap(page, info, 'bands-white', frame)
})

/** The whole player shows as it starts, clear of the app's bar at the
 * screen's foot (`foot` px, the phone's tabs) (#2052). */
async function expectInView(page: Page, frame: Locator, foot: number) {
  const box = (await frame.boundingBox())!
  const { height } = page.viewportSize()!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(height - foot + 1)
}

/** Every button the player shows, the bar's and the picture's, takes a
 * finger: 44 px each way (#2051). */
async function expectTargets(frame: Locator) {
  const small = await frame.getByRole('button').evaluateAll((buttons) =>
    buttons
      .filter((button) => button.getClientRects().length > 0)
      .map((button) => ({
        name: button.getAttribute('aria-label'),
        box: button.getBoundingClientRect(),
      }))
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ name }) => name),
  )
  expect(small).toEqual([])
}

/** Mute alone and no Velocidade on a phone's bar, out of full screen: speed is
 * in Opções. */
async function expectPhoneBar(row: Locator) {
  await expect(row.getByRole('button', { name: 'Velocidade' })).toBeHidden()
  await expect(row.getByRole('button', { name: 'Silenciar' })).toBeVisible()
  await expect(row.getByRole('slider', { name: /volume/i })).toBeHidden()
}

/** In full screen sideways (#3651): the level under the finger, mute in one
 * tap each way, and two taps at that side leave the volume alone. */
async function expectTouchVolume(page: Page, info: TestInfo, video: Locator) {
  const row = page.getByRole('group', { name: 'Controles' })
  const heard = () =>
    video.evaluate((v: HTMLVideoElement) => [v.muted, v.volume])
  const level = row.locator('[data-volume-slider]')
  await expect(level).toBeVisible()
  const at = (await level.boundingBox())!
  expect(at.height).toBeGreaterThanOrEqual(44)
  const tapLevel = () =>
    page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2)
  await tapLevel()
  await expect.poll(heard).toEqual([false, 0.5])
  // The tap on it leaves the controls up.
  await expect(page.locator('[data-controls-content][data-idle]')).toHaveCount(
    0,
  )
  await row.getByRole('button', { name: 'Silenciar' }).tap()
  await expect.poll(heard).toEqual([true, 0.5])
  await row.getByRole('button', { name: 'Ativar o som' }).tap()
  await expect.poll(heard).toEqual([false, 0.5])

  await page.clock.runFor(6000)
  await expect(page.locator('[data-controls-content][data-idle]')).toHaveCount(
    1,
  )
  // Hidden, volume hears neither tap of a pair over it.
  const mute = (await level.locator('..').boundingBox())!
  for (const x of [at.x + at.width - 8, mute.x + 22]) {
    await page.touchscreen.tap(x, at.y + at.height / 2)
    await page.touchscreen.tap(x, at.y + at.height / 2)
    await page.clock.runFor(6000)
    expect(await heard()).toEqual([false, 0.5])
  }
  // Two taps at the picture's left still go back 10 s.
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 15))
  await page.touchscreen.tap(at.x, 120)
  await page.touchscreen.tap(at.x, 120)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeCloseTo(5, 0)
  expect(await heard()).toEqual([false, 0.5])
  await page.touchscreen.tap(at.x, 120)
  await expect(page.locator('[data-controls-content]')).toHaveCSS(
    'opacity',
    '1',
  )
  await snap(page, info, 'volume-landscape', video.locator('..'))
}

/** Each panel of the bar opens over the page's foot, under the picture,
 * which stays in view whole above it (#2051). */
async function expectSheets(page: Page, info: TestInfo, frame: Locator) {
  for (const name of ['Opções', 'Qualidade', 'Voz', 'Legenda'] as const) {
    await openPlayerPanel(page, name)
    const sheet = page.getByRole('dialog', { name, exact: true })
    await expect(sheet).toBeVisible()
    // The controls stay while a sheet is open, past their 5 s (#2052),
    // including play/pause in the middle since the sheet sits below the picture.
    await page.clock.runFor(6000)
    await expect(
      page.locator('[data-controls-bottom]').locator('..'),
    ).not.toHaveAttribute('data-idle')
    await expect(frame.locator('[data-controls-middle]')).toBeVisible()
    const picture = (await frame.boundingBox())!
    const box = (await sheet.boundingBox())!
    expect(picture.y).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(picture.y + picture.height - 1)
    // Down to the screen's foot, over the tabs (#2052).
    expect(box.y + box.height).toBeCloseTo(844, 0)
    expect(box.width).toBeGreaterThanOrEqual(389)
    await expectTargets(sheet)
    await snap(page, info, 'sheet-' + name, undefined)
    await sheet.getByRole('button', { name: 'Fechar' }).click()
    await expect(sheet).toHaveCount(0)
  }
}

/** In landscape and in fullscreen the panel is the side one, inside the
 * player at its right (#2051), and the film fits whole beside it (#3647). */
async function expectSidePanel(page: Page, info: TestInfo, frame: Locator) {
  const opener = page
    .getByRole('group', { name: 'Controles' })
    .getByRole('button', { name: 'Opções' })
  await opener.click()
  const panel = page.getByRole('dialog', { name: 'Opções' })
  const picture = (await frame.boundingBox())!
  const box = (await panel.boundingBox())!
  expect(box.x + box.width).toBeCloseTo(picture.x + picture.width, 0)
  expect(box.y).toBeCloseTo(picture.y, 0)
  // The panel's 20rem, never the whole picture.
  expect(box.width).toBeLessThanOrEqual(320)
  const film = (await frame.locator('video').boundingBox())!
  expect(film.x).toBeCloseTo(picture.x, 0)
  expect(film.x + film.width).toBeCloseTo(box.x, 0)
  await expect(frame.locator('video')).toHaveCSS('object-fit', 'contain')
  await snap(page, info, 'side-panel', undefined)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
}

/** A long submenu scrolls under its head: the way back and Fechar stay in
 * reach on a short screen (#2052). */
async function expectHeadStays(page: Page) {
  await page
    .getByRole('group', { name: 'Controles' })
    .getByRole('button', { name: 'Legenda' })
    .click()
  await page.getByRole('button', { name: /^Aparência/ }).click()
  const panel = page.getByRole('dialog', { name: 'Aparência' })
  await panel.getByText('Personalizar', { exact: true }).click()
  await panel.evaluate((dialog) => (dialog.scrollTop = dialog.scrollHeight))
  // Measured against the panel: a click may scroll the page itself.
  const top = (await panel.boundingBox())!.y
  for (const name of ['Voltar ao menu', 'Fechar']) {
    const head = (await panel.getByRole('button', { name }).boundingBox())!
    expect(head.y).toBeGreaterThanOrEqual(top)
    expect(head.y).toBeLessThan(top + 64)
  }
  await page.keyboard.press('Escape')
}

test('on a phone the panels rise as a sheet under the picture in portrait and stay at its side in landscape and fullscreen @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'The phone’s layout')
  await loginAsBruno(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/filme/tt9000106')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await holdClock(page)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const frame = video.locator('..')
  await expectInView(page, frame, 88)
  const row = page.getByRole('group', { name: 'Controles' })
  await expectPhoneBar(row)
  await expectTargets(frame)
  await snap(page, info, 'bar-portrait', undefined)
  // The small player has one button for the choices (#3654).
  await page.setViewportSize({ width: 360, height: 780 })
  const narrow = (await frame.boundingBox())!
  for (const name of ['Silenciar', 'Qualidade, voz e legenda', 'Tela cheia']) {
    const at = (await row.getByRole('button', { name }).boundingBox())!
    expect(at.x).toBeGreaterThanOrEqual(narrow.x)
    expect(at.x + at.width).toBeLessThanOrEqual(narrow.x + narrow.width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await expectSheets(page, info, frame)

  // Sideways, the picture fits over the tabs, and the bar is still the
  // phone's: play in the middle, mute alone (#2052).
  await page.setViewportSize({ width: 844, height: 390 })
  expect((await frame.boundingBox())!.height).toBeLessThanOrEqual(390 - 88)
  await expectPhoneBar(row)
  await expect(frame.locator('[data-controls-middle]')).toBeVisible()
  await expectSidePanel(page, info, frame)
  // Aparência is in Legenda once there is a subtitle.
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await expectHeadStays(page)

  await row.getByRole('button', { name: 'Tela cheia' }).click()
  await expect
    .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(true)
  await expectTouchVolume(page, info, video)
  await expectSidePanel(page, info, frame)
})

const OTHER_PANELS = /^(Detalhes|Voz|Legenda)$/

/** Opens Opções and taps `target` outside it: the panel closes, the focus
 * is back on Opções, and the paused film hears nothing of the tap. */
async function expectOnlyCloses(
  page: Page,
  video: Locator,
  target: Locator,
  position?: { x: number; y: number },
) {
  const row = page.getByRole('group', { name: 'Controles' })
  const choices = 'Qualidade, voz e legenda'
  const small = await playerChoices(page).isVisible()
  const opener = row.getByRole('button', { name: small ? choices : 'Opções' })
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await opener.click()
  const panel = page.getByRole('dialog', { name: small ? choices : 'Opções' })
  await expect(panel).toBeVisible()
  const [before, url] = [await time(), page.url()]
  const box = (await target.boundingBox())!
  const x = box.x + (position?.x ?? box.width / 2)
  const y = box.y + (position?.y ?? box.height / 2)
  if (test.info().project.name === 'mobile') await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await expect(panel).toHaveCount(0)
  await expect(opener).toBeFocused()
  await expect(page.getByRole('dialog', { name: OTHER_PANELS })).toHaveCount(0)
  await expect(video).toHaveJSProperty('paused', true)
  expect(await time()).toBe(before)
  expect(await inFullscreen(page)).toBe(false)
  expect(page.url()).toBe(url)
}

test('a tap outside a side panel only closes it and gives the focus back (#2891) @layout', async ({
  page,
  isMobile,
}) => {
  await loginAsBruno(page)
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
  // The two projects share Bruno's saved positions: a film each.
  await page.goto(isMobile ? '/filme/tt9000106' : '/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const picture = video.locator('..')
  const row = page.getByRole('group', { name: 'Controles' })
  const corner = { x: 40, y: 100 }
  await expectOnlyCloses(page, video, picture, corner)
  // Sideways, the panel is at the picture's side, over the bar's buttons.
  if (isMobile) {
    await page.setViewportSize({ width: 844, height: 390 })
    await expect(playerChoices(page)).toHaveCount(0)
    await expectOnlyCloses(page, video, picture, corner)
  }
  // The timeline near its start: the slider's thumb is where the film stopped,
  // which another test's saved position puts under the side panel (#3506).
  const timeline = page.getByRole('slider').first().locator('..')
  await expectOnlyCloses(page, video, timeline, { x: 40, y: 12 })
  const controls = isMobile
    ? [
        page.getByRole('button', { name: 'Detalhes', exact: true }),
        page
          .locator('[data-player]')
          .getByRole('button', { name: 'Fechar o player' }),
      ]
    : ['Voz', 'Legenda', 'Tela cheia', 'Opções'].map((name) =>
        row.getByRole('button', { name, exact: true }),
      )
  for (const control of controls) await expectOnlyCloses(page, video, control)
  // Out of the picture too: a link of the page does not open.
  if (!isMobile)
    await expectOnlyCloses(
      page,
      video,
      page.getByRole('link', { name: 'Explorar' }).first(),
    )
  // With the panel closed, the same tap acts again.
  await row.getByRole('button', { name: 'Voz', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'Voz', exact: true }),
  ).toBeVisible()
})

test('on a phone held upright a pause leaves only the controls, and turning it sideways while the film plays goes fullscreen and back @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'The phone’s layout')
  await page.clock.install()
  await loginAsBruno(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await holdClock(page)
  const watching = page.getByRole('region', { name: 'Você está assistindo' })
  const row = page.getByRole('group', { name: 'Controles' })

  // Upright, inline: a pause shows the controls and never the pause screen.
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await expect(row).toBeVisible()
  await expect(playerChoices(page)).toBeVisible()
  await page.clock.runFor(6000)
  await expect(watching).toHaveCount(0)
  await snap(page, info, 'paused-upright', undefined)

  // Sideways while it plays: fullscreen, where a pause shows the screen.
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await page.setViewportSize({ width: 844, height: 390 })
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await page.clock.runFor(6000)
  await expect(watching).toBeVisible()
  await snap(page, info, 'paused-sideways', undefined)

  // Upright again: out of fullscreen.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => inFullscreen(page)).toBe(false)

  // Paused, turning it does not go fullscreen.
  await page.setViewportSize({ width: 844, height: 390 })
  await page.clock.runFor(1000)
  expect(await inFullscreen(page)).toBe(false)
  expect((await video.boundingBox())?.height).toBeLessThan(390)
})

/** A phone whose browser turns the page when it is asked to hold it sideways,
 * as Chrome does on Android; `refuses`, one that says no. */
async function stubTurning(page: Page, refuses = false) {
  const asked: string[] = []
  await page.exposeFunction('turnPhone', async (to: string) => {
    asked.push(to)
    if (refuses) return
    await page.setViewportSize(
      to === 'landscape'
        ? { width: 844, height: 390 }
        : { width: 390, height: 844 },
    )
  })
  await page.addInitScript((refuses) => {
    const { turnPhone } = window as unknown as {
      turnPhone: (to: string) => Promise<void>
    }
    Object.assign(ScreenOrientation.prototype, {
      lock: async (to: string) => {
        await turnPhone(to)
        if (refuses) throw new DOMException('No', 'NotSupportedError')
      },
      unlock: () => void turnPhone('released'),
    })
  }, refuses)
  return asked
}

/** Opens a film on an upright phone, playing. */
async function playUpright(page: Page) {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const video = await startFilm(page, await filmPage(page))
  return { video, frame: video.locator('..') }
}

test('the × of the picture closes the film, upright and sideways, and full screen has only the arrow out of it (#3780, #3941) @layout', async ({
  page,
  isMobile,
}, info) => {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  const start = await filmPage(page)
  const frame = page.locator('[data-player]')
  for (const held of isMobile ? ['upright', 'sideways', 'whole'] : ['whole']) {
    if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
    const video = await startFilm(page, start)
    if (held === 'whole') {
      await frame.getByRole('button', { name: 'Tela cheia' }).click()
      await expect.poll(() => inFullscreen(page)).toBe(true)
    } else if (held === 'sideways') {
      // Paused, it stays in the page.
      await video.evaluate((v: HTMLVideoElement) => v.pause())
      await page.setViewportSize({ width: 844, height: 390 })
    }
    await video.dispatchEvent('pointermove', { pointerType: 'mouse' })
    await expectApart(frame)
    await snap(page, info, 'close-' + held, frame)
    if (held === 'whole') {
      await expect(
        frame.getByRole('button', { name: 'Fechar o player' }),
      ).toHaveCount(0)
      await frame.getByRole('button', { name: 'Voltar' }).click()
      await expect.poll(() => inFullscreen(page)).toBe(false)
    }
    await frame.getByRole('button', { name: 'Fechar o player' }).click()
    await expect(page.locator('video')).toHaveCount(0)
    await expect(start).toBeVisible()
    await expect(page).toHaveURL(/\/filme\//)
  }
})

test('Tela cheia turns the phone sideways and leaving lets it go; full screen by turning holds nothing @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'Only a phone turns')
  const asked = await stubTurning(page)
  const { video, frame } = await playUpright(page)

  await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => asked).toEqual(['landscape'])
  await expect
    .poll(() => video.boundingBox())
    .toEqual({ x: 0, y: 0, width: 844, height: 390 })
  expect(await inFullscreen(page)).toBe(true)
  await snap(page, info, 'fullscreen-turned', frame)
  await frame.getByRole('button', { name: 'Sair da tela cheia' }).click()
  await expect.poll(() => asked).toEqual(['landscape', 'released'])
  await expect.poll(() => inFullscreen(page)).toBe(false)
  await expect
    .poll(async () => (await video.boundingBox())?.width)
    .toBeLessThanOrEqual(390)
  await expect(video).toHaveJSProperty('paused', false)

  // The phone's own way out leaves it too, without the button.
  await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => asked.length).toBe(3)
  await page.evaluate(() => document.exitFullscreen())
  await expect.poll(() => asked.at(-1)).toBe('released')
  await expect
    .poll(async () => (await video.boundingBox())?.width)
    .toBeLessThanOrEqual(390)

  // Turned by hand, nothing is held, so turning it upright leaves.
  const before = asked.length
  await page.setViewportSize({ width: 844, height: 390 })
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => inFullscreen(page)).toBe(false)
  expect(asked).toHaveLength(before)
})

test('a phone that refuses to turn still goes to full screen, and nothing else changes @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'Only a phone turns')
  const asked = await stubTurning(page, true)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const { video, frame } = await playUpright(page)
  await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => asked).toEqual(['landscape'])
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await expect(video).toHaveJSProperty('paused', false)
  expect(await video.boundingBox()).toMatchObject({ width: 390, height: 844 })
  await snap(page, info, 'fullscreen-refused', frame)
  await frame.getByRole('button', { name: 'Sair da tela cheia' }).click()
  await expect.poll(() => inFullscreen(page)).toBe(false)
  expect(asked).toEqual(['landscape'])
  expect(errors).toEqual([])
})

test('play and the two jumps sit at the picture’s centre, upright, sideways and in full screen @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'Under a mouse they are in the bar')
  const { video, frame } = await playUpright(page)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  // All in one read: a turned phone's page scrolls the player back into view
  // (`page-place.ts`), and between two reads that moves one box and not the
  // other (#4512).
  const measure = () =>
    frame.evaluate((player) => {
      const box = (selector: string) =>
        player.querySelector(selector)!.getBoundingClientRect()
      const centre = ({ x, y, width, height }: DOMRect) => ({
        x: x + width / 2,
        y: y + height / 2,
      })
      return {
        picture: centre(player.getBoundingClientRect()),
        play: centre(box('button[aria-label="Reproduzir"]')),
        middle: box('[data-controls-middle]').bottom,
        bar: box('[data-controls-bottom]').top,
      }
    })
  /** Play and the jumps cover none of the bar under them. */
  const expectClear = async (name: string) => {
    const { middle, bar } = await measure()
    expect(middle, name).toBeLessThanOrEqual(bar)
  }
  const expectCentred = async (name: string, lifted = 1) => {
    await snap(page, info, 'centre-' + name, frame)
    await expect(
      frame.getByRole('button', { name: 'Reproduzir' }),
    ).toBeVisible()
    const { picture, play } = await measure()
    expect(Math.abs(play.x - picture.x), name).toBeLessThanOrEqual(1)
    expect(Math.abs(play.y - picture.y), name).toBeLessThanOrEqual(lifted)
    await expectClear(name)
  }
  await expectCentred('upright')
  await page.setViewportSize({ width: 360, height: 780 })
  // In the page's margins (#3941) the picture is so low that play clears the
  // bar by going up a little (#3779).
  await expectCentred('narrow', 2)
  await page.setViewportSize({ width: 844, height: 390 })
  await expectCentred('sideways')
  // Lower, with the browser's bars: play goes up from the centre, not onto the
  // bar (#3779).
  for (const [width, height] of [
    [640, 300],
    [640, 280],
    [568, 260],
  ] as const) {
    await page.setViewportSize({ width, height })
    await snap(page, info, `centre-low-${height}`, frame)
    await expectClear(`${width}x${height}`)
  }
  await page.setViewportSize({ width: 844, height: 390 })
  await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await expectCentred('fullscreen')
})

test('on an upright phone the subtitle keeps the picture’s width with a panel open @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'The phone’s layout')
  const { video, frame } = await playUpright(page)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    const track = v.addTextTrack('subtitles', 'Português', 'pt-BR')
    track.addCue(
      new VTTCue(0, 60, 'Você disse que ninguém mais\nlembrava do farol.'),
    )
    track.mode = 'showing'
  })
  const lines = frame.locator('[data-cue-area]')
  const expectWhole = async (name: string) => {
    await openPlayerPanel(page, 'Opções')
    await expect(page.getByRole('dialog', { name: 'Opções' })).toBeVisible()
    const box = (await frame.boundingBox())!
    await expect
      .poll(async () => Math.round((await lines.boundingBox())?.width ?? 0))
      .toBe(Math.round(box.width))
    // Read over the panel, never under it.
    const panel = (await page.getByRole('dialog').boundingBox())!
    await expect
      .poll(async () => {
        const line = (await lines.boundingBox())!
        return line.y + line.height
      })
      .toBeLessThanOrEqual(panel.y)
    await snap(page, info, 'subtitle-panel-' + name, frame)
    await page.keyboard.press('Escape')
  }
  await expectWhole('inline')
  await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => inFullscreen(page)).toBe(true)
  // The whole bar takes the place of the small one a moment later.
  await expect(playerChoices(page)).toHaveCount(0)
  await expectWhole('fullscreen')
})

test('the film plays on through a panel that opens, turns with the phone and closes, with its subtitle inside the picture @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'Only a phone turns')
  const { video, frame } = await playUpright(page)
  await video.evaluate((v: HTMLVideoElement) => {
    v.loop = true
    const track = v.addTextTrack('subtitles', 'Português', 'pt-BR')
    track.addCue(
      new VTTCue(0, 600, 'Você disse que ninguém mais\nlembrava do farol.'),
    )
    track.mode = 'showing'
    v.dataset.heard = ''
    for (const name of ['pause', 'emptied', 'loadstart'])
      v.addEventListener(name, () => (v.dataset.heard += name + ' '))
  })
  const playsOn = async () => {
    const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
    const before = await time()
    await expect.poll(time).not.toBe(before)
    await expect(video).toHaveAttribute('data-heard', '')
  }
  const panel = page.getByRole('dialog', { name: 'Legenda', exact: true })
  const choice = panel.getByRole('radio', { checked: true })
  await openPlayerPanel(page, 'Legenda')
  await expect(choice).toBeFocused()
  await playsOn()

  await page.setViewportSize({ width: 844, height: 390 })
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await expect(panel).toHaveAttribute('data-shape', 'side')
  await expect(choice).toBeFocused()
  // The picture itself, without the black over and under it.
  const film = () =>
    video.evaluate((v: HTMLVideoElement) => {
      const box = v.getBoundingClientRect()
      const scale = Math.min(
        box.width / v.videoWidth,
        box.height / v.videoHeight,
      )
      const [width, height] = [v.videoWidth * scale, v.videoHeight * scale]
      const left = box.left + (box.width - width) / 2
      const top = box.top + (box.height - height) / 2
      return { left, top, right: left + width, bottom: top + height }
    })
  const line = frame.locator('[data-cue]')
  await expect
    .poll(async () => {
      const [picture, at] = [await film(), (await line.boundingBox())!]
      return [
        at.x >= picture.left - 1,
        at.x + at.width <= picture.right + 1,
        at.y >= picture.top - 1,
        at.y + at.height <= picture.bottom + 1,
      ]
    })
    .toEqual([true, true, true, true])
  expect((await film()).right).toBeLessThanOrEqual(
    (await panel.boundingBox())!.x + 1,
  )
  await snap(page, info, 'side-subtitle')
  await playsOn()

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => inFullscreen(page)).toBe(false)
  await expect(panel).toHaveAttribute('data-shape', 'sheet')
  await expect(choice).toBeFocused()
  await panel.getByRole('button', { name: 'Fechar' }).click()
  await expect(panel).toHaveCount(0)
  await expect(playerChoices(page)).toBeFocused()
  await playsOn()
})

test('a shelf link plays the film, records one viewing past 90% and accepts a later Nota', async ({
  page,
}, info) => {
  const films = [
    'tt9005501',
    'tt9005502',
    'tt9005503',
    'tt9005504',
    'tt9005801',
    'tt9005802',
    'tt9005803',
    'tt9028401',
    'tt9028402',
  ]
  await engineRun((engine) =>
    engine.run(
      personRate({
        person: 'bruno',
        ratings: films.map((film) => ({ film, rating: 6 })),
      }),
    ),
  )
  await loginAsBruno(page)
  const shelf = page.getByRole('region', { name: 'Para você', exact: true })
  const link = shelf.locator('a[href^="/filme/"]').first()
  await expect(link).toHaveAttribute('href', /^\/filme\/tt\d+$/)
  const href = await link.getAttribute('href')
  await link.click()
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  const reports = playbackRequests(page, 'assistida')
  const video = await startFilm(page, start)
  const seek = (seconds: number) =>
    video.evaluate(async (v: HTMLVideoElement, time) => {
      v.pause()
      await new Promise<void>((resolve) => {
        v.onseeked = () => resolve()
        v.currentTime = time
      })
    }, seconds)
  await seek(54)
  expect(reports).toHaveLength(0)
  await seek(55)
  const prompt = page.getByRole('group', { name: 'Sua nota para o título' })
  await expect(prompt).toBeVisible()
  await snap(page, info, 'rating', prompt)
  await seek(10)
  await seek(58)
  expect(reports).toHaveLength(1)
  await prompt
    .getByRole('button', { name: '4,5 de 5 estrelas', exact: true })
    .click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Nota salva.' }),
  ).toBeVisible()
  expect(reports).toHaveLength(2)
  const { seen } = await engineRun((engine) => engine.run(personView('bruno')))
  expect(
    seen.filter(
      (entry) =>
        entry.source === 'Finder TV' && '/filme/' + entry.film === href,
    ),
  ).toMatchObject([{ watched: '2026-11-20', rating: 4.5 }])
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Já vi', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/Sua nota: 4,5 de 5 estrelas/)).toBeVisible()
})

test('native subtitles follow the profile, and skipping a Nota keeps the Assistida', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000601')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) =>
        Array.from(v.textTracks)
          .filter((t) => t.mode === 'showing')
          .map((t) => t.language),
      ),
    )
    .toEqual(['pt-BR'])
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 56
  })
  await page.getByRole('button', { name: 'Pular nota' }).click()
  await expect(
    page.getByRole('group', { name: 'Sua nota para o título' }),
  ).toHaveCount(0)
  const { seen } = await engineRun((engine) => engine.run(personView('bruno')))
  expect(
    seen.filter(
      (entry) => entry.source === 'Finder TV' && entry.film === 'tt9000601',
    ),
  ).toMatchObject([{ watched: '2026-11-20', rating: null }])
})

async function chooseSubtitleRelease(page: Page, video: Locator) {
  const list = await subtitlesPanel(page)
  await expect(
    list.getByRole('radio', {
      name: 'Português, combina com este arquivo',
    }),
  ).toBeChecked()
  await pickVersion(page, 'Português', /^Português 2/)
  const second = list.getByRole('radio', { name: 'Português, sincronizada' })
  await expect(second).toBeChecked()
  await expect(second).toBeFocused()
  // The credit OpenSubtitles.com asks of a free key (map #2650).
  await expect(
    page.getByRole('link', { name: 'Subtitles provided by OpenSubtitles.com' }),
  ).toHaveAttribute('href', 'https://opensubtitles.com')
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('captions', 'English', 'en')
  })
  await expect(
    list.getByRole('radio', { name: 'Inglês, embutida' }),
  ).toBeVisible()
  await expect(second).toBeChecked()
}

test('a film without subtitles of its own shows the pt-BR one matched to its file, unasked (#1942)', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000105')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  const asked = page.waitForRequest('**/api/tv/legendas')
  const video = await startFilm(page, start)
  // The page read both ends of the file for its OpenSubtitles hash.
  expect((await asked).postDataJSON()).toMatchObject({
    film: 'tt9000105',
    language: 'pt-BR',
    hash: expect.stringMatching(/^[0-9a-f]{16}$/),
    size: expect.any(Number),
  })
  const showing = () =>
    video.evaluate((v: HTMLVideoElement) =>
      Array.from(v.textTracks)
        .filter((t) => t.mode === 'showing')
        .map((t) => ({
          id: t.id,
          language: t.language,
          cue: (t.cues?.[0] as VTTCue | undefined)?.text,
        })),
    )
  await expect.poll(showing).toEqual([
    {
      id: 'finder-hash-0',
      language: 'pt-BR',
      cue: 'Legenda achada pelo arquivo',
    },
  ])
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await snap(page, info, 'hash-subtitle', video.locator('..'))
  await chooseSubtitleRelease(page, video)
  await expectPlaying(page, {
    Legenda: ['Português 2', /^do título · OpenSubtitles · Sal\.1080p/],
  })
})

test('an unplayable last source offers an external player and becomes eligible on a new play', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000301')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  await page.route(
    '**/fixture.webm',
    (route) => route.fulfill({ contentType: 'video/webm', body: 'invalid' }),
    { times: 1 },
  )
  await start.click()
  await expect(await vlcLink(page)).toHaveAttribute(
    'href',
    /^vlc:\/\/http:\/\/localhost:\d+\/fixture.webm$/,
  )
  await snap(page, info, 'handoff', page.locator('#player'))
  await expect(
    page.getByText(/O progresso no VLC não volta ao Finder/),
  ).toBeVisible()
  const retry = page.waitForResponse('**/api/tv/resolver')
  await page.getByRole('button', { name: 'Tentar novamente' }).click()
  expect((await retry).status()).toBe(404)
  await page.reload()
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 12
  })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(12)
  const saved = page.waitForResponse('**/api/tv/posicao')
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  expect((await saved).ok()).toBe(true)
  await page.reload()
  await expect(
    page.getByRole('button', { name: /Continuar de 0:1[2-5]/ }),
  ).toBeVisible()
})

async function startGroupFilm(
  page: Page,
  selection: Awaited<ReturnType<typeof chooseGroupFilm>>,
) {
  const { origin, household, film, session, play } = selection
  const { deviceToken } = await engineRun((engine) =>
    engine.run(pairTv(household), { owner: 'bruno' }),
  )
  await engineRun((engine) =>
    engine.run(tvPosition(deviceToken, ['teo'], film, 12000, [0])),
  )
  const group = { household, film, session, attendees: ['teo', 'iara'] }
  const unresolved = await page.request.post('/api/casa/posicao', {
    headers: { origin },
    data: group,
  })
  expect(unresolved.status()).toBe(400)
  const resolver = page.waitForRequest('**/api/casa/resolver')
  const read = page.waitForResponse('**/api/casa/posicao')
  await play.click()
  expect((await resolver).postDataJSON()).toMatchObject(group)
  expect((await read).request().postDataJSON()).toEqual(group)
  const revisions = [1, 0]
  expect(await (await read).json()).toEqual({
    film,
    position: 12000,
    revisions,
  })
  const write = page.waitForResponse('**/api/casa/posicao')
  const video = page.getByLabel('Reprodução do filme')
  await expect(video).toBeVisible()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(12)
  expect(
    await engineRun((engine) => engine.run(sessionTonight(session))),
  ).toMatchObject({ film })
  await rejectForgedViewers(page, origin, household, film, session)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 56
  })
  const prompt = page.getByRole('group', { name: 'Nota de Teo' })
  await expect(prompt).toBeVisible()
  expect((await write).request().postDataJSON()).toEqual({
    ...group,
    checkpoint: expect.any(String),
    position: expect.any(Number),
    duration: 60000,
    revisions,
  })
  expect((await write).ok()).toBe(true)
  return video
}

test('Bruno returns from Casa title details to the same filtered result', async ({
  page,
}, info) => {
  await enterCasa(page)
  const query = new URLSearchParams({ tipo: 'serie', q: 'Norte' })
  await page.goto(
    '/perfis?' +
      new URLSearchParams({ pessoa: 'bruno', explorar: query.toString() }),
  )
  const card = page.getByRole('link', { name: /Estação Norte/ }).first()
  await expect(card).toBeVisible()
  await card.click()
  await expect(
    page
      .getByRole('region', { name: 'Sobre o título' })
      .getByText('Para Bruno'),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /^(Assistir|Continuar) T/ }),
  ).toBeVisible()
  await snap(page, info, 'casa-title-bruno')
  await page.locator('a[data-back]').filter({ hasText: 'Explorar' }).click()
  await expect(card).toBeFocused()
  expect(new URL(page.url()).searchParams.get('explorar')).toBe(
    query.toString(),
  )
})

/** Her own file and the download wait in the ⋯, closed, and nowhere else. */
async function mediaInMore(scope: Locator) {
  const own = scope.getByText('Usar arquivo ou link próprio')
  const download = scope.getByRole('button', { name: 'Baixar no celular' })
  const more = scope.getByRole('button', { name: 'Mais opções' })
  await reactHydrated(more)
  await expect(own).toHaveCount(1)
  await expect(own).toBeHidden()
  await expect(download).toBeHidden()
  await more.click()
  await expect(own).toBeInViewport()
  await expect(download).toBeInViewport()
}

test(
  'a film in a poster’s sheet has her own file and the download in the ⋯ (#3186)',
  { tag: '@layout' },
  async ({ page }, info) => {
    // Keep the diary below the fold even without a saved playback position.
    await page.setViewportSize({
      width: page.viewportSize()!.width,
      height: 540,
    })
    await loginAsBruno(page)
    await page.goto('/explorar')
    const poster = page.getByRole('link', { name: /^O Farol de Areia/ }).first()
    await reactHydrated(poster)
    await poster.click()
    const sheet = page.getByRole('dialog', { name: 'Filme' })
    await expect(
      sheet.getByRole('button', { name: /Assistir filme|Continuar de/ }),
    ).toBeVisible()
    // A fully visible trigger at the lower edge needs no scrolling to click (#5049).
    const trigger = sheet.getByRole('button', { name: 'Mais opções' })
    await trigger.evaluate((button) => {
      button.scrollIntoView({ block: 'end' })
      // Leave room for fractional pixels so the click cannot recenter the button.
      button.closest('[data-sheet-body]')!.scrollBy(0, 8)
    })
    await expect(trigger).toBeInViewport({ ratio: 1 })
    await mediaInMore(sheet)
    await snap(page, info, 'sheet-more')
  },
)

test(
  'a film in a Casa has her own file and the download in the ⋯ (#3186)',
  { tag: '@layout' },
  async ({ page }, info) => {
    await enterCasa(page)
    await page.goto('/perfis?pessoa=bruno&explorar=&filme=tt9000101')
    await mediaInMore(page.locator('body'))
    await snap(page, info, 'casa-film-more')
  },
)

test('the kinds combine in the Casa’s Explorar too (#3172)', async ({
  page,
}, info) => {
  await enterCasa(page)
  await page.goto(
    '/perfis?' + new URLSearchParams({ pessoa: 'bruno', explorar: '' }),
  )
  const kinds = page.getByRole('navigation', { name: 'Tipo de título' })
  const kind = (name: string, state = '') =>
    kinds.getByRole('link', { name: new RegExp(`^${name}\\s*${state}$`) })
  const film = page.getByRole('link', { name: /^Pequenos Milagres/ }).first()
  const anime = page.getByRole('link', { name: /^Pequenos Espíritos/ }).first()
  await reactHydrated(kind('Filmes'))
  await expect(film).toBeVisible()

  await kind('Filmes').click()
  await kind('Filmes', ', incluído').click()
  await expect(kind('Filmes', ', excluído')).toBeVisible()
  await expect(anime).toBeVisible()
  await expect(film).toHaveCount(0)

  await kind('Anime').click()
  await kind('Anime', ', incluído').click()
  await expect(kind('Anime', ', excluído')).toBeVisible()
  await expect(anime).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: /^Vila Serena/ }).first(),
  ).toBeVisible()
  await snap(page, info, 'casa-tipos')
})

test('Já vi, the Notas and the Destaques take three taps in the Casa’s Explorar too (#3173)', async ({
  page,
}, info) => {
  await enterCasa(page)
  await page.goto(
    '/perfis?' + new URLSearchParams({ pessoa: 'bruno', explorar: '' }),
  )
  const row = page.locator('[data-chip-row]')
  const seen = (name: string) => row.getByRole('link', { name })
  await reactHydrated(row.getByRole('link', { name: 'Já vi', exact: true }))
  await seen('Já vi').click()
  await expect(seen('Já vi')).toHaveAttribute('aria-current', 'true')
  await seen('Já vi').click()
  await expect(seen('Não vi')).toHaveAttribute('aria-current', 'true')

  const top = row.getByRole('link', { name: /^Top 250/ })
  await top.click()
  await expect(top).toHaveAccessibleName(/, incluído$/)
  await top.click()
  await expect(top).toHaveAccessibleName(/, excluído$/)

  for (const chip of ['Nota mínima', 'Nota 7+']) {
    await row.getByRole('button', { name: chip, exact: true }).click()
    await page.getByRole('menuitem', { name: /^7 ou mais/ }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
  }
  await expect(
    row.getByRole('button', { name: 'Nota abaixo de 7', exact: true }),
  ).toBeVisible()
  await snap(page, info, 'casa-tres-toques')

  await page.getByRole('button', { name: /^Filtros/ }).click()
  const filters = page.getByRole('dialog', { name: 'Filtros' })
  const written = filters.getByRole('radiogroup', { name: 'Já vi' })
  await expect(written.getByRole('radio', { name: 'Não vi' })).toBeChecked()
  await written.getByRole('radio', { name: 'Tanto faz' }).click()
  await expect(written.getByRole('radio', { name: 'Tanto faz' })).toBeChecked()
})

async function expectTitleBeforeEpisodes(page: Page, start: Locator) {
  const actions = page.getByRole('region', { name: 'Sobre o título' })
  await expect(
    actions.getByRole('button', { name: /Nunca mais|Tirar o Veto/ }),
  ).toBeVisible()
  await expect(
    actions.getByText('Onde assistir', { exact: true }),
  ).toBeVisible()
  expect(
    await actions.evaluate(
      (node, play) =>
        Boolean(
          node.compareDocumentPosition(play) & Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      await start.elementHandle(),
    ),
  ).toBe(true)
}

async function casaEpisodeControls(page: Page) {
  await browseSeason(page, 2)
  const start = page.getByRole('button', { name: 'Reproduzir T2E1' })
  await reactHydrated(start)
  await expect(
    page.getByRole('button', { name: 'Escolher episódio' }),
  ).toBeVisible()
  return start
}

test('Casa series playback resumes for each viewer and binds progress to the resolved episode', async ({
  page,
}, info) => {
  await serveLoopedEpisode(page)
  const { origin, household } = await enterCasa(page)
  await selectGroup(page, ['Bruno', 'Teo'], false)
  await expect(
    page.getByRole('heading', { name: /Sugestões para/ }),
  ).toBeVisible()
  const session = new URL(page.url()).searchParams.get('sessao')!
  const shelf = page.getByRole('region', { name: 'Séries disponíveis' })
  await snap(page, info, 'casa-shelf')
  await expect(shelf).toBeVisible()
  await shelf.getByRole('link', { name: /Estação Norte/ }).click()
  const start = await casaEpisodeControls(page)
  await expectTitleBeforeEpisodes(page, start)
  await snap(page, info, 'casa-episodes')
  const row = page.locator('[id="tt9050733"]')
  const more = row.getByRole('button', { name: /^Mais sobre T2E1/ })
  await more.click()
  const sheet = page.getByRole('dialog', { name: /^T2E1/ })
  const mark = sheet.getByRole('button', { name: 'Vi até aqui, T2E1' })
  await mark.click()
  await expect(
    sheet.getByText(/Marcar 2 episódios como vistos por Teo/),
  ).toBeVisible()
  await sheet.getByRole('button', { name: 'Confirmar' }).click()
  const undo = sheet.getByRole('button', { name: 'Desfazer Vi até aqui, T2E1' })
  await expect(undo).toBeVisible()
  await snap(page, info, 'household-marked')
  await undo.click()
  await expect(mark).toBeVisible()
  await sheet.getByRole('button', { name: 'Fechar' }).click()
  await browseSeason(page, 2)
  const read = page.waitForResponse('**/api/casa/posicao')
  await start.click()
  const request = await read
  expect(request.ok()).toBe(true)
  const body = request.request().postDataJSON()
  expect(body).toMatchObject({
    household,
    session,
    attendees: ['teo', 'bruno'],
    film: 'tt9050703',
    episodeId: 'tt9050733',
  })
  const video = page.getByLabel('Reprodução de T2E1')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await pauseSharedEpisode(page, video)
  await snap(page, info, 'casa-player')
  // The pause screen says what is playing, over the picture.
  await expect(playerText(page, 'T2E1 · Linha Nova')).toBeVisible()
  await snap(page, info, 'series-info', video.locator('..'))
  await expect(video).toHaveJSProperty('currentTime', 17)
  const wrong = await page.request.post('/api/casa/posicao', {
    headers: { origin },
    data: { ...body, episodeId: 'tt9050732', season: 1, episode: 2 },
  })
  expect(wrong.status()).toBe(400)
  await engineRun((engine) =>
    engine.run(editSessionAttendees(session, ['iara', 'bruno']), {
      owner: 'bruno',
    }),
  )
  const stale = await page.request.post('/api/casa/posicao', {
    headers: { origin },
    data: body,
  })
  expect(stale.status()).toBe(400)
  await resumeForEachViewer(page, start, video)
})

async function pauseSharedEpisode(page: Page, video: Locator) {
  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/casa/posicao') &&
      r.request().postDataJSON().position === 17000,
  )
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 17
  })
  expect((await saved).ok()).toBe(true)
  expect(
    await video.evaluate((v) => v.clientWidth / v.closest('li')!.clientWidth),
  ).toBeGreaterThan(0.95)
}

async function resumeForEachViewer(page: Page, start: Locator, video: Locator) {
  for (const person of ['bruno', 'teo']) {
    await page.goto('/perfis?pessoa=' + person + '&filme=tt9050703')
    await reactHydrated(start)
    const resume = page.waitForResponse('**/api/casa/posicao')
    await start.click()
    expect(await (await resume).json()).toMatchObject({ position: 17000 })
    await advancingVideo(video, 17)
    await video.evaluate((v: HTMLVideoElement) => v.pause())
  }
}

test('a Casa browser confirms the film and records only the selected viewers, each with an optional Nota', async ({
  page,
}, info) => {
  const selection = await chooseGroupFilm(page)
  const { origin, household, film, session } = selection
  const reports: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/casa/assistida'))
      reports.push(request.method())
  })
  const video = await startGroupFilm(page, selection)
  await snap(page, info, 'group-rating')
  const second = page.getByRole('group', { name: 'Nota de Iara' })
  await page.getByRole('button', { name: 'Pular nota' }).click()
  await switchSource(page)
  await choosePlaying(page)
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => v.paused && v.currentTime),
    )
    .toBe(56)
  await expect(second).toBeVisible()
  expect(reports).toHaveLength(1)
  await second
    .getByRole('button', { name: '3,5 de 5 estrelas', exact: true })
    .click()
  await expect(second).toHaveCount(0)
  await expectGroupRatings(film, null, 3.5)

  await replayGroup(page, film)
  await closeGroupFilm(page, selection)
  await page.goBack()
  await expect(
    page.getByRole('button', { name: 'Assistir com: Iara' }),
  ).toBeVisible()
  expect(new URL(page.url()).searchParams.get('sessao')).toBe(session)

  await rejectStaleGroup(page, origin, household, false)
  await rejectStaleGroup(page, origin, household, true)
})

test('Assistir em grupo takes no press before the page hydrates, which would be lost (#3100)', async ({
  page,
  browser,
}) => {
  await enterCasa(page)
  // No service worker here, which would give the scripts from its cache.
  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    serviceWorkers: 'block',
  })
  const scripts = Promise.withResolvers<void>()
  try {
    await context.route('**/assets/*.js', async (route) => {
      await scripts.promise
      await route.continue()
    })
    const early = await context.newPage()
    await early.goto(page.url(), { waitUntil: 'commit' })
    const group = early.getByRole('button', { name: 'Assistir em grupo' })
    await expect(group).toBeDisabled()
    scripts.resolve()
    await group.click()
    // Not Teo, whom the test above takes out of the Casa.
    await expect(
      early.getByRole('button', { name: 'Iara', exact: true }),
    ).toBeVisible()
  } finally {
    scripts.resolve()
    await context.close()
  }
})

async function replayGroup(page: Page, film: string) {
  const play = page.getByRole('button', { name: 'Assistir filme' })
  const video = page.getByLabel('Reprodução do filme')
  const prompt = page.getByRole('group', { name: 'Nota de Teo' })
  const second = page.getByRole('group', { name: 'Nota de Iara' })
  // Replay on the same day. The first rating must leave the second intact.
  await page.reload()
  await reactHydrated(play)
  await play.click()
  await video.evaluate(async (v: HTMLVideoElement) => {
    await v.play()
    v.pause()
    v.currentTime = 56
  })
  await prompt
    .getByRole('button', { name: '4,5 de 5 estrelas', exact: true })
    .click()
  await expect(second).toBeVisible()
  await expectGroupRatings(film, 4.5, 3.5)
  await second
    .getByRole('button', { name: '3 de 5 estrelas', exact: true })
    .click()
  await expect(second).toHaveCount(0)
  await expectGroupRatings(film, 4.5, 3)
}

async function selectGroup(
  page: Page,
  names: string[],
  explore: boolean,
  restored = false,
) {
  // The picker reopens on the group this browser chose last (#1950).
  if (restored) {
    await expect(
      page.getByRole('button', { name: 'Continuar com 2 pessoas' }),
    ).toBeFocused()
    await page.getByRole('button', { name: 'Assistir sozinho' }).click()
  }
  await page.getByRole('button', { name: 'Assistir em grupo' }).click()
  // Teo chooses: the first one tapped (#1950).
  for (const name of ['Teo', ...names.filter((name) => name !== 'Teo')])
    await page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('button', { name: 'Continuar com 2 pessoas' }).click()
  if (explore) await page.getByRole('link', { name: 'Explorar' }).click()
}

async function chooseGroupFilm(page: Page) {
  const { origin, household } = await enterCasa(page)
  await selectGroup(page, ['Iara', 'Teo'], true)
  await expect(
    page.getByRole('button', { name: 'Assistir com: Iara' }),
  ).toBeVisible()
  await page.locator('ol a').first().click()
  const play = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(play)
  const params = new URL(page.url()).searchParams
  const film = params.get('filme')!
  const session = params.get('sessao')!
  return { origin, household, film, session, play }
}

async function rejectForgedViewers(
  page: Page,
  origin: string,
  household: string,
  film: string,
  session: string,
) {
  for (const person of ['vera', 'bruno', 'teo']) {
    const forged = await page.request.post('/api/casa/assistida', {
      headers: { origin },
      data: {
        household,
        film,
        session,
        attendees: ['teo', 'iara'],
        viewers: [{ person, rating: 10 }, { person: 'teo' }],
      },
    })
    expect(forged.status()).toBe(400)
  }
}

async function resolveGroupBeforeChange(
  page: Page,
  origin: string,
  household: string,
  explore: boolean,
) {
  // Only an attending Dono can change the session in a second tab.
  await page.goto('/perfis')
  await selectGroup(page, ['Bruno', 'Teo'], explore, true)
  // The home leads with the group's first film; Continuar assistindo, the
  // first row, holds Bruno's own (#1953).
  await (
    explore
      ? page.locator('ol a').first()
      : page.getByRole('link', { name: 'Assistir', exact: true })
  ).click()
  const current = new URL(page.url()).searchParams
  const stale = {
    household,
    film: current.get('filme')!,
    session: current.get('sessao')!,
    attendees: ['teo', 'bruno'],
  }
  const resolved = await page.request.post('/api/casa/resolver', {
    headers: { origin },
    data: stale,
  })
  expect(resolved.ok()).toBe(true)
  const read = await page.request.post('/api/casa/posicao', {
    headers: { origin },
    data: stale,
  })
  expect(read.ok()).toBe(true)
  const { revisions } = await read.json()
  expect(revisions).toHaveLength(2)
  return { stale, revisions }
}

async function rejectStaleGroup(
  page: Page,
  origin: string,
  household: string,
  remove: boolean,
) {
  const { stale, revisions } = await resolveGroupBeforeChange(
    page,
    origin,
    household,
    remove,
  )
  if (remove)
    await engineRun((engine) =>
      engine.run(removeHouseholdMember({ household, person: 'teo' }), {
        owner: 'bruno',
      }),
    )
  else
    await engineRun((engine) =>
      engine.run(editSessionAttendees(stale.session, ['bruno', 'iara']), {
        owner: 'bruno',
      }),
    )
  for (const [action, report] of [
    ['posicao', { position: 14000, revisions }],
    ['assistida', { viewers: [{ person: 'bruno' }, { person: 'teo' }] }],
    ['resolver', { from: 1, sources: true }],
  ] as const) {
    const response = await page.request.post('/api/casa/' + action, {
      headers: { origin },
      data: { ...stale, ...report },
    })
    expect(response.status(), action).toBe(
      remove && action === 'resolver' ? 401 : 400,
    )
  }
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Quem vai assistir?' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Assistir filme' }),
  ).toHaveCount(0)
}

async function expectGroupRatings(
  film: string,
  teo: number | null,
  iara: number,
) {
  for (const person of ['iara', 'teo', 'bruno', 'vera']) {
    const { seen } = await engineRun((engine) => engine.run(personView(person)))
    const records = seen.filter(
      (s) => s.source === 'Finder TV' && s.film === film,
    )
    expect(records.map((r) => r.rating)).toEqual(
      person === 'iara' ? [iara] : person === 'teo' ? [teo] : [],
    )
  }
}

test('a saved position that cannot be read waits for her, and starting over saves nothing', async ({
  page,
}) => {
  // #2092: the source answers, where she stopped does not.
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de )/u,
  })
  await reactHydrated(start)
  await page.route('**/api/tv/posicao', (route) =>
    route.fulfill({ status: 503, json: { error: 'unavailable' } }),
  )
  await start.click()
  await expect(
    page.getByText(/^Não deu para carregar onde você parou/u),
  ).toBeVisible()
  await expect(page.getByLabel('Reprodução do filme')).toHaveCount(0)
  const writes = playbackRequests(page, 'posicao')
  await page.unroute('**/api/tv/posicao')
  await page.getByRole('button', { name: 'Começar do início' }).click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await page.goto('/filme/tt9000102')
  expect(writes).toEqual([])
})

test('a failed manual switch keeps the working source without handoff', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de )/u,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await page.route(
    '**/api/tv/resolver',
    (route) => route.fulfill({ status: 404, json: { error: 'no_source' } }),
    { times: 1 },
  )
  const choice = sourceRadio(await openSources(page), 2)
  await choice.click()
  await expect(
    page.getByText('Fonte 2 não abriu. Continua na Fonte 1.'),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'Abrir no VLC' })).toHaveCount(0)
  await expect(video).toHaveJSProperty('paused', false)
  await expect(video).toHaveJSProperty('videoHeight', 48)
  await expect(choice).not.toBeChecked()
  await choice.click()
  await expect(video).toHaveJSProperty('videoHeight', 96)
})

const playerText = (page: Page, text: string) =>
  page.getByRole('group', { name: 'Reprodutor de mídia' }).getByText(text)

async function closeGroupFilm(
  page: Page,
  {
    origin,
    household,
    film,
    session,
  }: Awaited<ReturnType<typeof chooseGroupFilm>>,
) {
  const tab = await page.context().newPage()
  await tab.goto(page.url())
  const play = tab.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(play)
  await play.click()
  const video = tab.getByLabel('Reprodução do filme')
  await expect(video).toHaveJSProperty('paused', false)
  const url = '/api/casa/posicao'
  await closeDuringPause(tab, video, url)
  for (const attendees of [
    ['iara', 'teo'],
    ['teo', 'iara'],
  ]) {
    await expect
      .poll(async () => {
        const reply = await page.request.post(url, {
          headers: { origin },
          data: { household, film, session, attendees },
        })
        return (await reply.json()).position
      })
      .toBe(31000)
  }
  // Both browser reads use the stored chooser. Verify each viewer independently.
  const { deviceToken } = await engineRun((engine) =>
    engine.run(pairTv(household), { owner: 'bruno' }),
  )
  for (const viewer of ['iara', 'teo']) {
    const saved = await engineRun((engine) =>
      engine.run(tvPosition(deviceToken, [viewer], film)),
    )
    expect(saved.position).toBe(31000)
  }
}

/** The film at a second of it, with the bar under a mouse or a finger;
 * `data-seeks` counts the seeks from there on. */
async function atSecond(page: Page, second: number, finger: boolean) {
  await loginAsBruno(page)
  const video = await startFilm(page, await filmPage(page))
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await video.evaluate((v: HTMLVideoElement, to) => {
    v.currentTime = to
  }, second)
  await expect.poll(time).toBeGreaterThan(second)
  await video.evaluate((v: HTMLVideoElement) => {
    v.dataset.seeks = '0'
    v.addEventListener('seeking', () => {
      v.dataset.seeks = String(Number(v.dataset.seeks) + 1)
    })
  })
  const pointer = await barPointer(page, video, finger)
  const mark = pointer.bar.locator('[data-seek-mark]')
  return { video, time, pointer, mark, says: pointer.bar.getByRole('status') }
}

test(
  'the film goes on while she drags the bar and seeks once when she lets go (#3762)',
  { tag: '@layout' },
  async ({ page, isMobile }, info) => {
    const { video, time, pointer, mark, says } = await atSecond(
      page,
      10,
      isMobile,
    )
    await pointer.press(10)
    for (const second of [20, 30, 40]) await pointer.move(second)
    await expect(mark).toBeVisible()
    await expect(says).toHaveText(/^0:\d\d$/)
    const dragging = await time()
    await expect.poll(time).toBeGreaterThan(dragging + 0.5)
    await expect(video).toHaveAttribute('data-seeks', '0')
    await snap(page, info, 'drag', video.locator('..'))
    await pointer.release()
    await expect.poll(time).toBeGreaterThan(38)
    await expect(video).toHaveAttribute('data-seeks', '1')
    await expect(mark).toHaveCount(0)
  },
)

test(
  'a drag that ends near where she was does not move the film, in full screen (#3762)',
  { tag: '@layout' },
  async ({ page, isMobile }, info) => {
    const { video, time, pointer, mark, says } = await atSecond(
      page,
      10,
      isMobile,
    )
    // Stopped, so that the mark is a place the test knows.
    await video.evaluate((v: HTMLVideoElement) => {
      v.pause()
      v.currentTime = 30
    })
    await expect(video).toHaveAttribute('data-seeks', '1')
    await page.getByRole('button', { name: 'Tela cheia' }).click()
    await expect.poll(() => inFullscreen(page)).toBe(true)
    await pointer.press(30)
    await pointer.move(50.5)
    await expect(says).toHaveText('0:50')
    await pointer.move(30, 2)
    await expect(says).toHaveText('0:30')
    await snap(page, info, 'drag-held', video.locator('..'))
    await pointer.release()
    await expect(mark).toHaveCount(0)
    // Nor does a small slip of the hand that takes the thumb.
    await pointer.press(30)
    await pointer.move(30, 4)
    await expect(mark).toBeVisible()
    await expect(says).toHaveText('0:30')
    await pointer.release()
    await expect(mark).toHaveCount(0)
    // With the finger up, second by second and back to the mark (#3942).
    await pointer.press(30)
    await pointer.move(30, 0, 60)
    await pointer.move(35, 0, 60)
    await expect(says).toHaveText('0:35')
    await pointer.move(30, 0, 60)
    await expect(says).toHaveText('0:30')
    await pointer.release()
    await expect(mark).toHaveCount(0)
    if (isMobile) {
      await pointer.press(30)
      await pointer.move(50.5)
      await expect(mark).toBeVisible()
      await pointer.cancel()
      await expect(mark).toHaveCount(0)
    }
    expect(await time()).toBe(30)
    await expect(video).toHaveAttribute('data-seeks', '1')
  },
)
