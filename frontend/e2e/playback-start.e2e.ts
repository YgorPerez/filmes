// What happens from the tap to the first frame: the sources, the Termos, the loading screen and its game.
import {
  expectApart,
  holdResolver,
  shownSubtitle,
  startTheCut,
  watchForGaps,
  openPlayerPanel,
  playerChoices,
  wholePlayer,
} from './playback-support'
import {
  expectTone,
  GERMAN as SECOND_TRACK_TONE,
  listen,
} from './embedded-audio-support'
import { GOOGLE_PORT } from './servers'
import type { Locator, Page, TestInfo } from '@playwright/test'
import { personView } from '@filmes/engine'
import {
  brunoLovesHelena,
  engineRun,
  expect,
  loginAsBruno,
  playbackTermsOf,
  reactHydrated,
  snap,
  test,
} from './support'
import {
  CUT_PROMPT,
  SOURCE_DETAILS,
  START,
  audioGroup,
  choosePlaying,
  describedSources,
  expectPlaying,
  holdClock,
  isolateEpisodePosition,
  openSources,
  openTechnical,
  pauseWithSubtitles,
  startFilm,
  subtitlesPanel,
  switchSource,
} from './playback-steps'

test.describe.configure({ mode: 'default' })
test.beforeEach(({ isMobile }, info) =>
  test.skip(
    Boolean(isMobile) && !info.tags.includes('@layout'),
    'The two projects share Bruno’s saved positions and viewings',
  ),
)

test(
  'Assistir filme keeps pan and pinch and opens once on tap',
  { tag: '@layout' },
  async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Native touch gestures need a mobile viewport')
    await loginAsBruno(page)
    await page.goto('/filme/tt9000101')
    const play = page.getByRole('button', {
      name: 'Assistir filme',
      exact: true,
    })
    await reactHydrated(play)
    await expect(play).toHaveCSS('touch-action', 'manipulation')
    const answer = await holdResolver(page)
    let requests = 0
    page.on('request', (request) => {
      if (request.url().endsWith('/api/tv/resolver')) requests++
    })
    const clicks = await play.evaluateHandle((button) => {
      const count = { clicks: 0 }
      button.addEventListener('click', () => {
        count.clicks++
      })
      return count
    })
    const touch = await page.context().newCDPSession(page)
    const gesture = async (steps: { x: number; y: number }[][]) => {
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: steps[0],
      })
      await expect(play).toBeVisible()
      for (const touchPoints of steps.slice(1))
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints,
        })
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
    }
    const center = async () => {
      await play.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      const box = (await play.boundingBox())!
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const from = await center()
    const top = await page.evaluate(() => scrollY)
    await gesture([0, 30, 60, 90].map((dy) => [{ x: from.x, y: from.y - dy }]))
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top)
    const { x, y } = await center()
    await gesture(
      [30, 50, 70, 90].map((dx) => [
        { x: x - dx, y },
        { x: x + dx, y },
      ]),
    )
    await expect
      .poll(() => page.evaluate(() => window.visualViewport!.scale))
      .toBeGreaterThan(1)
    expect((await clicks.jsonValue()).clicks).toBe(0)
    expect(requests).toBe(0)
    await touch.send('Emulation.resetPageScaleFactor')
    await touch.detach()
    await play.tap()
    await expect(
      page.getByRole('status').filter({ hasText: 'Procurando fonte' }),
    ).toBeVisible()
    expect((await clicks.jsonValue()).clicks).toBe(1)
    await expect.poll(() => requests).toBe(1)
    answer()
  },
)

test(
  'show controls precede the fold and choosing leaves playback idle',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?tipo=serie')
    const poster = page.getByRole('link', { name: 'Estação Norte (2015)' })
    await reactHydrated(poster)
    await poster.click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('list', { name: 'Temporada 1' })).toBeVisible()
    await snap(page, info, 'show-sheet')
    await expect(
      sheet.getByRole('button', { name: 'Assistir T1E2' }),
    ).toBeInViewport()
    await expect(
      sheet.getByRole('button', { name: 'Escolher episódio' }),
    ).toBeInViewport()
    await sheet.getByRole('link', { name: 'Abrir página' }).click()
    await expect(page).toHaveURL(/\/serie\/tt9050703$/u)
    await snap(page, info, 'show-page')
    const choose = page.getByRole('button', { name: 'Escolher episódio' })
    await expect(choose).toBeInViewport()
    await expect(
      page.getByRole('button', { name: 'Assistir T1E2' }),
    ).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Assistir T1E2' })).toHaveCSS(
      'touch-action',
      'auto',
    )
    await choose.press('Enter')
    await expect(page.getByRole('region', { name: 'Temporadas' })).toBeFocused()
    await expect(page.locator('video')).toHaveCount(0)
  },
)

async function startPersonalFilm(page: Page, start: Locator) {
  const resolver = page.waitForRequest('**/api/tv/resolver')
  const read = page.waitForResponse('**/api/tv/posicao')
  await page.route('/api/tv/assistida', (route) => route.abort(), { times: 1 })
  const completion = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/tv/posicao') &&
      response.request().postDataJSON().position === 0,
  )
  await start.click()
  const personal = {
    household: 'casa-do-bruno',
    film: 'tt9000102',
    person: 'bruno',
  }
  expect((await resolver).postDataJSON().attendees).toEqual(['bruno'])
  const initial = await read
  expect(initial.request().postDataJSON()).toEqual(personal)
  const { revisions } = await initial.json()
  expect(revisions).toEqual([expect.any(Number)])
  return { personal, revisions, completion }
}

/** Completion must invalidate a delayed first pause even if history is
 * offline. */
async function finishFilm(
  video: Locator,
  {
    personal,
    revisions,
    completion,
  }: Awaited<ReturnType<typeof startPersonalFilm>>,
) {
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = v.duration
  })
  expect((await completion).request().postDataJSON()).toEqual({
    ...personal,
    position: 0,
    revisions,
    checkpoint: expect.any(String),
    // The length it played, for the bar on its card (#1973).
    duration: 60000,
  })
  const completed = await (await completion).json()
  expect(completed).toMatchObject({
    position: 0,
    revisions: [revisions[0] + 1],
  })
  return completed
}

test('a personal Conta can start a film from the server-rendered ficha', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const response = await page.goto('/filme/tt9000102')
  await snap(page, info, 'ficha')
  const html = await response!.text()
  const label = /Assistir filme|Continuar de \d+:\d{2}/
  expect(html).toMatch(label)
  expect(html).not.toContain('fixture.webm')
  const start = page.getByRole('button', { name: label })
  await reactHydrated(start)
  const started = await startPersonalFilm(page, start)
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await snap(page, info, 'playing', video)
  await snap(page, info, 'player-page')
  const completed = await finishFilm(video, started)
  const film = 'tt9000102'
  const pause = await page.request.post('/api/tv/posicao', {
    headers: { origin: new URL(page.url()).origin },
    data: {
      household: 'casa-do-bruno',
      film,
      person: 'bruno',
      position: 18000,
      revisions: completed.revisions,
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

test('the first play asks the Termos de reprodução: Agora não plays nothing, Aceito plays the same film', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  playbackTermsOf('bruno', null)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de \d+:\d{2})$/,
  })
  await reactHydrated(start)
  await start.click()
  const terms = page.getByRole('dialog', { name: 'Antes de assistir' })
  await expect(terms).toContainText('só o que você tem direito de assistir')
  await snap(page, info, 'playback-terms')
  await terms.getByRole('button', { name: 'Agora não' }).click()
  await expect(terms).toBeHidden()
  await expect(page.locator('video')).toHaveCount(0)

  await start.click()
  await terms.getByRole('button', { name: 'Aceito' }).click()
  await expect(terms).toBeHidden()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
})

test.describe('navigation during playback', () => {
  test.use({ serviceWorkers: 'block' })
  test('a page that does not open behind the video never stops it @layout', async ({
    page,
  }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?q=farol&ordem=nota')
    const explore = page.url()
    const poster = page.getByRole('link', { name: 'O Farol de Areia (2012)' })
    await reactHydrated(poster)
    await poster.click()
    const sheet = page.getByRole('dialog')
    await sheet
      .getByRole('button', { name: /^(Assistir filme|Continuar de)/ })
      .click()
    const video = sheet.getByLabel('Reprodução do filme')
    const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
    await expect.poll(time).toBeGreaterThan(0)
    const origin = page.url()
    const release = Promise.withResolvers<void>()
    await page.clock.install()
    await page.route('**/_serverFn/**', async (route) => {
      await release.promise
      await route.continue()
    })
    try {
      const started = await time()
      const request = page.waitForRequest('**/_serverFn/**')
      await sheet
        .getByRole('link', { name: 'Helena Prado' })
        .first()
        .click({ timeout: 4000 })
      await request
      // Slow: nothing is said, and the film goes on.
      const line = sheet.getByRole('alert')
      await page.clock.fastForward(9000)
      await expect(line).toHaveCount(0)
      await expect.poll(time).toBeGreaterThan(started)
      // At the limit the page is dropped, with one line.
      const before = await time()
      await page.clock.fastForward(1000)
      await expect(line).toHaveText('A página não abriu.')
      await expect(page).toHaveURL(origin)
      await snap(page, info, 'playing-page-dropped')
      await expect.poll(time).toBeGreaterThan(before)
      await page.clock.fastForward(6000)
      await expect(line).toHaveCount(0)
    } finally {
      release.resolve()
    }
    await page.goBack()
    await expect(page).toHaveURL(explore)
    await expect(sheet).toHaveCount(0)
  })
})

test('a search link opens the ficha and a failed source advances to the next authorized clip', async ({
  page,
}) => {
  await brunoLovesHelena()
  await loginAsBruno(page)
  await page.goto('/explorar?q=farol')
  const film = page.getByRole('link', { name: 'O Farol de Areia (2012)' })
  await expect(film).toHaveAttribute('href', '/filme/tt9000101')
  await reactHydrated(film)
  await film.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('#por-que')).toBeVisible()
  // The phone layout test may already have paused this film for Bruno.
  const start = dialog.getByRole('button', {
    name: /^(Assistir filme|Continuar de \d+:\d{2})$/,
  })
  await reactHydrated(start)
  await page.route('**/fixture.webm', (route) =>
    route.fulfill({ status: 200, contentType: 'video/webm', body: 'broken' }),
  )
  const attempts: number[] = []
  const times: number[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/resolver')) {
      times.push(performance.now())
      attempts.push((request.postDataJSON() as { from?: number }).from ?? 0)
    }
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
  console.log(
    'Resolver request interval (ms)',
    Math.round(times[1]! - times[0]!),
  )
  // Detalhes says the source was swapped on its own (#2052).
  await expect(
    (await openTechnical(page)).getByText(
      'no lugar de uma fonte que não abriu',
    ),
  ).toBeVisible()
})

test('switching sources keeps a paused film, its subtitles and one viewing', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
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
  const video = await startFilm(page, start)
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
  await switchSource(page, () =>
    snap(page, info, 'choices', video.locator('..')),
  )
  await choosePlaying(page)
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

/** Qualidade › Ver todas as fontes, its resolution groups in order, and their radios. */
async function sourceGroups(page: Page) {
  const panel = await openSources(page)
  const groups = panel.getByRole('group')
  await expect(groups.nth(0)).toHaveAccessibleName('4K')
  await expect(groups.nth(1)).toHaveAccessibleName('1080p')
  return {
    panel,
    best: groups.nth(1).getByRole('radio'),
    uhd: groups.nth(0).getByRole('radio'),
  }
}

test('Ver todas as fontes groups the sources by resolution and says what each one is', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await describedSources(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 56
  })
  const tracks = await subtitlesPanel(page)
  await expect(
    tracks.getByText('Nenhuma legenda disponível nesta fonte.'),
  ).toBeVisible()
  await expect(
    tracks.getByRole('button', { name: /^(Legenda fora|Aparência)/ }),
  ).toHaveCount(0)
  await tracks.getByRole('button', { name: 'Fechar' }).click()
  const { panel, best, uhd } = await sourceGroups(page)
  await snap(page, info, 'sources', video.locator('..'))
  await expect(best).toBeChecked()
  await expect(best).toHaveAccessibleName(
    '1080p, 2,8 GB, áudio em inglês e português, 5.1, recomendada, em reprodução',
  )
  // The number, codec, addons and release name are only in Detalhes (#3645).
  await expect(panel).not.toContainText(
    /Fonte 1|H\.264|Torrentio|CINEFAROL|HEVC/,
  )
  await expect(uhd).toHaveAccessibleName(
    '4K, Dolby Vision, 88,6 GB, áudio em inglês e português, 7.1',
  )
  await uhd.click()
  // The switch is told over the picture (#2097).
  await expect(
    page.getByRole('status').filter({
      hasText:
        'Tocando: Fonte 2 · 4K · HEVC · DV · 88,6 GB · Torrentio + MediaFusion',
    }),
  ).toBeVisible()
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => v.paused && v.currentTime),
    )
    .toBe(56)
  await expect((await sourceGroups(page)).uhd).toBeChecked()
  await expectPlaying(page, {
    Fonte: ['Fonte 2'],
    Arquivo: [SOURCE_DETAILS[1].release],
    'Add-ons': ['Torrentio + MediaFusion'],
    Vídeo: ['HEVC · DV · HDR10'],
    Idiomas: ['Inglês e português'],
    Legenda: ['Sem legendas'],
  })
  await expect(
    page.getByRole('region', { name: 'Em reprodução' }),
  ).toContainText('4K, Dolby Vision, 88,6 GB, áudio em inglês e português, 7.1')
})

/** The fixture's sources as one in English and one dubbed, neither with
 * tracks the browser can switch (#2049). */
const AUDIO_DETAILS = [
  { next: 1, resolution: 1080, codec: 'H.264', audio: ['en'], channels: '5.1' },
  { next: 2, resolution: 720, codec: 'H.264', audio: ['pt-BR'] },
]

test('without tracks to switch, Áudio names the source’s audio and plays another source with the chosen one at the same time and subtitle', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await describedSources(page, AUDIO_DETAILS)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await pauseWithSubtitles(video)
  const audio = await audioGroup(page)
  await expect(audio.getByRole('radio', { name: /^Inglês$/ })).toBeChecked()
  await snap(page, info, 'audio-sources', video.locator('..'))
  await audio.getByRole('radio', { name: 'Português (original)' }).click()
  // Both sources are paused at 56 s. Wait for the new one before adding its tracks.
  await choosePlaying(page)
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => v.paused && v.currentTime),
    )
    .toBe(56)
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
  const switched = await audioGroup(page)
  await expect(
    switched.getByRole('radio', { name: 'Português (original)' }),
  ).toBeChecked()
  await expect(switched.getByRole('radio', { name: /^Inglês$/ })).toBeVisible()
})

/** Paused, the controls fade too, and about 5 s after the last move the
 * pause screen says what is playing (#2050), on a gradient from the left
 * that leaves the frame in sight; any move puts the controls back. */
async function pauseScreen(
  page: Page,
  info: TestInfo,
  video: Locator,
  shown: () => Promise<string>,
) {
  const box = (await video.boundingBox())!
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const watching = page.getByRole('region', { name: 'Você está assistindo' })
  await expect(watching).toHaveCount(0)
  await page.clock.runFor(3500)
  await expect.poll(shown).toBe('0')
  await expect(watching).toHaveCount(0)
  await page.clock.runFor(1600)
  await expect(watching).toBeVisible()
  await expect(watching.getByText('O Farol de Areia')).toBeVisible()
  await expect(
    watching.getByText('Helena Prado', { exact: true }),
  ).toBeVisible()
  // Her strongest Evidência, in the ficha's words (#2052).
  await expect(
    watching.getByText(/^disse .adoro Helena Prado.; dirigido por/),
  ).toBeVisible()
  await expect(watching.getByRole('img', { name: /livre/i })).toBeVisible()
  const cover = (await watching.boundingBox())!
  expect(cover.width).toBeLessThan(box.width * 0.75)
  await snap(page, info, 'paused', video.locator('..'))
  // Any move puts the controls back in its place.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 20)
  await expect(watching).toHaveCount(0)
  await expect.poll(shown).toBe('1')
}

const CUT_HINT = 'Toque para jogar'

/** Acertar o corte (#2721) waits for a tap (#3181): its hint comes after five
 * seconds, the tap that starts it is not scored, and Space marks a cut. */
async function cutGame(page: Page, info: TestInfo) {
  const hint = page.getByRole('button', { name: CUT_HINT })
  const game = page.getByText(CUT_PROMPT)
  await expect(page.getByRole('progressbar')).toBeVisible()
  await snap(page, info, 'loading', page.locator('[data-cut-area]'))
  await page.clock.runFor(3000)
  await expect(hint).toHaveCount(0)
  await expect(game).toHaveCount(0)
  await page.clock.runFor(2500)
  await expect(hint).toBeVisible()
  await snap(page, info, 'loading-hint', page.locator('[data-cut-area]'))
  await page.getByText('O Farol de Areia').last().click()
  await expect(game).toBeVisible()
  await expect(hint).toHaveCount(0)
  await expect(page.getByText(/Sequência/)).toHaveCount(0)
  await snap(page, info, 'loading-game', page.locator('[data-cut-area]'))
  await page.keyboard.press('Space')
  await expect(
    page.getByText(/^(Acertou|Errou)! · Sequência \d+ · Recorde \d+$/),
  ).toBeVisible()
}

/** Opens the film with its source held, so the loading screen stays. */
async function heldLoading(page: Page) {
  await page.clock.install()
  await loginAsBruno(page)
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
  return answer
}

test('Space starts the game of the loading screen, and it goes on when the source arrives', async ({
  page,
}) => {
  const answer = await heldLoading(page)
  const media = Promise.withResolvers<void>()
  await page.route('**/fixture.webm*', async (route) => {
    await media.promise
    await route.continue()
  })
  // Space belongs to the game only when no control owns the key.
  await page.locator('[data-cut-area] [aria-live="polite"]').evaluate(() => {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur()
  })
  await page.keyboard.press('Space')
  await expect(page.getByText(CUT_PROMPT)).toBeVisible()
  answer()
  await expect(
    page.getByRole('status').filter({ hasText: 'Conectando' }),
  ).toBeVisible()
  await expect(page.getByText(CUT_PROMPT)).toBeVisible()
  media.resolve()
  await expect(page.getByText(CUT_PROMPT)).toHaveCount(0)
})

/** The small player has one for them all (#3654). */
const openingButtons = async (page: Page) =>
  [
    /^Fechar o player$/,
    /^Tela cheia$/,
    ...((await playerChoices(page).isVisible())
      ? [/^Qualidade, voz e legenda$/]
      : [/^Detalhes$/, /^Qualidade: /, /^Voz$/, /^Legenda$/]),
  ].map((name) => page.locator('[data-player]').getByRole('button', { name }))

/** Where each button of the loading screen, or of the player, is in the
 * picture: a phone's sheet scrolls the page. */
async function buttonPlaces(page: Page) {
  const buttons = await openingButtons(page)
  let places: number[][] = []
  await expect
    .poll(async () => {
      const measured = await Promise.all(
        buttons.map((opener) =>
          opener.evaluate((button) => {
            // The player can replace the loading screen after the locator resolves.
            if (!button.isConnected) return null
            const frame = button
              .closest('[data-theme]')!
              .getBoundingClientRect()
            const { x, y } = button.getBoundingClientRect()
            return [Math.round(x - frame.x), Math.round(y - frame.y)]
          }),
        ),
      )
      places = measured.filter((place) => place !== null)
      return places.length
    })
    .toBe(buttons.length)
  return places
}

test('the player’s buttons answer while the title opens and stay in place as the film shows @layout', async ({
  page,
}, info) => {
  const answer = await heldLoading(page)
  const media = Promise.withResolvers<void>()
  await page.route('**/fixture.webm*', async (route) => {
    await media.promise
    await route.continue()
  })
  const area = page.locator('[data-cut-area]')
  await snap(page, info, 'opening', area.locator('..'))
  const before = await buttonPlaces(page)
  answer()
  await expect(
    page.getByRole('status').filter({ hasText: 'Conectando' }),
  ).toBeVisible()
  await openPlayerPanel(page, 'Legenda')
  const panel = page.getByRole('dialog', { name: 'Legenda', exact: true })
  await panel.getByRole('radio', { name: 'Desligada' }).check()
  await snap(page, info, 'opening-subtitles')
  media.resolve()
  // The film shows, and the same panel has its file's subtitles.
  await expect(area).toHaveCount(0)
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('radio', { name: 'Desligada' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Fechar' }).click()
  expect(await buttonPlaces(page)).toEqual(before)

  // An upright phone has Detalhes in full screen alone.
  await wholePlayer(page)
  await page.getByRole('button', { name: 'Detalhes', exact: true }).click()
  await expect(
    page
      .getByRole('dialog', { name: 'Detalhes' })
      .getByRole('region', { name: 'Em reprodução' }),
  ).toBeVisible()
  await snap(page, info, 'details')
})

test('the × of the loading screen gives up the search and goes back to the title page (#3780) @layout', async ({
  page,
}) => {
  const answer = await heldLoading(page)
  const dropped = page.waitForEvent('requestfailed', (request) =>
    request.url().endsWith('/resolver'),
  )
  await page
    .locator('[data-player]')
    .getByRole('button', { name: 'Fechar o player' })
    .click()
  await dropped
  await expect(page.locator('[data-player]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: START })).toBeVisible()
  await expect(page).toHaveURL(/\/filme\/tt9000101/)
  answer()
})

test('beside an open panel the loading screen keeps its title, its step and the game whole (#3780) @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'The phone’s side panel')
  await page.setViewportSize({ width: 640, height: 360 })
  const answer = await heldLoading(page)
  const frame = page.locator('[data-player]')
  await frame.getByRole('button', { name: 'Tela cheia' }).click()
  await startTheCut(page)
  const area = page.locator('[data-cut-area]')
  for (const name of ['Legenda', 'Voz', 'Qualidade'] as const) {
    await openPlayerPanel(page, name)
    const panel = page.getByRole('dialog', { name, exact: true })
    await snap(page, info, 'loading-beside-' + name, frame)
    const { x } = (await panel.boundingBox())!
    for (const part of [
      area.getByText('O Farol de Areia'),
      area.getByRole('status'),
      area.getByText(CUT_PROMPT),
      area.locator('[data-cut-marker]').locator('..'),
    ]) {
      const box = (await part.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(x)
      expect(
        await part.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      ).toBe(true)
    }
    await expectApart(frame)
    await panel.getByRole('button', { name: 'Fechar' }).click()
  }
  answer()
})

test('reduced motion has no game and no hint', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const answer = await heldLoading(page)
  await page.clock.runFor(6000)
  await expect(page.getByRole('button', { name: CUT_HINT })).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(page.getByText(CUT_PROMPT)).toHaveCount(0)
  answer()
})

test('the player says the real step while loading, fades its controls after 5 s and walks them by keyboard', async ({
  page,
}, info) => {
  await page.clock.install()
  await brunoLovesHelena()
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const answer = await holdResolver(page)
  await start.click()
  const step = page.getByRole('status').filter({ hasText: 'Procurando fonte' })
  await expect(step).toBeVisible()
  await cutGame(page, info)
  await expect(step).toBeVisible()
  answer()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await expect(step).toHaveCount(0)
  await holdClock(page)
  const row = page.getByRole('group', { name: 'Controles' })
  const tracks = row.getByRole('button', { name: 'Legenda', exact: true })
  await tracks.focus()
  await page.keyboard.press('ArrowRight')
  await expect(row.getByRole('button', { name: 'Velocidade' })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('slider').first()).toBeFocused()
  await snap(page, info, 'controls', video.locator('..'))
  const shown = () =>
    row.evaluate(
      (element) =>
        getComputedStyle(element.parentElement!.parentElement!).opacity,
    )
  await expect.poll(shown).toBe('1')
  await page.clock.runFor(4500)
  await expect.poll(shown).toBe('1')
  await page.clock.runFor(1000)
  await expect.poll(shown).toBe('0')
  await snap(page, info, 'faded', video.locator('..'))
  const box = (await video.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2)
  await expect.poll(shown).toBe('1')
  await page.clock.runFor(2500)
  await expect.poll(shown).toBe('1')
  await pauseScreen(page, info, video, shown)
})

/** Two files whose resolver answer and whose bytes the test lets go, one by
 * one, and the player's own chunk, held too. The first file is broken. */
async function heldPlay(page: Page) {
  const gate = () => Promise.withResolvers<void>()
  const gates = {
    chunk: gate(),
    find: [gate(), gate()],
    file: [gate(), gate()],
  }
  await isolateEpisodePosition(page)
  await page.route(/\/assets\/finder-player-[^/]*\.js$/u, async (route) => {
    await gates.chunk.promise
    await route.continue()
  })
  await page.route('**/api/tv/resolver', async (route) => {
    const { failedFiles = [] } = route.request().postDataJSON() as {
      failedFiles?: string[]
    }
    const at = failedFiles.length ? 1 : 0
    await gates.find[at]!.promise
    await route
      .fulfill({
        json: {
          next: at + 1,
          fileId: 'file-' + at,
          remaining: 1 - at,
          sources: [1, 2],
          url: `http://localhost:${GOOGLE_PORT}/fixture.webm?file=${at}`,
        },
      })
      .catch(() => {})
  })
  await page.route(/fixture\.webm\?file=/u, async (route) => {
    const at = Number(new URL(route.request().url()).searchParams.get('file'))
    await gates.file[at]!.promise
    await (
      at
        ? route.continue()
        : route.fulfill({ contentType: 'video/webm', body: 'broken' })
    ).catch(() => {})
  })
  return gates
}

/** Opens a film nobody has a saved place in and taps play. */
async function tapPlay(page: Page) {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', { name: START })
  await reactHydrated(start)
  await start.click()
}

/** Marks the cut as the marker crosses the target. */
async function hitTheCut(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const look = () => {
          const marker =
            document.querySelector<HTMLElement>('[data-cut-marker]')
          const at = marker
            ? Number(getComputedStyle(marker).getPropertyValue('--cut'))
            : NaN
          if (!(Math.abs(at - 0.5) <= 0.04)) return requestAnimationFrame(look)
          window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }))
          return resolve()
        }
        look()
      }),
  )
}

test.describe('the game until the first frame (#3237)', () => {
  // The worker would answer for the held files.
  test.use({ serviceWorkers: 'block' })

  // The small player of an upright phone has no game (#3654).
  test.beforeEach(async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 844, height: 390 })
  })

  test('one game, with its streak, from the tap through the source found and a failed one @layout', async ({
    page,
  }, info) => {
    const held = await heldPlay(page)
    await tapPlay(page)
    const area = page.locator('[data-cut-area]')
    await expect(area).toContainText('Procurando fonte')
    await startTheCut(page)
    const gaps = await watchForGaps(page)
    await hitTheCut(page)
    const streak = area.getByText('Acertou! · Sequência 1 · Recorde 1')
    await expect(streak).toBeVisible()
    await snap(page, info, 'game-chunk', area)

    held.chunk.resolve()
    held.find[0]!.resolve()
    const video = page.getByLabel('Reprodução do filme')
    await expect(video).toHaveAttribute('src', /file=0/)
    await expect(area).toContainText('Conectando')
    await expect(streak).toBeVisible()
    await snap(page, info, 'game-connecting', area)

    held.file[0]!.resolve()
    await expect(
      area.getByRole('button', { name: 'Cancelar', exact: true }),
    ).toBeVisible()
    await expect(streak).toBeVisible()
    await snap(page, info, 'game-next-source', area)

    held.find[1]!.resolve()
    await expect(video).toHaveAttribute('src', /file=1/)
    await expect(streak).toBeVisible()
    expect(await gaps()).toBe(0)

    held.file[1]!.resolve()
    await expect(area).toHaveCount(0)
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0)
  })

  for (const way of ['cancel', 'failure'] as const)
    test(`a ${way} takes the game away, and the next play has a new one @layout`, async ({
      page,
    }) => {
      const held = await heldPlay(page)
      held.chunk.resolve()
      held.find[0]!.resolve()
      held.file[0]!.resolve()
      await tapPlay(page)
      const area = page.locator('[data-cut-area]')
      const cancel = area.getByRole('button', { name: 'Cancelar', exact: true })
      await expect(cancel).toBeVisible()
      await startTheCut(page)
      await hitTheCut(page)
      await expect(area.getByText(/Sequência 1/)).toBeVisible()
      if (way === 'cancel') await cancel.click()
      else {
        // The second file does not play either.
        await page.route(/fixture\.webm\?file=/u, (route) =>
          route.fulfill({ contentType: 'video/webm', body: 'broken' }),
        )
        held.find[1]!.resolve()
      }
      await expect(area).toHaveCount(0)
      await page.unroute('**/api/tv/resolver')
      const again = await holdResolver(page)
      await page
        .getByRole('button', {
          name: /^(Assistir filme|Continuar de .*|Tentar novamente)$/u,
        })
        .click()
      await startTheCut(page)
      await expect(area.getByText(CUT_PROMPT)).toBeVisible()
      again()
    })

  /** A browser that has the first seconds and no frame yet; `refuses`, one
   * that also wants a tap before it plays. */
  async function withoutFrame(page: Page, refuses: boolean) {
    await page.addInitScript((refuses) => {
      const media = HTMLMediaElement.prototype
      const ready = Object.getOwnPropertyDescriptor(media, 'readyState')!
      const play = Reflect.get(media, 'play') as () => Promise<void>
      const hold = { frame: true, play: refuses }
      Object.assign(window, { hold })
      Object.defineProperty(media, 'readyState', {
        get(this: HTMLMediaElement) {
          const now = ready.get!.call(this) as number
          return hold.frame ? Math.min(1, now) : now
        },
      })
      media.play = function (this: HTMLMediaElement) {
        return hold.play
          ? Promise.reject(new DOMException('No', 'NotAllowedError'))
          : play.call(this)
      }
    }, refuses)
    /** The browser says what it has, then lets it go. */
    return {
      hears: (event: string) =>
        page.locator('video').evaluate((v, event) => {
          v.dispatchEvent(new Event(event))
        }, event),
      release: () =>
        page.locator('video').evaluate((v) => {
          Object.assign((window as unknown as { hold: object }).hold, {
            frame: false,
            play: false,
          })
          v.dispatchEvent(new Event('loadeddata'))
        }),
    }
  }

  async function open(page: Page) {
    const held = await heldPlay(page)
    held.chunk.resolve()
    held.find[0]!.resolve()
    await page.route(/fixture\.webm\?file=/u, (route) => route.continue())
    await tapPlay(page)
    const video = page.getByLabel('Reprodução do filme')
    await expect
      .poll(() =>
        video.evaluate(
          ({ buffered }: HTMLVideoElement) =>
            buffered.length > 0 && buffered.end(0) > 10,
        ),
      )
      .toBe(true)
    return video
  }

  test('buffered seconds and a suspend do not end the game before the frame @layout', async ({
    page,
  }) => {
    const browser = await withoutFrame(page, false)
    await open(page)
    const area = page.locator('[data-cut-area]')
    await startTheCut(page)
    await browser.hears('progress')
    await browser.hears('suspend')
    await expect(area.locator('[data-cut-marker]')).toBeVisible()
    await browser.release()
    await expect(area).toHaveCount(0)
  })

  test('a refused autoplay leaves Play in reach @layout', async ({ page }) => {
    const browser = await withoutFrame(page, true)
    const video = await open(page)
    await browser.hears('suspend')
    await expect(page.locator('[data-cut-area]')).toHaveCount(0)
    await browser.release()
    const play = page.getByRole('button', { name: 'Reproduzir', exact: true })
    await play.filter({ visible: true }).first().click()
    await expect(video).toHaveJSProperty('paused', false)
  })
})

/** The fixture uses the second clip's 880 Hz tone for Portuguese, the
 * original here. A track number alone cannot tell us what played. */
async function expectOriginalPlaying(page: Page, video: Locator) {
  await listen(video)
  await expectTone(page, SECOND_TRACK_TONE)
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  const heardAt = await time()
  await expect.poll(time).toBeGreaterThan(heardAt + 0.5)
}

/** Two Real-Debrid links that play in Portuguese only converted, and whose
 * converted film the test lets go or takes away, each for itself. */
async function twoConversions(page: Page) {
  const gate = () => Promise.withResolvers<'film' | 'none'>()
  const film = [gate(), gate()]
  const asked: number[] = []
  /** The files whose request for film the page gave up on. */
  const leftBehind: number[] = []
  const timings: { route: string; stages: Record<string, number> }[] = []
  const at = (url: string) => Number(/converted-(\d)/u.exec(url)?.[1])
  await isolateEpisodePosition(page)
  const sourceDetails = ['a', 'b'].map((id, index) => ({
    next: index + 1,
    fileId: id.repeat(64),
    resolution: 1080,
    audio: ['en', 'pt-BR'],
  }))
  await page.route('**/api/tv/resolver', async (route) => {
    const { expectedFile } = route.request().postDataJSON() as {
      expectedFile?: string
    }
    const file = sourceDetails[expectedFile?.startsWith('b') ? 1 : 0]!
    asked.push(file.next - 1)
    await route.fulfill({
      json: {
        ...file,
        sources: [1, 2],
        sourceDetails,
        originalAudio: ['pt'],
        linkId: 'link-' + file.next,
        download: 'E2E' + file.next,
        remux: true,
        url: `http://localhost:${GOOGLE_PORT}/no-cors/audio-tracks/${file.next}.mkv`,
      },
    })
  })
  await page.route('**/api/tv/conversao', async (route) => {
    const { download } = route.request().postDataJSON() as { download: string }
    await route.fulfill({
      json: {
        url: `http://localhost:${GOOGLE_PORT}/converted-${Number(download.at(-1)) - 1}/{audio}`,
        duration: 40,
        video: 'h264',
        audio: [
          { track: 'eng1', language: 'eng', codec: 'aac', channels: 1 },
          { track: 'ger1', language: 'por', codec: 'aac', channels: 1 },
        ],
      },
    })
  })
  await page.route(/\/converted-\d\//u, async (route) => {
    const url = new URL(route.request().url())
    if ((await film[at(url.href)]!.promise) === 'none')
      return route.abort().catch(() => {})
    const [, audio] = /converted-\d\/(\w+)/u.exec(url.pathname)!
    url.pathname = `/converted/${audio}/none/aac/full.mp4`
    // The page may have left meanwhile.
    await route
      .fulfill({ response: await route.fetch({ url: url.href }) })
      .catch(() => {})
  })
  page.on('requestfailed', (request) => {
    if (/converted-\d/u.test(request.url())) leftBehind.push(at(request.url()))
  })
  await page.route('**/api/tv/desfecho', (route) => {
    const body = route.request().postDataJSON() as (typeof timings)[number]
    if ('stages' in body) timings.push(body)
    return route.fulfill({ status: 204 })
  })
  return { film, asked, leftBehind, timings }
}

test.describe('a conversion that says nothing for 2 s (#3242)', () => {
  // The small player of an upright phone has no game (#3654).
  test.beforeEach(async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 844, height: 390 })
  })

  test.use({ serviceWorkers: 'block' })

  test('the next source is prepared behind the same game, and plays when it is ready first @layout', async ({
    page,
  }) => {
    const { film, asked, leftBehind, timings } = await twoConversions(page)
    await tapPlay(page)
    const area = page.locator('[data-cut-area]')
    await expect(area).toContainText('Conectando')
    await startTheCut(page)
    const gaps = await watchForGaps(page)
    await hitTheCut(page)
    const streak = area.getByText('Acertou! · Sequência 1 · Recorde 1')
    await expect(streak).toBeVisible()
    await expect.poll(() => asked).toEqual([0, 1])
    await expect(page.locator('video')).toHaveCount(2)
    await expect(streak).toBeVisible()
    expect(await gaps()).toBe(0)

    film[1]!.resolve('film')
    const video = page.getByLabel('Reprodução do filme')
    await expect(area).toHaveCount(0)
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0)
    await expect(page.locator('video')).toHaveCount(1)
    await expectOriginalPlaying(page, video)
    // The slow one stopped asking, and the play is timed once.
    expect(leftBehind).toEqual([0])
    await expect.poll(() => timings.length).toBe(1)
    expect(timings[0]).toMatchObject({
      route: 'debrid',
      stages: {
        firstFrame: expect.any(Number),
        playerReady: expect.any(Number),
      },
    })
    film[0]!.resolve('film')
    expect(asked).toEqual([0, 1])
  })

  // The converter sends the film from the saved place on: hidden and still at
  // the start, the next source had nothing to play and was never ready.
  test('the next source plays from the saved place (#3245)', async ({
    page,
  }) => {
    const { film } = await twoConversions(page)
    await page.route('**/api/tv/posicao', (route) =>
      route.fulfill({ json: { revisions: [1], position: 20_000 } }),
    )
    const offsets: string[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (url.pathname === '/converted-1/ger1') offsets.push(url.search)
    })
    await tapPlay(page)
    await expect(page.locator('video')).toHaveCount(2)
    film[1]!.resolve('film')
    await expect(page.locator('video')).toHaveCount(1)
    await expect
      .poll(() =>
        page
          .getByLabel('Reprodução do filme')
          .evaluate((v: HTMLVideoElement) => v.currentTime),
      )
      .toBeGreaterThan(20)
    expect(offsets[0]).toBe('?t=20')
    await expectOriginalPlaying(page, page.getByLabel('Reprodução do filme'))
  })

  test('the first one keeps its place when its film comes first', async ({
    page,
  }) => {
    const { film, asked, leftBehind } = await twoConversions(page)
    await tapPlay(page)
    await expect(page.locator('video')).toHaveCount(2)
    film[0]!.resolve('film')
    await expect(page.locator('video')).toHaveCount(1)
    const video = page.getByLabel('Reprodução do filme')
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0)
    expect(leftBehind).toEqual([1])
    expect(asked).toEqual([0, 1])
  })

  test('a conversion that fails does not play the link in English while the next one prepares', async ({
    page,
  }) => {
    const { film, asked } = await twoConversions(page)
    const links: string[] = []
    page.on('request', (request) => {
      if (
        request.url().endsWith('/audio-tracks/1.mkv') ||
        (request.resourceType() === 'media' &&
          request.url().endsWith('/audio-tracks/2.mkv')) ||
        /\/converted-\d\/eng1/u.test(request.url())
      )
        links.push(request.url())
    })
    await tapPlay(page)
    await expect(page.locator('video')).toHaveCount(2)
    const video = page.getByLabel('Reprodução do filme')
    await expect(video).toHaveAttribute('data-audio-track', '2')
    film[0]!.resolve('none')
    // The page asks three times before it gives the converter up.
    await expect(video).not.toHaveAttribute('data-audio-track', {
      timeout: 10_000,
    })
    film[1]!.resolve('film')
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0)
    await expect(video).toHaveAttribute('data-audio-track', '2')
    await expectOriginalPlaying(page, video)
    expect(links).toEqual([])
    expect(asked).toEqual([0, 1])
  })
})
