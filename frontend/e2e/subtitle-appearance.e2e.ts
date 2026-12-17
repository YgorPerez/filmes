import type { Locator, Page } from '@playwright/test'
import { audioProfile } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

// Aparência da legenda in the player (#2045, map #2041): the player draws the cue itself, in the profile's look, and
// Opções changes it at once over the paused picture and saves it on the account.

/** Starts the film and shows a line of a Portuguese subtitle for its whole
 * length; the player picks the track by the profile. */
async function playWithCue(page: Page, film: string) {
  await loginAsBruno(page)
  await page.goto('/filme/' + film)
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => {
    const track = v.addTextTrack('subtitles', 'Português', 'pt-BR')
    track.addCue(new VTTCue(0, 3600, 'Uma fala da cena'))
  })
  const cue = page.locator('[data-cue]')
  await expect(cue).toHaveText('Uma fala da cena')
  return { video, cue }
}

const top = (locator: Locator) =>
  locator.evaluate((e) => e.getBoundingClientRect().top)
const bottom = (locator: Locator) =>
  locator.evaluate((e) => e.getBoundingClientRect().bottom)

test('Opções › Aparência da legenda changes the cue at once over the paused picture and saves it on her account', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  const { video, cue } = await playWithCue(page, 'tt9000601')
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  // Padrão: white, outlined, no box.
  await expect(cue).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(cue).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(cue).not.toHaveCSS('-webkit-text-stroke-width', '0px')
  await snap(page, info, 'subtitle-padrao', video.locator('..'))
  const panel = await openAppearance(page)
  const saved = page.waitForResponse('**/api/tv/aparencia')
  await panel.getByRole('radio', { name: 'Amarelo clássico' }).click()
  await expect(cue).toHaveCSS('color', 'rgb(255, 235, 59)')
  expect((await saved).ok()).toBe(true)
  await customize(page, panel, cue)
  await snap(page, info, 'subtitle-custom', video.locator('..'))
  await expect
    .poll(async () => {
      const { profile } = await engineRun((engine) =>
        engine.run(audioProfile({ person: 'bruno' }), { owner: 'bruno' }),
      )
      return profile
    })
    .toMatchObject({
      subtitleStyle: 'yellow',
      subtitleEdge: 'shadow',
      subtitleSize: 'x-large',
      subtitleBackground: 100,
      subtitlePosition: 'top',
    })
})

async function openAppearance(page: Page) {
  await page.getByRole('button', { name: 'Opções' }).click()
  const menu = page.getByRole('dialog', { name: 'Opções' })
  await menu
    .getByRole('button', { name: /Aparência da legenda\s*Padrão/ })
    .click()
  return page.getByRole('dialog', { name: 'Aparência da legenda' })
}

/** Personalizar: each option redraws the line at once. */
async function customize(page: Page, panel: Locator, cue: Locator) {
  const size = () =>
    cue.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
  const before = await size()
  await panel.getByText('Personalizar', { exact: true }).click()
  await panel.getByRole('radio', { name: 'Muito grande' }).click()
  await expect.poll(size).toBeCloseTo(before * 1.5, 0)
  await panel.getByRole('radio', { name: 'Sólido' }).click()
  await expect(cue).toHaveCSS('background-color', 'rgb(0, 0, 0)')
  await panel.getByRole('radio', { name: 'Com serifa' }).click()
  await expect(cue).toHaveCSS('font-family', /Georgia/)
  await panel.getByRole('radio', { name: 'No alto' }).click()
  const frame = page.locator('[data-theme="dark"]').first()
  const middle = await frame.evaluate((e) => {
    const box = e.getBoundingClientRect()
    return box.top + box.height / 2
  })
  await expect.poll(() => bottom(cue)).toBeLessThan(middle)
  await panel.getByRole('radio', { name: 'Sem serifa' }).click()
}

test(
  'the cue sits above the control bar while it shows, and goes back down once it fades',
  {
    tag: '@layout',
  },
  async ({ page }, info) => {
    // Each project plays its own film: they share Bruno's positions.
    const film = info.project.name === 'desktop' ? 'tt9000602' : 'tt9000103'
    const { video, cue } = await playWithCue(page, film)
    const bar = page.locator('[data-controls-bottom]')
    // A mouse move brings the controls back, on the phone's frame too.
    await bar.dispatchEvent('pointermove', {
      pointerType: 'mouse',
      bubbles: true,
    })
    await expect(bar.locator('..')).not.toHaveAttribute('data-idle')
    await expect
      .poll(async () => (await bottom(cue)) <= (await top(bar)))
      .toBe(true)
    await snap(page, info, 'subtitle-over-controls', video.locator('..'))
    const lifted = await bottom(cue)
    // The controls fade 3 s after the last move.
    await expect
      .poll(() => bottom(cue), { timeout: 10_000 })
      .toBeGreaterThan(lifted)
  },
)
