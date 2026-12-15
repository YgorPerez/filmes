import type { Page } from '@playwright/test'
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
}, info) => {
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
  await snap(
    page,
    info,
    'handoff',
    page.getByRole('button', { name: 'Tentar novamente' }).locator('..'),
  )
  await expect(page.getByText(/Se o player não abrir/)).toBeVisible()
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

test('a manual switch at the last working source does not offer handoff', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', { name: 'Reproduzir filme' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  for (const height of [48, 96]) {
    await expect
      .poll(() =>
        video.evaluate((v: HTMLVideoElement) =>
          !v.paused && v.currentTime > 0 ? v.videoHeight : 0,
        ),
      )
      .toBe(height)
    await page.getByRole('button', { name: 'Trocar fonte' }).click()
  }
  await expect(page.getByText('Nenhuma outra fonte disponível.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Abrir no VLC' })).toHaveCount(0)
})

async function failBothSources(page: Page) {
  const attempts: string[] = []
  await page.route(/\/fixture(?:-96)?\.webm$/, async (route) => {
    attempts.push(new URL(route.request().url()).pathname)
    await route.fulfill({ contentType: 'video/webm', body: 'invalid' })
  })
  return attempts
}

test.describe('Android fallback', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile',
    viewport: { width: 390, height: 844 },
  })
  test('opens the intended film and keeps retry available without an installed app', async ({
    page,
    request,
  }, info) => {
    await loginAsBruno(page)
    await page.goto('/filme/tt9000101')
    const start = page.getByRole('button', { name: 'Reproduzir filme' })
    await reactHydrated(start)
    const attempts = await failBothSources(page)
    await start.click()
    const vlc = page.getByRole('link', { name: 'Abrir no VLC' })
    await expect(vlc).toBeVisible()
    expect(attempts).toEqual(['/fixture.webm', '/fixture-96.webm'])
    await snap(
      page,
      info,
      'android',
      page.getByRole('button', { name: 'Tentar novamente' }).locator('..'),
    )
    const app = page.getByRole('link', { name: 'Abrir no Finder' })
    await expect(app).toHaveAttribute(
      'href',
      /^intent:\/\/play\/tt9000101#Intent;scheme=finder;package=cloud.temestudo.finder.fixture;/,
    )
    const href = (await vlc.getAttribute('href'))!
    const clip =
      /^intent:(\/\/localhost:\d+\/fixture-96\.webm)#Intent;scheme=http;type=video\/\*;package=org.videolan.vlc;/.exec(
        href,
      )
    expect(clip).toBeTruthy()
    const media = await request.get('http:' + clip![1], {
      headers: { range: 'bytes=0-' },
    })
    expect(media.status()).toBe(206)
    expect(media.headers()['content-type']).toBe('video/webm')
    const fallback = decodeURIComponent(
      /S.browser_fallback_url=([^;]+)/.exec(href)![1],
    )
    expect(fallback).toBe(page.url() + '#player')
    await page.goto(fallback)
    await expect(
      page.getByRole('button', { name: 'Tentar novamente' }),
    ).toBeVisible()
  })
})

for (const [device, agent] of [
  ['phone', 'Android 14; Pixel 7 Mobile'],
  ['Android TV', 'Android 12; Android TV'],
  ['Fire TV', 'Android 9; AFTMM Build/PS'],
]) {
  test.describe(device, () => {
    test.use({ userAgent: `Mozilla/5.0 (Linux; ${agent}) Chrome/130.0` })

    test('only phones offer Finder after both episode sources fail', async ({
      page,
    }) => {
      await loginAsBruno(page)
      await page.goto('/serie/tt9050703')
      const start = page.getByRole('button', { name: 'Reproduzir T2E1' })
      await reactHydrated(start)
      const attempts = await failBothSources(page)
      await start.click()
      await expect(
        page.getByRole('link', { name: 'Abrir no VLC' }),
      ).toBeVisible()
      expect(attempts).toEqual(['/fixture.webm', '/fixture-96.webm'])
      const app = page.getByRole('link', { name: 'Abrir no Finder' })
      if (device !== 'phone') {
        await expect(app).toHaveCount(0)
        return
      }
      const fallback = encodeURIComponent(page.url() + '#player')
      await expect(app).toHaveAttribute(
        'href',
        `intent://play/tt9050703/2/1#Intent;scheme=finder;package=cloud.temestudo.finder.fixture;S.browser_fallback_url=${fallback};end`,
      )
    })
  })
}

test('a search result leads to a playable episode on the series ficha', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/explorar?tipo=serie')
  await page.getByRole('link', { name: 'Estação Norte (2015)' }).click()
  await page
    .getByRole('dialog')
    .getByRole('link', { name: 'Abrir página' })
    .click()
  await expect(page).toHaveURL(/\/serie\/tt9050703$/u)
  const html = await (await page.reload())!.text()
  const season = page.getByRole('list', { name: 'Temporada 2' })
  await snap(page, info, 'seasons', season.locator('../..'))
  expect(html.includes('Reproduzir T2E1')).toBe(true)
  expect(html).not.toContain('fixture.webm')
  const start = season.getByRole('button', { name: 'Reproduzir T2E1' })
  await reactHydrated(start)
  await page.route(
    '**/fixture.webm',
    (route) => route.fulfill({ contentType: 'video/webm', body: 'broken' }),
    { times: 1 },
  )
  await start.click()
  const video = page.getByLabel('Reprodução de T2E1')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await snap(page, info, 'episode', season)
  const reports: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/assistida'))
      reports.push(request.method())
  })
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 55
  })
  await expect(page.getByText('Episódio visto.')).toBeVisible()
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 59
  })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBe(59)
  expect(reports).toEqual(['POST'])
  await page.reload()
  await expect(season.getByText('visto', { exact: true })).toBeVisible()
  await expect(
    page
      .getByRole('list', { name: 'Temporada 1' })
      .getByText('visto', { exact: true }),
  ).toHaveCount(0)
  await snap(page, info, 'watched', season.locator('../..'))
})
