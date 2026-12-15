import { personRate, personView } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

test.describe.configure({ mode: 'default' })
test.skip(
  ({ isMobile }) => Boolean(isMobile),
  'The two projects share Bruno’s saved positions and viewings',
)

test('a personal Conta can start a film from the server-rendered ficha', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const response = await page.goto('/filme/tt9000102')
  await snap(page, info, 'ficha')
  const html = await response!.text()
  expect(html.includes('Reproduzir filme')).toBe(true)
  expect(html).not.toContain('fixture.webm')
  const start = page.getByRole('button', { name: 'Reproduzir filme' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await snap(page, info, 'playing', video)
  await snap(page, info, 'player-page')
})

test('a search link opens the ficha and a failed source advances to the next authorized clip', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/explorar?q=farol')
  const film = page.getByRole('link', { name: 'O Farol de Areia (2012)' })
  await expect(film).toHaveAttribute('href', '/filme/tt9000101')
  await reactHydrated(film)
  await film.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  const start = page.getByRole('button', { name: 'Reproduzir filme' })
  await reactHydrated(start)
  await page.route(
    '**/fixture.webm',
    (route) =>
      route.fulfill({ status: 200, contentType: 'video/webm', body: 'broken' }),
    { times: 1 },
  )
  const attempts: number[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/resolver'))
      attempts.push((request.postDataJSON() as { from?: number }).from ?? 0)
  })
  await start.click()
  await expect.poll(() => attempts).toEqual([0, 1])
  await expect
    .poll(() =>
      page
        .getByLabel('Reprodução do filme')
        .evaluate((v: HTMLVideoElement) => v.currentTime),
    )
    .toBeGreaterThan(0)
})

test('switching sources keeps a paused film, its subtitles and one viewing', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', { name: 'Reproduzir filme' })
  await reactHydrated(start)
  const reports: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/assistida'))
      reports.push(request.method())
  })
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 56
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await expect(page.getByRole('button', { name: 'Pular nota' })).toBeVisible()
  await video.evaluate((v: HTMLVideoElement) => {
    v.textTracks[1]!.mode = 'disabled'
    v.textTracks[0]!.mode = 'showing'
  })
  await snap(page, info, 'before-choice', video.locator('..'))
  await page.getByText('Trocar fonte', { exact: true }).click()
  const choice = page.getByRole('button', { name: 'Fonte 2' })
  await expect(choice).toBeVisible()
  await snap(page, info, 'choices', video.locator('..'))
  await choice.click()
  await expect(page.getByText('Fonte 2', { exact: true })).toBeVisible()
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => v.paused && v.currentTime),
    )
    .toBe(56)
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.mode))
    .toBe('showing')
  expect(reports).toHaveLength(1)
  await snap(page, info, 'switched', video.locator('..'))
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
  const shelf = page.getByRole('region', { name: 'Para você' })
  const link = shelf.locator('a[href^="/filme/"]').first()
  await expect(link).toHaveAttribute('href', /^\/filme\/tt\d+$/)
  const href = await link.getAttribute('href')
  await link.click()
  const start = page.getByRole('button', { name: 'Reproduzir filme' })
  await reactHydrated(start)
  const reports: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/assistida'))
      reports.push(request.method())
  })
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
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
  const prompt = page.getByRole('group', { name: 'Sua nota para o filme' })
  await expect(prompt).toBeVisible()
  await snap(page, info, 'rating', prompt)
  await seek(10)
  await seek(58)
  expect(reports).toHaveLength(1)
  await prompt.getByRole('button', { name: 'Nota 9', exact: true }).click()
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
  await expect(page.getByText(/Sua nota: 9 de 10/)).toBeVisible()
})

test('native subtitles follow the profile, and skipping a Nota keeps the Assistida', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000601')
  const start = page.getByRole('button', { name: 'Reproduzir filme' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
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
    page.getByRole('group', { name: 'Sua nota para o filme' }),
  ).toHaveCount(0)
  const { seen } = await engineRun((engine) => engine.run(personView('bruno')))
  expect(
    seen.filter(
      (entry) => entry.source === 'Finder TV' && entry.film === 'tt9000601',
    ),
  ).toMatchObject([{ watched: '2026-11-20', rating: null }])
})

test('an unplayable last source offers an external player and a fresh attempt', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000301')
  const start = page.getByRole('button', { name: 'Reproduzir filme' })
  await reactHydrated(start)
  await page.route(
    '**/fixture.webm',
    (route) => route.fulfill({ contentType: 'video/webm', body: 'invalid' }),
    { times: 1 },
  )
  await start.click()
  await expect(
    page.getByRole('link', { name: 'Abrir no VLC' }),
  ).toHaveAttribute('href', /^vlc:\/\/http:\/\/localhost:\d+\/fixture.webm$/)
  await page.getByRole('button', { name: 'Tentar novamente' }).click()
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

test('a media error after playback keeps the pause and manual subtitles', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', { name: 'Reproduzir filme' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 13
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[1]?.mode))
    .toBe('showing')
  await video.evaluate(async (v: HTMLVideoElement) => {
    const changed = new Promise<void>((resolve) =>
      v.textTracks.addEventListener('change', () => resolve(), { once: true }),
    )
    v.textTracks[1]!.mode = 'disabled'
    v.textTracks[0]!.mode = 'showing'
    await changed
    v.src = 'data:video/webm,broken'
  })
  await expect(page.getByText('Fonte 2', { exact: true })).toBeVisible()
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => [
        v.paused,
        v.currentTime,
        v.textTracks[0]?.mode,
      ]),
    )
    .toEqual([true, 13, 'showing'])
})
