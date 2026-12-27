// Back never starts a film (#3912, spec #3911): one opened from Continuar assistindo plays at that tap, and the page
// has its player closed when she comes back to it. This file's server is its own, and so is what Bruno stopped at in it.
import type { Page } from '@playwright/test'
import { expect, loginAsBruno, reactHydrated, test } from './support'

const FILM = 'tt9000102'

/** Bruno's Início, with a film he stopped at 15 s. */
async function startedFilm(page: Page) {
  await loginAsBruno(page)
  const { origin } = new URL(page.url())
  const film = { household: 'casa-do-bruno', person: 'bruno', film: FILM }
  const post = (data: object) =>
    page.request.post(origin + '/api/tv/posicao', { headers: { origin }, data })
  const { revisions } = await (await post(film)).json()
  const saved = { ...film, position: 15_000, duration: 60_000, revisions }
  expect((await post(saved)).ok()).toBe(true)
  await page.reload()
}

test('a film from Continuar assistindo starts at the tap, and not when she comes back', async ({
  page,
}) => {
  await startedFilm(page)
  const card = page
    .getByRole('region', { name: 'Continuar assistindo' })
    .getByRole('link')
    .first()
  const video = page.getByLabel('Reprodução do filme')
  const resume = page.getByRole('button', { name: /^Continuar de / })
  const plays = () =>
    expect
      .poll(() =>
        video.evaluate((v: HTMLVideoElement) => (v.paused ? 0 : v.currentTime)),
      )
      .toBeGreaterThan(15)
  const closed = async () => {
    await reactHydrated(resume)
    await expect(page.locator('[data-playing]')).toHaveCount(0)
  }
  const nameAndBack = async () => {
    await page.getByRole('main').locator('a[href^="/nome/"]').first().click()
    // The address changes before the page does: she is there once it is.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Helena Prado' }),
    ).toBeVisible()
    await expect(page.locator('[data-playing]')).toHaveCount(0)
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`/filme/${FILM}$`))
  }

  await card.click()
  await plays()
  // A phone has it on the picture and on the player's own bar.
  await page.getByRole('button', { name: 'Fechar o player' }).first().click()
  await nameAndBack()
  await closed()

  // One step to the page before the film, whose card starts it again.
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await card.click()
  await plays()
  // She leaves with it playing.
  await nameAndBack()
  await closed()
  await page.reload()
  await closed()

  await resume.click()
  await plays()
})
