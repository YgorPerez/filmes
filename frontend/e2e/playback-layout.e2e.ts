// This file gets a fresh fixture. Both layouts seek Bruno's episode and
// require manual skip independently of playback preference and resume tests.
import { expect, loginAsBruno, reactHydrated, snap, test } from './support'
import {
  holdResolver,
  shownSubtitle,
  stubAudioTracks,
} from './playback-support'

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
    await expect(loading).toContainText('T1E2')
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
    await skip.click()
  },
)

test('a playing sheet keeps its video through the title URL and Back @layout', async ({
  page,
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
  await page.getByRole('button', { name: 'Áudio e legendas' }).click()
  const german = page.getByRole('radio', {
    name: /Outras fontes com áudio em Alemão/,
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
  await page.getByRole('button', { name: 'Áudio e legendas' }).click()
  await page.getByRole('radio', { name: 'Sem legendas' }).click()
  await expect.poll(() => shownSubtitle(video)).toBeUndefined()
  const german = page.getByRole('radio', {
    name: /Outras fontes com áudio em Alemão/,
  })
  await german.click()
  await expect(
    page.getByRole('group', { name: 'Áudio', exact: true }).getByRole('alert'),
  ).toContainText('Não foi possível abrir esta fonte')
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
    await page
      .getByRole('radio', { name: /Outras fontes com áudio em Francês/ })
      .click()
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
  await page.getByRole('button', { name: 'Áudio e legendas' }).click()
  await expect(page.getByRole('radio', { name: 'Sem legendas' })).toBeChecked()
})

test('the episode menu keeps touch targets and returns focus after browsing seasons @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/serie/tt9050703')
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const opener = page.getByRole('button', { name: 'Episódios', exact: true })
  await opener.click()
  const menu = page.getByRole('dialog', { name: 'Episódios' })
  const season = menu.getByRole('combobox', { name: 'Temporada' })
  const current = menu.getByRole('button', { name: /T1E2/ })
  await expect(current).toBeFocused()
  await snap(page, info, 'episode-menu')
  for (const control of [
    season,
    current,
    menu.getByRole('button', { name: /T1E1/ }),
    menu.getByRole('button', { name: 'Fechar' }),
  ]) {
    const box = (await control.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48)
  }
  await expect(menu.getByRole('button', { name: /T1E1/ })).toBeDisabled()
  await page.keyboard.press('ArrowUp')
  await expect(season).toBeFocused()
  await season.selectOption('2')
  await expect(menu.getByRole('button', { name: /T2E1/ })).toBeVisible()
  await expect(season).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(opener).toBeFocused()
})
