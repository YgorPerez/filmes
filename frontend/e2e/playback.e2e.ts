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

function playbackRequests(page: Page, action: 'assistida' | 'posicao') {
  const methods: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/' + action))
      methods.push(request.method())
  })
  return methods
}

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
  // Completion must invalidate a delayed first pause even if history is offline.
  await page.route('/api/tv/assistida', (route) => route.abort(), { times: 1 })
  const completion = page.waitForResponse((response) =>
    response.url().endsWith('/api/tv/posicao'),
  )
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = v.duration
  })
  expect(await (await completion).json()).toMatchObject({
    position: 0,
    revisions: [1],
  })
  const film = 'tt9000102'
  const pause = await page.request.post('/api/tv/posicao', {
    headers: { origin: new URL(page.url()).origin },
    data: {
      household: 'casa-do-bruno',
      film,
      person: 'bruno',
      position: 18000,
      revisions: [1],
    },
  })
  expect(pause.ok()).toBe(true)
  await page.getByRole('button', { name: 'Registrar de novo' }).click()
  await expect(page.getByText('Assistida registrada.')).toBeVisible()
  const { seen } = await engineRun((engine) => engine.run(personView('bruno')))
  expect(
    seen.filter((entry) => entry.film === film && entry.source === 'Finder TV'),
  ).toHaveLength(1)
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Continuar de 0:18' }),
  ).toBeVisible()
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
  const start = page.getByRole('button', {
    name: /Reproduzir filme|Continuar de/,
  })
  await reactHydrated(start)
  const reports: string[] = []
  const checkpoints: { position?: number; revisions?: number[] }[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/posicao'))
      checkpoints.push(request.postDataJSON())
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
  await expect(choice).toHaveCount(0)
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
  expect(
    checkpoints.filter((entry) => entry.position === undefined),
  ).toHaveLength(1)
  expect(checkpoints.at(-1)).toMatchObject({
    position: 0,
    revisions: [expect.any(Number)],
  })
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
  const reports = playbackRequests(page, 'assistida')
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

test('a failed manual switch keeps the working source without handoff', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /^(Reproduzir filme|Continuar de )/u,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await page.route(
    '**/api/tv/resolver',
    (route) => route.fulfill({ status: 404 }),
    { times: 1 },
  )
  await page.getByText('Trocar fonte', { exact: true }).click()
  const choice = page.getByRole('button', { name: 'Fonte 2' })
  await choice.click()
  await expect(page.getByText('Nenhuma outra fonte disponível.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Abrir no VLC' })).toHaveCount(0)
  await expect(video).toHaveJSProperty('paused', false)
  await expect(video).toHaveJSProperty('videoHeight', 48)
  await choice.click()
  await expect(video).toHaveJSProperty('videoHeight', 96)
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
    const start = page.getByRole('button', {
      name: /^(Reproduzir filme|Continuar de )/u,
    })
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

test('a media error after playback keeps the pause and manual subtitles', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /Reproduzir filme|Continuar de/,
  })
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

function playbackTracks(page: Page) {
  const video = page.getByLabel('Reprodução do filme')
  async function switchSource(name: string) {
    await page.getByText('Trocar fonte', { exact: true }).click()
    const choice = page.getByRole('button', { name })
    await choice.click()
    await expect(choice).toHaveCount(0)
    await expect(page.getByText(name, { exact: true })).toBeVisible()
  }
  async function addSubtitles() {
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThan(0)
    await switchAudio('en')
    return video.evaluate(async (v: HTMLVideoElement) => {
      v.pause()
      const changed = new Promise<void>((resolve) =>
        v.textTracks.addEventListener('change', () => resolve(), {
          once: true,
        }),
      )
      const track = v.addTextTrack('subtitles', 'Português', 'pt-BR')
      await changed
      return track.mode
    })
  }
  function switchAudio(code: string) {
    return video.evaluate((v: HTMLVideoElement, language) => {
      const audio = (
        v as HTMLVideoElement & {
          audioTracks: EventTarget &
            ArrayLike<{ language: string; enabled: boolean }>
        }
      ).audioTracks
      for (const track of Array.from(audio))
        track.enabled = track.language === language
      audio.dispatchEvent(new Event('change'))
      return v.textTracks[0]?.mode
    }, code)
  }
  return { switchSource, switchAudio, addSubtitles }
}

test('automatic subtitles follow audio across sources until manually enabled or disabled', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const lists = new WeakMap<HTMLVideoElement, EventTarget>()
    Object.defineProperty(HTMLVideoElement.prototype, 'audioTracks', {
      get(this: HTMLVideoElement) {
        if (!lists.has(this))
          lists.set(
            this,
            Object.assign(new EventTarget(), {
              length: 2,
              0: { language: 'en', enabled: true },
              1: { language: 'pt', enabled: false },
            }),
          )
        return lists.get(this)
      },
    })
  })
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /Reproduzir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  const { switchSource, switchAudio, addSubtitles } = playbackTracks(page)
  expect(await addSubtitles()).toBe('showing')
  await switchSource('Fonte 2')
  expect(await addSubtitles()).toBe('showing')
  expect(await switchAudio('pt')).toBe('disabled')
  expect(await switchAudio('en')).toBe('showing')
  expect(await switchAudio('pt')).toBe('disabled')
  for (const mode of ['showing', 'disabled'] as const) {
    await video.evaluate(async (v: HTMLVideoElement, choice) => {
      const changed = new Promise<void>((resolve) =>
        v.textTracks.addEventListener('change', () => resolve(), {
          once: true,
        }),
      )
      v.textTracks[0]!.mode = choice
      await changed
    }, mode)
    expect(await switchAudio('en')).toBe(mode)
    expect(await switchAudio('pt')).toBe(mode)
  }
  await switchSource('Fonte 1')
  expect(await addSubtitles()).toBe('disabled')
})

async function completeAndRewind(page: Page) {
  const video = page.getByLabel('Reprodução de T2E1')
  const reports = playbackRequests(page, 'assistida')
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
  expect(reports).toEqual([])
  const rewind = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/tv/posicao') &&
      r.request().postDataJSON().completed === false,
  )
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 0
  })
  expect(await (await rewind).json()).toMatchObject({ position: 0 })
  await expect(page.getByText('Episódio visto.')).toHaveCount(0)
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
  const completions: unknown[] = []
  page.on('request', (request) => {
    if (
      request.url().endsWith('/api/tv/posicao') &&
      request.postDataJSON().completed
    )
      completions.push(request.postDataJSON().episodeId)
  })
  await start.click()
  const video = page.getByLabel('Reprodução de T2E1')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await expect(season.getByText('Fonte 2', { exact: true })).toBeVisible()
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await season.getByText('Trocar fonte', { exact: true }).click()
  const firstSource = season.getByRole('button', { name: 'Fonte 1' })
  await firstSource.click()
  await expect(firstSource).toHaveCount(0)
  await expect(season.getByText('Fonte 1', { exact: true })).toBeVisible()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThan(0)
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  await snap(page, info, 'episode', season)
  await completeAndRewind(page)
  await page.reload()
  await expect(season.getByText('visto', { exact: true })).toBeVisible()
  await expect(
    page
      .getByRole('list', { name: 'Temporada 1' })
      .getByText('visto', { exact: true }),
  ).toHaveCount(0)
  expect(completions).toEqual(['tt9050733'])
  await snap(page, info, 'watched', season.locator('../..'))
})

async function playEpisode(page: Page) {
  await loginAsBruno(page)
  await page.goto('/serie/tt9050703')
  const start = page.getByRole('button', { name: 'Reproduzir T2E1' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T2E1')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  return video
}

test('the home shelf resumes the same episode at the confirmed seek', async ({
  page,
}, info) => {
  const video = await playEpisode(page)
  const failed = page.waitForEvent(
    'requestfailed',
    (request) =>
      request.url().endsWith('/api/tv/posicao') &&
      request.postDataJSON().position === 23000,
  )
  let disconnected = true
  await page.route('**/api/tv/posicao', (route) =>
    disconnected && route.request().postDataJSON().position === 23000
      ? route.abort()
      : route.continue(),
  )
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/tv/posicao') &&
      response.request().postDataJSON().position === 23000,
  )
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 23
    await new Promise((resolve) =>
      v.addEventListener('seeked', resolve, { once: true }),
    )
  })
  const interrupted = (await failed).postDataJSON()
  disconnected = false
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  const reply = await saved
  expect(reply.ok()).toBe(true)
  expect(reply.request().postDataJSON()).toEqual(interrupted)
  await page.goto('/')
  await snap(page, info, 'resume-home')
  const resume = page.getByRole('link', { name: /Estação Norte · T2E1 · 0:23/ })
  await resume.click()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThanOrEqual(23)
  await snap(page, info, 'resumed', video.locator('../..'))
})

test('closing the tab saves the last seek while the pause response is pending', async ({
  page,
  context,
}) => {
  const video = await playEpisode(page)
  const origin = new URL(page.url()).origin
  await page.evaluate(() => {
    const request = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const response = await request(input, init)
      if (
        response.url.endsWith('/api/tv/posicao') &&
        typeof init?.body === 'string' &&
        (JSON.parse(init.body) as { position?: number }).position === 17000
      )
        await new Promise<void>(() => {})
      return response
    }
  })
  const pause = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/tv/posicao') &&
      r.request().postDataJSON().position === 17000,
  )
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 17
  })
  expect((await pause).ok()).toBe(true)
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.currentTime = 31
    await new Promise((resolve) =>
      v.addEventListener('seeked', resolve, { once: true }),
    )
  })
  await page.close({ runBeforeUnload: true })
  await expect
    .poll(async () => {
      const reply = await context.request.post(origin + '/api/tv/posicao', {
        headers: { origin },
        data: {
          household: 'casa-do-bruno',
          person: 'bruno',
          film: 'tt9050703',
          season: 2,
          episode: 1,
          episodeId: 'tt9050733',
        },
      })
      return (await reply.json()).position
    })
    .toBe(31000)
})
