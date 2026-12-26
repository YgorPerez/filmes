// A playback that fails or stops, and what brings it back at its place.
import {
  browseSeason,
  expectApart,
  holdResolver,
  keepPositionsInPage,
  stubAudioTracks,
  openPlayerPanel,
} from './playback-support'
import { readFileSync } from 'node:fs'
import { GOOGLE_PORT } from './servers'
import type { Locator, Page, TestInfo } from '@playwright/test'
import { addHouseholdMember, listCreate, markEpisodes } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  ownOwner,
  reactHydrated,
  expectTouchTarget,
  sizeText,
  snap,
  test,
} from './support'
import {
  CUT_PROMPT,
  advancingVideo,
  audioGroup,
  chooseSource,
  enterCasa,
  inFullscreen,
  isolateEpisodePosition,
  playbackTracks,
  saveEpisodePosition,
  startFilm,
  vlcLink,
} from './playback-steps'

test.describe.configure({ mode: 'default' })
test.beforeEach(({ isMobile }, info) =>
  test.skip(
    Boolean(isMobile) && !info.tags.includes('@layout'),
    'The two projects share Bruno’s saved positions and viewings',
  ),
)

// For the tests that count or hold a request: on a page the service worker
// controls, one now and then reaches the server without passing by
// `page.route` (#2839), and the film plays with the test none the wiser.
const networkTest = test.extend({ serviceWorkers: 'block' })

networkTest(
  'Remover de Continuar assistindo takes a film out of the home row and the ficha, and playing it again brings it back',
  async ({ page }, info) => {
    await loginAsBruno(page)
    const origin = new URL(page.url()).origin
    const target = { household: 'casa-do-bruno', film: 'tt9000102' }
    const pause = async (position: number) => {
      const post = (data: object) =>
        page.request.post('/api/tv/posicao', {
          headers: { origin },
          data: { ...target, person: 'bruno', ...data },
        })
      const { revisions } = await (await post({})).json()
      const data = { position, duration: 6_000_000, revisions }
      expect((await post(data)).ok()).toBe(true)
    }
    const card = page
      .getByRole('region', { name: 'Continuar assistindo' })
      .getByRole('link', { name: /^Maré Baixa \(2015\)/ })
    await pause(2_400_000)
    // Leave the poster partly below the fold while drag is loading. Pointer
    // focus must not scroll its menu away before mouseup.
    await page.setViewportSize({ width: 1280, height: 440 })
    const drag = Promise.withResolvers<void>()
    await page.route('**/assets/embla-*.js', async (route) => {
      await drag.promise
      await route.continue()
    })
    await page.goto('/')
    await expect(card).toBeVisible()
    const more = page.getByLabel('Opções: Maré Baixa')
    await reactHydrated(more)
    await more.evaluate((menu) => menu.scrollIntoView({ block: 'end' }))
    await more.click()
    drag.resolve()
    await snap(page, info, 'home-menu')
    await page
      .getByRole('button', { name: 'Remover de Continuar assistindo' })
      .click()
    await expect(card).toHaveCount(0)
    await snap(page, info, 'home-removed')
    await page.goto('/filme/tt9000102')
    await expect(
      page.getByRole('button', { name: 'Assistir filme' }),
    ).toBeVisible()
    await pause(1_800_000)
    await page.reload()
    const resume = page.getByRole('button', { name: 'Continuar de 30:00' })
    await reactHydrated(resume)
    await snap(page, info, 'ficha-continue')
    await page
      .getByRole('button', { name: 'Remover de Continuar assistindo' })
      .click()
    await expect(
      page.getByRole('button', { name: 'Assistir filme' }),
    ).toBeFocused()
    await expect(
      page.getByText('Removido de Continuar assistindo.'),
    ).toBeVisible()
    await snap(page, info, 'ficha-removed')
    await page.goto('/')
    await expect(card).toHaveCount(0)
    await pause(600_000)
    await page.reload()
    await expect(card).toBeVisible()
    const resolver = page.waitForRequest('**/api/tv/resolver')
    await card.click()
    expect((await resolver).postDataJSON()).toMatchObject(target)
  },
)

// Keep the two entry paths distinct. Only the Casa login is prepared by API.
async function findNorthernStation(
  page: Page,
  info: TestInfo,
  entry: 'Casa' | 'Conta',
) {
  if (entry === 'Casa') {
    await enterCasa(page)
    await page.getByRole('link', { name: /^Bruno/ }).click()
  } else {
    await loginAsBruno(page)
    await expect(page).toHaveURL(/\/$/)
  }
  const explore = page
    .getByRole('link', { name: 'Explorar', exact: true })
    .first()
  await reactHydrated(explore)
  await snap(page, info, entry === 'Casa' ? 'casa-home' : 'personal-home')
  await explore.click()
  if (entry === 'Casa') {
    await page.getByRole('link', { name: 'Séries', exact: true }).click()
    const search = page.getByRole('searchbox', { name: 'Buscar no Catálogo' })
    await expect(page).toHaveURL(/explorar=tipo/)
    await reactHydrated(search)
    await search.fill('Norte')
    await search.press('Enter')
  } else {
    await page.getByRole('link', { name: 'Séries', exact: true }).click()
    const field = page.getByRole('searchbox', { name: 'Buscar no Catálogo' })
    await field.fill('Norte')
    await field.press('Enter')
  }
}

async function cardAtTextSizes(
  page: Page,
  info: TestInfo,
  title: Locator,
  prefix: string,
) {
  const viewport = page.viewportSize()!
  const widths = info.project.name === 'mobile' ? [320, 390] : [viewport.width]
  for (const width of widths) {
    for (const scale of [100, 150]) {
      await sizeText(page, width, viewport.height, scale)
      const name = prefix + '-' + width + '-' + scale
      await expect(title).toHaveAccessibleName(/^Estação Norte/)
      await expect(title).toContainText('7,6')
      await title.scrollIntoViewIfNeeded()
      await snap(page, info, name)
      const box = await expectTouchTarget(title)
      await info.attach(name, {
        body: JSON.stringify({
          box,
          accessible: await title.ariaSnapshot(),
          rendered: await title.innerText(),
        }),
        contentType: 'application/json',
      })
    }
  }
  await page.evaluate(() =>
    document.documentElement.style.removeProperty('font-size'),
  )
}

// Run serially with -g 'matched journey' on a fresh fixture. Both projects
// write Bruno’s position, which the regular playback suite also depends on.
if (process.env.E2E_PARITY === '1') {
  for (const entry of ['Conta', 'Casa'] as const) {
    test(
      'matched journey ' + entry,
      { tag: '@layout' },
      async ({ page, isMobile }, info) => {
        test.setTimeout(90000)
        if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await findNorthernStation(page, info, entry)
        const title = page
          .getByRole('link', {
            name: entry === 'Casa' ? /^Estação Norte/ : 'Estação Norte (2015)',
            exact: entry === 'Conta',
          })
          .first()
        await expect(title).toBeVisible()
        const prefix = entry === 'Casa' ? 'casa' : 'personal'
        await snap(page, info, prefix + '-query')
        await cardAtTextSizes(page, info, title, prefix)
        if (isMobile) await title.tap()
        else await title.press('Enter')
        const episode = page.getByRole('button', { name: 'Reproduzir T2E1' })
        await reactHydrated(episode)
        await snap(page, info, prefix + '-episode')
        const episodeBox = await episode.boundingBox()
        const network = await page.context().newCDPSession(page)
        await network.send('Network.enable')
        await network.send('Network.emulateNetworkConditions', {
          offline: false,
          latency: 150,
          downloadThroughput: 200000,
          uploadThroughput: 93750,
        })
        const beforePlay = performance.now()
        const position = page.waitForResponse(
          entry === 'Casa' ? '**/api/casa/posicao' : '**/api/tv/posicao',
        )
        if (isMobile) await episode.tap()
        else await episode.press('Enter')
        const response = await position
        const positionMs = performance.now() - beforePlay
        await network.detach()
        expect(response.ok()).toBe(true)
        expect(response.request().postDataJSON()).toMatchObject({
          film: 'tt9050703',
          episodeId: 'tt9050733',
        })
        const video = page.getByLabel('Reprodução de T2E1')
        const { position: saved } = await response.json()
        const started = await advancingVideo(video, (saved ?? 0) / 1000)
        await video.evaluate((v: HTMLVideoElement) => v.pause())
        const seconds = await video.evaluate(
          (v: HTMLVideoElement) => v.currentTime,
        )
        await snap(page, info, prefix + '-player')
        const back = page.getByRole('button', { name: 'Voltar', exact: true })
        const exit = (await back.isVisible()) ? 'Voltar' : 'Escape'
        const targets = {
          episode: episodeBox,
          back: exit === 'Voltar' ? await back.boundingBox() : null,
        }
        // Faded, a tap only brings the controls back.
        await video.dispatchEvent('pointermove', { pointerType: 'mouse' })
        if (exit === 'Escape') await page.keyboard.press('Escape')
        else if (isMobile) await back.tap()
        else await back.press('Enter')
        await expect(title.or(episode).first()).toBeVisible()
        const viaDetails = await episode.isVisible()
        if (viaDetails) await page.goBack()
        await expect(title).toBeVisible()
        await snap(page, info, prefix + '-return')
        if (entry === 'Conta') await expect(title).toBeFocused()
        const result = await title.evaluate((node) => ({
          focused: node === document.activeElement,
          label: node.getAttribute('aria-label'),
          facts: node.textContent,
        }))
        const field = page.getByRole('searchbox', {
          name: 'Buscar no Catálogo',
        })
        await expect(field).toHaveValue('Norte')
        await info.attach('journey', {
          body: JSON.stringify({
            prefix,
            viewport: page.viewportSize(),
            saved,
            started,
            positionMs,
            seconds,
            viaDetails,
            exit,
            targets,
            result,
          }),
          contentType: 'application/json',
        })
      },
    )
  }
}

async function simulateReorderedFiles(page: Page) {
  const requests: string[][] = []
  await page.route('**/api/tv/resolver', async (route) => {
    const { failedFiles = [] } = route.request().postDataJSON() as {
      failedFiles?: string[]
    }
    requests.push(failedFiles)
    if (requests.length === 2)
      return route.fulfill({
        status: 502,
        json: { error: 'addon_unavailable' },
      })
    const files =
      requests.length === 1
        ? ['backup', 'silent']
        : ['silent', 'silent', 'backup']
    const fileId =
      requests.length === 1
        ? 'silent'
        : files.find((id) => !failedFiles.includes(id))
    if (!fileId)
      return route.fulfill({ status: 404, json: { error: 'no_source' } })
    return route.fulfill({
      json: {
        url: `http://localhost:${GOOGLE_PORT}/fixture.webm?file=${fileId}&request=${requests.length}`,
        fileId,
        remux: fileId === 'silent',
        rejectedFiles: requests.length === 1 ? ['denied'] : undefined,
        next: files.indexOf(fileId) + 1,
        sources: files.map((_, i) => i + 1),
      },
    })
  })
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  return requests
}

test('retry after a silent file and a failed replacement resumes across reordered files', async ({
  page,
}) => {
  await loginAsBruno(page)
  const requests = await simulateReorderedFiles(page)
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const retry = page.getByRole('button', { name: 'Tentar novamente' })
  await expect(retry).toBeVisible()
  await page.evaluate(() => {
    document.addEventListener(
      'playing',
      (event) => {
        const video = event.target
        if (video instanceof HTMLVideoElement)
          video.dataset.resumedAt = String(video.currentTime)
      },
      { capture: true, once: true },
    )
  })
  await retry.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect(video).toHaveAttribute('src', /backup/)
  await expect(video).toHaveAttribute('data-resumed-at', /.+/)
  expect(
    Number(await video.getAttribute('data-resumed-at')),
  ).toBeGreaterThanOrEqual(2)
  expect(requests).toEqual([[], ['denied', 'silent'], ['denied', 'silent']])
})

// The browser has the file's metadata a moment before the player hears it:
// the element is at 0 and paused by then, and neither is hers.
test('a source replaced just as it opens leaves the place and the play to the next', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.addInitScript(() => {
    window.addEventListener(
      'loadedmetadata',
      (event) => {
        const video = event.target
        if (!(video instanceof HTMLVideoElement) || !/file=a/.test(video.src))
          return
        event.stopImmediatePropagation()
        video.dispatchEvent(new Event('error'))
      },
      { capture: true },
    )
  })
  await page.route('**/api/tv/posicao', (route) =>
    route.fulfill({ json: { revisions: [1], position: 23000 } }),
  )
  await page.route('**/api/tv/resolver', (route) => {
    const { failedFiles } = route.request().postDataJSON() as {
      failedFiles: string[]
    }
    const fileId = failedFiles.includes('a') ? 'b' : 'a'
    return route.fulfill({
      json: {
        fileId,
        url: `http://localhost:${GOOGLE_PORT}/fixture.webm?file=${fileId}`,
        next: fileId === 'a' ? 1 : 2,
        sources: [1, 2],
      },
    })
  })
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect(video).toHaveAttribute('src', /file=b/)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(23)
})

test('a paused rewatch takes priority over a caught-up show', async ({
  page,
  context,
}, info) => {
  await loginAsBruno(page)
  await saveEpisodePosition(page, context, 0)
  await engineRun((engine) =>
    engine.run(
      markEpisodes({ person: 'bruno', show: 'tt9050703', upTo: 'tt9050733' }),
    ),
  )
  await page.goto('/serie/tt9050703')
  await expect(
    page.getByText('Você está em dia', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Escolher episódio' }),
  ).toBeInViewport()
  await snap(page, info, 'show-caught-up')
  await saveEpisodePosition(page, context, 23000)
  await page.reload()
  const resume = page.getByRole('button', { name: 'Continuar T2E1' })
  await reactHydrated(resume)
  await expect(resume).toBeInViewport()
  await expect(page.getByText('Você está em dia', { exact: true })).toHaveCount(
    0,
  )
  await expect(page.getByRole('list', { name: 'Temporada 2' })).toBeVisible()
  await snap(page, info, 'show-interrupted')
  const resolver = page.waitForRequest('**/api/tv/resolver')
  await resume.press('Enter')
  expect((await resolver).postDataJSON()).toMatchObject({
    film: 'tt9050703',
    episodeId: 'tt9050733',
    season: 2,
    episode: 1,
  })
  await expect
    .poll(() =>
      page
        .getByLabel('Reprodução de T2E1')
        .evaluate((video: HTMLVideoElement) => video.currentTime),
    )
    .toBeGreaterThanOrEqual(23)
})

/** Holds a film that is playing where it is, with nothing more to play. */
async function stall(video: Locator) {
  // The player starts the file once it opens: a pause from before that
  // holds nothing, and the clock goes on under the stall (#3155).
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await video.evaluate((element: HTMLVideoElement) => {
    element.pause()
    Object.defineProperties(element, {
      paused: { value: false },
      readyState: { value: 2 },
      buffered: { value: { length: 0 } },
      load: { value: () => {} },
    })
  })
}

for (const replacement of [false, true]) {
  test(`retry after a terminal stall excludes the ${replacement ? 'replacement' : 'only source'} after reordering`, async ({
    page,
  }) => {
    await loginAsBruno(page)
    await page.clock.install()
    const requests: string[][] = []
    await page.route('**/api/tv/resolver', async (route) => {
      const { failedFiles } = route.request().postDataJSON() as {
        failedFiles: string[]
      }
      requests.push(failedFiles)
      const files =
        requests.length > (replacement ? 2 : 1)
          ? ['b', 'a', 'c']
          : replacement
            ? ['a', 'b']
            : ['a']
      const fileId = files.find((id) => !failedFiles.includes(id))!
      await route.fulfill({
        json: {
          fileId,
          url: `http://localhost:${GOOGLE_PORT}/fixture.webm?file=${fileId}`,
          next: files.indexOf(fileId) + 1,
          sources: files.map((_, i) => i + 1),
        },
      })
    })
    await page.goto('/filme/tt9000303')
    const start = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(start)
    await start.click()
    const video = page.getByLabel('Reprodução do filme')
    await expect(video).toHaveAttribute('src', /file=a/)
    if (replacement) {
      await video.dispatchEvent('error')
      await expect(video).toHaveAttribute('src', /file=b/)
    }
    await stall(video)
    await page.clock.runFor(replacement ? 16000 : 32000)
    await page.getByRole('button', { name: 'Tentar novamente' }).click()
    await expect.poll(() => requests.length).toBe(replacement ? 3 : 2)
    expect(requests.at(-1)).toEqual(replacement ? ['a', 'b'] : ['a'])
    await expect(video).toHaveAttribute(
      'src',
      replacement ? /file=c/ : /file=b/,
    )
  })
}

test('a legally restricted file offers neither retry nor external playback', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  let calls = 0
  await page.route('**/api/tv/resolver', async (route) => {
    calls++
    return route.fulfill({ status: 451, json: { error: 'file_restricted' } })
  })
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const said = page.getByText(/O serviço de debrid bloqueou o arquivo/)
  await expect(said).toBeVisible()
  await expect(page.getByText(/HTTP \d/)).toHaveCount(0)
  await snap(page, info, 'restricted', said.locator('..'))
  await expect(
    page.getByRole('button', {
      name: /Tentar novamente|Assistir filme|Continuar de|Fonte [0-9]/,
    }),
  ).toHaveCount(0)
  await expect(page.getByRole('link', { name: /VLC/ })).toHaveCount(0)
  expect(calls).toBe(1)
})

test(
  'replacement actions remain reachable after a broken file',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/filme/tt9000101')
    const start = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(start)
    await page.route('**/fixture.webm', (route) =>
      route.fulfill({ contentType: 'video/webm', body: 'broken' }),
    )
    const held = Promise.withResolvers<void>()
    await page.route('**/api/tv/resolver', async (route) => {
      const { from } = route.request().postDataJSON() as { from?: number }
      if (from === 1) await held.promise
      await route.continue()
    })
    try {
      await start.click()
      const choose = page.getByRole('button', {
        name: 'Escolher fonte',
        exact: true,
      })
      await expect(choose).toBeVisible()
      await snap(
        page,
        info,
        'replacement',
        page.getByLabel('Reprodução do filme').locator('..'),
      )
      // On the narrowest phone too, upright, the ways out share the bottom row.
      const frame = page.locator('[data-player]')
      const size = page.viewportSize()!
      for (const width of [size.width, 360, 320]) {
        await page.setViewportSize({ ...size, width })
        await expectApart(frame)
      }
      await snap(page, info, 'replacement-narrow', frame)
      await page.setViewportSize(size)
      await page
        .getByRole('button', { name: 'Cancelar', exact: true })
        .click({ trial: true })
      await choose.click()
      await expect(
        page.getByText('Escolha uma fonte para continuar.', { exact: true }),
      ).toBeVisible()
    } finally {
      held.resolve()
    }
  },
)

async function holdSecondCandidate(page: Page, cancel: boolean) {
  const requests: string[][] = []
  let release = () => {}
  const held = new Promise<void>((done) => {
    release = done
  })
  await page.route('**/api/tv/resolver', async (route) => {
    const { failedFiles } = route.request().postDataJSON() as {
      failedFiles: string[]
    }
    requests.push(failedFiles)
    const n = requests.length
    if (n === 2 && cancel) await held
    return route.fulfill({
      json:
        n < 3
          ? {
              advance: {
                next: n,
                fileId: String(n),
                reason: n === 1 ? 'file_restricted' : 'no_source',
                remaining: 3 - n,
              },
            }
          : {
              next: 3,
              fileId: 'third',
              remaining: 0,
              sources: [2, 3],
              url: `http://localhost:${GOOGLE_PORT}/fixture.webm?file=third`,
            },
    })
  })
  return { requests, release }
}

for (const cancel of [false, true]) {
  test(
    `initial recovery ${cancel ? 'cancels during the second resolver request' : 'opens only the third compatible file'}`,
    { tag: cancel ? ['@layout'] : [] },
    async ({ page }, info) => {
      await loginAsBruno(page)
      const { requests, release } = await holdSecondCandidate(page, cancel)
      await page.goto('/filme/tt9000303')
      const start = page.getByRole('button', {
        name: /Assistir filme|Continuar de/,
      })
      await reactHydrated(start)
      await start.click()
      const video = page.getByLabel('Reprodução do filme')
      if (cancel) {
        await expect(page.getByText(/tentativa 2/)).toBeVisible()
        const frame = page.locator('[data-cut-area]')
        await snap(page, info, 'cancel-resolver', frame)
        if (info.project.name === 'mobile') {
          await page.setViewportSize({ width: 844, height: 390 })
          await snap(page, info, 'cancel-landscape', frame)
          await expectApart(page.locator('[data-player]'))
        }
        await expect(frame.getByRole('status')).toHaveCount(1)
        // A key on Cancelar is Cancelar's: the game does not start.
        const cancelButton = page.getByRole('button', {
          name: 'Cancelar',
          exact: true,
        })
        await cancelButton.dispatchEvent('pointerdown', { isPrimary: true })
        await cancelButton.dispatchEvent('keydown', { key: ' ' })
        await expect(page.getByText(CUT_PROMPT)).toHaveCount(0)
        const aborted = page.waitForEvent('requestfailed', (req) =>
          req.url().endsWith('/resolver'),
        )
        await cancelButton.click()
        release()
        await aborted
        await expect(video).toHaveCount(0)
        expect(requests).toEqual([[], ['1']])
      } else {
        await expect(video).toHaveAttribute('src', /file=third/)
        await video.dispatchEvent('error')
        await expect(await vlcLink(page)).toHaveAttribute('href', /file=third/)
        expect(requests).toEqual([[], ['1'], ['1', '2']])
      }
    },
  )
}

test('two media errors keep the position on the third file and exhaust without another request', async ({
  page,
}) => {
  await loginAsBruno(page)
  const requests: string[][] = []
  await page.route('**/api/tv/resolver', async (route) => {
    const { failedFiles } = route.request().postDataJSON() as {
      failedFiles: string[]
    }
    requests.push(failedFiles)
    const order = requests.length === 1 ? ['a', 'b', 'c'] : ['b', 'c', 'a']
    const fileId = order.find((id) => !failedFiles.includes(id))!
    return route.fulfill({
      json: {
        fileId,
        next: order.indexOf(fileId) + 1,
        remaining: 3 - requests.length,
        sources: [1, 2, 3],
        url: `http://localhost:${GOOGLE_PORT}/fixture.webm?file=${fileId}`,
      },
    })
  })
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  for (const file of ['a', 'b', 'c']) {
    await expect(video).toHaveAttribute('src', new RegExp('file=' + file))
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThan(0)
    if (file === 'a')
      await video.evaluate((v: HTMLVideoElement) => {
        v.pause()
        v.currentTime = 13
      })
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThanOrEqual(13)
    await video.dispatchEvent('error')
  }
  await expect(await vlcLink(page)).toHaveAttribute('href', /file=c/)
  expect(requests).toEqual([[], ['a'], ['a', 'b']])
})

test('reopening a film prefers the file that played after recovery @layout', async ({
  page,
}) => {
  await stubAudioTracks(page)
  await loginAsBruno(page)
  const open = async () => {
    await page.goto('/filme/tt9000101')
    const button = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(button)
    return startFilm(page, button)
  }
  let calls = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/resolver')) calls++
  })
  await page.route('**/fixture.webm', (route) =>
    route.fulfill({ status: 200, contentType: 'video/webm', body: 'broken' }),
  )
  const first = await open()
  await expect(first).toHaveAttribute('src', /fixture-96.webm/)
  const { addSubtitles, switchAudio } = playbackTracks(page)
  expect(await addSubtitles(true)).toBe('showing')
  await first.evaluate(async (v: HTMLVideoElement) => {
    const changed = new Promise<void>((resolve) =>
      v.textTracks.addEventListener('change', () => resolve(), { once: true }),
    )
    v.textTracks[0]!.mode = 'disabled'
    await changed
  })
  await switchAudio('pt')
  expect(calls).toBe(2)
  await page.unroute('**/fixture.webm')
  const again = await open()
  await expect(again).toHaveAttribute('src', /fixture-96.webm/)
  expect(calls).toBe(3)
  expect(
    await again.evaluate(
      (v: HTMLVideoElement) =>
        (
          v as HTMLVideoElement & {
            audioTracks: ArrayLike<{ enabled: boolean }>
          }
        ).audioTracks[1]?.enabled,
    ),
  ).toBe(true)
  expect(await addSubtitles()).toBe('disabled')
  await switchAudio('pt')
  await page.evaluate(() => localStorage.setItem('finder-max-quality', '720'))
  await expect(await open()).toHaveAttribute('src', /fixture.webm/)
  await page.evaluate(() => localStorage.removeItem('finder-max-quality'))
  const { person, email } = await ownOwner('Retomada')
  await engineRun((engine) =>
    engine.run(addHouseholdMember({ household: 'casa-do-bruno', person }), {
      owner: 'bruno',
      account: null,
    }),
  )
  await page.context().clearCookies()
  await loginAs(page, email)
  await expect(await open()).toHaveAttribute('src', /fixture.webm/)
  expect(await addSubtitles(true)).toBe('showing')
  await page.context().clearCookies()
  await loginAsBruno(page)
  // The resolver now refuses the remembered file.
  await page.route(
    '**/api/tv/resolver',
    async (route) => {
      const { preferredFile } = route.request().postDataJSON() as {
        preferredFile?: string
      }
      expect(preferredFile).toBeTruthy()
      await route.fulfill({
        json: {
          advance: {
            next: 2,
            fileId: preferredFile,
            reason: 'file_restricted',
            remaining: 1,
          },
        },
      })
    },
    { times: 1 },
  )
  await expect(await open()).toHaveAttribute('src', /fixture.webm/)
  await addSubtitles(true)
})

test('a film reopened after a reload plays from its link while the resolver is still asked', async ({
  page,
}) => {
  await loginAsBruno(page)
  await isolateEpisodePosition(page)
  const open = async () => {
    await page.goto('/filme/tt9000101')
    const button = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(button)
    return startFilm(page, button)
  }
  const src = await (await open()).getAttribute('src')
  let answer!: () => void
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route('**/api/tv/resolver', async (route) => {
    await held
    await route.continue()
  })
  const asked = page.waitForRequest('**/api/tv/resolver')
  const again = await open()
  await asked
  await expect(again).toHaveAttribute('src', src!)
  const time = () => again.evaluate((v: HTMLVideoElement) => v.currentTime)
  await expect.poll(time).toBeGreaterThan(0)
  const before = await time()
  const confirmed = page.waitForResponse('**/api/tv/resolver')
  answer()
  await confirmed
  await expect.poll(time).toBeGreaterThan(before)
  await expect(again).toHaveAttribute('src', src!)
})

test.describe('the list before the tap (#3241)', () => {
  test.use({ earlySources: true })

  type Asked = Record<string, unknown>
  /** Every resolver request; a list stays on its way until the end. */
  async function resolverRequests(page: Page, api: 'tv' | 'casa' = 'tv') {
    const asked = { lists: [] as Asked[], plays: [] as Asked[] }
    await page.route(`**/api/${api}/resolver`, (route) => {
      const body = route.request().postDataJSON() as Asked
      if (!body.list) {
        asked.plays.push(body)
        return route.continue()
      }
      asked.lists.push(body)
    })
    return asked
  }

  test('the film’s page asks for the list after 1 s, and a tap does not wait for it', async ({
    page,
  }) => {
    await loginAsBruno(page)
    await isolateEpisodePosition(page)
    const asked = await resolverRequests(page)
    await page.goto('/filme/tt9000101')
    const button = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(button)
    await expect.poll(() => asked.lists.length).toBe(1)
    expect(asked.lists[0]).toMatchObject({
      film: 'tt9000101',
      attendees: ['bruno'],
      list: true,
    })
    expect(asked.plays).toEqual([])
    await expect(page.locator('video')).toHaveCount(0)
    await startFilm(page, button)
    expect(asked.plays).toHaveLength(1)
    expect(asked.lists).toHaveLength(1)
  })

  test('a page left before 1 s asks nothing', async ({ page }) => {
    await loginAsBruno(page)
    const asked = await resolverRequests(page)
    const start = new Date()
    await page.clock.install({ time: start })
    await page.clock.pauseAt(new Date(start.getTime() + 1000))
    await page.goto('/filme/tt9000101')
    const button = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(button)
    await page.clock.runFor(900)
    // The site goes on in the same document.
    await page.getByRole('link', { name: 'Início' }).first().click()
    await expect(button).toHaveCount(0)
    await page.clock.runFor(5000)
    expect(asked.lists).toEqual([])
  })

  test('the page of a series asks for the episode of its main button', async ({
    page,
  }) => {
    await loginAsBruno(page)
    await isolateEpisodePosition(page)
    const asked = await resolverRequests(page)
    await page.goto('/serie/tt9050703')
    const main = page.getByRole('button', { name: /^(Assistir|Continuar) T/ })
    const code = /T(\d+)E(\d+)/.exec(await main.innerText())!
    await expect.poll(() => asked.lists.length).toBe(1)
    expect(asked.lists[0]).toMatchObject({
      film: 'tt9050703',
      season: Number(code[1]),
      episode: Number(code[2]),
    })
    await reactHydrated(main)
    await main.click()
    await expect.poll(() => asked.plays.length).toBe(1)
    expect(asked.plays[0]!.episodeId).toBe(asked.lists[0]!.episodeId)
  })

  test('in the Casa’s browser, a film and a series ask too', async ({
    page,
  }) => {
    await enterCasa(page)
    const asked = await resolverRequests(page, 'casa')
    await page.goto('/perfis?pessoa=bruno&explorar=&filme=tt9000101')
    await expect.poll(() => asked.lists.length).toBe(1)
    expect(asked.lists[0]).toMatchObject({
      film: 'tt9000101',
      attendees: ['bruno'],
    })
    await page.goto('/perfis?pessoa=bruno&filme=tt9050703')
    await expect.poll(() => asked.lists.length).toBe(2)
    expect(asked.lists[1]).toMatchObject({
      film: 'tt9050703',
      episodeId: expect.any(String),
    })
    expect(asked.plays).toEqual([])
  })

  test('a visitor’s page asks nothing', async ({ page }) => {
    const asked = await resolverRequests(page)
    await page.clock.install()
    await page.goto('/filme/tt9000101')
    await expect(
      page.getByRole('link', { name: 'Assistir', exact: true }),
    ).toBeVisible()
    await page.clock.runFor(5000)
    expect(asked.lists).toEqual([])
  })
})

test('a manual episode switch only replaces the saved audio once it plays @layout', async ({
  page,
}) => {
  await stubAudioTracks(page)
  await loginAsBruno(page)
  await isolateEpisodePosition(page)
  const open = async (episode: string) => {
    await page.goto('/serie/tt9050703')
    await browseSeason(page, episode === 'T2E1' ? 2 : 1)
    const start = page.getByRole('button', { name: 'Reproduzir ' + episode })
    await reactHydrated(start)
    await start.click()
    const video = page.getByLabel('Reprodução de ' + episode)
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0)
    return video
  }
  const video = await open('T2E1')
  await chooseSource(page, 'Fonte 2')
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => !v.paused && v.readyState >= 3),
    )
    .toBe(true)
  const { switchAudio } = playbackTracks(page, video)
  await switchAudio('pt')
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await chooseSource(page, 'Fonte 1')
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => v.paused && v.readyState),
    )
    .toBeTruthy()
  await switchAudio('en')
  await expect(await open('T1E2')).toHaveAttribute('src', /fixture.webm/)
  await expect(await open('T2E1')).toHaveAttribute('src', /fixture-96.webm/)
  await expect(
    (await audioGroup(page)).getByRole('radio', { name: /Português/ }),
  ).toBeChecked()
  // The same file can pass authorization but fail to decode on the next play.
  await page.route('**/fixture-96.webm', (route) =>
    route.fulfill({ contentType: 'video/webm', body: 'broken' }),
  )
  await expect(await open('T2E1')).toHaveAttribute('src', /fixture.webm/)
  await expect(
    (await audioGroup(page)).getByRole('radio', { name: /Inglês/ }),
  ).toBeChecked()
})

test('a local seek survives a failed checkpoint until the server revision advances', async ({
  page,
}) => {
  await loginAsBruno(page)
  let revision = 1
  await page.route('**/api/tv/posicao', (route) => {
    if (route.request().postDataJSON().position !== undefined)
      return route.fulfill({ status: 503 })
    return route.fulfill({
      json: { revisions: [revision], position: revision === 1 ? 0 : 7000 },
    })
  })
  const open = async () => {
    await page.goto('/filme/tt9000101')
    const button = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(button)
    const video = await startFilm(page, button)
    await video.evaluate((v: HTMLVideoElement) => v.pause())
    return video
  }
  const video = await open()
  await video.evaluate(async (v: HTMLVideoElement) => {
    const seek = new Promise<void>((resolve) =>
      v.addEventListener('seeked', () => resolve(), { once: true }),
    )
    v.currentTime = 20
    await seek
  })
  expect(
    await (await open()).evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeCloseTo(20, -1)
  revision++
  expect(
    await (await open()).evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeCloseTo(7, -1)
})

test('video cache reuses verified bytes only in the authorized profile', async ({
  page,
  context,
}) => {
  await enterCasa(page)
  await page.goto('/perfis?ajustes=aparelho')
  await page.evaluate(async () => navigator.serviceWorker.ready)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  const clip = readFileSync(new URL('fixture.webm', import.meta.url))
  let etag = '"fixture"'
  let nativeOnly = false
  let cors = true
  let valid = true
  let allowed = true
  await context.route('**/test-clip.webm*', async (route) => {
    if (nativeOnly && (await route.request().headerValue('origin')))
      return route.fulfill({
        status: 403,
        headers: { 'access-control-allow-origin': '*' },
      })
    if (!allowed) return route.fulfill({ status: 403 })
    const body = valid ? clip : Buffer.alloc(clip.length)
    return route.fulfill({
      status: 206,
      headers: {
        'content-range': 'bytes 0-' + (clip.length - 1) + '/' + clip.length,
        'content-length': String(clip.length),
        'content-type': 'video/webm',
        'access-control-allow-origin': cors ? '*' : 'https://elsewhere.example',
        'access-control-expose-headers': 'etag,content-range',
        etag,
        'cache-control': 'no-cache',
      },
      body,
    })
  })
  let ticket = 0
  const load = (scope: string, fileId = 'a'.repeat(64)) =>
    page.evaluate(
      ({ scope, n, fileId }) =>
        new Promise<boolean>((resolve) => {
          const video = document.createElement('video')
          const url = 'https://media.example/test-clip.webm?ticket=' + n
          const channel = new MessageChannel()
          navigator.serviceWorker.controller!.postMessage(
            {
              type: 'finder-video',
              url,
              scope,
              fileId,
            },
            [channel.port2],
          )
          video.onloadeddata = () => resolve(true)
          video.onerror = () => resolve(false)
          channel.port1.onmessage = () => {
            channel.port1.close()
            video.src = url
            video.load()
          }
        }),
      { scope, n: ++ticket, fileId },
    )
  expect(await load('one')).toBe(true)
  // A shrinking quota must evict old blocks even on a cache hit.
  const worker = context.serviceWorkers()[0]!
  const quota = (mib: number) =>
    worker.evaluate((free) => {
      navigator.storage.estimate = async () => ({
        usage: 0,
        quota: free * 1024 * 1024,
      })
    }, mib)
  const blocks = () =>
    page.evaluate(
      async () => (await (await caches.open('finder-video-v1')).keys()).length,
    )
  await expect.poll(blocks).toBe(1)
  expect(await load('newer')).toBe(true)
  await expect.poll(blocks).toBe(2)
  valid = false
  await quota(10)
  expect(await load('newer')).toBe(true)
  expect(await blocks()).toBe(1)
  await quota(0)
  expect(await load('newer')).toBe(false)
  expect(await blocks()).toBe(0)
  await quota(1024)
  valid = true
  expect(await load('one')).toBe(true)
  await expect.poll(blocks).toBe(1)
  valid = false
  expect(await load('one')).toBe(true)
  etag = '"changed"'
  expect(await load('one')).toBe(false)
  etag = 'W/"fixture"'
  expect(await load('one')).toBe(false)
  etag = '"fixture"'
  expect(await load('two')).toBe(false)
  expect(await load('one', 'b'.repeat(64))).toBe(false)
  cors = false
  expect(await load('one')).toBe(false)
  valid = true
  expect(await load('one')).toBe(true)
  valid = false
  cors = true
  allowed = false
  expect(await load('one')).toBe(false)
  allowed = true
  expect(await load('one')).toBe(true)
  nativeOnly = true
  expect(await load('one')).toBe(false)
  valid = true
  expect(await load('one')).toBe(true)
  nativeOnly = false
  valid = false
  const clear = page.getByRole('button', { name: 'Limpar vídeos' })
  await reactHydrated(clear)
  await clear.click()
  await expect(
    page.getByText('Trechos removidos deste navegador.'),
  ).toBeVisible()
  expect(await load('one')).toBe(false)

  await page.getByRole('button', { name: '256 MB' }).first().click()
  await expect(page.getByText(/Limite de 256 MB salvo/)).toBeVisible()
  // Exercise the persisted setting with just two small videos.
  await page.evaluate(async () => {
    const settings = await caches.open('finder-video-settings')
    await settings.put('/__finder_video_limit', new Response('1'))
  })
  valid = true
  expect(await load('third')).toBe(true)
  expect(await load('fourth')).toBe(true)
  valid = false
  expect(await load('fourth')).toBe(true)
  expect(await load('third')).toBe(false)
  await page
    .getByRole('button', { name: 'Desativar', exact: true })
    .first()
    .click()
  await expect(page.getByText('Cache de vídeo desativado.')).toBeVisible()
  valid = true
  expect(await load('five')).toBe(true)
  valid = false
  expect(await load('five')).toBe(false)
})

for (const attempt of [1, 2]) {
  const step = attempt === 1 ? 'discovering' : 'replacing'
  networkTest(
    `opening a film page from a list while ${step} a source keeps the original request @layout`,
    async ({ page }) => {
      await loginAsBruno(page)
      const list = await engineRun((engine) =>
        engine.run(
          listCreate({
            title: 'Faróis',
            ranked: false,
            visibility: 'private',
            items: [{ film: 'tt9000101' }],
          }),
          { owner: 'bruno' },
        ),
      )
      const origin = '/explorar?lista_id=' + list.id
      await page.goto(origin)
      const poster = page.getByRole('link', { name: 'O Farol de Areia (2012)' })
      await reactHydrated(poster)
      await poster.click()
      const sheet = page.getByRole('dialog')
      if (attempt === 2) {
        await page.route('**/fixture.webm', (route) =>
          route.fulfill({
            status: 200,
            contentType: 'video/webm',
            body: 'broken',
          }),
        )
      }
      const release = Promise.withResolvers<void>()
      let requests = 0
      await page.route('**/api/tv/resolver', async (route) => {
        requests++
        if (requests === attempt) await release.promise
        await route.continue()
      })
      try {
        await sheet
          .getByRole('button', { name: /^(Assistir filme|Continuar de .*)$/ })
          .click()
        await expect.poll(() => requests).toBe(attempt)
        await sheet.getByRole('link', { name: 'Abrir página' }).click()
        await expect(page).toHaveURL(/\/filme\/tt9000101$/)
        await expect(sheet).toHaveAttribute('data-size', 'page')
      } finally {
        release.resolve()
      }
      const video = sheet.locator('video')
      await expect(video).toBeVisible()
      await expect(video).toHaveJSProperty('paused', false)
      await expect(video).toBeInViewport({ ratio: 0.99 })
      await page.goBack()
      await expect(sheet).toHaveAttribute('data-size', 'tall')
      await expect(video).toHaveJSProperty('paused', false)
      expect(requests).toBe(attempt)
      await sheet
        .getByRole('button', { name: 'Fechar', exact: true })
        .first()
        .click()
      await expect(page.locator('video')).toHaveCount(0)
      await expect(page).toHaveURL(origin)
      await expect(poster).toBeVisible()
    },
  )
}

/** What asks for the tap a browser wants before full screen (#3779). */
const tapPill = (page: Page) =>
  page.getByRole('button', { name: 'Toque para tela cheia' })

for (const surface of ['sheet', 'title']) {
  test(`a refused fullscreen request fills the visible phone viewport on the ${surface} and allows a native retry @layout`, async ({
    page,
    isMobile,
  }, info) => {
    test.skip(!isMobile, 'Touch rotation')
    await loginAsBruno(page)
    await page.addInitScript(() => {
      HTMLElement.prototype.requestFullscreen = () =>
        Promise.reject(new Error('Denied'))
    })
    if (surface === 'sheet') {
      await page.goto('/explorar?q=farol')
      const poster = page.getByRole('link', { name: 'O Farol de Areia (2012)' })
      await reactHydrated(poster)
      await poster.click()
    } else {
      await page.goto('/filme/tt9000101')
    }
    const start = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(start)
    const video = await startFilm(page, start)
    const frame = page.locator('[data-player]')
    const enter = frame.getByRole('button', { name: 'Tela cheia', exact: true })
    const back = frame.getByRole('button', { name: 'Voltar', exact: true })
    const original = await video.elementHandle()
    const position = await video.evaluate(
      (v: HTMLVideoElement) => v.currentTime,
    )
    await page.setViewportSize({ width: 844, height: 390 })
    await expect
      .poll(() => video.boundingBox())
      .toEqual({ x: 0, y: 0, width: 844, height: 390 })
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(position)
    await expect(tapPill(page)).toBeVisible()
    await snap(page, info, 'fallback-landscape-' + surface, frame)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect
      .poll(async () => (await video.boundingBox())?.height)
      .toBeLessThan(844)
    await expect(tapPill(page)).toHaveCount(0)
    await enter.click()
    await expect
      .poll(() => video.boundingBox())
      .toEqual({ x: 0, y: 0, width: 390, height: 844 })
    await back.click()
    await expect
      .poll(async () => (await video.boundingBox())?.height)
      .toBeLessThan(844)
    await enter.click()
    await expect
      .poll(() => video.boundingBox())
      .toEqual({ x: 0, y: 0, width: 390, height: 844 })
    // Restore the inherited browser API while the fallback is still visible.
    await page.evaluate(() =>
      Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen'),
    )
    await enter.click()
    await expect.poll(() => inFullscreen(page)).toBe(true)
    await back.click()
    await expect.poll(() => inFullscreen(page)).toBe(false)
    await expect
      .poll(async () => (await video.boundingBox())?.height)
      .toBeLessThan(844)
    expect(
      await original.evaluate(
        (v: HTMLVideoElement) => v.isConnected && !v.paused,
      ),
    ).toBe(true)
  })
}

/** The film's loading screen, its source held until `answer`. */
async function heldOpening(page: Page) {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const answer = await holdResolver(page)
  await start.click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Procurando fonte' }),
  ).toBeVisible()
  return {
    answer,
    frame: page.locator('[data-player]'),
    video: page.getByLabel('Reprodução do filme'),
  }
}

const playedSeconds = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => v.currentTime)

test('a phone turned while the title opens fills the screen, asks for one tap for 5 s, and stays whole as the film arrives @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'Only a phone turns')
  await page.clock.install()
  await page.addInitScript(() => {
    HTMLElement.prototype.requestFullscreen = () =>
      Promise.reject(new Error('Denied'))
  })
  await page.setViewportSize({ width: 390, height: 844 })
  const { answer, frame, video } = await heldOpening(page)
  const screen = { x: 0, y: 0, width: 844, height: 390 }
  await page.setViewportSize({ width: 844, height: 390 })
  await expect.poll(() => frame.boundingBox()).toEqual(screen)
  await expect(tapPill(page)).toBeVisible()
  await snap(page, info, 'turned-loading', frame)
  await page.clock.runFor(5500)
  await expect(tapPill(page)).toHaveCount(0)
  await expect(
    frame.getByRole('button', { name: 'Tela cheia', exact: true }),
  ).toBeVisible()

  answer()
  await expect.poll(() => playedSeconds(video)).toBeGreaterThan(0)
  await expect(page.locator('[data-cut-area]')).toHaveCount(0)
  expect(await frame.boundingBox()).toEqual(screen)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(async () => (await frame.boundingBox())?.height)
    .toBeLessThan(844)
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(tapPill(page)).toBeVisible()
  await snap(page, info, 'turned-film', frame)
  // The browser has the tap it wanted.
  await page.evaluate(() =>
    Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen'),
  )
  await tapPill(page).click()
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await expect(tapPill(page)).toHaveCount(0)
})

for (const held of ['upright', 'sideways'] as const)
  test(`Tela cheia on the loading screen, ${held}, goes on through the source to the film @layout`, async ({
    page,
    isMobile,
  }, info) => {
    test.skip(!isMobile && held === 'upright', 'A computer has one way up')
    if (isMobile)
      await page.setViewportSize(
        held === 'upright'
          ? { width: 390, height: 844 }
          : { width: 844, height: 390 },
      )
    const { answer, frame, video } = await heldOpening(page)
    await snap(page, info, 'loading-button-' + held, frame)
    await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
    await expect.poll(() => inFullscreen(page)).toBe(true)
    const fills = () =>
      frame.evaluate((f) => {
        const { width, height } = f.getBoundingClientRect()
        return width === innerWidth && height === innerHeight
      })
    await expect.poll(fills).toBe(true)
    answer()
    await expect.poll(() => playedSeconds(video)).toBeGreaterThan(0)
    expect(await inFullscreen(page)).toBe(true)
    expect(await fills()).toBe(true)
    await page.getByRole('button', { name: 'Sair da tela cheia' }).click()
    await expect.poll(() => inFullscreen(page)).toBe(false)
  })

/** The film on the page, paused, with its frame focused, and what the tests of
 * the keys read of it. */
async function pausedFilm(page: Page) {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  const frame = page.locator('[data-player]')
  const media = (key: 'paused' | 'currentTime' | 'muted' | 'volume') =>
    video.evaluate((v: HTMLVideoElement, name) => v[name], key)
  const at = async (key: string, seconds: number) => {
    await page.keyboard.press(key)
    await expect.poll(() => media('currentTime')).toBeCloseTo(seconds, 0)
  }
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await frame.focus()
  await page.keyboard.press('k')
  await expect.poll(() => media('paused')).toBe(true)
  return { page, video, frame, media, at }
}

type PausedFilm = Awaited<ReturnType<typeof pausedFilm>>

/** The keys that move the film, its sound and its subtitles, from any time.
 * It leaves the film at its start. The file has 60 s. */
async function pressFilmKeys({ page, video, media, at }: PausedFilm) {
  await at('5', 30)
  await at('ArrowRight', 40)
  await at('l', 50)
  await at('ArrowLeft', 40)
  await at('j', 30)
  await at('0', 0)
  await page.keyboard.press('m')
  await expect.poll(() => media('muted')).toBe(true)
  await page.keyboard.press('m')
  await expect.poll(() => media('muted')).toBe(false)
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => media('volume')).toBeCloseTo(0.95, 2)
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => media('volume')).toBeCloseTo(1, 2)
  const subtitles = () =>
    video.evaluate((v: HTMLVideoElement) =>
      Array.from(v.textTracks).some((track) => track.mode === 'showing'),
    )
  const before = await subtitles()
  await page.keyboard.press('c')
  await expect.poll(subtitles).toBe(!before)
  await page.keyboard.press('c')
  await expect.poll(subtitles).toBe(before)
}

const keyList = (page: Page) =>
  page.getByRole('dialog', { name: 'Atalhos do teclado' })

/** ? over an open panel, which stays under the list with the choice she was
 * on; the film's keys act under both. */
async function listKeysOverPanel(film: PausedFilm, info: TestInfo) {
  const { page, frame, at } = film
  const list = keyList(page)
  await frame.getByRole('button', { name: 'Velocidade', exact: true }).click()
  const speed = page.getByRole('dialog', { name: 'Velocidade' })
  const choice = speed.getByRole('radio', { name: '1,5×' })
  await choice.focus()
  await page.keyboard.press('?')
  await expect(list).toBeVisible()
  await snap(page, info, 'keys', frame)
  await at('l', 10)
  await page.keyboard.press('?')
  await expect(list).toHaveCount(0)
  await expect(choice).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(speed).toHaveCount(0)
}

/** Types the player's keys in the report's field, which keeps them. */
async function typeKeysInReport({ page }: PausedFilm) {
  await openPlayerPanel(page, 'Opções')
  await page
    .getByRole('dialog', { name: 'Opções' })
    .getByRole('button', { name: 'Relatar problema' })
    .click()
  const field = page
    .getByRole('dialog', { name: 'Relatar problema' })
    .getByRole('textbox', { name: 'O que aconteceu?' })
  await field.pressSequentially('k?5m')
  await expect(field).toHaveValue('k?5m')
}

test('the player’s keys act on the film in and out of full screen, ? lists them over an open panel, and a field and the browser keep theirs (#3488)', async ({
  page,
}, info) => {
  const film = await pausedFilm(page)
  const { frame, media, at } = film
  const list = keyList(page)
  await pressFilmKeys(film)

  const whole = () => page.evaluate(() => Boolean(document.fullscreenElement))
  await page.keyboard.press('f')
  await expect.poll(whole).toBe(true)
  await pressFilmKeys(film)
  await page.keyboard.press('?')
  await expect(list).toBeVisible()
  await expect(list.getByText('Avançar 10 segundos')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  await expect(frame).toBeFocused()
  await page.keyboard.press('f')
  await expect.poll(whole).toBe(false)

  await listKeysOverPanel(film, info)

  // The browser's: a digit with Alt changes its tab, with Control its zoom.
  await frame.focus()
  for (const key of ['Alt+5', 'Control+5', 'Control+k', 'Alt+ArrowUp'])
    await page.keyboard.press(key)
  expect(await media('paused')).toBe(true)
  await at('ArrowRight', 20)

  await typeKeysInReport(film)
  await expect(list).toHaveCount(0)
  expect(await media('muted')).toBe(false)
  expect(await media('currentTime')).toBeCloseTo(20, 0)
})

test('keyboard and mouse expand the player when native fullscreen is denied', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.addInitScript(() => {
    HTMLElement.prototype.requestFullscreen = () =>
      Promise.reject(new Error('Denied'))
  })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  const frame = page.locator('[data-player]')
  const original = await video.boundingBox()
  await frame
    .getByRole('button', { name: 'Tela cheia', exact: true })
    .press('f')
  const viewport = { x: 0, y: 0, ...page.viewportSize() }
  await expect.poll(() => video.boundingBox()).toEqual(viewport)
  await frame.getByRole('button', { name: 'Voltar', exact: true }).click()
  await expect
    .poll(async () => (await video.boundingBox())?.height)
    .toEqual(original?.height)
  await frame.dblclick()
  await expect.poll(() => video.boundingBox()).toEqual(viewport)
})

test('portrait browser bar resize preserves explicit fullscreen @layout', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.setViewportSize({ width: 390, height: 720 })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await startFilm(page, start)
  await page.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(
    page.getByRole('button', { name: 'Sair da tela cheia' }),
  ).toBeVisible()
  await expect.poll(() => inFullscreen(page)).toBe(true)
})
