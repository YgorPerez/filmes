// The audio and the subtitles in her language, and the files of her own.
import {
  browseSeason,
  clearOfControls,
  shownSubtitle,
  stubAudioTracks,
  openPlayerPanel,
} from './playback-support'
import { GOOGLE_PORT } from './servers'
import type { Locator, Page, Route, TestInfo } from '@playwright/test'
import { audioProfile, audioProfileSet } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'
import {
  ANDROID_PHONE,
  audioGroup,
  choosePlaying,
  chooseSource,
  describedSources,
  filmPage,
  isolateEpisodePosition,
  openSources,
  sourceRadio,
  pauseWithSubtitles,
  startFilm,
  subtitlesPanel,
} from './playback-steps'

test.describe.configure({ mode: 'default' })
test.beforeEach(({ isMobile }, info) =>
  test.skip(
    Boolean(isMobile) && !info.tags.includes('@layout'),
    'The two projects share Bruno’s saved positions and viewings',
  ),
)

/** One file per language, best first, as the resolver lists them. */
function filesIn(...tags: string[]) {
  return tags.map((tag, i) => ({
    next: i + 1,
    fileId: String(i + 1).repeat(64),
    audio: [tag],
  }))
}

test('a play counts the files in her language and offers another one while it looks @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const sourceDetails = filesIn('de', 'de', 'de', 'en')
  const sources = sourceDetails.map((d) => d.next)
  const advance = {
    next: 1,
    fileId: sourceDetails[0].fileId,
    reason: 'no_source',
    remaining: 3,
  }
  const held = Promise.withResolvers<void>()
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as {
      from: number
      avoidAudio?: string
    }
    if (body.avoidAudio) {
      const response = await route.fetch()
      const json = (await response.json()) as object
      return route.fulfill({
        response,
        json: { ...json, ...sourceDetails[3], sources, sourceDetails },
      })
    }
    if (body.from === 0)
      return route.fulfill({
        json: { advance, sources, sourceDetails, originalAudio: ['de'] },
      })
    await held.promise
    await route.abort()
  })
  const start = await filmPage(page)
  await start.click()
  const step = page.getByRole('status').filter({
    hasText: 'Procurando em 3 fontes em alemão ao mesmo tempo · 1 descartada',
  })
  await expect(step).toBeVisible()
  await snap(page, info, 'language', page.locator('[data-cut-area]'))
  const other = page.getByRole('button', { name: 'Assistir em outro idioma' })
  const asked = page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/tv/resolver') &&
      Boolean(request.postDataJSON().avoidAudio),
  )
  await other.press('Enter')
  expect((await asked).postDataJSON()).toMatchObject({ avoidAudio: 'de' })
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await expect(other).toHaveCount(0)
  held.resolve()
})

test('after another language plays, one tap looks for hers and a second one switches, in place @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const files = filesIn('en', 'de')
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as {
      refresh?: boolean
      expectedFile?: string
    }
    const list = {
      sources: [1, 2],
      sourceDetails: files,
      originalAudio: ['de'],
    }
    if (body.refresh) return route.fulfill({ json: list })
    // The fixture's own film, whichever file is asked for.
    const plain = {
      ...body,
      expectedFile: undefined,
      requestedAudio: undefined,
    }
    const response = await route.fetch({
      postData: { ...plain, preferredFile: undefined, from: 0 },
    })
    const json = (await response.json()) as object
    const file = files[body.expectedFile ? 1 : 0]
    // Only the English file is known until the list is fetched again.
    const known = body.expectedFile
      ? list
      : { ...list, sources: [1], sourceDetails: [files[0]] }
    return route.fulfill({ response, json: { ...json, ...known, ...file } })
  })
  const start = await filmPage(page)
  const video = await startFilm(page, start)
  await page.getByRole('button', { name: 'Tentar em alemão' }).press('Enter')
  const switching = page.getByRole('button', { name: 'Trocar para alemão' })
  await expect(switching).toBeVisible()
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 56
  })
  await snap(page, info, 'language-offer', video.locator('..'))
  const asked = page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/tv/resolver') &&
      request.postDataJSON().expectedFile === files[1].fileId,
  )
  await switching.press('Enter')
  expect((await asked).postDataJSON()).toMatchObject({ requestedAudio: 'de' })
  await expect(switching).toHaveCount(0)
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => v.paused && v.currentTime),
    )
    .toBe(56)
  // The player may still be asking for something when the page closes.
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('German selection remains identified while its resolver is pending @layout', async ({
  page,
}) => {
  await loginAsBruno(page)
  await describedSources(page, [
    { next: 1, audio: ['en', 'hi'] },
    { next: 2, resolution: 1080, codec: 'HEVC', audio: ['de'] },
  ])
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await startFilm(page, start)
  const audio = await audioGroup(page)
  const german = audio.getByRole('radio', { name: /Alemão/ })
  const request = page.waitForRequest('**/api/tv/resolver')
  const release = Promise.withResolvers<void>()
  await page.route(
    '**/api/tv/resolver',
    async (route) => {
      await release.promise
      await route.fulfill({ status: 404, json: { error: 'no_source' } })
    },
    { times: 1 },
  )
  await german.click()
  expect((await request).postDataJSON()).toMatchObject({
    manual: true,
    from: 1,
  })
  await expect(page.getByText(/Procurando áudio em Alemão/)).toBeVisible()
  await expect(german).toBeChecked()
  await expect(german).toHaveAccessibleName(/Abrindo Fonte 2/)
  await audio.getByRole('button', { name: '1 fonte indica alemão' }).click()
  await expect(
    audio.getByRole('button', { name: /Fonte 2 .*Testando/ }),
  ).toBeDisabled()
  release.resolve()
  await expect(
    page.getByRole('dialog', { name: 'Voz', exact: true }).getByRole('alert'),
  ).toContainText('Fonte 2')
  await expect(
    audio.getByRole('radio', { name: /Inglês e Hindi/ }),
  ).toBeChecked()
  await german.click()
  await choosePlaying(page)
  await expect(
    (await audioGroup(page)).getByRole('radio', { name: /^Alemão/ }),
  ).toBeChecked()
})

test('a refused German source disappears from audio and source choices without replacing the video @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await describedSources(page, [
    { next: 1, audio: ['en', 'hi'] },
    { next: 2, resolution: 1080, codec: 'HEVC', audio: ['de'] },
  ])
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  const original = await video.elementHandle()
  const audio = await audioGroup(page)
  await page.route('**/api/tv/resolver', (route) =>
    route.fulfill({
      status: 451,
      json: { error: 'file_restricted', tried: 1 },
    }),
  )
  await audio.getByRole('radio', { name: /Alemão/ }).click()
  await expect(audio.getByRole('alert')).toContainText(
    'serviço de debrid bloqueou',
  )
  await snap(page, info, 'audio-restricted')
  await expect(audio.getByRole('radio', { name: /Alemão/ })).toHaveCount(0)
  await expect(
    audio.getByRole('radio', { name: /Inglês e Hindi/ }),
  ).toBeChecked()
  expect(await original?.evaluate((v) => v.isConnected)).toBe(true)
  await page.keyboard.press('Escape')
  const panel = await openSources(page)
  await expect(sourceRadio(panel, 2)).toHaveCount(0)
})

for (const outcome of [
  'success',
  'cancel',
  'denied',
  'exhausted',
  'late',
  'stop-refresh',
  'end-search',
  'refresh-denied',
])
  test(`restricted audio searches distinct German files for the same episode: ${outcome} @layout`, async ({
    page,
  }, info) => {
    const success = outcome === 'success' || outcome === 'late'
    if (success) await stubAudioTracks(page, true)
    await loginAsBruno(page)
    await isolateEpisodePosition(page)
    const details = [
      ['en', 'hi'],
      ['fr'],
      ['es'],
      ['de'],
      ['de'],
      ['de-AT'],
      ['de'],
      ['es'],
      ['de'],
    ].map((audio, i) => ({
      next: i + 1,
      audio,
      resolution: i === 6 ? 8640 : 720,
      fileId: i === 4 ? '4' : String(i + 1),
    }))
    const refreshed = [
      ...details.slice().reverse(),
      { fileId: 'new', resolution: 720, audio: ['de'] },
    ].map((d, i) => ({ ...d, next: i + 1 }))
    let refreshes = 0
    const resume = Promise.withResolvers<void>()
    const attempts: number[] = []
    const release = Promise.withResolvers<void>()
    let first: object = {}
    /** Fonte 6 was asked for, and waits. */
    const held = Promise.withResolvers<void>()
    const sent = Promise.withResolvers<void>()
    await page.route('**/api/tv/resolver', async (route) => {
      const { from, refresh, expectedFile } = route
        .request()
        .postDataJSON() as {
        from: number
        refresh?: boolean
        expectedFile?: string
      }
      if (refresh) {
        refreshes++
        if (outcome === 'stop-refresh') await resume.promise
        if (outcome === 'refresh-denied')
          return route.fulfill({
            status: 502,
            json: { error: 'provider_denied' },
          })
        const listing =
          outcome === 'exhausted'
            ? refreshed.slice(0, -1).filter((d) => d.fileId !== '4')
            : refreshed
        await route.fulfill({
          json: { sources: listing.map((d) => d.next), sourceDetails: listing },
        })
        sent.resolve()
        return
      }
      if (refreshes) {
        attempts.push(from + 1)
        expect(expectedFile).toBe('new')
        return route.fulfill({
          json: {
            ...first,
            url: `http://localhost:${GOOGLE_PORT}/fixture.webm?german`,
            next: 10,
            fileId: 'new',
            audio: ['de'],
            sources: refreshed.map((d) => d.next),
            sourceDetails: refreshed,
          },
        })
      }
      const next = from + 1
      if (next === 1) first = (await (await route.fetch()).json()) as object
      else attempts.push(next)
      if (next === 4)
        return route.fulfill({
          status: 451,
          json: {
            error: 'file_restricted',
            failures: { 4: 'file_restricted' },
          },
        })
      if (next === 6) {
        held.resolve()
        await release.promise
      }
      if (next === 6 && outcome === 'denied')
        return route.fulfill({
          status: 502,
          json: { error: 'provider_denied' },
        })
      if (!['success', 'cancel', 'end-search'].includes(outcome) && next > 4)
        return route.fulfill({ status: 404, json: { error: 'no_source' } })
      const active =
        next === 1 ? details : details.filter((d) => d.fileId !== '4')
      await route.fulfill({
        json: {
          ...first,
          ...(next === 9 && {
            url: `http://localhost:${GOOGLE_PORT}/fixture.webm?german`,
          }),
          next,
          fileId: String(next),
          audio: details[from]?.audio,
          sources: active.map((d) => d.next),
          sourceDetails: active,
        },
      })
      if (next === 6) sent.resolve()
    })
    await page.goto('/serie/tt9050703', { waitUntil: 'domcontentloaded' })
    await browseSeason(page, 1)
    const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
    await reactHydrated(start)
    await start.click()
    const video = page.getByLabel('Reprodução de T1E2')
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0)
    await pauseWithSubtitles(video, 10)
    const audio = await audioGroup(page)
    await audio.getByRole('radio', { name: /Alemão/ }).click()
    const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
    try {
      // The search prepares two files at once: while Fonte 6 is held, the
      // other may be ready before this looks, and the status says that instead.
      await expect(
        panel.getByText(
          /Procurando em \d+ fontes? em alemão|Uma fonte já está pronta/i,
        ),
      ).toBeVisible()
      await expect(
        panel.getByRole('button', { name: 'Cancelar' }),
      ).toBeInViewport({ ratio: 0.9 })
      if (outcome === 'success') {
        await expect(
          audio.getByRole('radio', { name: /Alemão/ }),
        ).toHaveAccessibleName(/Abrindo Fonte 6/)
        await audio
          .getByRole('button', { name: '3 fontes indicam alemão' })
          .click()
        await expect(
          audio.getByRole('button', { name: /Fonte [45] / }),
        ).toHaveCount(0)
        await expect(
          audio.getByRole('button', { name: /Fonte 6 .*Testando/ }),
        ).toBeDisabled()
        await snap(page, info, 'audio-search', panel)
      }
      if (outcome === 'end-search') {
        const end = panel.getByRole('button', {
          name: 'Encerrar busca e ver opções',
        })
        await expect(end).toBeInViewport({ ratio: 0.9 })
        if (info.project.name === 'mobile') await end.tap()
        else await end.press('Enter')
      }
      if (outcome === 'cancel') {
        // Cancelled before it is asked for, Fonte 6 would never answer late.
        await held.promise
        await panel.getByRole('button', { name: 'Cancelar' }).click()
      }
    } finally {
      release.resolve()
    }
    if (outcome === 'stop-refresh') {
      try {
        await expect(panel.getByText(/Atualizando fontes/)).toBeVisible()
        await panel.getByRole('button', { name: 'Cancelar' }).click()
      } finally {
        resume.resolve()
      }
      await sent.promise
    }
    if (!success) {
      if (outcome === 'end-search') {
        await sent.promise
        const menu = panel.getByRole('combobox', { name: 'Fonte para o VLC' })
        await expect(menu.getByRole('option')).toHaveText([
          /Fonte 6/,
          /Fonte 9/,
        ])
        await snap(page, info, 'vlc-early', panel)
        await panel.getByRole('button', { name: 'Continuar aqui' }).click()
        await expect(menu).toHaveCount(0)
      } else if (outcome === 'cancel' || outcome === 'stop-refresh')
        await sent.promise
      else
        await expect(audio.getByRole('alert')).toContainText(
          outcome.includes('denied')
            ? 'recusou o acesso'
            : 'Áudio em Alemão indisponível',
        )
      await expect(
        audio.getByRole('radio', { name: /Inglês e Hindi/ }),
      ).toBeChecked()
      expect(await shownSubtitle(video)).toBe('pt-BR')
      if (outcome === 'exhausted') {
        await expect(
          panel.getByText(/Nenhuma fonte disponível para abrir no VLC/),
        ).toBeVisible()
        await audio
          .getByRole('button', { name: '3 fontes indicam alemão' })
          .click()
        await expect(
          audio.getByRole('button', { name: /Fonte 1 .*Indisponível/ }),
        ).toBeEnabled()
        await expect(
          audio.getByRole('button', { name: /Fonte 10 / }),
        ).toHaveCount(0)
        await page.keyboard.press('Escape')
        const sources = await openSources(page)
        await expect(sourceRadio(sources, 10)).toHaveCount(0)
      }
      await expect(
        panel.getByRole('button', { name: 'Abrir no VLC' }),
      ).toHaveCount(0)
      const stopped = ['denied', 'cancel', 'end-search'].includes(outcome)
      expect(refreshes).toBe(stopped ? 0 : 1)
      // After 4 failed, 6 and 9 prepare side by side (#2567).
      expect(attempts).toEqual([4, 6, 9])
      return
    }
    await expect(panel).toHaveCount(0)
    await expect(
      (await audioGroup(page)).getByRole('radio', { name: /Alemão/ }),
    ).toBeChecked()
    await expect(
      audio.getByText(
        outcome === 'late'
          ? 'Fonte 10 · Reprodução confirmada'
          : 'Fonte 9 · Reprodução confirmada',
      ),
    ).toBeVisible()
    expect(refreshes).toBe(outcome === 'late' ? 1 : 0)
    // After 4 failed, 6 and 9 prepare side by side (#2567); 9, cancelled
    // once 6 won, is asked again when 6 does not speak German.
    expect(attempts).toEqual(outcome === 'late' ? [4, 6, 9, 10] : [4, 6, 9, 9])
  })

test('manual source changes retain styled subtitles by language and explicit off @layout', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.route('**/fixture.ass', (route) => route.fulfill({ status: 404 }))
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const json = (await response.json()) as { next: number }
    const languages = json.next === 1 ? ['pt', 'en'] : ['en', 'por']
    await route.fulfill({
      response,
      json: {
        ...json,
        audio: [json.next === 1 ? 'en' : 'pt'],
        sourceDetails: [
          { next: 1, audio: ['en'] },
          { next: 2, audio: ['pt'] },
        ],
        styledSubtitles: languages.map((language) => ({
          url: '/fixture.ass',
          language,
        })),
      },
    })
  })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await startFilm(page, start)
  const panel = page.getByRole('dialog', { name: 'Legenda', exact: true })
  const portuguese = panel.getByRole('radio', { name: /Português.*com estilo/ })
  const off = panel.getByRole('radio', { name: 'Desligada' })
  await subtitlesPanel(page)
  await off.click()
  await portuguese.click()
  await page.keyboard.press('Escape')
  await chooseSource(page, 'Fonte 2')
  await subtitlesPanel(page)
  await expect(portuguese).toBeChecked()
  await off.click()
  await page.keyboard.press('Escape')
  await chooseSource(page, 'Fonte 1')
  await subtitlesPanel(page)
  await expect(off).toBeChecked()
})

test('inspect advertised audio files and try just one before searching the others @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const sourceDetails = Array.from({ length: 8 }, (_, i) => ({
    next: i + 1,
    fileId: String(i === 7 ? 2 : i + 1),
    resolution: i < 4 ? 1080 : 720,
    audio: i ? ['de'] : ['en'],
    release: 'Estacao.Norte.' + 'German.'.repeat(8) + i + '.mkv',
  }))
  const attempts: number[] = []
  await page.route('**/api/tv/resolver', async (route) => {
    const { from } = route.request().postDataJSON() as { from: number }
    if (from) {
      attempts.push(from + 1)
      return route.fulfill({
        status: 451,
        json: {
          error: 'file_restricted',
          failures: { [from + 1]: 'file_restricted' },
        },
      })
    }
    const response = await route.fetch()
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        fileId: '1',
        audio: ['en'],
        sources: sourceDetails.map((d) => d.next),
        sourceDetails,
      },
    })
  })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await pauseWithSubtitles(video)
  const audio = await audioGroup(page)
  const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
  await snap(page, info, 'audio-closed', panel)
  const count = audio.getByRole('button', { name: '6 fontes indicam alemão' })
  await expect(count).toHaveAttribute('aria-expanded', 'false')
  const activate = async (control: Locator) => {
    if (info.project.name === 'mobile') await control.tap()
    else await control.press('Enter')
  }
  await activate(count)
  await expect(count).toHaveAttribute('aria-expanded', 'true')
  await expect(audio.getByRole('button', { name: /Não testada/ })).toHaveCount(
    6,
  )
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await snap(page, info, 'audio-expanded', panel)
  await activate(audio.getByRole('button', { name: /Fonte 7 · 720p/ }))
  // A blocked source leaves the list, and the search over the others stays.
  await expect(audio.getByRole('button', { name: /Fonte 7 / })).toHaveCount(0)
  await expect(
    audio.getByRole('button', { name: '5 fontes indicam alemão' }),
  ).toBeVisible()
  expect(attempts).toEqual([7])
  expect(await shownSubtitle(video)).toBe('pt-BR')
  await snap(page, info, 'audio-blocked', panel)
  await activate(audio.getByRole('button', { name: 'Tentar outras' }))
  // With every German source blocked, only what plays is left (#3185).
  await expect(audio.getByRole('radio', { name: /^Alemão/ })).toHaveCount(0)
  await expect(audio.getByRole('radio')).toHaveCount(1)
  await expect(audio.getByRole('radio', { name: /^Inglês$/ })).toBeChecked()
  await snap(page, info, 'audio-one-language', panel)
  expect(attempts).toEqual([7, 2, 3, 4, 5, 6])
})

/** Links of her own (#2569) under an https name: `/expirado` and `/negado`
 * refuse, `/lento` never answers, `/sem-cors` lets no page read it,
 * `/inteiro` ignores ranges, and the rest is the clip server's. */
const REFUSED: Record<string, number> = {
  '/expirado.webm': 404,
  '/negado.webm': 403,
}

/** The clip, with ranges unless `whole`. */
async function clipAnswer(route: Route, path: string, whole: boolean) {
  const clip = path.includes('96') ? '/fixture-96.webm' : '/fixture.webm'
  const response = await route.fetch({
    url: `http://localhost:${GOOGLE_PORT}${clip}`,
    headers: whole ? {} : route.request().headers(),
  })
  const range = response.headers()['content-range']
  return {
    status: whole ? 200 : response.status(),
    body: await response.body(),
    headers: (whole ? {} : { 'content-range': range ?? '' }) as Record<
      string,
      string
    >,
  }
}

async function suppliedLinks(page: Page) {
  const served: string[] = []
  await page.route('https://media.example/**', async (route) => {
    const { pathname } = new URL(route.request().url())
    served.push(pathname)
    if (pathname === '/lento.webm') return
    // Playwright allows any page to read a response that names no origin.
    const headers = {
      'access-control-allow-origin': pathname.startsWith('/sem-cors')
        ? 'https://outro.example'
        : '*',
      'access-control-expose-headers': 'content-range',
      'content-type': 'video/webm',
    }
    const status = REFUSED[pathname]
    if (status) return route.fulfill({ status, headers })
    const answer = await clipAnswer(
      route,
      pathname,
      pathname.startsWith('/inteiro'),
    )
    await route.fulfill({
      ...answer,
      headers: { ...headers, ...answer.headers },
    })
  })
  return served
}

/** Requests to anyone but the link's host that carry the link. */
function linkLeaks(page: Page) {
  const leaked: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    const sent = request.url() + (request.postData() ?? '')
    if (url.host !== 'media.example' && sent.includes('media.example'))
      leaked.push(url.pathname)
  })
  return leaked
}

/** Opens "Usar arquivo ou link próprio", in the ⋯. */
async function ownMedia(page: Page) {
  const more = page.getByRole('button', { name: 'Mais opções' })
  await reactHydrated(more)
  // The page scrolled to the player may leave it under the app's fixed bar.
  await more.evaluate((button) => button.scrollIntoView({ block: 'center' }))
  if ((await more.getAttribute('aria-expanded')) === 'false') await more.click()
  const own = page.getByRole('group', { name: 'Usar arquivo ou link próprio' })
  const link = own.getByLabel('Link HTTPS do vídeo')
  if (!(await link.isVisible()))
    await page.getByText('Usar arquivo ou link próprio').click()
  const attempt = async (path: string) => {
    await link.fill('https://media.example' + path + '?token=SEGREDO')
    await own.getByRole('button', { name: 'Abrir link' }).click()
  }
  return { own, attempt }
}

/** Links that do not open say why, and the film keeps playing. */
async function refusedLinks(
  page: Page,
  info: TestInfo,
  video: Locator,
  { own, attempt }: Awaited<ReturnType<typeof ownMedia>>,
) {
  // A link that is not https never leaves the page.
  await own.getByLabel('Link HTTPS do vídeo').fill('http://media.example/a')
  await own.getByRole('button', { name: 'Abrir link' }).click()
  await expect(own.getByRole('alert')).toHaveText(/https/)
  await attempt('/expirado.webm')
  await expect(own.getByRole('alert')).toHaveText(/expirou/)
  await snap(page, info, 'supplied-media-expired')
  await expect(own.getByRole('alert')).not.toHaveText(/media\.example|SEGREDO/)
  await attempt('/negado.webm')
  await expect(own.getByRole('alert')).toHaveText(/recusou/)
  await expect(video).toHaveJSProperty('videoHeight', 48)
  await expect(video).toHaveJSProperty('paused', false)
  // Cancelling a slow link keeps the film.
  await attempt('/lento.webm')
  await own.getByRole('button', { name: 'Cancelar' }).click()
  await expect(own.getByRole('status')).toHaveText(/cancelada/)
  await expect(video).toHaveJSProperty('videoHeight', 48)
}

/** Links that open: each says whether the page reads it and whether it
 * seeks. */
async function playedLinks(
  page: Page,
  info: TestInfo,
  video: Locator,
  { own, attempt }: Awaited<ReturnType<typeof ownMedia>>,
) {
  await attempt('/sem-cors-96.webm')
  await expect(own.getByRole('status')).toHaveText(/toca direto.*CORS/)
  await snap(page, info, 'supplied-media-cors')
  await expect(video).toHaveJSProperty('videoHeight', 96)
  await attempt('/inteiro.webm')
  await expect(own.getByRole('status')).toHaveText(/não aceita pedir um trecho/)
  await expect(video).toHaveJSProperty('videoHeight', 48)
  await attempt('/fixture-96.webm')
  await expect(own.getByRole('status')).toHaveText(/dá para avançar e voltar/)
  await expect(video).toHaveJSProperty('videoHeight', 96)
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 30
  })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(30)
}

/** A file the browser cannot open, or a canceled picker, keeps the video; a
 * file it opens plays from this device. */
async function deviceFiles(video: Locator, own: Locator) {
  const file = own.getByLabel('Arquivo deste aparelho')
  await file.setInputFiles({
    name: 'quebrado.mkv',
    mimeType: 'video/x-matroska',
    buffer: Buffer.from('não é vídeo'),
  })
  await expect(own.getByRole('alert')).toHaveText(/não abre o formato/)
  await file.setInputFiles([])
  await expect(video).toHaveJSProperty('videoHeight', 96)
  await file.setInputFiles(new URL('./fixture.webm', import.meta.url).pathname)
  await expect(own.getByRole('status')).toHaveText(/arquivo deste aparelho/)
  await expect(video).toHaveJSProperty('videoHeight', 48)
  await expect(video).toHaveAttribute('src', /^blob:/)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
}

test('a file of this device or an authorized link replaces the video only once it opens, and is never kept @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await isolateEpisodePosition(page)
  const served = await suppliedLinks(page)
  const leaked = linkLeaks(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de )/u,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await expect(video).toHaveJSProperty('videoHeight', 48)
  const own = await ownMedia(page)
  await refusedLinks(page, info, video, own)
  await playedLinks(page, info, video, own)
  await deviceFiles(video, own.own)

  // Nothing of her link reached the server or stayed in the browser.
  expect(served.length).toBeGreaterThan(0)
  expect(leaked).toEqual([])
  const stored = await page.evaluate(() =>
    JSON.stringify([
      Object.entries(localStorage),
      Object.entries(sessionStorage),
    ]),
  )
  expect(stored).not.toContain('media.example')
  expect(stored).not.toContain('blob:')

  // Reopening plays the Finder's source again: neither the link nor the file
  // survives the page.
  await page.goto('/filme/tt9000102')
  await reactHydrated(start)
  const again = await startFilm(page, start)
  await expect(again).toHaveAttribute('src', /fixture/)
  await expect(again).not.toHaveAttribute('src', /^blob:|media\.example/)
})

test('an episode takes her own file from its sheet, before anything plays', async ({
  page,
}) => {
  await loginAsBruno(page)
  await isolateEpisodePosition(page)
  const resolved: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/resolver')) resolved.push('asked')
  })
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const more = page.getByRole('button', { name: /^Mais sobre T1E2 / })
  await reactHydrated(more)
  await more.click()
  const sheet = page.getByRole('dialog', { name: /^T1E2/ })
  await sheet.getByText('Usar arquivo ou link próprio').click()
  await sheet
    .getByLabel('Arquivo deste aparelho')
    .setInputFiles(new URL('./fixture.webm', import.meta.url).pathname)
  await expect(sheet).toBeHidden()
  const video = page.getByLabel('Reprodução de T1E2')
  await expect(video).toHaveAttribute('src', /^blob:/)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  expect(resolved).toEqual([])
  // Another episode takes over: the file goes with its player.
  const seasons = page.getByRole('button', { name: /Escolher temporada/ })
  await seasons.click()
  await page.getByRole('button', { name: 'Temporada 2', exact: true }).click()
  await page.getByRole('button', { name: 'Reproduzir T2E1' }).click()
  await expect(page.getByLabel('Reprodução de T2E1')).toBeVisible()
  await expect(video).toHaveCount(0)
})

for (const better of ['late', 'within'] as const)
  test(`after a broken file, three alternatives prepare at once and the better one ${better === 'late' ? 'gets five seconds' : 'wins within five seconds'} (#2575)`, async ({
    page,
  }) => {
    await page.clock.install()
    await loginAsBruno(page)
    const files = ['a', 'b', 'c', 'd', 'e']
    const prepared: string[] = []
    const held = Promise.withResolvers<void>()
    await page.route('**/api/tv/resolver', async (route) => {
      const { expectedFile } = route.request().postDataJSON() as {
        expectedFile?: string
      }
      const fileId = expectedFile ?? 'a'
      if (expectedFile) prepared.push(expectedFile)
      if (fileId === 'b') await held.promise
      return route
        .fulfill({
          json: {
            fileId,
            next: files.indexOf(fileId) + 1,
            sources: [1, 2, 3, 4, 5],
            sourceDetails: files.map((id, i) => ({
              next: i + 1,
              fileId: id,
              resolution: 1080,
              audio: ['pt-BR'],
            })),
            url: `http://localhost:${GOOGLE_PORT}/fixture.webm?file=${fileId}`,
          },
        })
        .catch(() => {})
    })
    await page.goto('/filme/tt9000303')
    const start = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(start)
    await start.click()
    const video = page.getByLabel('Reprodução do filme')
    await expect(video).toHaveAttribute('src', /file=a/)
    // From here the page's clock moves only when the test says.
    const now = await page.evaluate(() => Date.now())
    await page.clock.pauseAt(now + 100)
    await video.dispatchEvent('error')
    // The next three prepare side by side; the fourth waits its turn.
    await expect.poll(() => prepared.toSorted()).toEqual(['b', 'c', 'd'])
    await expect(page.getByText(/Uma fonte já está pronta/)).toBeVisible()
    await page.clock.runFor(4_900)
    await expect(video).toHaveAttribute('src', /file=a/)
    if (better === 'late') {
      await page.clock.runFor(100)
      await expect(video).toHaveAttribute('src', /file=c/)
      // The better file answering late changes nothing.
      held.resolve()
      await page.clock.runFor(1_000)
      await expect(video).toHaveAttribute('src', /file=c/)
    } else {
      held.resolve()
      await expect(video).toHaveAttribute('src', /file=b/)
    }
    expect(prepared.toSorted()).toEqual(['b', 'c', 'd'])
  })

/** The resolver answers Brazuca's file, then Torrentio's once the first
 * failed; every resolver request and play report is kept (#2576). Brazuca's
 * file is not a video, so it fails before a frame on any runner; a playable
 * clip with a dispatched error let a slow runner show its first frame. */
async function reportedPlays(page: Page) {
  const asked: Record<string, unknown>[] = []
  const reports: Record<string, unknown>[] = []
  const details = ['a', 'b'].map((id, i) => ({
    next: i + 1,
    fileId: id.repeat(64),
    resolution: 1080,
    audio: ['pt-BR'],
    addons: [i ? 'torrentio' : 'brazuca'],
  }))
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    asked.push(body)
    const failed = (body.failedFiles as string[] | undefined) ?? []
    const file = details.find((d) => !failed.includes(d.fileId)) ?? details[1]
    return route.fulfill({
      json: {
        fileId: file.fileId,
        linkId: 'link-' + file.next,
        next: file.next,
        sources: [1, 2],
        sourceDetails: details,
        url: `http://localhost:${GOOGLE_PORT}/fixture.webm?file=${file.next}`,
      },
    })
  })
  await page.route(
    (url) =>
      url.pathname === '/fixture.webm' && url.searchParams.get('file') === '1',
    (route) =>
      route.fulfill({ status: 200, contentType: 'video/webm', body: 'broken' }),
  )
  /** How long the play took to start (#3236), told apart from each file's. */
  const plays: Record<string, unknown>[] = []
  await page.route('**/api/tv/desfecho', async (route) => {
    const body = route.request().postDataJSON() as Record<
      string,
      unknown
    > | null
    if (body?.stages) plays.push(body)
    else reports.push(body ?? {})
    return route.fulfill({ status: 204 })
  })
  return { asked, reports, plays }
}

/** Every stage of a play that started, one after the other; `frame`, the
 * shown file's own time to its frame, is within them. */
function expectInOrder(times: Record<string, number>, frame: number) {
  expect(Object.keys(times).sort()).toEqual([
    'firstBytes',
    'firstFrame',
    'list',
    'playerReady',
  ])
  expect(times.list).toBeLessThanOrEqual(times.firstBytes)
  expect(times.firstBytes).toBeLessThanOrEqual(times.playerReady)
  expect(times.playerReady).toBeLessThanOrEqual(times.firstFrame)
  expect(times.firstFrame).toBeGreaterThanOrEqual(frame)
}

test('Play tells the resolver only a coarse device class and network, and reports each file once: played or not (#2576)', async ({
  page,
}) => {
  await loginAsBruno(page)
  const { asked, reports, plays } = await reportedPlays(page)
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  // The first file breaks before a frame: Brazuca's attempt did not play.
  await expect(video).toHaveAttribute('src', /file=2/)
  expect(asked[0].context).toEqual({ device: 'desktop', network: 'unknown' })
  await expect
    .poll(() => reports.map((r) => r.provider))
    .toEqual(['brazuca', 'torrentio'])
  const [failed, played] = reports
  expect(failed).toMatchObject({
    provider: 'brazuca',
    route: 'debrid',
    context: { device: 'desktop', network: 'unknown' },
    played: false,
  })
  expect(failed.firstFrame).toBeUndefined()
  expect(played).toMatchObject({ provider: 'torrentio', played: true })
  expect(played.firstFrame).toEqual(expect.any(Number))
  // Nothing of the file or its link goes with a report.
  for (const report of reports)
    expect(JSON.stringify(report)).not.toMatch(/link-|a{64}|b{64}|fixture/)
  // Pausing and playing again is not another attempt.
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.pause()
    const playing = new Promise((done) =>
      v.addEventListener('playing', done, { once: true }),
    )
    await v.play()
    await playing
  })
  await page.evaluate(() => fetch('/api/tv/desfecho', { method: 'POST' }))
  // Only the probe above came after the two reports.
  expect(reports).toHaveLength(3)
  // One play for both files, from the tap to the frame of the second (#3236).
  expect(plays).toHaveLength(1)
  const [{ client, context, route, stages }] = plays
  expect({ client, context, route }).toEqual({
    client: 'site',
    context: { device: 'desktop', network: 'unknown' },
    route: 'debrid',
  })
  expectInOrder(stages as Record<string, number>, played.firstFrame as number)
})

test('where the browser refuses to start by itself, the play ends with the player ready, and her tap adds nothing (#3236)', async ({
  page,
}) => {
  await loginAsBruno(page)
  const { plays } = await reportedPlays(page)
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () =>
      Promise.reject(new DOMException('No gesture', 'NotAllowedError'))
  })
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect.poll(() => plays.length).toBe(1)
  const times = plays[0].stages as Record<string, number>
  expect(Object.keys(times).sort()).toEqual([
    'awaitingTap',
    'firstBytes',
    'list',
    'playerReady',
  ])
  expect(times.awaitingTap).toBe(times.playerReady)
  // Her tap: the first frame, and then leaving, are of no play.
  await video.evaluate((v: HTMLVideoElement) => {
    v.dispatchEvent(new Event('play'))
    v.dispatchEvent(new Event('playing'))
  })
  await page.goto('/')
  expect(plays).toHaveLength(1)
})

/** The resolver lists a pt-BR file the browser cannot play and an English
 * one that plays; a refresh finds nothing new (#2578). Every request is
 * kept, and the place the app is asked to continue. */
async function preferredThenFallback(page: Page) {
  const asked: Record<string, unknown>[] = []
  const continued: Record<string, unknown>[] = []
  const details = [
    { next: 1, fileId: 'a'.repeat(64), resolution: 1080, audio: ['pt-BR'] },
    { next: 2, fileId: 'b'.repeat(64), resolution: 1080, audio: ['en'] },
  ]
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    asked.push(body)
    const listing = { sources: [1, 2], sourceDetails: details }
    if (body.refresh) return route.fulfill({ json: listing })
    const failed = (body.failedFiles as string[] | undefined) ?? []
    const file = details.find(
      (d) =>
        !failed.includes(d.fileId) &&
        (!body.requestedAudio ||
          d.audio.includes(body.requestedAudio as string)),
    )
    if (!file)
      return route.fulfill({ status: 404, json: { error: 'no_source' } })
    const url = `http://localhost:${GOOGLE_PORT}/fixture.webm?file=${file.next}`
    return route.fulfill({ json: { ...listing, ...file, url } })
  })
  await page.route(
    (url) =>
      url.pathname === '/fixture.webm' && url.searchParams.get('file') === '1',
    (route) =>
      route.fulfill({ status: 200, contentType: 'video/webm', body: 'broken' }),
  )
  await page.route('**/api/tv/continuar', async (route) => {
    continued.push(route.request().postDataJSON() as Record<string, unknown>)
    return route.fulfill({
      json: {
        handoff: 'c'.repeat(32),
        expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
      },
    })
  })
  return { asked, continued }
}

/** Bruno's Reprodução with `language` as the preferred audio: `restore`
 * puts his own back. Only the page load reads it. */
async function preferAudio(language: string) {
  const owner = { owner: 'bruno' }
  const { profile } = await engineRun((engine) =>
    engine.run(audioProfile({ person: 'bruno' }), owner),
  )
  const save = (next: object) =>
    engineRun((engine) =>
      engine.run(audioProfileSet({ person: 'bruno', profile: next }), owner),
    )
  await save({ ...profile, preferredAudioLanguage: language })
  return () => save(profile)
}

test.describe('automatic language', () => {
  test.use(ANDROID_PHONE)
  test('after the profile’s language breaks, one refresh looks for it before another plays, and the app is offered for it (#2578)', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'one project writes the profile')
    await loginAsBruno(page)
    const { asked, continued } = await preferredThenFallback(page)
    const restore = await preferAudio('pt-BR')
    const start = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    try {
      await page.goto('/filme/tt9000303')
      await reactHydrated(start)
    } finally {
      await restore()
    }
    await start.click()
    const video = page.getByLabel('Reprodução do filme')
    await expect(video).toHaveAttribute('src', /file=2/)
    // The pt-BR file first, as ranked; once it broke and only English was
    // left, one refresh looked for new pt-BR files before English played.
    const steps = asked.map((b) =>
      b.refresh ? 'refresh ' + String(b.requestedAudio) : 'step',
    )
    expect(steps).toEqual(['step', 'step', 'refresh pt-BR'])
    const notice = page.getByRole('link', { name: 'Abrir no app' })
    await expect(notice).toBeVisible()
    await expect(page.getByText('Português não toca aqui.')).toBeVisible()
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await clearOfControls(page, notice)
      // One line: no taller than its buttons.
      const box = (await notice.locator('..').boundingBox())!
      expect(box.height).toBeLessThanOrEqual(45)
    }
    await snap(page, info, 'language-in-app', video.locator('../..'))
    // In fullscreen it is over the picture.
    await page.getByRole('button', { name: 'Tela cheia' }).click()
    await expect
      .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
      .toBe(true)
    // The full screen holds the place under the picture too (#3779), where the
    // notice still is for a moment: it is measured once in the frame.
    await expect(
      video.locator('..').getByRole('link', { name: 'Abrir no app' }),
    ).toBeVisible()
    await clearOfControls(page, notice)
    await snap(page, info, 'language-fullscreen')
    await page.evaluate(() => document.exitFullscreen())
    // Closed, only Voz has the way to the app.
    await page.getByRole('button', { name: 'Fechar aviso' }).click()
    await expect(notice).toHaveCount(0)
    await expect(
      page.getByRole('region', { name: 'Áudio no app' }),
    ).toHaveCount(0)
    await openPlayerPanel(page, 'Voz')
    const offer = page
      .getByRole('dialog', { name: 'Voz', exact: true })
      .getByRole('region', { name: 'Áudio no app' })
    await expect(offer).toContainText(/áudio em português/i)
    await snap(page, info, 'preferred-in-app')
    await offer
      .getByRole('link', { name: 'Continuar em português no app' })
      .click()
    // The app is asked for pt-BR, never the English playing here.
    await expect.poll(() => continued).toHaveLength(1)
    expect(continued[0]).toMatchObject({ audio: 'pt-BR' })
  })
})

test('on a computer without the Motor, the notice offers it for her language, and stays closed (#2765)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes the profile')
  await loginAsBruno(page)
  await preferredThenFallback(page)
  const restore = await preferAudio('pt-BR')
  let start
  try {
    start = await filmPage(page)
  } finally {
    await restore()
  }
  const video = await startFilm(page, start)
  const motor = page.getByRole('link', { name: 'Instalar o Motor' })
  await expect(motor).toHaveAttribute('href', /filmes-motor-/)
  await expect(page.getByText('Português não toca aqui.')).toBeVisible()
  await clearOfControls(page, motor)
  await snap(page, info, 'language-motor', video.locator('..'))
  await page.getByRole('button', { name: 'Fechar aviso' }).click()
  await expect(motor).toHaveCount(0)
  const voice = await audioGroup(page)
  await expect(voice).toBeVisible()
  await expect(motor).toBeVisible()
  await expect(
    page.getByText(/O áudio em português .*não abre neste navegador/),
  ).toBeVisible()
  await snap(page, info, 'language-motor-voice')
})

test.describe('chosen language', () => {
  test.use(ANDROID_PHONE)
  test('when the files in the chosen language do not play in this browser, the app comes first and VLC after it (#2567)', async ({
    page,
  }, info) => {
    await loginAsBruno(page)
    const details = [
      { next: 1, fileId: 'a'.repeat(64), resolution: 1080, audio: ['en'] },
      { next: 2, fileId: 'b'.repeat(64), resolution: 1080, audio: ['de'] },
      { next: 3, fileId: 'c'.repeat(64), resolution: 1080, audio: ['de'] },
    ]
    const listing = { sources: [1, 2, 3], sourceDetails: details }
    await page.route('**/api/tv/resolver', async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>
      if (body.refresh) return route.fulfill({ json: listing })
      const file = details[Number(body.from ?? 0)] ?? details[0]!
      // The German files reach the browser and do not play in it.
      const url =
        file.next === 1
          ? `http://localhost:${GOOGLE_PORT}/fixture.webm`
          : `data:video/x-matroska,broken${file.next}`
      return route.fulfill({ json: { ...listing, ...file, url } })
    })
    await page.goto('/filme/tt9000303')
    const start = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(start)
    await start.click()
    const video = page.getByLabel('Reprodução do filme')
    await expect(video).toHaveAttribute('src', /fixture\.webm/)
    const audio = await audioGroup(page)
    await audio.getByRole('radio', { name: /Alemão/ }).click()
    const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
    const app = panel.getByRole('region', { name: 'Áudio no app' })
    await expect(app).toContainText(/áudio em alemão/i)
    const open = app.getByRole('link', {
      name: 'Continuar em alemão no app',
    })
    const vlc = panel.getByRole('button', { name: 'Abrir no VLC' })
    await expect(open).toBeVisible()
    await expect(vlc).toBeVisible()
    // The app is the main action, VLC the one after it.
    await expect(open).toHaveClass(/\bbg-brand\b/)
    expect(
      await open.evaluate(
        (a, button) =>
          Boolean(
            button &&
            a.compareDocumentPosition(button) &
              Node.DOCUMENT_POSITION_FOLLOWING,
          ),
        await vlc.elementHandle(),
      ),
    ).toBe(true)
    await expect(video).toHaveAttribute('src', /fixture\.webm/)
    await snap(page, info, 'chosen-language-app', panel)
  })
})
