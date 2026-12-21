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
