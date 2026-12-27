// This file gets a fresh fixture, and both projects share its server and
// Bruno's progress on Estação Norte: every series test starts T1E2, so none
// may leave it watched or saved past the 60-second clip's end (#2624).
import type { Locator, Page, TestInfo } from '@playwright/test'
import { GOOGLE_PORT } from './servers'
import { expect, loginAsBruno, reactHydrated, snap, test } from './support'
import {
  expectApart,
  holdResolver,
  keepPositionsInPage,
  openPlayerPanel,
  shownSubtitle,
  stubAudioTracks,
  wholePlayer,
} from './playback-support'

/** Opens Voz or Legenda; a tap on its button while the other is open would
 * only close that one. */
async function openPanel(page: Page, name: 'Voz' | 'Legenda') {
  const open = page.getByRole('dialog', { name: /^(Voz|Legenda)$/ })
  if (await open.isVisible()) {
    await page.keyboard.press('Escape')
    await expect(open).toHaveCount(0)
  }
  await openPlayerPanel(page, name)
  return page.getByRole('dialog', { name, exact: true })
}

test(
  'episode opening identifies the episode and keeps skip clear of playback controls',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/serie/tt9050703')
    const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
    await reactHydrated(start)
    const answer = await holdResolver(page)
    await start.click()
    const loading = page
      .getByRole('status')
      .filter({ hasText: 'Procurando fonte' })
      .locator('../..')
    await snap(page, info, 'episode-opening', loading)
    await expect(loading).toContainText('T1E2 · ')
    const estimate = loading.getByRole('progressbar')
    await expect(estimate).toBeVisible()
    expect((await estimate.boundingBox())!.width).toBeGreaterThan(100)
    answer()
    const video = page.getByLabel('Reprodução de T1E2')
    await video.evaluate(async (v: HTMLVideoElement) => {
      v.muted = true
      await v.play()
      v.currentTime = 12
    })
    const skip = page.getByRole('button', { name: 'Pular abertura' })
    await expect(skip).toBeVisible()
    await snap(page, info, 'episode-skip', video.locator('..'))
    const button = (await skip.boundingBox())!
    for (const control of [
      page.getByRole('button', { name: 'Avançar 10 segundos' }),
      page.getByRole('slider', { name: 'Buscar' }),
      page.getByRole('button', { name: 'Tela cheia', exact: true }),
    ]) {
      const box = (await control.boundingBox())!
      expect(button.y + button.height).toBeLessThanOrEqual(box.y)
    }
    await expectApart(video.locator('..'))
    await skip.click()
  },
)

/** Where the film is on the screen, rounded. */
const pictureAt = (video: Locator) =>
  video.evaluate((v) => {
    const { x, y, width, height } = v.getBoundingClientRect()
    return [x, y, width, height].map(Math.round)
  })

/** The picture as wide as an upright phone, at its top. */
function atTheTop(page: Page) {
  const { width } = page.viewportSize()!
  return [0, 0, width, Math.round((width * 9) / 16)]
}

async function expectClearUnderIt(page: Page, info: TestInfo, video: Locator) {
  const top = atTheTop(page)
  // The tabs stick under it, and a focused control stops clear of it.
  const tabs = page.getByRole('tablist', { name: 'Partes da página' })
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect.poll(() => pictureAt(video)).toEqual(top)
  const under = async (locator: Locator) =>
    expect((await locator.boundingBox())!.y).toBeGreaterThanOrEqual(top[3]! - 1)
  await under(tabs)
  await snap(page, info, 'episode-stuck-scrolled')
  const first = page.getByRole('button', { name: /^Escolher temporada/ })
  await first.focus()
  await under(first)
  await page.evaluate(() => scrollTo(0, 0))
  await under(page.getByRole('heading', { level: 1 }))
}

async function expectSameVideo(page: Page, video: Locator) {
  const top = atTheTop(page)
  const { width, height } = page.viewportSize()!
  await video.evaluate((v) => (v.dataset.same = 'yes'))
  // Turned and in full screen, it is the same video.
  await page.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect
    .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(true)
  await page.evaluate(() => document.exitFullscreen())
  await expect.poll(() => pictureAt(video)).toEqual(top)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await page.setViewportSize({ width: height, height: width })
  await expect(video).toBeInViewport({ ratio: 0.9 })
  await page.setViewportSize({ width, height })
  await expect.poll(() => pictureAt(video)).toEqual(top)
  await expect(video).toHaveAttribute('data-same', 'yes')
}

async function expectOtherEpisode(page: Page, video: Locator) {
  const top = atTheTop(page)
  // It stays while she looks at another season.
  await page.getByRole('button', { name: /Escolher temporada/ }).click()
  await page.getByRole('button', { name: 'Temporada 2', exact: true }).click()
  await expect.poll(() => pictureAt(video)).toEqual(top)
  await expect(video).toBeVisible()

  // Another episode plays in the same place.
  await page.getByRole('button', { name: /^Reproduzir T2E1\b/ }).click()
  const next = page.getByLabel('Reprodução de T2E1')
  await expect(next).toBeVisible()
  await expect(page.locator('video')).toHaveCount(1)
  expect(await pictureAt(next)).toEqual(top)

  // Its own place closes it, as the × on the picture does.
  const other = page.locator('[id="tt9050733"]')
  const at = (await other.boundingBox())!
  await other.getByText('Fechar o player', { exact: true }).click()
  await expect(page.locator('video')).toHaveCount(0)
  await expect(
    other.getByRole('button', { name: /^Reproduzir T2E1\b/ }),
  ).toBeFocused()
  expect((await other.boundingBox())!.y).toBeCloseTo(at.y, 0)
}

/** On an upright phone (#3654): as wide as the screen, at its top while the
 * page scrolls under it, the same video in every place, and another episode
 * plays right there. Opening and closing it moves nothing. */
async function expectStuck(page: Page, info: TestInfo) {
  await page.goto('/serie/tt9050703')
  const card = page.locator('[id="tt9050732"]')
  const start = card.getByRole('button', { name: /^Reproduzir T1E2\b/ })
  await reactHydrated(start)
  await start.scrollIntoViewIfNeeded()
  const place = () =>
    card.evaluate((li) => {
      const at = li.getBoundingClientRect()
      return [at.top, at.height].map(Math.round)
    })
  const before = await place()
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await expect.poll(time).toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => (v.loop = true))
  expect(await pictureAt(video)).toEqual(atTheTop(page))
  expect(await place()).toEqual(before)
  await snap(page, info, 'episode-stuck')
  await expectClearUnderIt(page, info, video)
  await expectSameVideo(page, video)
  await expectOtherEpisode(page, video)
}

test('on a film’s page nothing scrolls over the player of an upright phone @layout', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Only an upright phone has it at the top')
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await page.getByRole('tab', { name: 'Parecidos' }).click()
  const top = atTheTop(page)
  const onTop = () =>
    page.evaluate(([width = 0, height = 0]) => {
      const at = [0.2, 0.5, 0.8].map((part) =>
        document.elementFromPoint(width * part, height * 0.3),
      )
      return at.every((element) => element?.closest('[data-player]'))
    }, top.slice(2))
  const end = await page.evaluate(() => document.body.scrollHeight)
  for (let to = 0; to < end; to += 100) {
    await page.evaluate((y) => scrollTo(0, y), to)
    expect(await pictureAt(video)).toEqual(top)
    expect(await onTop()).toBe(true)
  }
})

test(
  'an episode plays in its picture, or at the top of an upright phone, and moves nothing around it',
  { tag: '@layout' },
  async ({ page, isMobile }, info) => {
    await loginAsBruno(page)
    await keepPositionsInPage(page)
    if (isMobile) return expectStuck(page, info)
    await page.goto('/serie/tt9050703')
    const card = page.locator('[id="tt9050732"]')
    const start = card.getByRole('button', { name: 'Reproduzir T1E2' })
    await reactHydrated(start)
    await start.scrollIntoViewIfNeeded()
    await snap(page, info, 'episode-card')
    // Against the card's own top: the page may scroll to the video.
    const around = () =>
      card.evaluate((li) => {
        const at = li.getBoundingClientRect()
        const picture = li
          .querySelector('video, button[aria-label^="Reproduzir"]')!
          .getBoundingClientRect()
        return [
          picture.left - at.left,
          picture.top - at.top,
          picture.width,
          picture.height,
          li.querySelector('h3')!.getBoundingClientRect().top - at.top,
          at.height,
          li.closest('ul')!.getBoundingClientRect().height,
          // Its place in the page: the player's stylesheet took the bar over
          // it out of the page once (#3753).
          at.top + scrollY,
        ].map(Math.round)
      })
    const before = await around()
    await start.click()
    const video = page.getByLabel('Reprodução de T1E2')
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0)
    expect(await around()).toEqual(before)
    await snap(page, info, 'episode-card-playing')
    const whole = () => page.evaluate(() => Boolean(document.fullscreenElement))
    await page.getByRole('button', { name: 'Tela cheia', exact: true }).click()
    await expect.poll(whole).toBe(true)
    await page.getByRole('button', { name: 'Sair da tela cheia' }).press('f')
    await expect.poll(whole).toBe(false)
    await expect.poll(around).toEqual(before)
  },
)

test(
  'an episode waits while she reads another tab, and goes on when she is back',
  { tag: '@layout' },
  async ({ page }) => {
    await loginAsBruno(page)
    await keepPositionsInPage(page)
    await page.goto('/serie/tt9050703')
    const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
    await reactHydrated(start)
    await start.click()
    const video = page.locator('video')
    const paused = () => video.evaluate((v: HTMLVideoElement) => v.paused)
    const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
    await expect.poll(time).toBeGreaterThan(0)
    const tabs = page.getByRole('tablist', { name: 'Partes da página' })
    await tabs.getByRole('tab', { name: 'Sobre' }).click()
    await expect(video).toBeHidden()
    await expect.poll(paused).toBe(true)
    const left = await time()
    await tabs.getByRole('tab', { name: 'Episódios' }).click()
    await expect(video).toBeVisible()
    await expect.poll(paused).toBe(false)
    expect(await time()).toBeGreaterThanOrEqual(left)

    // One she paused herself stays paused.
    await video.evaluate((v: HTMLVideoElement) => v.pause())
    await tabs.getByRole('tab', { name: 'Sobre' }).click()
    await tabs.getByRole('tab', { name: 'Episódios' }).click()
    await expect(video).toBeVisible()
    expect(await paused()).toBe(true)
  },
)

/** Right under the sheet's header, wherever the sheet is scrolled (#3654). */
async function expectUnderHeader(page: Page, sheet: Locator, video: Locator) {
  const body = sheet.locator('[data-sheet-body]')
  for (const top of [0, 5000]) {
    await body.evaluate((b, to) => b.scrollTo(0, to), top)
    await expect
      .poll(async () => {
        const [film, scroller] = [
          await video.boundingBox(),
          await body.boundingBox(),
        ]
        return [Math.abs(film!.y - scroller!.y) < 1, film!.width]
      })
      .toEqual([true, page.viewportSize()!.width])
  }
  const [film, tabs] = [
    (await video.boundingBox())!,
    (await sheet.getByRole('tablist').boundingBox())!,
  ]
  expect(tabs.y).toBeGreaterThanOrEqual(film.y + film.height - 1)
  // Its panels open over the sheet, under the picture.
  await openPlayerPanel(page, 'Voz')
  const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
  const at = (await panel.boundingBox())!
  expect(at.y).toBeCloseTo((await video.boundingBox())!.y + film.height, -1)
  expect(at.y + at.height).toBeCloseTo(page.viewportSize()!.height, 0)
  await panel.getByRole('button', { name: 'Fechar' }).click()
  await expect(panel).toHaveCount(0)
}

test('a playing sheet keeps its video through the title URL and Back @layout', async ({
  page,
  isMobile,
}, info) => {
  await stubAudioTracks(page)
  await loginAsBruno(page)
  await page.goto('/explorar?tipo=serie&q=norte')
  const poster = page.getByRole('link', { name: 'Estação Norte (2015)' })
  await reactHydrated(poster)
  await poster.click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Reproduzir T1E2' }).click()
  const video = sheet.getByLabel('Reprodução de T1E2')
  await expect(video).toBeVisible()
  if (isMobile) await expectUnderHeader(page, sheet, video)
  await video.evaluate(async (v: HTMLVideoElement) => {
    await v.play()
    v.pause()
    v.currentTime = 12
    v.muted = true
    v.dataset.preserved = 'yes'
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR').mode = 'showing'
  })
  const audio = () =>
    video.evaluate(
      (v: HTMLVideoElement) =>
        Array.from(
          (
            v as HTMLVideoElement & {
              audioTracks: ArrayLike<{ enabled: boolean; language: string }>
            }
          ).audioTracks,
        ).find((track) => track.enabled)?.language,
    )
  const language = await audio()
  expect(language).toBeTruthy()
  async function expectPausedEpisode() {
    await expect(video).toHaveAttribute('data-preserved', 'yes')
    await expect(video).toHaveJSProperty('paused', true)
    await expect(video).toHaveJSProperty('currentTime', 12)
    await expect(video).toHaveJSProperty('muted', true)
    expect(await shownSubtitle(video)).toBe('pt-BR')
    expect(await audio()).toBe(language)
  }
  await sheet.getByRole('link', { name: 'Abrir página' }).click()
  await expect(page).toHaveURL(/\/serie\/tt9050703$/)
  await snap(page, info, 'title-episode')
  await expect(sheet).toHaveAttribute('data-size', 'page')
  await expectPausedEpisode()
  await expect(video).toBeInViewport({ ratio: 0.99 })
  if (isMobile) await expectUnderHeader(page, sheet, video)
  await snap(page, info, 'expanded-episode', sheet)
  await page.goBack()
  await expect(sheet).toHaveAttribute('data-size', 'tall')
  await expectPausedEpisode()
  await page.goBack()
  await expect(video).toHaveCount(0)
})

test('an episode keeps playing until a replacement offers the chosen audio @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    await route.fulfill({
      response,
      json: {
        ...json,
        sources: [1, 2],
        sourceDetails: [
          { next: 1, audio: ['en', 'hi'] },
          { next: 2, audio: ['fr', 'de'] },
        ],
      },
    })
  })
  await page.goto('/serie/tt9050703')
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  await video.evaluate(async (v: HTMLVideoElement) => {
    await v.play()
    v.currentTime = 15
    v.dataset.original = 'yes'
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR').mode = 'showing'
    const lists = new WeakMap()
    Object.defineProperty(HTMLVideoElement.prototype, 'audioTracks', {
      get(this: HTMLVideoElement) {
        if (this === v) return
        if (!lists.has(this)) {
          const tracks = ['en', document.body.dataset.language ?? 'fr'].map(
            (language, index) => ({
              id: language,
              label: '',
              language,
              enabled: index === 0,
            }),
          )
          lists.set(
            this,
            Object.assign(new EventTarget(), tracks, {
              length: 2,
              [Symbol.iterator]: Array.prototype[Symbol.iterator],
              getTrackById: (id: string) => tracks.find((t) => t.id === id),
            }),
          )
        }
        return lists.get(this)
      },
    })
  })
  await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
  await openPanel(page, 'Voz')
  const german = page.getByRole('radio', {
    name: /^Alemão/,
  })
  await german.click()
  await expect(
    page.getByText(/^Fonte 2 .*não tem o áudio escolhido/),
  ).toBeVisible()
  await expect(video).toHaveAttribute('data-original', 'yes')
  await expect(video).toHaveJSProperty('paused', false)
  await snap(page, info, 'episode-audio-missing', video.locator('..'))
  await page.evaluate(() => {
    document.body.dataset.language = 'deu'
  })
  await german.click()
  await expect(video).not.toHaveAttribute('data-original', 'yes')
  await expect(page.locator('video')).toHaveCount(1)
  await expect(video).toHaveJSProperty('paused', false)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(15)
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('subtitles', 'Português', 'por')
    v.addTextTrack('subtitles', 'English', 'en')
  })
  await expect.poll(() => shownSubtitle(video)).toBe('por')
  expect(
    await video.evaluate(
      (v: HTMLVideoElement) =>
        (
          v as HTMLVideoElement & {
            audioTracks: ArrayLike<{ enabled: boolean }>
          }
        ).audioTracks[1]?.enabled,
    ),
  ).toBe(true)
})

test('a paused film keeps subtitles off across a broken file and a new audio choice @layout', async ({
  page,
}) => {
  await loginAsBruno(page)
  let broken = true
  let verified = false
  const delayed = Promise.withResolvers<void>()
  const waiting = Promise.withResolvers<void>()
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const data = (await response.json()) as { next: number; url: string }
    const { requestedAudio } = route.request().postDataJSON() as {
      requestedAudio?: string
    }
    if (verified && requestedAudio === 'de') {
      waiting.resolve()
      await delayed.promise
    }
    await route.fulfill({
      response,
      json: {
        ...data,
        url:
          data.next === 2 && broken
            ? 'data:video/webm,broken'
            : requestedAudio
              ? data.url + '#' + requestedAudio
              : data.url,
        sources: [1, 2],
        sourceDetails: [
          { next: 1, audio: ['en'] },
          {
            next: 2,
            audio: verified && requestedAudio ? [requestedAudio] : ['de', 'fr'],
          },
        ],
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
  await video.evaluate(async (v: HTMLVideoElement) => {
    await v.play()
    v.pause()
    v.currentTime = 32
    v.dataset.original = 'yes'
    v.addTextTrack('subtitles', 'Português', 'pt-BR').mode = 'showing'
  })
  await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
  await openPanel(page, 'Legenda')
  await page.getByRole('radio', { name: 'Desligada' }).click()
  await expect.poll(() => shownSubtitle(video)).toBeUndefined()
  await openPanel(page, 'Voz')
  const german = page.getByRole('radio', {
    name: /^Alemão/,
  })
  await german.click()
  await expect(
    page.getByRole('group', { name: 'Voz', exact: true }).getByRole('alert'),
  ).toContainText('Alemão não abriu. Continua em inglês.')
  await expect(video).toHaveAttribute('data-original', 'yes')
  broken = false
  // A dual listing alone cannot tell a browser without audioTracks what plays.
  await german.click()
  await expect(
    page.getByText(/^Fonte 2 .*não tem o áudio escolhido/),
  ).toBeVisible()
  await expect(video).toHaveAttribute('data-original', 'yes')
  verified = true

  try {
    await german.click()
    await waiting.promise
    await expect(german).toBeChecked()
    await page.getByRole('radio', { name: /^Francês/ }).click()
  } finally {
    delayed.resolve()
  }
  await expect(video).not.toHaveAttribute('data-original', 'yes')
  await expect(video).toHaveJSProperty('paused', true)
  await expect(video).toHaveAttribute('src', /#fr$/)
  await expect(video).toHaveJSProperty('currentTime', 32)
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await openPanel(page, 'Legenda')
  await expect(page.getByRole('radio', { name: 'Desligada' })).toBeChecked()
})

test('an episode of a giant Temporada plays on while she looks at another range', async ({
  page,
  isMobile,
}) => {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  await page.goto('/serie/tt9347401')
  const ranges = page.getByRole('button', { name: /^Escolher faixa/ })
  await reactHydrated(ranges)
  const open = async (name: string) => {
    await ranges.click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  await open('Episódios 101 a 200')
  await page.getByRole('button', { name: 'Reproduzir T1E101' }).click()
  const video = page.locator('video')
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await expect.poll(time).toBeGreaterThan(0)
  // Its menus go over the card's edge, which must not cut them.
  await expect(page.locator('[id="tt93470101"]')).toHaveCSS(
    'content-visibility',
    'visible',
  )

  // Closing the menu does not read the page again, which would take the video
  // back to its last kept place.
  await video.evaluate((v) =>
    v.addEventListener('seeking', () => v.setAttribute('data-sought', '')),
  )

  await open('Episódios 1 a 100')
  // An upright phone has it at the top, whatever range she reads (#3654).
  await expect(video).toBeVisible({ visible: isMobile })
  const left = await time()
  await expect.poll(time).toBeGreaterThan(left)

  await open('Episódios 101 a 200')
  await expect(video).toBeVisible()
  const back = await time()
  expect(back).toBeGreaterThan(left)
  await expect.poll(time).toBeGreaterThan(back + 0.5)
  await expect(video).not.toHaveAttribute('data-sought')
})

/** Episódios is a row of Opções (#3780). */
async function openEpisodes(page: Page) {
  await page.getByRole('button', { name: 'Opções', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Opções' })
    .getByRole('button', { name: 'Episódios', exact: true })
    .click()
}

test('the episode menu keeps touch targets and returns focus after browsing seasons @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/serie/tt9050703')
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  // The small player leaves it to the page under it; full screen has it.
  await wholePlayer(page)
  const opener = page.getByRole('button', { name: 'Opções', exact: true })
  await openEpisodes(page)
  const menu = page.getByRole('dialog', { name: 'Episódios' })
  const season = menu.getByRole('combobox', { name: 'Temporada' })
  const current = menu.getByRole('button', { name: /T1E2/ })
  await expect(current).toBeFocused()
  await snap(page, info, 'episode-menu')
  for (const control of [
    season,
    current,
    menu.getByRole('button', { name: /T1E1/ }),
  ]) {
    const box = (await control.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48)
  }
  // A small ×, and still a finger's width (#3647).
  const close = (await menu
    .getByRole('button', { name: 'Fechar' })
    .boundingBox())!
  expect(Math.min(close.width, close.height)).toBeGreaterThanOrEqual(44)
  await expect(menu.getByRole('button', { name: /T1E1/ })).toBeDisabled()
  await page.keyboard.press('ArrowUp')
  await expect(season).toBeFocused()
  await season.selectOption('2')
  await expect(menu.getByRole('button', { name: /T2E1/ })).toBeVisible()
  await expect(season).toBeFocused()
  // Back in Opções, on the row it came from.
  await menu.getByRole('button', { name: 'Voltar ao menu' }).click()
  await expect(
    page
      .getByRole('dialog', { name: 'Opções' })
      .getByRole('button', { name: 'Episódios', exact: true }),
  ).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('turning the phone keeps the place in an open episode menu', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await loginAsBruno(page)
  await page.goto('/serie/tt9050703')
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  await openEpisodes(page)
  const menu = page.getByRole('dialog', { name: 'Episódios' })
  const current = menu.getByRole('button', { name: /T1E2/ })
  await expect(current).toBeFocused()
  // Upright, the side panel is a sheet: a new dialog, out of the picture.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('dialog.finder-player-sheet')).toBeVisible()
  await expect(current).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(menu.getByRole('combobox', { name: 'Temporada' })).toBeFocused()
})

for (const episode of [true, false])
  for (const success of [true, false])
    test(`MKV audio without the Motor in a ${episode ? 'series' : 'film'}: ${success ? '720p success' : 'exhaustion'} @layout`, async ({
      page,
    }, info) => {
      await loginAsBruno(page)
      await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
        route.abort('connectionrefused'),
      )
      const language = episode ? 'de' : 'fr'
      const long = episode && !success
      // A save at 37:00 would make the next T1E2 resume past the clip's
      // end and finish it, so T2E1 would come next.
      if (long) await keepPositionsInPage(page)
      if (long)
        await page.route('**/fixture.ass', (route) =>
          route.fulfill({
            contentType: 'text/plain',
            body: [
              '[Script Info]',
              'ScriptType: v4.00+',
              '[Events]',
              'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
              'Dialogue: 0,0:36:59.00,0:37:03.00,Default,,0,0,0,,Bom dia!',
            ].join('\n'),
          }),
        )
      const details = Array.from({ length: 7 }, (_, i) => ({
        next: i + 1,
        fileId: String(i + 1),
        audio: i === 2 ? [language, 'en'] : [i ? language : 'en'],
        resolution: i < 4 ? 1080 : 720,
        release: i ? `Title.${i}.mkv` : 'Title.mp4',
      }))
      const attempts: number[] = []
      let original: object = {}
      let refreshed = false
      const checks: string[] = []
      await page.route('**/api/tv/resolver', async (route) => {
        const { from, refresh, expectedFile, requestedAudio } = route
          .request()
          .postDataJSON() as {
          from: number
          refresh?: boolean
          expectedFile: string
          requestedAudio: string
        }
        if (refresh) {
          expect(refreshed).toBe(false)
          refreshed = true
          return route.fulfill({
            json: {
              sources: details.map((d) => d.next),
              sourceDetails: details,
            },
          })
        }
        if (refreshed) {
          checks.push(expectedFile)
          expect(requestedAudio).toBe(language)
          if (from === 2)
            return route.fulfill({
              status: 451,
              json: { error: 'file_restricted' },
            })
          return route.fulfill({
            json: {
              ...details[from],
              url: `http://localhost:${GOOGLE_PORT}/720.mkv?temporary`,
            },
          })
        }
        if (!from) original = (await (await route.fetch()).json()) as object
        else {
          attempts.push(from + 1)
          if (from === 1)
            return route.fulfill({ status: 404, json: { error: 'no_source' } })
        }
        const detail = details[from]!
        await route.fulfill({
          json: {
            ...original,
            ...detail,
            ...(long &&
              !from && {
                url: `http://localhost:${GOOGLE_PORT}/long.webm`,
                // Match the credits to long.webm so the 37:00 seek stays before autoplay.
                markers: { credits: { start: 2460, end: 2520 } },
                styledSubtitles: [{ language: 'pt', url: '/fixture.ass' }],
              }),
            sources: details.map((d) => d.next),
            sourceDetails: details,
            ...(from && {
              remux: true,
              url:
                success && from === 6
                  ? `http://localhost:${GOOGLE_PORT}/720.mkv`
                  : from === 5
                    ? `http://localhost:${GOOGLE_PORT}/fixture.webm?silent`
                    : `data:video/x-matroska,broken${from}`,
            }),
          },
        })
      })
      await page.goto(episode ? '/serie/tt9050703' : '/filme/tt9000101')
      const start = page.getByRole('button', {
        name: episode ? 'Reproduzir T1E2' : /Assistir filme|Continuar de/,
      })
      await reactHydrated(start)
      await start.click()
      const video = page.getByLabel(
        episode ? 'Reprodução de T1E2' : 'Reprodução do filme',
      )
      // long.webm has 42 minutes of black frames, one keyframe every ten seconds.
      await video.evaluate(
        async (v: HTMLVideoElement, time) => {
          await v.play()
          // The player may still be on its way to the saved 0:32: Chrome drops
          // a second seek to the same place, and the clock stops past it.
          if (v.seeking)
            await new Promise((landed) =>
              v.addEventListener('seeked', landed, { once: true }),
            )
          v.pause()
          v.currentTime = time
          v.dataset.original = 'yes'
        },
        long ? 2220 : 32,
      )
      if (long)
        await (
          await openPanel(page, 'Legenda')
        )
          .getByRole('radio', { name: /Português.*com estilo/ })
          .click()
      await openPanel(page, 'Voz')
      await page
        .getByRole('radio', { name: episode ? /Alemão/ : /Francês/ })
        .click()
      if (success) await expect(video).toHaveAttribute('src', /720.mkv$/)
      else {
        await expect(
          page
            .getByRole('group', { name: 'Voz', exact: true })
            .getByRole('alert'),
        ).toContainText('não abriu. Continua em inglês.')
        await expect(video).toHaveAttribute('data-original', 'yes')
        const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
        await snap(page, info, episode ? 'vlc-exhausted' : 'vlc-film', panel)
        await expect(
          panel.getByText(/Talvez você precise escolher a faixa/),
        ).toBeVisible()
        if (!long)
          await expect(
            panel.getByText(/Se o VLC não retomar em 0:32/),
          ).toBeVisible()
        else {
          await expect(
            panel.getByText(/retomar em 37:00.*selecione Português/),
          ).toBeVisible()
          await (
            await openPanel(page, 'Legenda')
          )
            .getByRole('radio', { name: 'Desligada' })
            .click()
          await openPanel(page, 'Voz')
          await video.evaluate((v: HTMLVideoElement) => {
            v.currentTime = 2190
          })
          await expect(
            panel.getByText(/retomar em 36:30.*desligue-a no VLC/),
          ).toBeVisible()
          await video.evaluate((v: HTMLVideoElement) => {
            v.currentTime = 2220
          })
          await (
            await openPanel(page, 'Legenda')
          )
            .getByRole('radio', { name: /Português.*com estilo/ })
            .click()
          await openPanel(page, 'Voz')
          await expect(
            panel.getByText(/retomar em 37:00.*selecione Português/),
          ).toBeVisible()
        }
        expect(checks).toEqual([])
        const open = panel.getByRole('button', { name: 'Abrir no VLC' })
        if (info.project.name === 'mobile') await open.tap()
        else await open.press('Enter')
        await expect(panel.getByText(/Acesso indisponível/)).toBeVisible()
        expect(checks).toEqual(['3'])
        const menu = panel.getByRole('combobox', { name: 'Fonte para o VLC' })
        await menu.selectOption({
          index: (await menu.locator('option').count()) - 1,
        })
        await open.click()
        await expect(panel.getByText(/Se o VLC não abriu/)).toBeVisible()
        expect(checks).toEqual(['3', '7'])
        await expect(video).toHaveAttribute('data-original', 'yes')
        await snap(page, info, 'vlc-return', panel)
        await expect(
          panel.getByRole('button', { name: 'Abrir no VLC' }),
        ).toBeVisible()
      }
      // After the first failure, the files in that language prepare two at a
      // time (#2567): one cancelled beside a winner is asked again later.
      expect([...new Set(attempts)]).toEqual([2, 3, 4, 5, 6, 7])
      await expect(video).toHaveJSProperty('paused', true)
      await expect(video).toHaveJSProperty('currentTime', long ? 2220 : 32)
    })

/** The one file of T1E2 is blocked; only a new search, by `Buscar novas
 * fontes`, brings another. `held` keeps the first answer. */
async function blockedThenNew(page: Page, held = Promise.resolve()) {
  const requests: string[] = []
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as {
      refresh?: boolean
      blocked: string[]
      failedFiles: string[]
    }
    if (!requests.length) {
      requests.push('blocked')
      await held
      return route.fulfill({
        status: 202,
        json: {
          advance: {
            next: 1,
            fileId: 'blocked',
            reason: 'file_restricted',
            remaining: 0,
          },
        },
      })
    }
    expect(body.blocked).toEqual(['blocked'])
    expect(body.failedFiles).toEqual(['blocked'])
    const listing = {
      sources: [2],
      sourceDetails: [{ next: 2, fileId: 'new' }],
    }
    if (body.refresh) {
      requests.push('refresh')
      return route.fulfill({ json: listing })
    }
    requests.push('new')
    return route.fulfill({
      json: {
        ...listing,
        next: 2,
        fileId: 'new',
        url: 'http://localhost:' + GOOGLE_PORT + '/fixture.webm?new',
      },
    })
  })
  await page.goto('/serie/tt9050703', { waitUntil: 'domcontentloaded' })
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  return { requests, start }
}

/** Everything in the picture shows whole, and nothing covers another. */
async function expectFits(picture: Locator) {
  const at = (await picture.boundingBox())!
  const parts = [
    picture.getByRole('alert'),
    ...(await picture.getByRole('button').all()),
  ]
  const boxes = await Promise.all(
    parts.map(async (part) => (await part.boundingBox())!),
  )
  for (const box of boxes) {
    expect(box.y).toBeGreaterThanOrEqual(at.y)
    expect(box.y + box.height).toBeLessThanOrEqual(at.y + at.height)
    expect(box.x + box.width).toBeLessThanOrEqual(at.x + at.width)
  }
  // The buttons; the message's own box goes on under the ×.
  for (const [i, a] of boxes.slice(1).entries())
    for (const b of boxes.slice(i + 2))
      expect(
        a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height,
      ).toBe(false)
}

const focusInPlayer = (page: Page) =>
  page.evaluate(() => document.activeElement?.closest('[data-whole]') != null)

test('a restricted episode can discover a new file without opening the blocked one again @layout', async ({
  page,
  isMobile,
}, info) => {
  await loginAsBruno(page)
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 })
  const { requests, start } = await blockedThenNew(page)
  await start.click()
  // What failed and the way on are in the player's own picture (#3777).
  const picture = page.locator('[data-player]')
  const find = picture.getByRole('button', { name: 'Buscar novas fontes' })
  await expect(find).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(1)
  await expect(picture.getByRole('alert')).toContainText('T1E2')
  if (isMobile) {
    expect(await pictureAt(picture)).toEqual(atTheTop(page))
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    await expect.poll(() => pictureAt(picture)).toEqual(atTheTop(page))
  }
  await expectFits(picture)
  await snap(page, info, 'episode-restricted', picture)

  // Closed, the page is as before the play.
  await picture.getByRole('button', { name: 'Fechar o player' }).click()
  await expect(picture).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(start).toBeFocused()
  requests.length = 0

  await start.click()
  await expect(find).toBeVisible()
  const [, , ...size] = await pictureAt(picture)
  await find.click()
  expect(await focusInPlayer(page)).toBe(true)
  await expect(page.getByLabel('Reprodução de T1E2')).toHaveAttribute(
    'src',
    /fixture.webm\?new/,
  )
  expect((await pictureAt(picture)).slice(2)).toEqual(size)
  expect(await focusInPlayer(page)).toBe(true)
  expect(requests).toEqual(['blocked', 'refresh', 'new'])
})

test('a search that fails in full screen is told there, and the next one stays there (#3777) @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const held = Promise.withResolvers<void>()
  const { start } = await blockedThenNew(page, held.promise)
  await start.click()
  await page.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  const whole = page.locator(':fullscreen')
  await expect(whole).toHaveCount(1)
  held.resolve()
  const find = whole.getByRole('button', { name: 'Buscar novas fontes' })
  await expect(find).toBeVisible()
  await expect(whole.getByRole('alert')).toHaveCount(1)
  await expectFits(whole.locator('[data-player]'))
  await snap(page, info, 'failed-whole')
  await find.click()
  await expect(whole.getByLabel('Reprodução de T1E2')).toHaveAttribute(
    'src',
    /fixture.webm\?new/,
  )
})
