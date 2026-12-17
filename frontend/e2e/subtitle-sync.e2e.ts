import type { Locator, Page } from '@playwright/test'
import {
  audioProfile,
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
} from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

// Sincronização automática (#2048): Sal e Ferrugem (tt9000105) has a
// Portuguese subtitle matched by the clip's hash and another found by the
// title alone (fake-google.ts); the server serves the second aligned to the
// first.

test.describe.configure({ mode: 'default' })

async function playSal(page: Page) {
  await page.goto('/filme/tt9000105')
  // The second test finds the position the first one left.
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de)/,
  })
  await reactHydrated(start)
  const asked = page.waitForRequest('**/api/tv/legendas')
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  return { video, body: (await asked).postDataJSON() as object }
}

/** Opens Áudio e legendas and chooses the subtitle found by the title. */
async function chooseByTitle(page: Page) {
  await page.getByRole('button', { name: 'Áudio e legendas' }).click()
  const panel = page.getByRole('dialog', { name: 'Áudio e legendas' })
  const byTitle = panel.getByRole('radio', { name: /Português 2.*do título/ })
  await byTitle.click()
  await expect(byTitle).toBeChecked()
  return { panel, byTitle }
}

/** The showing track's file and its first cue's start, in s. */
const showing = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => {
    const track = Array.from(v.textTracks).find((t) => t.mode === 'showing')
    const element = track && v.querySelector<HTMLTrackElement>(`#${track.id}`)
    return {
      src: element?.getAttribute('src'),
      start: track?.cues?.[0]?.startTime,
    }
  })

async function undoAndAgain(page: Page, panel: Locator, video: Locator) {
  const synced = await showing(video)
  await panel.getByRole('button', { name: 'Desfazer' }).click()
  await expect(panel.getByText('No tempo original da legenda')).toBeVisible()
  await expect.poll(async () => (await showing(video)).src).not.toBe(synced.src)
  await expect(
    panel.getByRole('radio', { name: /sincronizada automaticamente/ }),
  ).toHaveCount(0)
  const again = page.waitForResponse(
    /\/api\/legendas\/[0-9a-f]{32}\.vtt\?desde=\d+$/,
  )
  await panel.getByRole('button', { name: 'Sincronizar de novo' }).click()
  expect((await again).status()).toBe(200)
  await expect(
    panel.getByText('Sincronizada automaticamente', { exact: true }),
  ).toBeVisible()
  await expect
    .poll(async () => (await showing(video)).src)
    .toMatch(new RegExp(`^${synced.src}\\?desde=\\d+$`))
  return synced
}

async function delayOnTop(page: Page, panel: Locator, video: Locator) {
  await expect.poll(async () => (await showing(video)).start).toBeDefined()
  const before = (await showing(video)).start!
  const saved = page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/tv/legendas') &&
      request.postDataJSON()?.delay === 100,
  )
  await panel.getByRole('button', { name: '0,1 s depois' }).click()
  await saved
  await expect
    .poll(async () => (await showing(video)).start)
    .toBeCloseTo(before + 0.1, 3)
}

test('a subtitle found by the title plays aligned, undoes, syncs again and takes the delay on top', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const { video, body } = await playSal(page)
  expect(body).toMatchObject({ autosync: true })
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const { panel, byTitle } = await chooseByTitle(page)
  await expect(byTitle).toHaveAccessibleName(/sincronizada automaticamente/)
  await expect(
    panel.getByText('Sincronizada automaticamente', { exact: true }),
  ).toBeVisible()
  await snap(page, info, 'subtitle-sync', panel)
  await undoAndAgain(page, panel, video)
  await delayOnTop(page, panel, video)
})

test('with the automatic sync off in Reprodução, the subtitle keeps its own timing', async ({
  page,
}) => {
  await engineRun((engine) =>
    engine.run(
      audioProfileSet({
        person: 'bruno',
        profile: { ...DEFAULT_AUDIO_PROFILE, subtitleAutosync: false },
      }),
      { owner: 'bruno' },
    ),
  )
  const saved = await engineRun((engine) =>
    engine.run(audioProfile({ person: 'bruno' }), { owner: 'bruno' }),
  )
  expect(saved.profile.subtitleAutosync).toBe(false)
  await loginAsBruno(page)
  const { body } = await playSal(page)
  expect(body).toMatchObject({ autosync: false })
  const { panel, byTitle } = await chooseByTitle(page)
  await expect(byTitle).not.toHaveAccessibleName(/sincronizada/)
  await expect(
    panel.getByRole('heading', { name: 'Sincronização' }),
  ).toHaveCount(0)
})
