import {
  browseSeason,
  clearOfControls,
  holdResolver,
  keepPositionsInPage,
  shownSubtitle,
  stubAudioTracks,
  startTheCut,
  watchForGaps,
} from './playback-support'
import { readFileSync } from 'node:fs'
import { GOOGLE_PORT } from './servers'
import type {
  BrowserContext,
  Locator,
  Page,
  Route,
  TestInfo,
} from '@playwright/test'
import {
  addHouseholdMember,
  audioProfile,
  audioProfileSet,
  createHousehold,
  listCreate,
  markEpisodes,
  editSessionAttendees,
  removeHouseholdMember,
  pairTv,
  tvPosition,
  personRate,
  personView,
  setHouseholdLogin,
  sessionTonight,
} from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  playbackTermsOf,
  ownOwner,
  reactHydrated,
  expectTouchTarget,
  sizeText,
  snap,
  test,
} from './support'

test.describe.configure({ mode: 'default' })
test.beforeEach(({ isMobile }, info) =>
  test.skip(
    Boolean(isMobile) && !info.tags.includes('@layout'),
    'The two projects share Bruno’s saved positions and viewings',
  ),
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
    await choose.press('Enter')
    await expect(page.getByRole('region', { name: 'Temporadas' })).toBeFocused()
    await expect(page.locator('video')).toHaveCount(0)
  },
)

function playbackRequests(page: Page, action: 'assistida' | 'posicao') {
  const methods: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/' + action))
      methods.push(request.method())
  })
  return methods
}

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
  await page.getByRole('button', { name: 'Detalhes', exact: true }).click()
  await expect(
    page
      .getByRole('dialog', { name: 'Detalhes' })
      .getByText('no lugar de uma fonte que não abriu'),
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

/** What the addons say of the fixture's two sources, as the server reads it
 * from their release names (#2046). */
const SOURCE_DETAILS = [
  {
    next: 1,
    resolution: 1080,
    release:
      'A.Noite.dos.Mortos.Vivos.1968.1080p.BluRay.5.1.x264.DUAL-WWW.CINEFAROL.EXAMPLE.mkv',
    codec: 'H.264',
    size: 2_995_739_771,
    audio: ['pt-BR', 'en'],
    channels: '5.1',
    addons: ['torrentio'],
  },
  {
    next: 2,
    resolution: 2160,
    release:
      'Night.of.the.Living.Dead.1968.iMAX.UHD.2160p.REMUX.HDR10.DV.MULTi.DTS-HD.7.1.ATMOS.H265-LUA',
    codec: 'HEVC',
    hdr: ['DV', 'HDR10'],
    size: 95_100_000_000,
    audio: ['en', 'pt-BR'],
    channels: '7.1',
    addons: ['torrentio', 'mediafusion'],
  },
]

/** The fixture's sources, described as the addons' would be. */
async function describedSources(
  page: Page,
  details: readonly object[] = SOURCE_DETAILS,
) {
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const json = (await response.json()) as { sources?: number[] }
    const sourceDetails = json.sources?.map((n) => details[n - 1])
    // The described files say nothing of the title's original language.
    const described = { ...json, originalAudio: undefined, sourceDetails }
    await route.fulfill({ response, json: described })
  })
}

/** Opções › Fonte, its resolution groups in order, and their radios. */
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

test('Opções › Fonte groups the sources by resolution and says what each one is', async ({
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
    tracks.getByRole('button', { name: '0,1 s depois' }),
  ).toHaveCount(0)
  await tracks.getByRole('button', { name: 'Fechar' }).click()
  const { panel, best, uhd } = await sourceGroups(page)
  await snap(page, info, 'sources', video.locator('..'))
  await expect(best).toBeChecked()
  await expect(best).toHaveAccessibleName(
    /^Fonte 1 H\.264 2,8 GB PT-BR · EN 5\.1 Torrentio.*recomendada · em reprodução$/,
  )
  await expect(panel.getByText(SOURCE_DETAILS[0].release)).toBeVisible()
  await expect(uhd).toHaveAccessibleName(
    /^Fonte 2 HEVC DV · HDR10 88,6 GB EN · PT-BR 7\.1 Torrentio \+ MediaFusion/,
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
    Fonte: [
      'Fonte 2 · 4K · HEVC · DV · HDR10 · 88,6 GB',
      'Torrentio + MediaFusion',
      SOURCE_DETAILS[1].release,
    ],
    // The browser lists no audio track: the source's own, as Voz names it (#2049).
    Voz: ['Inglês e Português 7.1'],
    Legenda: ['Sem legendas'],
  })
})

/** The fixture's sources as one in English and one dubbed, neither with
 * tracks the browser can switch (#2049). */
const AUDIO_DETAILS = [
  { next: 1, resolution: 1080, codec: 'H.264', audio: ['en'], channels: '5.1' },
  { next: 2, resolution: 720, codec: 'H.264', audio: ['pt-BR'] },
]

/** Voz' tracks. */
async function audioGroup(page: Page) {
  await page.getByRole('button', { name: 'Voz', exact: true }).click()
  return page
    .getByRole('dialog', { name: 'Voz', exact: true })
    .getByRole('group', { name: 'Voz', exact: true })
}

/** Legenda, open. */
async function subtitlesPanel(page: Page) {
  await page.getByRole('button', { name: 'Legenda', exact: true }).click()
  return page.getByRole('dialog', { name: 'Legenda', exact: true })
}

async function pauseWithSubtitles(video: Locator, position = 56) {
  await video.evaluate((v: HTMLVideoElement, time) => {
    v.pause()
    v.currentTime = time
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR').mode = 'showing'
  }, position)
  await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
}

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
  await audio.getByRole('radio', { name: /^Português$/ }).click()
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
    switched.getByRole('radio', { name: /^Português/ }),
  ).toBeChecked()
  await expect(switched.getByRole('radio', { name: /^Inglês$/ })).toBeVisible()
})

/** Detalhes (#2055), from the top bar: each line of Em reprodução, as
 * Opções, Voz and Legenda name it. */
async function expectPlaying(
  page: Page,
  facts: Record<string, (string | RegExp)[]>,
) {
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Detalhes', exact: true }).click()
  const playing = page
    .getByRole('dialog', { name: 'Detalhes' })
    .getByRole('region', { name: 'Em reprodução' })
  for (const [label, lines] of Object.entries(facts))
    await expect(
      playing
        .locator('div')
        .filter({
          has: page.getByRole('term').getByText(label, { exact: true }),
        })
        .getByRole('definition'),
    ).toHaveText(lines)
}

/** From here the page's clock moves only by runFor. The controls fade 5 s
 * after the last activity, and on a busy runner the real seconds between two
 * steps would otherwise fade them early. Pausing jumps 1 s ahead: the page's
 * clock keeps running until the call lands, and it cannot go back. */
async function holdClock(page: Page) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
}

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
    watching.getByText(/^dirigido por Helena Prado, como \d+ filmes/),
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
const CUT_PROMPT = /^Acertar o corte · Toque ou Espaço/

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

const OPENING_BUTTONS = ['Detalhes', 'Voz', 'Legenda', 'Opções']

/** Where each button of the loading screen, or of the player, is in the
 * picture: a phone's sheet scrolls the page. */
const buttonPlaces = (page: Page) =>
  Promise.all(
    OPENING_BUTTONS.map((name) =>
      page.getByRole('button', { name, exact: true }).evaluate((button) => {
        const frame = button.closest('[data-theme]')!.getBoundingClientRect()
        const { x, y } = button.getBoundingClientRect()
        return [Math.round(x - frame.x), Math.round(y - frame.y)]
      }),
    ),
  )

test('the player’s buttons answer while the title opens and stay in place as the film shows, and Ver mais detalhes goes back to its page @layout', async ({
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
  await page.getByRole('button', { name: 'Legenda', exact: true }).click()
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

  await page.getByRole('button', { name: 'Detalhes', exact: true }).click()
  await snap(page, info, 'details')
  await page
    .getByRole('dialog', { name: 'Detalhes' })
    .getByRole('button', { name: 'Ver mais detalhes' })
    .click()
  await expect(page.getByLabel('Reprodução do filme')).toHaveCount(0)
  await expect(
    page.getByRole('heading', { level: 1, name: 'O Farol de Areia' }),
  ).toBeFocused()
  await snap(page, info, 'title-page')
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
      if (request.url().endsWith('/audio-tracks/1.mkv'))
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
    expect(links).toEqual([])
    expect(asked).toEqual([0, 1])
  })
})

/** The bar (#2043): the title in the middle, Voz, Legenda, Velocidade,
 * Opções and Tela cheia on the right, Detalhes up top. */
async function expectBar(
  page: Page,
  info: TestInfo,
  row: Locator,
  video: Locator,
) {
  await expect(row.getByText('O Farol de Areia')).toBeVisible()
  const right = ['Voz', 'Legenda', 'Velocidade', 'Opções', 'Tela cheia']
  const names = await row
    .getByRole('button')
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => button.getClientRects().length > 0)
        .map((button) => button.getAttribute('aria-label')),
    )
  expect(names.slice(-right.length)).toEqual(right)
  for (const moved of ['Janela flutuante', 'Transmitir', 'Detalhes'])
    await expect(row.getByRole('button', { name: moved })).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Detalhes', exact: true }),
  ).toBeVisible()
  await snap(page, info, 'bar', video.locator('..'))
}

/** Opções (#2043): two taps to Velocidade, its value on the row, back to the
 * same row, and the keyboard down the menu, into a list and back. */
async function walkOptions(
  page: Page,
  info: TestInfo,
  row: Locator,
  video: Locator,
) {
  // Two taps to Velocidade, its value on the row, back to the same row.
  const opener = row.getByRole('button', { name: 'Opções' })
  await opener.click()
  const menu = page.getByRole('dialog', { name: 'Opções' })
  await expect(menu.getByRole('button', { name: /^Fonte/ })).toContainText(
    '48p',
  )
  // The bar moves beside the open panel: its buttons stay in reach (#2052).
  const bar = (await opener.boundingBox())!
  expect(bar.x + bar.width).toBeLessThanOrEqual((await menu.boundingBox())!.x)
  const speed = menu.getByRole('button', { name: /^Velocidade/ })
  await expect(speed).toContainText('Normal')
  await expect(
    menu.getByRole('button', { name: /^Janela flutuante/ }),
  ).toBeVisible()
  // Her preferences are one tap out of the player (#2052).
  await expect(
    menu.getByRole('link', { name: 'Você › Reprodução' }),
  ).toHaveAttribute('href', '/reproducao')
  await snap(page, info, 'options', video.locator('..'))
  await speed.click()
  const speeds = page.getByRole('dialog', { name: 'Velocidade' })
  await expect(speeds.getByRole('radio', { name: 'Normal' })).toBeFocused()
  await snap(page, info, 'options-speed', video.locator('..'))
  await speeds.getByRole('radio', { name: '1,5×' }).click()
  await expect(video).toHaveJSProperty('playbackRate', 1.5)
  await speeds.getByRole('button', { name: 'Voltar ao menu' }).click()
  await expect(speed).toBeFocused()
  await expect(speed).toContainText('1,5×')

  // The keyboard reaches every row: down the menu, right into a list, left back.
  await page.keyboard.press('ArrowUp')
  const source = menu.getByRole('button', { name: /^Fonte/ })
  await expect(source).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('button', { name: /^Qualidade/ })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowRight')
  await expect(speeds.getByRole('radio', { name: '1,5×' })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(speed).toBeFocused()
  await expect(video).toHaveJSProperty('paused', true)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(opener).toBeFocused()
  return { opener, menu, speeds }
}

test('Qualidade switches to the best source under the cap at the paused time for this film only', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000106')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await expect(video).toHaveAttribute('src', /fixture.webm$/)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 18
  })
  await page.getByRole('button', { name: 'Opções', exact: true }).click()
  await expect(video).toHaveCSS('object-fit', 'contain')
  await expect(video).toHaveCSS('background-color', 'rgb(0, 0, 0)')
  await page.getByRole('button', { name: /^Imagem.*Ajustar/ }).click()
  await page.getByRole('radio', { name: 'Preencher' }).click()
  await expect(video).toHaveCSS('object-fit', 'cover')
  await page.getByRole('button', { name: 'Voltar ao menu' }).click()
  await page.getByRole('button', { name: /^Qualidade.*Auto/ }).click()
  const request = page.waitForRequest('**/api/tv/resolver')
  // A cap, and it reads as one (#2052).
  await page.getByRole('radio', { name: 'Até 1080p' }).click()
  expect((await request).postDataJSON()).toMatchObject({
    maxResolution: 1080,
    from: 0,
  })
  await expect(video).toHaveAttribute('src', /fixture-96.webm$/)
  await expect(video).toHaveCSS('object-fit', 'cover')
  await expect(video).toHaveJSProperty('currentTime', 18)
  await expect(video).toHaveJSProperty('paused', true)
  await page.getByRole('button', { name: 'Opções', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Qualidade/ })).toContainText(
    'Até 1080p',
  )
  // Above 1080p she asks for more than a play starts with: the file that
  // played last does not come back in its place (#3240).
  await page.getByRole('button', { name: /^Qualidade/ }).click()
  const higher = page.waitForRequest('**/api/tv/resolver')
  await page.getByRole('radio', { name: 'Até 4K' }).click()
  const asked = (await higher).postDataJSON() as Record<string, unknown>
  expect(asked).toMatchObject({ maxResolution: 2160, pickedQuality: true })
  expect(asked).not.toHaveProperty('preferredFile')
  await page.goto('/reproducao')
  await expect(
    page.getByRole('combobox', { name: 'Qualidade', exact: true }),
  ).toHaveValue('0')
})

test('the bar puts the title in the middle and Opções opens a menu whose rows show their value and open their own list', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await expectInView(page, video.locator('..'), 0)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const row = page.getByRole('group', { name: 'Controles' })
  await expectBar(page, info, row, video)

  const { opener, menu, speeds } = await walkOptions(page, info, row, video)

  // The bar's Velocidade is the same list in one tap.
  await row.getByRole('button', { name: 'Velocidade' }).click()
  await speeds.getByRole('radio', { name: 'Normal' }).click()
  await expect(video).toHaveJSProperty('playbackRate', 1)
  await page.keyboard.press('Escape')

  // Janela flutuante works from Opções.
  await opener.click()
  await menu.getByRole('button', { name: /^Janela flutuante/ }).click()
  await expect
    .poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement)))
    .toBe(true)
  await page.evaluate(() => document.exitPictureInPicture())

  // On a phone, Velocidade is in Opções alone, still two taps away.
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(row.getByRole('button', { name: 'Velocidade' })).toBeHidden()
  await snap(page, info, 'bar-390', video.locator('..'))
  await opener.click()
  await snap(page, info, 'options-390', video.locator('..'))
  await menu.getByRole('button', { name: /^Velocidade/ }).click()
  await expect(speeds.getByRole('radio', { name: 'Normal' })).toBeChecked()
})

/** The color of the screen at one point, as the eye sees it. */
async function pixelAt(page: Page, x: number, y: number) {
  const clip = { x: Math.round(x), y: Math.round(y), width: 1, height: 1 }
  const png = await page.screenshot({ clip })
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const canvas = new OffscreenCanvas(1, 1)
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3)
  }, png.toString('base64'))
}

/** WCAG's contrast of white over a color. */
function contrastWithWhite(rgb: number[]) {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 1.05 / (0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05)
}

/** The page around the player looks the same playing and paused (#2950). */
async function expectPageUnchanged(page: Page, video: Locator) {
  const box = (await video.boundingBox())!
  const around = () => pixelAt(page, 4, box.y + box.height / 2)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused))
    .toBe(false)
  const playing = await around()
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await expect.poll(around).toEqual(playing)
  await expect(page.locator('[data-player]')).toHaveCSS('outline-style', 'none')
}

/** Over a white picture, the controls sit on dark bands at the top and the
 * foot, with the middle clear: Voltar, Tela cheia and the time keep WCAG's
 * 3:1 for an icon (4.5:1 for the time) (#2052). The progress is in the
 * aisle light, not the velvet. */
async function expectBands(page: Page, frame: Locator, video: Locator) {
  // The paused video's slider still needs animation frames after the seek.
  await page.clock.resume()
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.style.filter = 'brightness(0) invert(1)'
    await new Promise<void>((resolve) => {
      v.addEventListener('seeked', () => resolve(), { once: true })
      v.currentTime = v.duration / 2
    })
  })
  const box = (await frame.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const back = frame.getByRole('button', { name: 'Voltar' })
  await expect(back).toBeVisible()
  const corner = async (control: Locator) => {
    const at = (await control.boundingBox())!
    return pixelAt(page, at.x + 2, at.y + 2)
  }
  const time = (await frame
    .getByText(/^\d+:\d\d$/)
    .first()
    .boundingBox())!
  await expect
    .poll(async () => contrastWithWhite(await corner(back)))
    .toBeGreaterThanOrEqual(3)
  const fullscreen = frame.getByRole('button', { name: 'Tela cheia' })
  expect(contrastWithWhite(await corner(fullscreen))).toBeGreaterThanOrEqual(3)
  const beside = await pixelAt(page, time.x - 4, time.y + time.height / 2)
  expect(contrastWithWhite(beside)).toBeGreaterThanOrEqual(4.5)
  const middle = await pixelAt(page, box.x + 8, box.y + box.height / 2)
  expect(Math.min(...middle)).toBeGreaterThan(240)
  // Half played: the fill runs past a third of the frame.
  const row = time.y + time.height / 2
  await expect
    .poll(() => pixelAt(page, box.x + box.width / 3, row))
    .toEqual([255, 181, 71])
}

test('while the film plays the page stays as it was, and the controls keep their contrast over a white picture', async ({
  page,
}, info) => {
  await page.clock.install()
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await holdClock(page)
  await snap(page, info, 'playing', undefined)
  await expectPageUnchanged(page, video)
  const frame = video.locator('..')
  await expectBands(page, frame, video)
  await snap(page, info, 'bands-white', frame)
})

/** The whole player shows as it starts, clear of the app's bar at the
 * screen's foot (`foot` px, the phone's tabs) (#2052). */
async function expectInView(page: Page, frame: Locator, foot: number) {
  const box = (await frame.boundingBox())!
  const { height } = page.viewportSize()!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(height - foot + 1)
}

/** Every button the player shows, the bar's and the picture's, takes a
 * finger: 44 px each way (#2051). */
async function expectTargets(frame: Locator) {
  const small = await frame.getByRole('button').evaluateAll((buttons) =>
    buttons
      .filter((button) => button.getClientRects().length > 0)
      .map((button) => ({
        name: button.getAttribute('aria-label'),
        box: button.getBoundingClientRect(),
      }))
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ name }) => name),
  )
  expect(small).toEqual([])
}

/** No volume and no Velocidade on a phone's bar: speed is in Opções. */
async function expectPhoneBar(row: Locator) {
  await expect(row.getByRole('button', { name: 'Velocidade' })).toBeHidden()
  await expect(row.getByRole('slider', { name: /volume/i })).toBeHidden()
}

/** Each panel of the bar opens over the page's foot, under the picture,
 * which stays in view whole above it (#2051). */
async function expectSheets(page: Page, info: TestInfo, frame: Locator) {
  const row = page.getByRole('group', { name: 'Controles' })
  const panels: Array<[Locator, string]> = [
    [row.getByRole('button', { name: 'Opções' }), 'Opções'],
    [row.getByRole('button', { name: 'Voz', exact: true }), 'Voz'],
    [row.getByRole('button', { name: 'Legenda', exact: true }), 'Legenda'],
    [page.getByRole('button', { name: 'Detalhes', exact: true }), 'Detalhes'],
  ]
  for (const [opener, name] of panels) {
    await opener.click()
    const sheet = page.getByRole('dialog', { name, exact: true })
    await expect(sheet).toBeVisible()
    // The controls stay while a sheet is open, past their 5 s (#2052).
    await page.clock.runFor(6000)
    await expect(
      page.locator('[data-controls-bottom]').locator('..'),
    ).not.toHaveAttribute('data-idle')
    const picture = (await frame.boundingBox())!
    const box = (await sheet.boundingBox())!
    expect(picture.y).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(picture.y + picture.height - 1)
    // Down to the screen's foot, over the tabs (#2052).
    expect(box.y + box.height).toBeCloseTo(844, 0)
    expect(box.width).toBeGreaterThanOrEqual(389)
    await expectTargets(sheet)
    await snap(page, info, 'sheet-' + name, undefined)
    await sheet.getByRole('button', { name: 'Fechar' }).click()
    await expect(sheet).toHaveCount(0)
  }
}

/** In landscape and in fullscreen the panel is the side one, inside the
 * picture at its right (#2051). */
async function expectSidePanel(page: Page, info: TestInfo, frame: Locator) {
  const opener = page
    .getByRole('group', { name: 'Controles' })
    .getByRole('button', { name: 'Opções' })
  await opener.click()
  const panel = page.getByRole('dialog', { name: 'Opções' })
  const picture = (await frame.boundingBox())!
  const box = (await panel.boundingBox())!
  expect(box.x + box.width).toBeCloseTo(picture.x + picture.width, 0)
  expect(box.y).toBeCloseTo(picture.y, 0)
  // The panel's 20rem, never the whole picture.
  expect(box.width).toBeLessThanOrEqual(320)
  await snap(page, info, 'side-panel', undefined)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
}

/** A long submenu scrolls under its head: the way back and Fechar stay in
 * reach on a short screen (#2052). */
async function expectHeadStays(page: Page) {
  await page
    .getByRole('group', { name: 'Controles' })
    .getByRole('button', { name: 'Opções' })
    .click()
  await page.getByRole('button', { name: /^Aparência da legenda/ }).click()
  const panel = page.getByRole('dialog', { name: 'Aparência da legenda' })
  await panel.getByText('Personalizar', { exact: true }).click()
  await panel.evaluate((dialog) => (dialog.scrollTop = dialog.scrollHeight))
  // Measured against the panel: a click may scroll the page itself.
  const top = (await panel.boundingBox())!.y
  for (const name of ['Voltar ao menu', 'Fechar']) {
    const head = (await panel.getByRole('button', { name }).boundingBox())!
    expect(head.y).toBeGreaterThanOrEqual(top)
    expect(head.y).toBeLessThan(top + 64)
  }
  await page.keyboard.press('Escape')
}

test('on a phone the panels rise as a sheet under the picture in portrait and stay at its side in landscape and fullscreen @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'The phone’s layout')
  await loginAsBruno(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/filme/tt9000106')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await holdClock(page)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const frame = video.locator('..')
  await expectInView(page, frame, 88)
  const row = page.getByRole('group', { name: 'Controles' })
  await expectPhoneBar(row)
  await expectTargets(frame)
  await snap(page, info, 'bar-portrait', undefined)
  // The bar's six buttons fit the narrowest phone too (#2949).
  await page.setViewportSize({ width: 360, height: 780 })
  const narrow = (await frame.boundingBox())!
  for (const name of ['Voz', 'Legenda', 'Opções', 'Tela cheia']) {
    const at = (await row
      .getByRole('button', { name, exact: true })
      .boundingBox())!
    expect(at.x).toBeGreaterThanOrEqual(narrow.x)
    expect(at.x + at.width).toBeLessThanOrEqual(narrow.x + narrow.width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await expectSheets(page, info, frame)

  // Sideways, the picture fits over the tabs, and the bar is still the
  // phone's: play in the middle, no volume (#2052).
  await page.setViewportSize({ width: 844, height: 390 })
  expect((await frame.boundingBox())!.height).toBeLessThanOrEqual(390 - 88)
  await expectPhoneBar(row)
  await expect(frame.locator('[data-controls-middle]')).toBeVisible()
  await expectSidePanel(page, info, frame)
  await expectHeadStays(page)

  await row.getByRole('button', { name: 'Tela cheia' }).click()
  await expect
    .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(true)
  await expectSidePanel(page, info, frame)
})

const OTHER_PANELS = /^(Detalhes|Voz|Legenda)$/

/** Opens Opções and taps `target` outside it: the panel closes, the focus
 * is back on Opções, and the paused film hears nothing of the tap. */
async function expectOnlyCloses(
  page: Page,
  video: Locator,
  target: Locator,
  position?: { x: number; y: number },
) {
  const opener = page
    .getByRole('group', { name: 'Controles' })
    .getByRole('button', { name: 'Opções' })
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await opener.click()
  const panel = page.getByRole('dialog', { name: 'Opções' })
  await expect(panel).toBeVisible()
  const [before, url] = [await time(), page.url()]
  const box = (await target.boundingBox())!
  const x = box.x + (position?.x ?? box.width / 2)
  const y = box.y + (position?.y ?? box.height / 2)
  if (test.info().project.name === 'mobile') await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await expect(panel).toHaveCount(0)
  await expect(opener).toBeFocused()
  await expect(page.getByRole('dialog', { name: OTHER_PANELS })).toHaveCount(0)
  await expect(video).toHaveJSProperty('paused', true)
  expect(await time()).toBe(before)
  expect(await inFullscreen(page)).toBe(false)
  expect(page.url()).toBe(url)
}

test('a tap outside a side panel only closes it and gives the focus back (#2891) @layout', async ({
  page,
  isMobile,
}) => {
  await loginAsBruno(page)
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
  // The two projects share Bruno's saved positions: a film each.
  await page.goto(isMobile ? '/filme/tt9000106' : '/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const picture = video.locator('..')
  const row = page.getByRole('group', { name: 'Controles' })
  const corner = { x: 40, y: 100 }
  await expectOnlyCloses(page, video, picture, corner)
  // Sideways, the panel is at the picture's side, over the bar's buttons.
  if (isMobile) {
    await page.setViewportSize({ width: 844, height: 390 })
    await expectOnlyCloses(page, video, picture, corner)
  }
  await expectOnlyCloses(page, video, page.getByRole('slider').first())
  const controls = isMobile
    ? [
        page.getByRole('button', { name: 'Voltar', exact: true }),
        page.getByRole('button', { name: 'Detalhes', exact: true }),
      ]
    : ['Voz', 'Legenda', 'Tela cheia', 'Opções'].map((name) =>
        row.getByRole('button', { name, exact: true }),
      )
  for (const control of controls) await expectOnlyCloses(page, video, control)
  // Out of the picture too: a link of the page does not open.
  if (!isMobile)
    await expectOnlyCloses(
      page,
      video,
      page.getByRole('link', { name: 'Explorar' }).first(),
    )
  // With the panel closed, the same tap acts again.
  await row.getByRole('button', { name: 'Voz', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'Voz', exact: true }),
  ).toBeVisible()
})

const inFullscreen = (page: Page) =>
  page.evaluate(() => Boolean(document.fullscreenElement))

test('on a phone held upright a pause leaves only the controls, and turning it sideways while the film plays goes fullscreen and back @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'The phone’s layout')
  await page.clock.install()
  await loginAsBruno(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await holdClock(page)
  const watching = page.getByRole('region', { name: 'Você está assistindo' })
  const row = page.getByRole('group', { name: 'Controles' })

  // Upright, inline: a pause shows the controls and never the pause screen.
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await expect(row).toBeVisible()
  await expect(
    video.locator('..').getByRole('button', { name: 'Voltar' }),
  ).toBeVisible()
  await page.clock.runFor(6000)
  await expect(watching).toHaveCount(0)
  await snap(page, info, 'paused-upright', undefined)

  // Sideways while it plays: fullscreen, where a pause shows the screen.
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await page.setViewportSize({ width: 844, height: 390 })
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await page.clock.runFor(6000)
  await expect(watching).toBeVisible()
  await snap(page, info, 'paused-sideways', undefined)

  // Upright again: out of fullscreen.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => inFullscreen(page)).toBe(false)

  // Paused, turning it does not go fullscreen.
  await page.setViewportSize({ width: 844, height: 390 })
  await page.clock.runFor(1000)
  expect(await inFullscreen(page)).toBe(false)
  expect((await video.boundingBox())?.height).toBeLessThan(390)
})

/** A phone whose browser turns the page when it is asked to hold it sideways,
 * as Chrome does on Android; `refuses`, one that says no. */
async function stubTurning(page: Page, refuses = false) {
  const asked: string[] = []
  await page.exposeFunction('turnPhone', async (to: string) => {
    asked.push(to)
    if (refuses) return
    await page.setViewportSize(
      to === 'landscape'
        ? { width: 844, height: 390 }
        : { width: 390, height: 844 },
    )
  })
  await page.addInitScript((refuses) => {
    const { turnPhone } = window as unknown as {
      turnPhone: (to: string) => Promise<void>
    }
    Object.assign(ScreenOrientation.prototype, {
      lock: async (to: string) => {
        await turnPhone(to)
        if (refuses) throw new DOMException('No', 'NotSupportedError')
      },
      unlock: () => void turnPhone('released'),
    })
  }, refuses)
  return asked
}

/** Opens a film on an upright phone, playing. */
async function playUpright(page: Page) {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const video = await startFilm(page, await filmPage(page))
  return { video, frame: video.locator('..') }
}

test('Tela cheia turns the phone sideways and leaving lets it go; full screen by turning holds nothing @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'Only a phone turns')
  const asked = await stubTurning(page)
  const { video, frame } = await playUpright(page)

  await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => asked).toEqual(['landscape'])
  await expect
    .poll(() => video.boundingBox())
    .toEqual({ x: 0, y: 0, width: 844, height: 390 })
  expect(await inFullscreen(page)).toBe(true)
  await snap(page, info, 'fullscreen-turned', frame)
  await frame.getByRole('button', { name: 'Sair da tela cheia' }).click()
  await expect.poll(() => asked).toEqual(['landscape', 'released'])
  await expect.poll(() => inFullscreen(page)).toBe(false)
  await expect
    .poll(async () => (await video.boundingBox())?.width)
    .toBeLessThanOrEqual(390)
  await expect(video).toHaveJSProperty('paused', false)

  // The phone's own way out leaves it too, without the button.
  await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => asked.length).toBe(3)
  await page.evaluate(() => document.exitFullscreen())
  await expect.poll(() => asked.at(-1)).toBe('released')
  await expect
    .poll(async () => (await video.boundingBox())?.width)
    .toBeLessThanOrEqual(390)

  // Turned by hand, nothing is held, so turning it upright leaves.
  const before = asked.length
  await page.setViewportSize({ width: 844, height: 390 })
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => inFullscreen(page)).toBe(false)
  expect(asked).toHaveLength(before)
})

test('a phone that refuses to turn still goes to full screen, and nothing else changes @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'Only a phone turns')
  const asked = await stubTurning(page, true)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const { video, frame } = await playUpright(page)
  await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => asked).toEqual(['landscape'])
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await expect(video).toHaveJSProperty('paused', false)
  expect(await video.boundingBox()).toMatchObject({ width: 390, height: 844 })
  await snap(page, info, 'fullscreen-refused', frame)
  await frame.getByRole('button', { name: 'Sair da tela cheia' }).click()
  await expect.poll(() => inFullscreen(page)).toBe(false)
  expect(asked).toEqual(['landscape'])
  expect(errors).toEqual([])
})

test('play and the two jumps sit at the picture’s centre, upright, sideways and in full screen @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'Under a mouse they are in the bar')
  const { video, frame } = await playUpright(page)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const centre = async (part: Locator) => {
    const box = (await part.boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const expectCentred = async (name: string) => {
    await snap(page, info, 'centre-' + name, frame)
    const picture = await centre(frame)
    const play = await centre(frame.getByRole('button', { name: 'Reproduzir' }))
    expect(Math.abs(play.x - picture.x), name).toBeLessThanOrEqual(1)
    expect(Math.abs(play.y - picture.y), name).toBeLessThanOrEqual(1)
    // Play covers none of the bar under it.
    const bar = (await frame.locator('[data-controls-bottom]').boundingBox())!
    const middle = (await frame
      .locator('[data-controls-middle]')
      .boundingBox())!
    expect(middle.y + middle.height, name).toBeLessThanOrEqual(bar.y)
  }
  await expectCentred('upright')
  await page.setViewportSize({ width: 360, height: 780 })
  await expectCentred('narrow')
  await page.setViewportSize({ width: 844, height: 390 })
  await expectCentred('sideways')
  await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await expectCentred('fullscreen')
})

test('on an upright phone the subtitle keeps the picture’s width with a panel open @layout', async ({
  page,
  isMobile,
}, info) => {
  test.skip(!isMobile, 'The phone’s layout')
  const { video, frame } = await playUpright(page)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    const track = v.addTextTrack('subtitles', 'Português', 'pt-BR')
    track.addCue(
      new VTTCue(0, 60, 'Você disse que ninguém mais\nlembrava do farol.'),
    )
    track.mode = 'showing'
  })
  const lines = frame.locator('[data-cue-area]')
  const expectWhole = async (name: string) => {
    await frame.getByRole('button', { name: 'Opções' }).click()
    await expect(page.getByRole('dialog', { name: 'Opções' })).toBeVisible()
    const box = (await frame.boundingBox())!
    await expect
      .poll(async () => Math.round((await lines.boundingBox())?.width ?? 0))
      .toBe(Math.round(box.width))
    // Read over the panel, never under it.
    const panel = (await page.getByRole('dialog').boundingBox())!
    await expect
      .poll(async () => {
        const line = (await lines.boundingBox())!
        return line.y + line.height
      })
      .toBeLessThanOrEqual(panel.y)
    await snap(page, info, 'subtitle-panel-' + name, frame)
    await page.keyboard.press('Escape')
  }
  await expectWhole('inline')
  await frame.getByRole('button', { name: 'Tela cheia', exact: true }).click()
  await expect.poll(() => inFullscreen(page)).toBe(true)
  await expectWhole('fullscreen')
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
  const shelf = page.getByRole('region', { name: 'Para você', exact: true })
  const link = shelf.locator('a[href^="/filme/"]').first()
  await expect(link).toHaveAttribute('href', /^\/filme\/tt\d+$/)
  const href = await link.getAttribute('href')
  await link.click()
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  const reports = playbackRequests(page, 'assistida')
  const video = await startFilm(page, start)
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
  const prompt = page.getByRole('group', { name: 'Sua nota para o título' })
  await expect(prompt).toBeVisible()
  await snap(page, info, 'rating', prompt)
  await seek(10)
  await seek(58)
  expect(reports).toHaveLength(1)
  await prompt
    .getByRole('button', { name: '4,5 de 5 estrelas', exact: true })
    .click()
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
  await expect(
    page.getByRole('button', { name: 'Já vi', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/Sua nota: 4,5 de 5 estrelas/)).toBeVisible()
})

test('native subtitles follow the profile, and skipping a Nota keeps the Assistida', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000601')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  const video = await startFilm(page, start)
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
    page.getByRole('group', { name: 'Sua nota para o título' }),
  ).toHaveCount(0)
  const { seen } = await engineRun((engine) => engine.run(personView('bruno')))
  expect(
    seen.filter(
      (entry) => entry.source === 'Finder TV' && entry.film === 'tt9000601',
    ),
  ).toMatchObject([{ watched: '2026-11-20', rating: null }])
})

async function chooseSubtitleRelease(page: Page, video: Locator) {
  const list = await subtitlesPanel(page)
  await expect(
    list.getByRole('radio', {
      name: /Português 1.*deste arquivo.*OpenSubtitles/,
    }),
  ).toBeChecked()
  const second = list.getByRole('radio', {
    name: /Português 2.*do título.*OpenSubtitles.*Sal.1080p/,
  })
  await second.press('Space')
  await expect(second).toBeChecked()
  // The credit OpenSubtitles.com asks of a free key (map #2650).
  await expect(
    page.getByRole('link', { name: 'Subtitles provided by OpenSubtitles.com' }),
  ).toHaveAttribute('href', 'https://opensubtitles.com')
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('captions', 'English', 'en')
  })
  await expect(list.getByText('Mostrar mais')).toBeVisible()
  const english = list.getByRole('radio', { name: /Inglês 1.*embutida/ })
  await expect(english).toBeHidden()
  await list.getByText('Mostrar mais').click()
  await expect(english).toBeVisible()
  await expect(second).toBeChecked()
}

test('a film without subtitles of its own shows the pt-BR one matched to its file, unasked (#1942)', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000105')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  const asked = page.waitForRequest('**/api/tv/legendas')
  const video = await startFilm(page, start)
  // The page read both ends of the file for its OpenSubtitles hash.
  expect((await asked).postDataJSON()).toMatchObject({
    film: 'tt9000105',
    language: 'pt-BR',
    hash: expect.stringMatching(/^[0-9a-f]{16}$/),
    size: expect.any(Number),
  })
  const showing = () =>
    video.evaluate((v: HTMLVideoElement) =>
      Array.from(v.textTracks)
        .filter((t) => t.mode === 'showing')
        .map((t) => ({
          id: t.id,
          language: t.language,
          cue: (t.cues?.[0] as VTTCue | undefined)?.text,
        })),
    )
  await expect.poll(showing).toEqual([
    {
      id: 'finder-hash-0',
      language: 'pt-BR',
      cue: 'Legenda achada pelo arquivo',
    },
  ])
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await snap(page, info, 'hash-subtitle', video.locator('..'))
  await chooseSubtitleRelease(page, video)
  await expectPlaying(page, {
    Legenda: ['Português 2', /^do título · OpenSubtitles · Sal\.1080p/],
  })
})

test('an unplayable last source offers an external player and becomes eligible on a new play', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000301')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  await page.route(
    '**/fixture.webm',
    (route) => route.fulfill({ contentType: 'video/webm', body: 'invalid' }),
    { times: 1 },
  )
  await start.click()
  await expect(await vlcLink(page)).toHaveAttribute(
    'href',
    /^vlc:\/\/http:\/\/localhost:\d+\/fixture.webm$/,
  )
  await snap(page, info, 'handoff', page.locator('#player'))
  await expect(
    page.getByText(/O progresso no VLC não volta ao Finder/),
  ).toBeVisible()
  const retry = page.waitForResponse('**/api/tv/resolver')
  await page.getByRole('button', { name: 'Tentar novamente' }).click()
  expect((await retry).status()).toBe(404)
  await page.reload()
  await reactHydrated(start)
  await start.click()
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

/** Opções › Fonte, the list of the other sources (#1939, #2043). */
async function openSources(page: Page) {
  await page.getByRole('button', { name: 'Opções', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Opções' })
    .getByRole('button', { name: /^Fonte/ })
    .click()
  return page.getByRole('dialog', { name: 'Fonte' })
}

/** The player's side panel offers the other sources (#1939). */
async function switchSource(page: Page, shown?: () => Promise<void>) {
  const panel = await openSources(page)
  await expect(panel.getByRole('radio', { name: /Fonte 1/ })).toBeChecked()
  await shown?.()
  await panel.getByRole('radio', { name: /Fonte 2/ }).click()
}

/** The new source plays in a new player, whose panel has it checked. */
async function choosePlaying(page: Page) {
  const panel = page.getByRole('dialog', { name: 'Fonte' })
  // A fallback after a media error swaps the player on its own time.
  await expect(async () => {
    if (!(await panel.count())) await openSources(page)
    await expect(panel.getByRole('radio', { name: /Fonte 2/ })).toBeChecked({
      timeout: 1000,
    })
  }).toPass()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
}

async function startGroupFilm(
  page: Page,
  selection: Awaited<ReturnType<typeof chooseGroupFilm>>,
) {
  const { origin, household, film, session, play } = selection
  const { deviceToken } = await engineRun((engine) =>
    engine.run(pairTv(household), { owner: 'bruno' }),
  )
  await engineRun((engine) =>
    engine.run(tvPosition(deviceToken, ['teo'], film, 12000, [0])),
  )
  const group = { household, film, session, attendees: ['teo', 'iara'] }
  const unresolved = await page.request.post('/api/casa/posicao', {
    headers: { origin },
    data: group,
  })
  expect(unresolved.status()).toBe(400)
  const resolver = page.waitForRequest('**/api/casa/resolver')
  const read = page.waitForResponse('**/api/casa/posicao')
  await play.click()
  expect((await resolver).postDataJSON()).toMatchObject(group)
  expect((await read).request().postDataJSON()).toEqual(group)
  const revisions = [1, 0]
  expect(await (await read).json()).toEqual({
    film,
    position: 12000,
    revisions,
  })
  const write = page.waitForResponse('**/api/casa/posicao')
  const video = page.getByLabel('Reprodução do filme')
  await expect(video).toBeVisible()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(12)
  expect(
    await engineRun((engine) => engine.run(sessionTonight(session))),
  ).toMatchObject({ film })
  await rejectForgedViewers(page, origin, household, film, session)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 56
  })
  const prompt = page.getByRole('group', { name: 'Nota de Teo' })
  await expect(prompt).toBeVisible()
  expect((await write).request().postDataJSON()).toEqual({
    ...group,
    checkpoint: expect.any(String),
    position: expect.any(Number),
    duration: 60000,
    revisions,
  })
  expect((await write).ok()).toBe(true)
  return video
}

test('Bruno returns from Casa title details to the same filtered result', async ({
  page,
}, info) => {
  await enterCasa(page)
  const query = new URLSearchParams({ tipo: 'serie', q: 'Norte' })
  await page.goto(
    '/perfis?' +
      new URLSearchParams({ pessoa: 'bruno', explorar: query.toString() }),
  )
  const card = page.getByRole('link', { name: /Estação Norte/ }).first()
  await expect(card).toBeVisible()
  await card.click()
  await expect(
    page
      .getByRole('region', { name: 'Sobre o título' })
      .getByText('Para Bruno'),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /^(Assistir|Continuar) T/ }),
  ).toBeVisible()
  await snap(page, info, 'casa-title-bruno')
  await page.locator('a[data-back]').filter({ hasText: 'Explorar' }).click()
  await expect(card).toBeFocused()
  expect(new URL(page.url()).searchParams.get('explorar')).toBe(
    query.toString(),
  )
})

/** Her own file and the download wait in the ⋯, closed, and nowhere else. */
async function mediaInMore(scope: Locator) {
  const own = scope.getByText('Usar arquivo ou link próprio')
  const download = scope.getByRole('button', { name: 'Baixar no celular' })
  const more = scope.getByRole('button', { name: 'Mais opções' })
  await reactHydrated(more)
  await expect(own).toHaveCount(1)
  await expect(own).toBeHidden()
  await expect(download).toBeHidden()
  await more.click()
  await expect(own).toBeInViewport()
  await expect(download).toBeInViewport()
}

test(
  'a film in a poster’s sheet has her own file and the download in the ⋯ (#3186)',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar')
    const poster = page.getByRole('link', { name: /^O Farol de Areia/ }).first()
    await reactHydrated(poster)
    await poster.click()
    const sheet = page.getByRole('dialog', { name: 'Filme' })
    await expect(
      sheet.getByRole('button', { name: /Assistir filme|Continuar de/ }),
    ).toBeVisible()
    await mediaInMore(sheet)
    await snap(page, info, 'sheet-more')
  },
)

test(
  'a film in a Casa has her own file and the download in the ⋯ (#3186)',
  { tag: '@layout' },
  async ({ page }, info) => {
    await enterCasa(page)
    await page.goto('/perfis?pessoa=bruno&explorar=&filme=tt9000101')
    await mediaInMore(page.locator('body'))
    await snap(page, info, 'casa-film-more')
  },
)

test('the kinds combine in the Casa’s Explorar too (#3172)', async ({
  page,
}, info) => {
  await enterCasa(page)
  await page.goto(
    '/perfis?' + new URLSearchParams({ pessoa: 'bruno', explorar: '' }),
  )
  const kinds = page.getByRole('navigation', { name: 'Tipo de título' })
  const kind = (name: string, state = '') =>
    kinds.getByRole('link', { name: new RegExp(`^${name}\\s*${state}$`) })
  const film = page.getByRole('link', { name: /^Pequenos Milagres/ }).first()
  const anime = page.getByRole('link', { name: /^Pequenos Espíritos/ }).first()
  await reactHydrated(kind('Filmes'))
  await expect(film).toBeVisible()

  await kind('Filmes').click()
  await kind('Filmes', ', incluído').click()
  await expect(kind('Filmes', ', excluído')).toBeVisible()
  await expect(anime).toBeVisible()
  await expect(film).toHaveCount(0)

  await kind('Anime').click()
  await kind('Anime', ', incluído').click()
  await expect(kind('Anime', ', excluído')).toBeVisible()
  await expect(anime).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: /^Vila Serena/ }).first(),
  ).toBeVisible()
  await snap(page, info, 'casa-tipos')
})

test('Já vi, the Notas and the Destaques take three taps in the Casa’s Explorar too (#3173)', async ({
  page,
}, info) => {
  await enterCasa(page)
  await page.goto(
    '/perfis?' + new URLSearchParams({ pessoa: 'bruno', explorar: '' }),
  )
  const row = page.locator('[data-chip-row]')
  const seen = (name: string) => row.getByRole('link', { name })
  await reactHydrated(row.getByRole('link', { name: 'Já vi', exact: true }))
  await seen('Já vi').click()
  await expect(seen('Já vi')).toHaveAttribute('aria-current', 'true')
  await seen('Já vi').click()
  await expect(seen('Não vi')).toHaveAttribute('aria-current', 'true')

  const top = row.getByRole('link', { name: /^Top 250/ })
  await top.click()
  await expect(top).toHaveAccessibleName(/, incluído$/)
  await top.click()
  await expect(top).toHaveAccessibleName(/, excluído$/)

  for (const chip of ['Nota mínima', 'Nota 7+']) {
    await row.getByRole('button', { name: chip, exact: true }).click()
    await page.getByRole('menuitem', { name: /^7 ou mais/ }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
  }
  await expect(
    row.getByRole('button', { name: 'Nota abaixo de 7', exact: true }),
  ).toBeVisible()
  await snap(page, info, 'casa-tres-toques')

  await page.getByRole('button', { name: /^Filtros/ }).click()
  const filters = page.getByRole('dialog', { name: 'Filtros' })
  const written = filters.getByRole('radiogroup', { name: 'Já vi' })
  await expect(written.getByRole('radio', { name: 'Não vi' })).toBeChecked()
  await written.getByRole('radio', { name: 'Tanto faz' }).click()
  await expect(written.getByRole('radio', { name: 'Tanto faz' })).toBeChecked()
})

async function expectTitleBeforeEpisodes(page: Page, start: Locator) {
  const actions = page.getByRole('region', { name: 'Sobre o título' })
  await expect(
    actions.getByRole('button', { name: /Nunca mais|Tirar o Veto/ }),
  ).toBeVisible()
  await expect(
    actions.getByText('Onde assistir', { exact: true }),
  ).toBeVisible()
  expect(
    await actions.evaluate(
      (node, play) =>
        Boolean(
          node.compareDocumentPosition(play) & Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      await start.elementHandle(),
    ),
  ).toBe(true)
}

async function casaEpisodeControls(page: Page) {
  await browseSeason(page, 2)
  const start = page.getByRole('button', { name: 'Reproduzir T2E1' })
  await reactHydrated(start)
  await expect(
    page.getByRole('button', { name: 'Escolher episódio' }),
  ).toBeVisible()
  return start
}

test('Casa series playback resumes for each viewer and binds progress to the resolved episode', async ({
  page,
}, info) => {
  const { origin, household } = await enterCasa(page)
  await selectGroup(page, ['Bruno', 'Teo'], false)
  await expect(
    page.getByRole('heading', { name: /Sugestões para/ }),
  ).toBeVisible()
  const session = new URL(page.url()).searchParams.get('sessao')!
  const shelf = page.getByRole('heading', { name: 'Séries disponíveis' })
  await snap(page, info, 'casa-shelf')
  await expect(shelf).toBeVisible()
  await shelf
    .locator('..')
    .getByRole('link', { name: /Estação Norte/ })
    .click()
  const start = await casaEpisodeControls(page)
  await expectTitleBeforeEpisodes(page, start)
  await snap(page, info, 'casa-episodes')
  const row = page.locator('[id="tt9050733"]')
  const more = row.getByRole('button', { name: /^Mais sobre T2E1/ })
  await more.click()
  const sheet = page.getByRole('dialog', { name: /^T2E1/ })
  const mark = sheet.getByRole('button', { name: 'Vi até aqui, T2E1' })
  await mark.click()
  await expect(
    sheet.getByText(/Marcar 2 episódios como vistos por Teo/),
  ).toBeVisible()
  await sheet.getByRole('button', { name: 'Confirmar' }).click()
  const undo = sheet.getByRole('button', { name: 'Desfazer Vi até aqui, T2E1' })
  await expect(undo).toBeVisible()
  await snap(page, info, 'household-marked')
  await undo.click()
  await expect(mark).toBeVisible()
  await sheet.getByRole('button', { name: 'Fechar' }).click()
  await browseSeason(page, 2)
  const read = page.waitForResponse('**/api/casa/posicao')
  await start.click()
  const request = await read
  expect(request.ok()).toBe(true)
  const body = request.request().postDataJSON()
  expect(body).toMatchObject({
    household,
    session,
    attendees: ['teo', 'bruno'],
    film: 'tt9050703',
    episodeId: 'tt9050733',
  })
  const video = page.getByLabel('Reprodução de T2E1')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await pauseSharedEpisode(page, video)
  await snap(page, info, 'casa-player')
  // The pause screen says what is playing, over the picture.
  await expect(playerText(page, 'T2E1 · Linha Nova')).toBeVisible()
  await snap(page, info, 'series-info', video.locator('..'))
  await expect(video).toHaveJSProperty('currentTime', 17)
  const wrong = await page.request.post('/api/casa/posicao', {
    headers: { origin },
    data: { ...body, episodeId: 'tt9050732', season: 1, episode: 2 },
  })
  expect(wrong.status()).toBe(400)
  await engineRun((engine) =>
    engine.run(editSessionAttendees(session, ['iara', 'bruno']), {
      owner: 'bruno',
    }),
  )
  const stale = await page.request.post('/api/casa/posicao', {
    headers: { origin },
    data: body,
  })
  expect(stale.status()).toBe(400)
  await resumeForEachViewer(page, start, video)
})

async function pauseSharedEpisode(page: Page, video: Locator) {
  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/casa/posicao') &&
      r.request().postDataJSON().position === 17000,
  )
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 17
  })
  expect((await saved).ok()).toBe(true)
  expect(
    await video.evaluate((v) => v.clientWidth / v.closest('li')!.clientWidth),
  ).toBeGreaterThan(0.95)
}

async function resumeForEachViewer(page: Page, start: Locator, video: Locator) {
  for (const person of ['bruno', 'teo']) {
    await page.goto('/perfis?pessoa=' + person + '&filme=tt9050703')
    await reactHydrated(start)
    const resume = page.waitForResponse('**/api/casa/posicao')
    await start.click()
    expect(await (await resume).json()).toMatchObject({ position: 17000 })
    await advancingVideo(video, 17)
    await video.evaluate((v: HTMLVideoElement) => v.pause())
  }
}

test('a Casa browser confirms the film and records only the selected viewers, each with an optional Nota', async ({
  page,
}, info) => {
  const selection = await chooseGroupFilm(page)
  const { origin, household, film, session } = selection
  const reports: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/casa/assistida'))
      reports.push(request.method())
  })
  const video = await startGroupFilm(page, selection)
  await snap(page, info, 'group-rating')
  const second = page.getByRole('group', { name: 'Nota de Iara' })
  await page.getByRole('button', { name: 'Pular nota' }).click()
  await switchSource(page)
  await choosePlaying(page)
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => v.paused && v.currentTime),
    )
    .toBe(56)
  await expect(second).toBeVisible()
  expect(reports).toHaveLength(1)
  await second
    .getByRole('button', { name: '3,5 de 5 estrelas', exact: true })
    .click()
  await expect(second).toHaveCount(0)
  await expectGroupRatings(film, null, 3.5)

  await replayGroup(page, film)
  await closeGroupFilm(page, selection)
  await page.goBack()
  await expect(
    page.getByRole('button', { name: 'Assistir com: Iara' }),
  ).toBeVisible()
  expect(new URL(page.url()).searchParams.get('sessao')).toBe(session)

  await rejectStaleGroup(page, origin, household, false)
  await rejectStaleGroup(page, origin, household, true)
})

test('Assistir em grupo takes no press before the page hydrates, which would be lost (#3100)', async ({
  page,
  browser,
}) => {
  await enterCasa(page)
  // No service worker here, which would give the scripts from its cache.
  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    serviceWorkers: 'block',
  })
  const scripts = Promise.withResolvers<void>()
  try {
    await context.route('**/assets/*.js', async (route) => {
      await scripts.promise
      await route.continue()
    })
    const early = await context.newPage()
    await early.goto(page.url(), { waitUntil: 'commit' })
    const group = early.getByRole('button', { name: 'Assistir em grupo' })
    await expect(group).toBeDisabled()
    scripts.resolve()
    await group.click()
    // Not Teo, whom the test above takes out of the Casa.
    await expect(
      early.getByRole('button', { name: 'Iara', exact: true }),
    ).toBeVisible()
  } finally {
    scripts.resolve()
    await context.close()
  }
})

async function replayGroup(page: Page, film: string) {
  const play = page.getByRole('button', { name: 'Assistir filme' })
  const video = page.getByLabel('Reprodução do filme')
  const prompt = page.getByRole('group', { name: 'Nota de Teo' })
  const second = page.getByRole('group', { name: 'Nota de Iara' })
  // Replay on the same day. The first rating must leave the second intact.
  await page.reload()
  await reactHydrated(play)
  await play.click()
  await video.evaluate(async (v: HTMLVideoElement) => {
    await v.play()
    v.pause()
    v.currentTime = 56
  })
  await prompt
    .getByRole('button', { name: '4,5 de 5 estrelas', exact: true })
    .click()
  await expect(second).toBeVisible()
  await expectGroupRatings(film, 4.5, 3.5)
  await second
    .getByRole('button', { name: '3 de 5 estrelas', exact: true })
    .click()
  await expect(second).toHaveCount(0)
  await expectGroupRatings(film, 4.5, 3)
}

async function selectGroup(
  page: Page,
  names: string[],
  explore: boolean,
  restored = false,
) {
  // The picker reopens on the group this browser chose last (#1950).
  if (restored) {
    await expect(
      page.getByRole('button', { name: 'Continuar com 2 pessoas' }),
    ).toBeFocused()
    await page.getByRole('button', { name: 'Assistir sozinho' }).click()
  }
  await page.getByRole('button', { name: 'Assistir em grupo' }).click()
  // Teo chooses: the first one tapped (#1950).
  for (const name of ['Teo', ...names.filter((name) => name !== 'Teo')])
    await page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('button', { name: 'Continuar com 2 pessoas' }).click()
  if (explore) await page.getByRole('link', { name: 'Explorar' }).click()
}

async function enterCasa(page: Page) {
  const household = 'casa-do-bruno'
  const password = 'uma senha da fixture'
  await engineRun((engine) =>
    engine.run(setHouseholdLogin(household, 'sala-azul', password), {
      owner: 'bruno',
    }),
  )
  await page.goto('/perfis')
  const origin = new URL(page.url()).origin
  await page.request.post('/api/casa/entrar', {
    headers: { origin },
    form: { identificador: 'sala-azul', senha: password },
  })
  await page.reload()
  return { origin, household }
}

async function chooseGroupFilm(page: Page) {
  const { origin, household } = await enterCasa(page)
  await selectGroup(page, ['Iara', 'Teo'], true)
  await expect(
    page.getByRole('button', { name: 'Assistir com: Iara' }),
  ).toBeVisible()
  await page.locator('ol a').first().click()
  const play = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(play)
  const params = new URL(page.url()).searchParams
  const film = params.get('filme')!
  const session = params.get('sessao')!
  return { origin, household, film, session, play }
}

async function rejectForgedViewers(
  page: Page,
  origin: string,
  household: string,
  film: string,
  session: string,
) {
  for (const person of ['vera', 'bruno', 'teo']) {
    const forged = await page.request.post('/api/casa/assistida', {
      headers: { origin },
      data: {
        household,
        film,
        session,
        attendees: ['teo', 'iara'],
        viewers: [{ person, rating: 10 }, { person: 'teo' }],
      },
    })
    expect(forged.status()).toBe(400)
  }
}

async function resolveGroupBeforeChange(
  page: Page,
  origin: string,
  household: string,
  explore: boolean,
) {
  // Only an attending Dono can change the session in a second tab.
  await page.goto('/perfis')
  await selectGroup(page, ['Bruno', 'Teo'], explore, true)
  // The home leads with the group's first film; Continuar assistindo, the
  // first row, holds Bruno's own (#1953).
  await (
    explore
      ? page.locator('ol a').first()
      : page.getByRole('link', { name: 'Assistir', exact: true })
  ).click()
  const current = new URL(page.url()).searchParams
  const stale = {
    household,
    film: current.get('filme')!,
    session: current.get('sessao')!,
    attendees: ['teo', 'bruno'],
  }
  const resolved = await page.request.post('/api/casa/resolver', {
    headers: { origin },
    data: stale,
  })
  expect(resolved.ok()).toBe(true)
  const read = await page.request.post('/api/casa/posicao', {
    headers: { origin },
    data: stale,
  })
  expect(read.ok()).toBe(true)
  const { revisions } = await read.json()
  expect(revisions).toHaveLength(2)
  return { stale, revisions }
}

async function rejectStaleGroup(
  page: Page,
  origin: string,
  household: string,
  remove: boolean,
) {
  const { stale, revisions } = await resolveGroupBeforeChange(
    page,
    origin,
    household,
    remove,
  )
  if (remove)
    await engineRun((engine) =>
      engine.run(removeHouseholdMember({ household, person: 'teo' }), {
        owner: 'bruno',
      }),
    )
  else
    await engineRun((engine) =>
      engine.run(editSessionAttendees(stale.session, ['bruno', 'iara']), {
        owner: 'bruno',
      }),
    )
  for (const [action, report] of [
    ['posicao', { position: 14000, revisions }],
    ['assistida', { viewers: [{ person: 'bruno' }, { person: 'teo' }] }],
    ['resolver', { from: 1, sources: true }],
  ] as const) {
    const response = await page.request.post('/api/casa/' + action, {
      headers: { origin },
      data: { ...stale, ...report },
    })
    expect(response.status(), action).toBe(
      remove && action === 'resolver' ? 401 : 400,
    )
  }
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Quem vai assistir?' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Assistir filme' }),
  ).toHaveCount(0)
}

async function expectGroupRatings(
  film: string,
  teo: number | null,
  iara: number,
) {
  for (const person of ['iara', 'teo', 'bruno', 'vera']) {
    const { seen } = await engineRun((engine) => engine.run(personView(person)))
    const records = seen.filter(
      (s) => s.source === 'Finder TV' && s.film === film,
    )
    expect(records.map((r) => r.rating)).toEqual(
      person === 'iara' ? [iara] : person === 'teo' ? [teo] : [],
    )
  }
}

test('a saved position that cannot be read waits for her, and starting over saves nothing', async ({
  page,
}) => {
  // #2092: the source answers, where she stopped does not.
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de )/u,
  })
  await reactHydrated(start)
  await page.route('**/api/tv/posicao', (route) =>
    route.fulfill({ status: 503, json: { error: 'unavailable' } }),
  )
  await start.click()
  await expect(
    page.getByText(/^Não deu para carregar onde você parou/u),
  ).toBeVisible()
  await expect(page.getByLabel('Reprodução do filme')).toHaveCount(0)
  const writes = playbackRequests(page, 'posicao')
  await page.unroute('**/api/tv/posicao')
  await page.getByRole('button', { name: 'Começar do início' }).click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await page.goto('/filme/tt9000102')
  expect(writes).toEqual([])
})

test('a failed manual switch keeps the working source without handoff', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de )/u,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await page.route(
    '**/api/tv/resolver',
    (route) => route.fulfill({ status: 404, json: { error: 'no_source' } }),
    { times: 1 },
  )
  const choice = (await openSources(page)).getByRole('radio', {
    name: /Fonte 2/,
  })
  await choice.click()
  await expect(page.getByText(/^Não há outra fonte que combine/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Abrir no VLC' })).toHaveCount(0)
  await expect(video).toHaveJSProperty('paused', false)
  await expect(video).toHaveJSProperty('videoHeight', 48)
  await expect(choice).not.toBeChecked()
  await choice.click()
  await expect(video).toHaveJSProperty('videoHeight', 96)
})

/** Both sources fail. `attempts` has each source the player fetched, in
 * order: each once, since only the element React put in the page gets a
 * `src`. `tested` has the links read once more for the report (#2926), in
 * any order: each once. `resolved` has the `from` of each resolve the player asked the
 * server for: each source once. */
async function failBothSources(page: Page) {
  const attempts: string[] = []
  const tested: string[] = []
  const resolved: number[] = []
  await page.route(/\/fixture(?:-96)?\.webm$/, async (route) => {
    const request = route.request()
    // The player reads a file as media; the test, one byte of it.
    const byTest =
      request.resourceType() === 'fetch' &&
      request.headers().range === 'bytes=0-0'
    ;(byTest ? tested : attempts).push(new URL(request.url()).pathname)
    await route.fulfill({ contentType: 'video/webm', body: 'invalid' })
  })
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/resolver'))
      resolved.push((request.postDataJSON() as { from: number }).from)
  })
  return { attempts, tested, resolved }
}

/** The stable APK, there to download while `ready`. */
async function serveStableApk(context: BrowserContext) {
  // A phone already invited to install: the sheet (#2946) is `pwa.e2e.ts`'s.
  await context.addInitScript(() =>
    localStorage.setItem('filmes:instalar-agora-nao', '1'),
  )
  const apk = { ready: true }
  await context.route('**/android/estavel/Finder.apk', (route) =>
    apk.ready
      ? route.fulfill({
          contentType: 'application/vnd.android.package-archive',
          headers: { 'content-length': '4' },
          body: 'apk!',
        })
      : route.fulfill({ status: 404 }),
  )
  return apk
}

/** Plays `film` from 37 minutes in, and both sources fail. */
async function failAt37Minutes(page: Page, film: string) {
  await page.goto(`/filme/${film}`)
  const start = page.getByRole('button', { name: START })
  await reactHydrated(start)
  await failBothSources(page)
  await page.route('**/api/tv/posicao', (route) =>
    route.fulfill({ json: { position: 2220000, revisions: [0] } }),
  )
  await start.click()
  return start
}

/** Play or resume, on a film's page. */
const START = /^(Assistir filme|Continuar de )/u

/** Back in the browser, in a new tab of the same profile. The tab that tried
 * the app's intent is left alone: on Linux, Chrome may keep its prompt to
 * open an external app over that tab, and then no tap there reaches the
 * page (#2577). */
async function returnTo(context: BrowserContext, path: string) {
  const tab = await context.newPage()
  await tab.goto(path)
  return tab
}

/** The browser tried the app's intent, which a desktop Chrome cannot open:
 * the page stays, and a reload no longer races that navigation. */
const intentTried = (page: Page) =>
  page.waitForEvent('requestfailed', (request) =>
    request.url().startsWith('intent:'),
  )

/** The Motor's installers wait folded, after what needs no install (#2880). */
async function openMotorOffer(page: Page) {
  const download = page.getByRole('link', { name: 'Baixar para Windows' })
  await expect(download).toBeHidden()
  await page.getByText('Tocar com um programa neste computador').click()
}

/** VLC, folded under the way out that works on this device (#2762). */
async function vlcLink(page: Page) {
  const link = page.getByRole('link', { name: 'Abrir no VLC' })
  const fold = page.getByText('Usar outro player')
  await expect(link.or(fold).first()).toBeVisible()
  if (!(await link.isVisible())) await fold.click()
  return link
}

/** Four files of a title: the first opens and breaks, and Real-Debrid
 * blocked the others, or all four with `all` (#2762). */
async function blockedFiles(page: Page, { all = false, count = 4 } = {}) {
  const files = [1, 2, 3, 4].slice(0, count).map((next) => ({
    next,
    fileId: String(next).repeat(64),
    resolution: 1080,
    audio: ['de'],
  }))
  const listing = {
    sources: files.map((f) => f.next),
    sourceDetails: files,
  }
  await page.route('**/api/tv/resolver', async (route) => {
    const { failedFiles, manual } = route.request().postDataJSON() as {
      failedFiles: string[]
      manual?: boolean
    }
    // A file asked for by itself is refused, never stepped over.
    if (manual)
      return route.fulfill({ status: 451, json: { error: 'file_restricted' } })
    const [file, ...others] = files.filter(
      (f) => !failedFiles.includes(f.fileId),
    )
    if (!file)
      return route.fulfill({ status: 404, json: { error: 'no_source' } })
    if (!all && file.next === 1)
      return route.fulfill({
        json: {
          ...listing,
          ...file,
          remaining: others.length,
          url: `http://localhost:${GOOGLE_PORT}/broken.webm`,
        },
      })
    return route.fulfill({
      status: 202,
      json: {
        ...listing,
        advance: {
          fileId: file.fileId,
          next: file.next,
          remaining: others.length,
          reason: 'file_restricted',
        },
      },
    })
  })
}

/** Chrome on an Android phone. */
const ANDROID_PHONE = {
  userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile',
  viewport: { width: 390, height: 844 },
}

test.describe('Android fallback', () => {
  test.use(ANDROID_PHONE)
  test('opens the intended film and keeps retry available without an installed app', async ({
    page,
    request,
  }, info) => {
    await loginAsBruno(page)
    await page.goto('/filme/tt9000101')
    const start = page.getByRole('button', {
      name: /^(Assistir filme|Continuar de )/u,
    })
    await reactHydrated(start)
    const { attempts, tested, resolved } = await failBothSources(page)
    await page.route('**/api/tv/posicao', (route) =>
      route.fulfill({ json: { position: 2220000, revisions: [0] } }),
    )
    await start.click()
    await expect(
      page.getByText(/O app do Finder continua de 37:00/),
    ).toBeVisible()
    await snap(page, info, 'android', page.locator('#player').locator('..'))
    const vlc = await vlcLink(page)
    await expect(page.getByText(/37:00.*legenda/i)).toBeVisible()
    await expect(vlc).toHaveAttribute('href', /;l\.position=2220000;/)
    await expect(vlc).toBeVisible()
    expect(attempts).toEqual(['/fixture.webm', '/fixture-96.webm'])
    await expect
      .poll(() => tested.toSorted())
      .toEqual(['/fixture-96.webm', '/fixture.webm'])
    expect(resolved).toEqual([0, 1])
    const app = page.getByRole('link', { name: 'Continuar no app' })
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

async function playAt37(page: Page) {
  await page.route('**/api/tv/posicao', (route) =>
    route.fulfill({ json: { position: 2220000, revisions: [0] } }),
  )
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', { name: START })
  await reactHydrated(start)
  await start.click()
}

test.describe('blocked files (#2762)', () => {
  test.use(ANDROID_PHONE)
  test('the app leads at her place, and the files Real-Debrid blocked are counted, not offered', async ({
    page,
  }, info) => {
    await loginAsBruno(page)
    await blockedFiles(page)
    await playAt37(page)
    const app = page.getByRole('link', { name: 'Continuar no app' })
    await expect(app).toBeVisible()
    await expect(
      page.getByText(/O app do Finder continua de 37:00/),
    ).toBeVisible()
    await expect(
      page.getByText('O Real-Debrid bloqueou 3 fontes deste título.'),
    ).toBeVisible()
    const file = page.getByRole('button', { name: /^Fonte \d$/ })
    await expect(file).toHaveText(['Fonte 1'])
    await expect(page.getByRole('link', { name: 'Abrir no VLC' })).toHaveCount(
      0,
    )
    const above = async (locator: Locator) => (await locator.boundingBox())!.y
    expect(await above(app)).toBeLessThan(await above(file))
    await snap(page, info, 'blocked', page.locator('#player').locator('..'))
  })

  test('the last file left is blocked: the app still leads', async ({
    page,
  }) => {
    await loginAsBruno(page)
    await blockedFiles(page, { count: 2 })
    await playAt37(page)
    await expect(
      page.getByRole('link', { name: 'Continuar no app' }),
    ).toBeVisible()
    await expect(
      page.getByText('O Real-Debrid bloqueou 1 fonte deste título.'),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: /^Fonte \d$/ })).toHaveText([
      'Fonte 1',
    ])
  })

  test('with every file blocked, the page says so and hands nothing off', async ({
    page,
  }, info) => {
    await loginAsBruno(page)
    await blockedFiles(page, { all: true })
    await playAt37(page)
    const told = page.getByText(
      /^O Real-Debrid bloqueou todas as fontes deste título\./,
    )
    await expect(told).toBeVisible()
    await expect(
      page.getByRole('link', { name: /Finder|no app|VLC/ }),
    ).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Fonte/ })).toHaveCount(0)
    await snap(page, info, 'all-blocked', told.locator('..'))
  })
})

test.describe('Continuar no app', () => {
  test.use(ANDROID_PHONE)
  test('opens the app at her place from the failure screen, and leaves no card on return (#3186)', async ({
    page,
    context,
  }) => {
    await loginAsBruno(page)
    await serveStableApk(context)
    await failAt37Minutes(page, 'tt9000101')
    await vlcLink(page)
    await expect(page.locator('#player').getByRole('link')).toHaveText([
      'Continuar no app',
      'Instalar o Finder',
      'Abrir no VLC',
    ])
    const issued = page.waitForResponse('**/api/tv/continuar')
    const opened = intentTried(page)
    await page.getByRole('link', { name: 'Continuar no app' }).click()
    const answer = await issued
    expect(answer.request().postDataJSON()).toMatchObject({
      film: 'tt9000101',
      position: 2220000,
    })
    const { handoff } = (await answer.json()) as { handoff: string }
    expect((await opened).url()).toContain(
      `//play/tt9000101?continuar=${handoff}`,
    )
    const back = await returnTo(context, '/filme/tt9000101')
    await reactHydrated(back.getByRole('button', { name: START }))
    await expect(back.getByText(/Continuar no app|expirou/)).toHaveCount(0)
    expect(
      await back.evaluate(() => JSON.stringify(localStorage)),
    ).not.toContain(handoff)
  })

  test('opens the app at this place from the player’s options (#3186)', async ({
    page,
  }, info) => {
    await loginAsBruno(page)
    const start = await filmPage(page)
    const video = await startFilm(page, start)
    await video.evaluate((v: HTMLVideoElement) => {
      v.pause()
      v.currentTime = 13
    })
    await page.getByRole('button', { name: 'Opções', exact: true }).click()
    const app = page
      .getByRole('dialog', { name: 'Opções' })
      .getByRole('link', { name: 'Continuar no app' })
    await expect(app).toBeVisible()
    await snap(page, info, 'options-app')
    const issued = page.waitForResponse('**/api/tv/continuar')
    await app.click()
    expect((await issued).request().postDataJSON()).toMatchObject({
      position: 13_000,
      paused: true,
    })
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
      await browseSeason(page, 2)
      const start = page.getByRole('button', { name: 'Reproduzir T2E1' })
      await reactHydrated(start)
      const { attempts, tested, resolved } = await failBothSources(page)
      await start.click()
      await expect(await vlcLink(page)).toBeVisible()
      expect(attempts).toEqual(['/fixture.webm', '/fixture-96.webm'])
      await expect
        .poll(() => tested.toSorted())
        .toEqual(['/fixture-96.webm', '/fixture.webm'])
      expect(resolved).toEqual([0, 1])
      const app = page.getByRole('link', { name: 'Continuar no app' })
      if (device !== 'phone') {
        await expect(app).toHaveCount(0)
        return
      }
      const fallback = encodeURIComponent(page.url() + '#player')
      await expect(app).toHaveAttribute(
        'href',
        `intent://play/tt9050703/2/1#Intent;scheme=finder;package=cloud.temestudo.finder.fixture;S.browser_fallback_url=${fallback};end`,
      )
      // Continuar no app (#2571): the tap holds her place on the server first.
      // The media link never leaves the browser, and this page stays.
      const issued = page.waitForResponse('**/api/tv/continuar')
      await app.click()
      const answer = await issued
      expect(answer.status()).toBe(200)
      const sent = answer.request().postDataJSON() as Record<string, unknown>
      expect(sent).toMatchObject({
        film: 'tt9050703',
        season: 2,
        episode: 1,
        paused: false,
      })
      expect(JSON.stringify(sent)).not.toMatch(/fixture|https?:/)
      expect(await answer.json()).toMatchObject({
        handoff: expect.stringMatching(/^[\w-]{32}$/),
      })
      await expect(await vlcLink(page)).toBeVisible()
    })
  })
}

test('a media error after playback keeps the pause and manual subtitles', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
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
  await choosePlaying(page)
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

const playerText = (page: Page, text: string) =>
  page.getByRole('group', { name: 'Reprodutor de mídia' }).getByText(text)

/** Plays another source from the panel: the new player has it checked. */
async function chooseSource(page: Page, name: string) {
  const panel = await openSources(page)
  await panel.getByRole('radio', { name: new RegExp(name) }).click()
  await expect(panel).toHaveCount(0)
  await openSources(page)
  await expect(
    panel.getByRole('radio', { name: new RegExp(name) }),
  ).toBeChecked()
  await page.keyboard.press('Escape')
}

function playbackTracks(
  page: Page,
  video = page.getByLabel('Reprodução do filme'),
) {
  const switchSource = (name: string) => chooseSource(page, name)
  async function addSubtitles(keepOriginal = false) {
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThan(0)
    // No preference saved: keep the original track and subtitle it.
    if (keepOriginal) {
      expect(
        await video.evaluate(
          (v: HTMLVideoElement) =>
            (
              v as HTMLVideoElement & {
                audioTracks: ArrayLike<{ enabled: boolean }>
              }
            ).audioTracks[0]?.enabled,
        ),
      ).toBe(true)
    } else await switchAudio('en')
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

function updateAudio(video: Locator, language: string, length = 2) {
  return video.evaluate(
    (v: HTMLVideoElement, { tag, count }) => {
      const audio = (
        v as HTMLVideoElement & {
          audioTracks: EventTarget & ArrayLike<{ language: string }>
        }
      ).audioTracks
      Object.assign(audio, { length: count })
      audio[0]!.language = tag
      audio.dispatchEvent(new Event('change'))
      return v.textTracks[0]?.mode
    },
    { tag: language, count: length },
  )
}

async function verifyPlaybackPanels(
  page: Page,
  info: import('@playwright/test').TestInfo,
) {
  const video = page.getByLabel('Reprodução do filme')
  const paused = await video.evaluate((v: HTMLVideoElement) => v.paused)
  const tracks = page.getByRole('button', { name: 'Voz', exact: true })
  await tracks.click()
  const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
  await snap(page, info, 'tracks', video.locator('..'))
  const audio = panel.getByRole('group', { name: 'Voz', exact: true })
  await audio.getByRole('radio', { name: /português/i }).press('Space')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.mode))
    .toBe('disabled')
  await audio.getByRole('radio', { name: /inglês/i }).check()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.mode))
    .toBe('showing')
  await page.keyboard.press('Escape')
  await expect(tracks).toBeFocused()
  await snap(page, info, 'film-info', video.locator('..'))
  await expect(video).toHaveJSProperty('paused', paused)
}

test('automatic subtitles follow audio across sources until manually enabled or disabled', async ({
  page,
}, info) => {
  await stubAudioTracks(page)
  await describedSources(page, [
    { next: 1, audio: ['pt-BR'] },
    { next: 2, audio: ['pt-BR'], ambiguousAudio: true },
  ])
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  const { switchSource, switchAudio, addSubtitles } = playbackTracks(page)
  expect(await addSubtitles(true)).toBe('showing')
  expect(await updateAudio(video, 'por')).toBe('disabled')
  expect(await updateAudio(video, 'und')).toBe('showing')
  expect(await updateAudio(video, 'und', 1)).toBe('disabled')
  expect(await updateAudio(video, 'en')).toBe('showing')
  await verifyPlaybackPanels(page, info)
  await switchSource('Fonte 2')
  expect(await addSubtitles()).toBe('showing')
  expect(await updateAudio(video, 'und', 1)).toBe('showing')
  expect(await updateAudio(video, 'en')).toBe('showing')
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

async function openSeriesResult(page: Page) {
  await loginAsBruno(page)
  await page.goto('/explorar?tipo=serie')
  const poster = page.getByRole('link', { name: 'Estação Norte (2015)' })
  await reactHydrated(poster)
  await poster.click()
  const sheet = page.getByRole('dialog', { name: 'Série' })
  await expect(
    sheet.getByRole('heading', { name: 'Estação Norte' }),
  ).toBeVisible()
  await sheet.getByRole('link', { name: 'Abrir página' }).click()
  await expect(page).toHaveURL(/\/serie\/tt9050703$/u)
}

test('a search result leads to a playable episode on the series ficha', async ({
  page,
}, info) => {
  await openSeriesResult(page)
  const html = await (await page.reload())!.text()
  await browseSeason(page, 2)
  const season = page.getByRole('list', { name: 'Temporada 2' })
  await snap(page, info, 'seasons', season.locator('../..'))
  expect(html).toMatch(/Reproduzir T[12]E[12]/u)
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
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await choosePlaying(page)
  await chooseSource(page, 'Fonte 1')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThan(0)
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  await snap(page, info, 'episode', season)
  await completeAndRewind(page)
  await page.reload()
  await browseSeason(page, 2)
  await expect(season.getByText('Já visto', { exact: true })).toBeVisible()
  await browseSeason(page, 1)
  await expect(
    page
      .getByRole('list', { name: 'Temporada 1' })
      .getByText('Já visto', { exact: true }),
  ).toHaveCount(0)
  expect(completions).toEqual(['tt9050733'])
  await browseSeason(page, 2)
  await snap(page, info, 'watched', season.locator('../..'))
})

async function playEpisode(page: Page) {
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 2)
  const start = page.getByRole('button', { name: 'Reproduzir T2E1' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T2E1')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  return video
}

/** Saves Bruno's position in Estação Norte T2E1 through the browser's API. */
async function saveEpisodePosition(
  page: Page,
  context: BrowserContext,
  position: number,
) {
  const origin = new URL(page.url()).origin
  const episode = {
    household: 'casa-do-bruno',
    person: 'bruno',
    film: 'tt9050703',
    season: 2,
    episode: 1,
    episodeId: 'tt9050733',
  }
  const post = (data: object) =>
    context.request.post(origin + '/api/tv/posicao', {
      headers: { origin },
      data,
    })
  const { revisions } = await (await post(episode)).json()
  expect((await post({ ...episode, position, revisions })).ok()).toBe(true)
}

test('the home shelf resumes the same episode at the confirmed seek', async ({
  page,
  context,
}, info) => {
  await loginAsBruno(page)
  // Start away from 0:23, so a retry over the same data seeks there again.
  await saveEpisodePosition(page, context, 5000)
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
  // The Finder's card in Continuar assistindo (#2027) opens the series at
  // the episode, which resumes at the saved seek. Its name also says "Já vi"
  // once another test watched an episode of hers on this server.
  const resume = page
    .getByRole('region', { name: 'Continuar assistindo' })
    .getByRole('link', { name: /^Estação Norte \(\d{4}\),(?: Já vi,)? T2E1,/ })
  await reactHydrated(resume)
  await resume.click()
  await expect(video).toBeVisible()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThanOrEqual(23)
  await snap(page, info, 'resumed', video.locator('../..'))
})

for (const detached of [false, true]) {
  test(
    'closing the tab saves the last seek while the pause response is pending' +
      (detached ? ' after media unload' : ''),
    async ({ page, context }) => {
      await loginAsBruno(page)
      const origin = new URL(page.url()).origin
      const position = async (update = {}) => {
        const reply = await context.request.post(origin + '/api/tv/posicao', {
          headers: { origin },
          data: {
            household: 'casa-do-bruno',
            person: 'bruno',
            film: 'tt9050703',
            season: 2,
            episode: 1,
            episodeId: 'tt9050733',
            ...update,
          },
        })
        expect(reply.ok()).toBe(true)
        return reply.json()
      }
      const { revisions } = await position()
      await position({ position: detached ? 23000 : 17000, revisions })
      const video = await playEpisode(page)
      await closeDuringPause(page, video, '/api/tv/posicao', detached)
      await expect.poll(async () => (await position()).position).toBe(31000)
    },
  )
}

async function closeDuringPause(
  page: Page,
  video: Locator,
  url: string,
  detached = false,
) {
  // A retry may already be at 17s. Establish a different acknowledged pause.
  const initial = page.waitForResponse(
    (r) =>
      r.url().endsWith(url) && r.request().postDataJSON().position === 11000,
  )
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 11
  })
  expect((await initial).ok()).toBe(true)
  await page.evaluate((url) => {
    const request = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const response = await request(input, init)
      if (
        response.url.endsWith(url) &&
        typeof init?.body === 'string' &&
        (JSON.parse(init.body) as { position?: number }).position === 17000
      )
        await new Promise<void>(() => {})
      return response
    }
  }, url)
  const pause = page.waitForResponse(
    (r) =>
      r.url().endsWith(url) && r.request().postDataJSON().position === 17000,
  )
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 17
  })
  expect((await pause).ok()).toBe(true)
  await video.evaluate(async (v: HTMLVideoElement) => {
    await new Promise<void>((resolve) => {
      function settled() {
        if (v.seeking || v.currentTime !== 31) return
        v.removeEventListener('seeked', settled)
        resolve()
      }
      v.addEventListener('seeked', settled)
      v.currentTime = 31
    })
  })
  if (detached)
    await video.evaluate((v: HTMLVideoElement) => {
      v.removeAttribute('src')
      v.load()
    })
  await page.close({ runBeforeUnload: true })
}

async function closeGroupFilm(
  page: Page,
  {
    origin,
    household,
    film,
    session,
  }: Awaited<ReturnType<typeof chooseGroupFilm>>,
) {
  const tab = await page.context().newPage()
  await tab.goto(page.url())
  const play = tab.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(play)
  await play.click()
  const video = tab.getByLabel('Reprodução do filme')
  await expect(video).toHaveJSProperty('paused', false)
  const url = '/api/casa/posicao'
  await closeDuringPause(tab, video, url)
  for (const attendees of [
    ['iara', 'teo'],
    ['teo', 'iara'],
  ]) {
    await expect
      .poll(async () => {
        const reply = await page.request.post(url, {
          headers: { origin },
          data: { household, film, session, attendees },
        })
        return (await reply.json()).position
      })
      .toBe(31000)
  }
  // Both browser reads use the stored chooser. Verify each viewer independently.
  const { deviceToken } = await engineRun((engine) =>
    engine.run(pairTv(household), { owner: 'bruno' }),
  )
  for (const viewer of ['iara', 'teo']) {
    const saved = await engineRun((engine) =>
      engine.run(tvPosition(deviceToken, [viewer], film)),
    )
    expect(saved.position).toBe(31000)
  }
}

test('offline playback appears once in another device’s history and resumes on the web', async ({
  page,
}) => {
  const household = 'casa-do-bruno'
  const person = 'bruno'
  const { deviceToken } = await engineRun((engine) =>
    engine.run(pairTv(household), { owner: person }),
  )
  const film = 'tt9000103'
  const day = '2026-11-10'
  const at = Date.parse(day + 'T19:00Z')
  const send = async (data: object) => {
    const response = await page.request.post('/api/tv/sincronizar', {
      headers: { Authorization: 'Bearer ' + deviceToken },
      data: { person, day, film, ...data },
    })
    expect(response.ok()).toBe(true)
  }
  const watched = {
    id: crypto.randomUUID(),
    position: 0,
    completed: true,
    rating: 9,
    at,
  }
  await send(watched)
  await send({ id: crypto.randomUUID(), position: 18000, at: at + 60000 })
  await send(watched)
  await loginAsBruno(page)
  await page.goto('/filme/' + film)
  await expect(
    page.getByRole('button', { name: 'Continuar de 0:18' }),
  ).toBeVisible()
  await page.goto('/diario')
  await expect(
    page.getByRole('button', { name: /^Cidade de Vidro.*4,5 de 5 estrelas/ }),
  ).toHaveCount(1)
  const { seen } = await engineRun((engine) => engine.run(personView(person)))
  expect(
    seen.filter((e) => e.film === film && e.source === 'Finder TV'),
  ).toMatchObject([{ watched: day, rating: 4.5 }])
})

async function preferOtherHouseholdForNextEpisode() {
  const { household } = await engineRun((engine) =>
    engine.run(createHousehold({ name: 'Outra sala', members: ['iara'] }), {
      owner: 'bruno',
    }),
  )
  const target = { episode: 'tt9050733', season: 2, number: 1 }
  const access = { household }
  const owner = { owner: 'bruno' }
  const { revisions } = await engineRun((engine) =>
    engine.run(
      tvPosition(access, ['bruno'], 'tt9050703', undefined, undefined, target),
      owner,
    ),
  )
  await engineRun((engine) =>
    engine.run(
      tvPosition(access, ['bruno'], 'tt9050703', 23000, revisions, target),
      owner,
    ),
  )
}

test('a gap requires a deliberate skip even with autoplay enabled @layout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.clock.install()
  // The synthetic gap's writes never reach Bruno's shared history.
  await keepPositionsInPage(page)
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.nextEpisode?.code === 'T2E1')
      json.nextEpisode.missing = { code: 'T1E3', episode: 'tt9050799' }
    await route.fulfill({ response, json })
  })
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  await video.evaluate(async (v: HTMLVideoElement) => {
    await v.play()
    v.currentTime = v.duration
  })
  const skip = page.getByRole('button', { name: 'Pular para T2E1' })
  await expect(skip).toBeVisible()
  await page.clock.runFor(11000)
  await expect(video).toBeVisible()
  await snap(page, info, 'episode-gap', video.locator('..'))
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(skip).toBeHidden()
  const next = page.getByRole('button', { name: 'Próximo episódio' })
  if (info.project.name === 'mobile') await next.tap()
  else {
    await video.hover()
    await next.click()
  }
  await skip.click()
  await expect(page.getByLabel('Reprodução de T2E1')).toBeVisible()
})

test('episode countdown cancels, then advances once across seasons on replay', async ({
  page,
}, info) => {
  await preferOtherHouseholdForNextEpisode()
  await loginAsBruno(page)
  await page.clock.install()
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  const end = async () => {
    await video.evaluate(async (v: HTMLVideoElement) => {
      await v.play()
      v.currentTime = v.duration
    })
    await expect(page.getByText('Episódio visto.')).toBeVisible()
  }
  await end()
  const cancel = page.getByRole('button', { name: 'Cancelar' })
  const seasons = page
    .getByRole('list', { name: 'Temporada 1' })
    .locator('../..')
  await snap(page, info, 'countdown', seasons)
  await expect(cancel).toBeVisible()
  await cancel.click()
  await page.clock.runFor(11000)
  await expect(video).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Reproduzir agora T2E1' }),
  ).toBeVisible()
  const requests = playbackRequestsForNext(page)
  await end()
  await expect(cancel).toBeVisible()
  await page.clock.runFor(11000)
  const next = page.getByLabel('Reprodução de T2E1')
  await expect(next).toBeVisible()
  await next.evaluate(async (v: HTMLVideoElement) => {
    await v.play()
    v.currentTime = v.duration
  })
  await expect(page.getByText('Episódio visto.')).toBeVisible()
  await expect(cancel).toHaveCount(0)
  expect(requests).toEqual([
    ['resolver', 'casa-do-bruno'],
    ['posicao', 'casa-do-bruno'],
    ['posicao', 'casa-do-bruno'],
  ])
})

test('IntroDB markers skip the recap and the intro and start the countdown at the credits; an episode without them shows nothing', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  const at = (seconds: number) =>
    video.evaluate(async (v: HTMLVideoElement, s) => {
      v.muted = true
      await v.play()
      v.currentTime = s
    }, seconds)
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  const recap = page.getByRole('button', { name: 'Pular resumo' })
  const intro = page.getByRole('button', { name: 'Pular abertura' })
  await at(1)
  await snap(page, info, 'skip-recap', video.locator('..'))
  await recap.click()
  await expect(recap).toHaveCount(0)
  expect(await time()).toBeGreaterThanOrEqual(8.5)
  await at(12)
  await intro.click()
  await expect(intro).toHaveCount(0)
  expect(await time()).toBeGreaterThanOrEqual(30)
  await at(51)
  const countdown = page
    .getByRole('status')
    .filter({ hasText: /Próximo episódio/u })
  await expect(countdown).toContainText(/Próximo episódio em \d+ s/u)
  await snap(page, info, 'credits-countdown', video.locator('..'))
  expect(await video.evaluate((v: HTMLVideoElement) => v.ended)).toBe(false)
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await at(0)
  await expect(countdown).toHaveCount(0)

  await page.goto('/serie/tt9050703')
  await browseSeason(page, 2)
  const second = page.getByRole('button', { name: 'Reproduzir T2E1' })
  await reactHydrated(second)
  await second.click()
  const unmarked = page.getByLabel('Reprodução de T2E1')
  for (const seconds of [1, 12, 51]) {
    await unmarked.evaluate(async (v: HTMLVideoElement, s) => {
      v.muted = true
      await v.play()
      v.currentTime = s
    }, seconds)
    await expect(recap).toHaveCount(0)
    await expect(intro).toHaveCount(0)
  }
  await expect(countdown).toHaveCount(0)
})

function playbackRequestsForNext(page: Page) {
  const requests: string[][] = []
  page.on('request', (r) => {
    const action = r.url().split('/').at(-1)
    if (
      (action === 'resolver' || action === 'posicao') &&
      r.postDataJSON().episodeId === 'tt9050733'
    )
      requests.push([action, r.postDataJSON().household])
  })
  return requests
}

test('auto-skip jumps past the recap and intro without a tap', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/reproducao')
  await page
    .getByRole('checkbox', {
      name: 'Pular aberturas e resumos automaticamente',
    })
    .check()
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  for (const [inside, end] of [
    [1, 8.5],
    [12, 30],
  ] as const) {
    await video.evaluate(async (v: HTMLVideoElement, seconds) => {
      v.muted = true
      await v.play()
      v.currentTime = seconds
    }, inside)
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThanOrEqual(end)
  }
})

test('disabling autoplay leaves the next episode available manually', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/reproducao')
  await page
    .getByRole('checkbox', {
      name: 'Reproduzir o próximo episódio automaticamente',
    })
    .uncheck()
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  await page
    .getByLabel('Reprodução de T1E2')
    .evaluate(async (v: HTMLVideoElement) => {
      await v.play()
      v.currentTime = v.duration
    })
  const manual = page.getByRole('button', { name: 'Reproduzir agora T2E1' })
  await expect(manual).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancelar' })).toHaveCount(0)
  await snap(
    page,
    info,
    'manual',
    page.getByRole('list', { name: 'Temporada 1' }).locator('../..'),
  )
  await manual.click()
  await expect(page.getByLabel('Reprodução de T2E1')).toBeVisible()
})

async function startFilm(page: Page, start: Locator) {
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  // Resolution can still be in flight. Measure the advancing clock only
  // after the player has actually mounted.
  await video.waitFor({ state: 'visible' })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  return video
}

/** A Casa without Real-Debrid as the server answers it: the ranked torrents
 * to a browser, the chosen one to a device with its own engine (the
 * resolver's side is in engine.test.ts; its addons are on the network). */
async function torrentOnlyCasa(page: Page) {
  const hash = 'e8f4646f2f9980f97838b1cea2a709aeea44a530'
  const trackers = ['udp://tracker.example:1337/announce']
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as { torrents?: boolean }
    if (body.torrents)
      return route.fulfill({
        json: {
          torrent: { infoHash: hash, fileIdx: 0, trackers },
          next: 1,
          sources: [48],
        },
      })
    return route.fulfill({
      status: 422,
      json: {
        error: 'torrent_only',
        torrents: [
          {
            next: 1,
            magnet: 'magnet:?xt=urn:btih:' + hash,
            resolution: 1080,
            audio: ['pt-BR'],
            filename: 'As.Horas.Lentas.2021.1080p.mkv',
          },
        ],
      },
    })
  })
  return { hash, trackers }
}

test('without Real-Debrid, the web plays a torrent through the engine on this computer, or says how to install it', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const { hash, trackers } = await torrentOnlyCasa(page)
  let engine = false
  const created: unknown[] = []
  const origins: (string | null)[] = []
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, async (route) => {
    const url = new URL(route.request().url())
    const cors = { 'access-control-allow-origin': new URL(page.url()).origin }
    if (!engine || url.port !== '11471') return route.abort('connectionrefused')
    if (url.pathname === '/filmes')
      return route.fulfill({
        headers: cors,
        json: { service: 'filmes-motor', version: '0.1.0', ready: true },
      })
    if (url.pathname === `/${hash}/create`) {
      created.push(route.request().postDataJSON())
      return route.fulfill({
        headers: cors,
        json: { files: [{ name: 'As.Horas.Lentas.2021.webm' }] },
      })
    }
    if (url.pathname === `/${hash}/0`) {
      origins.push(await route.request().headerValue('origin'))
      const clip = readFileSync(new URL('fixture.webm', import.meta.url))
      return route.fulfill({
        headers: { ...cors, 'content-type': 'video/webm' },
        body: clip,
      })
    }
    return route.fulfill({ headers: cors, json: {} })
  })

  await page.goto('/filme/tt9000104')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  await start.click()
  await expect(
    page.getByText(/Este título não abre direto neste navegador/),
  ).toBeVisible()
  await openMotorOffer(page)
  // Playwright's desktop Chrome says Windows: its installer alone.
  await expect(
    page.getByRole('link', { name: 'Baixar para Windows' }),
  ).toHaveAttribute(
    'href',
    /\/releases\/download\/motor-v[\d.]+\/filmes-motor-windows-amd64\.msi$/,
  )
  await expect(page.getByRole('link', { name: /Linux/ })).toHaveCount(0)
  await snap(page, info, 'install-motor')

  engine = true
  await page.getByRole('button', { name: 'Assistir filme' }).click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  expect(created).toEqual([
    {
      torrent: { infoHash: hash },
      peerSearch: {
        sources: ['tracker:' + trackers[0], 'dht:' + hash],
        min: 40,
        max: 150,
      },
      guessFileIdx: false,
    },
  ])
  expect(origins[0]).toBe(new URL(page.url()).origin)
})

/** Three Fontes on the torrent list (#2639): the browser reaches none, and
 * the one she tries comes back with `chosen` as its reason. */
const fonteTorrents = (chosen?: string) =>
  [
    'Estacao.Norte.S01E02.DUAL.1080p.WEBRip.x265-CLARAO.mkv',
    'Estacao.Norte.S01E02.DUAL-AUDIO.GER-ENG.1080p.WEB.h264.mkv',
    'Estacao.Norte.S01E02.720p.WEB.h264.mp4',
  ].map((filename, i) => ({
    next: i + 1,
    magnet: 'magnet:?xt=urn:btih:' + String(i + 1).repeat(40),
    resolution: i < 2 ? 1080 : 720,
    audio: i < 2 ? ['de', 'en'] : [],
    filename,
    reason: chosen && i === 1 ? chosen : 'peers',
  }))

/** Answers the torrent list, holding the Fonte she taps until `release`. */
async function holdFonteResolver(page: Page) {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as { manual?: boolean }
    if (body.manual) await held
    return route.fulfill({
      status: 422,
      json: {
        error: 'torrent_only',
        torrents: fonteTorrents(body.manual ? 'format' : undefined),
      },
    })
  })
  return () => release()
}

test(
  'a Fonte tapped on the torrent list tries in the player and says why it did not play (#2639)',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    const release = await holdFonteResolver(page)
    await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
      route.abort('connectionrefused'),
    )
    await page.goto('/filme/tt9000104')
    const start = page.getByRole('button', {
      name: /^(Assistir filme|Continuar de )/u,
    })
    await reactHydrated(start)
    await start.click()
    await page.getByText('Trocar fonte').click()
    await snap(page, info, 'fonte-list', page.locator('#player'))
    const fonte = page.getByRole('button', { name: /Fonte 2/ })
    await expect(fonte).toContainText('áudio em alemão e inglês')
    await expect(page.getByRole('button', { name: /Fonte 3/ })).toContainText(
      'áudio não informado',
    )
    await expect(fonte).toContainText(
      'Sem conexão com esta fonte pelo navegador',
    )
    await expect(
      page.getByRole('link', { name: 'Abrir em app de torrent' }).nth(1),
    ).toHaveAttribute('href', 'magnet:?xt=urn:btih:' + '2'.repeat(40))
    // By keyboard as by touch: the Fonte is a button.
    await fonte.focus()
    await page.keyboard.press('Enter')
    await expect(fonte).toHaveAttribute('aria-pressed', 'true')
    await expect(fonte).toHaveAttribute('aria-busy', 'true')
    await snap(page, info, 'fonte-loading', page.locator('#player'))
    release()
    await expect(
      page.getByRole('alert').filter({ hasText: 'Fonte 2 ·' }),
    ).toHaveText('Fonte 2 · Formato não suportado neste navegador')
    await expect(fonte).not.toHaveAttribute('aria-busy', 'true')
    await snap(page, info, 'fonte-failed', page.locator('#player'))
  },
)

test('when the Casa’s debrid refuses, the web asks for independent sources and does not claim the Casa has none (#2568)', async ({
  page,
}) => {
  await loginAsBruno(page)
  const asked: { independent?: boolean }[] = []
  await page.route('**/api/tv/resolver', async (route) => {
    asked.push(route.request().postDataJSON() as { independent?: boolean })
    return route.fulfill({
      status: 422,
      json: {
        error: 'torrent_only',
        debrid: 'provider_denied',
        torrents: [
          {
            next: 1,
            magnet: 'magnet:?xt=urn:btih:' + 'a'.repeat(40),
            resolution: 1080,
            audio: ['pt-BR'],
            filename: 'Mare.Baixa.2015.1080p.mkv',
          },
        ],
      },
    })
  })
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  await page.goto('/filme/tt9000102')
  // Earlier tests may leave Bruno a resume point on this film.
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de )/u,
  })
  await reactHydrated(start)
  await start.click()
  // The outcome, with no word on debrid or torrent (#2567).
  const outcome = page.getByText(/Este título não abre direto neste navegador/)
  await expect(outcome).toBeVisible()
  await expect(outcome).not.toContainText(/debrid|torrent|Motor/i)
  expect(asked[0]?.independent).toBe(true)
})

/** The Motor on this computer, as the browser sees it: it plays the torrent
 * and has two frames of whatever file it is asked about. */
async function motorWithFrames(page: Page, hash: string) {
  const sheets: URLSearchParams[] = []
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, async (route) => {
    const url = new URL(route.request().url())
    const headers = {
      'access-control-allow-origin': new URL(page.url()).origin,
    }
    if (url.port !== '11471') return route.abort('connectionrefused')
    if (url.pathname === '/filmes/thumbnails') {
      sheets.push(url.searchParams)
      return route.fulfill({
        headers,
        json: { key: 'k1', interval: 1, count: 2, ready: [0, 1], done: true },
      })
    }
    if (url.pathname.startsWith('/filmes/thumbnails/k1/'))
      return route.fulfill({
        headers: { ...headers, 'content-type': 'image/svg+xml' },
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#c84"/></svg>',
      })
    if (url.pathname === `/${hash}/0`)
      return route.fulfill({
        headers: { ...headers, 'content-type': 'video/webm' },
        body: readFileSync(new URL('fixture.webm', import.meta.url)),
      })
    const json =
      url.pathname === '/filmes'
        ? { service: 'filmes-motor', version: '0.1.0', ready: true }
        : { files: [{ name: 'As.Horas.Lentas.2021.webm' }] }
    return route.fulfill({ headers, json })
  })
  return sheets
}

/** Plays the film and points at the seek bar, which holds the slider (the
 * slider itself has no size). */
async function playAndPoint(page: Page, film: string) {
  await page.goto('/filme/' + film)
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  const bar = page.getByRole('slider', { name: 'Buscar' }).locator('xpath=..')
  await bar.hover({ position: { x: 120, y: 12 } })
  return { video, bar, frame: page.locator('[data-seek-thumbnail] img') }
}

test('scrubbing shows the Motor’s frames for a torrent and then a Real-Debrid link, and only the time without it', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const asked: string[] = []
  page.on('request', (request) => {
    if (/^http:\/\/127\.0\.0\.1:1147[01]\//.test(request.url()))
      asked.push(request.url())
  })

  // A Real-Debrid link, and this browser never found the Motor: only the
  // time, and the loopback is not touched (Chrome would ask the person).
  let shown = await playAndPoint(page, 'tt9000102')
  await expect(shown.bar.getByRole('status')).toHaveText(/\d:\d\d/)
  await expect(shown.frame).toHaveCount(0)
  await snap(page, info, 'scrub-time-only')
  expect(asked).toEqual([])

  // A torrent through the Motor: its frames over the time.
  const { hash } = await torrentOnlyCasa(page)
  const sheets = await motorWithFrames(page, hash)
  shown = await playAndPoint(page, 'tt9000104')
  await expect(shown.frame).toBeVisible()
  await expect(shown.frame).toHaveAttribute(
    'src',
    /\/filmes\/thumbnails\/k1\/\d\.jpg$/,
  )
  await snap(page, info, 'scrub-thumbnail')
  expect(sheets[0]?.get('src')).toBe(`http://127.0.0.1:11471/${hash}/0`)

  // The Motor found once, a Real-Debrid link gets frames from it too: the
  // Motor reads the link on this computer.
  await page.unroute('**/api/tv/resolver')
  shown = await playAndPoint(page, 'tt9000102')
  await expect(shown.frame).toBeVisible()
  const link = await shown.video.evaluate((v: HTMLVideoElement) => v.currentSrc)
  expect(sheets.at(-1)?.get('src')).toBe(link)
  expect(link).not.toContain('127.0.0.1')
})

const hlsFixture = (file: string) =>
  readFileSync(new URL('fixture-hls/' + file, import.meta.url))

/** What the page asks the resolver. */
type Asked = {
  from: number
  browser?: boolean
  torrents?: boolean
  motor?: boolean
  remux?: boolean
}

/** A Casa with Real-Debrid whose only files are MKVs with DTS: a browser is
 * told each needs the remux (#1940). `files` are the links Real-Debrid
 * gives, in the server's order. */
async function mkvOnlyCasa(page: Page, files: string[]) {
  const asked: Pick<Asked, 'from' | 'browser' | 'motor' | 'remux'>[] = []
  await page.route('**/api/tv/resolver', async (route) => {
    const { from, browser, motor, remux } = route
      .request()
      .postDataJSON() as Asked
    asked.push({ from, browser, motor, remux })
    const body = { from }
    const url = files[body.from]
    if (!url)
      return route.fulfill({ status: 404, json: { error: 'no_source' } })
    return route.fulfill({
      json: {
        url,
        manualFallback: true,
        remux: true,
        next: body.from + 1,
        sources: files.map((_, i) => i + 1),
      },
    })
  })
  return asked
}

/** The Motor with its ffmpeg on the loopback: it remuxes to HLS (the
 * fixture's H.264 and AAC playlist) the file it is given. Gives the files it
 * was asked to remux. */
async function remuxingMotor(page: Page) {
  const relayed: string[] = []
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, async (route) => {
    const url = new URL(route.request().url())
    const cors = { 'access-control-allow-origin': new URL(page.url()).origin }
    if (url.port !== '11471') return route.abort('connectionrefused')
    if (url.pathname === '/filmes')
      return route.fulfill({
        headers: cors,
        json: { service: 'filmes-motor', ready: true, remux: true },
      })
    const hls = /^\/hlsv2\/(\w+)(?:\/(.+))?$/.exec(url.pathname)
    if (!hls) return route.abort()
    if (route.request().method() === 'DELETE')
      return route.fulfill({ headers: cors, status: 204 })
    if (hls[2] === 'master.m3u8') {
      relayed.push(url.searchParams.get('mediaURL') ?? '')
      return route.fulfill({
        headers: { ...cors, 'content-type': 'application/vnd.apple.mpegurl' },
        body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=300000,CODECS="avc1.64000c,mp4a.40.2"\nmedia.m3u8\n',
      })
    }
    return route.fulfill({ headers: cors, body: hlsFixture(hls[2] ?? '') })
  })
  return relayed
}

test('with the Motor, an MKV with DTS from Real-Debrid plays through its HLS remux, with sound', async ({
  page,
}) => {
  await loginAsBruno(page)
  const file = 'https://rd.example/d/ABC/As.Horas.Lentas.2021.1080p.DTS.mkv'
  const asked = await mkvOnlyCasa(page, [file])
  const relayed = await remuxingMotor(page)
  // No video byte reaches the site's server: only the Motor reads the file.
  const toSite: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (
      url.origin === new URL(page.url()).origin &&
      /\.(mkv|m4s|m3u8)$/.test(url.pathname)
    )
      toSite.push(url.pathname)
  })
  await page.goto('/filme/tt9000302')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(1)
  await expect
    .poll(() =>
      video.evaluate(
        (v) =>
          (v as HTMLVideoElement & { webkitAudioDecodedByteCount: number })
            .webkitAudioDecodedByteCount,
      ),
    )
    .toBeGreaterThan(0)
  expect(relayed).toEqual([file])
  expect(asked).toEqual([{ from: 0, browser: true }])
  expect(toSite).toEqual([])
  // The next play asks beside the Motor from the start (#2763).
  await page.goto('/filme/tt9000302')
  const again = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(again)
  await again.click()
  await expect
    .poll(() => asked.at(-1))
    .toEqual({
      from: 0,
      motor: true,
      remux: true,
    })
})

test('a browser that found the Motor before asks for torrents too from the start, and plays without them while it is off (#2763)', async ({
  page,
}) => {
  await loginAsBruno(page)
  const { hash } = await torrentOnlyCasa(page)
  await motorWithFrames(page, hash)
  const { video } = await playAndPoint(page, 'tt9000104')
  const source = () => video.evaluate((v: HTMLVideoElement) => v.currentSrc)
  expect(await source()).toBe(`http://127.0.0.1:11471/${hash}/0`)

  // A Casa with a debrid: the torrent ranks ahead beside the Motor.
  const asked: Asked[] = []
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as Asked
    asked.push(body)
    if (!body.torrents) return route.fallback()
    return route.fulfill({
      json: {
        torrent: { infoHash: hash, fileIdx: 0, trackers: [] },
        next: 1,
        sources: [1, 2],
      },
    })
  })
  await playAndPoint(page, 'tt9000104')
  expect(asked[0]).toMatchObject({ from: 0, torrents: true, motor: true })
  expect(asked[0]).not.toHaveProperty('browser')
  expect(await source()).toBe(`http://127.0.0.1:11471/${hash}/0`)

  // The Motor off: the page asks as one without it.
  await page.unroute(/^http:\/\/127\.0\.0\.1:1147[01]\//)
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  asked.length = 0
  await page.goto('/filme/tt9000104')
  const again = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(again)
  await again.click()
  await expect.poll(() => asked.length).toBeGreaterThan(0)
  expect(asked[0]).toMatchObject({ from: 0, browser: true })
  expect(asked[0]).not.toHaveProperty('motor')
})

test('a provider outage pauses replacement of a silent file until the viewer retries', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const requests: number[] = []
  await page.route('**/api/tv/resolver', async (route) => {
    requests.push(route.request().postDataJSON().from)
    if (requests.length === 2)
      return route.fulfill({
        status: 502,
        json: { error: 'provider_unavailable' },
      })
    return route.fulfill({
      json: {
        url: `http://localhost:${GOOGLE_PORT}/fixture.webm`,
        next: requests.length === 1 ? 1 : 2,
        sources: [1, 2],
        manualFallback: true,
        remux: requests.length === 1,
      },
    })
  })
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const said = page.getByText(/O Real-Debrid não respondeu/)
  await expect(said).toBeVisible()
  await expect(page.getByText(/HTTP \d/)).toHaveCount(0)
  await snap(page, info, 'outage', said.locator('..'))
  expect(requests).toEqual([0, 1])
  await expect(page.getByRole('button', { name: 'Fonte 1' })).toHaveCount(0)
  await page.evaluate(() => {
    document.addEventListener(
      'seeking',
      (event) => {
        if (event.target instanceof HTMLVideoElement)
          event.target.dataset.resumedAt = String(event.target.currentTime)
      },
      { capture: true, once: true },
    )
  })
  await page.getByRole('button', { name: 'Tentar novamente' }).click()
  const resumed = page.getByLabel('Reprodução do filme')
  await expect
    .poll(async () => Number(await resumed.getAttribute('data-resumed-at')))
    .toBeGreaterThan(2)
  expect(requests).toHaveLength(3)
})

test('without the Motor, an MKV the browser plays silent falls back once, then hands off to VLC', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const files = [
    'https://rd.example/d/1/As.Horas.Lentas.2021.1080p.DTS.mkv',
    'https://rd.example/d/2/As.Horas.Lentas.2021.720p.AC3.mkv',
  ]
  const asked = await mkvOnlyCasa(page, files)
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  // Chrome opens these, with no audio it can decode.
  await page.route('https://rd.example/**', (route) =>
    route.fulfill({
      contentType: 'video/webm',
      body: readFileSync(new URL('fixture.webm', import.meta.url)),
    }),
  )
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  // Each silent file must play for two seconds. Observe the automatic
  // switch before waiting for the second file's handoff.
  await expect.poll(() => asked.map((a) => a.from)).toEqual([0, 1])
  await expect(await vlcLink(page)).toHaveAttribute('href', 'vlc://' + files[1])
  expect(asked.map((a) => a.from)).toEqual([0, 1])
  await openMotorOffer(page)
  await expect(
    page.getByText(/Com o Motor do filmes instalado neste computador/),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Baixar para Windows' }),
  ).toBeVisible()
  await snap(page, info, 'handoff-mkv', page.locator('#player').locator('..'))
  const pick = page.waitForRequest('**/api/tv/resolver')
  await page.getByRole('button', { name: 'Fonte 1', exact: true }).click()
  expect((await pick).postDataJSON()).toMatchObject({
    from: 0,
    manual: true,
    failedFiles: [],
  })
  await expect(await vlcLink(page)).toHaveAttribute('href', 'vlc://' + files[0])
  expect(asked.map((a) => a.from)).toEqual([0, 1, 0])
})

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

async function advancingVideo(video: Locator, savedSeconds: number) {
  const playing = () =>
    video.evaluate((v: HTMLVideoElement) =>
      v.paused || v.seeking ? -1 : v.currentTime,
    )
  await expect.poll(playing).toBeGreaterThan(savedSeconds)
  const first = await playing()
  expect(first).toBeGreaterThan(savedSeconds)
  await expect.poll(playing).toBeGreaterThan(first + 0.25)
  return first
}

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
  const said = page.getByText(/O Real-Debrid bloqueou o arquivo/)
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

// Pausing in the mobile audio tests must leave Bruno's next episode
// unchanged for the desktop project, which shares the same fixture.
async function isolateEpisodePosition(page: Page) {
  await page.route('**/api/tv/posicao', (route) =>
    route.fulfill({ json: { revisions: [1], position: 0 } }),
  )
}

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
    await snap(page, info, 'fallback-landscape-' + surface, frame)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect
      .poll(async () => (await video.boundingBox())?.height)
      .toBeLessThan(844)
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

test('the player’s keys act on the film in and out of full screen, ? lists them over an open panel, and a field and the browser keep theirs (#3488)', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  const frame = page.locator('[data-player]')
  const media = (key: 'paused' | 'currentTime' | 'muted') =>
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

  // The file has 60 s.
  const walk = async () => {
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
    const volume = () => video.evaluate((v: HTMLVideoElement) => v.volume)
    await page.keyboard.press('ArrowDown')
    await expect.poll(volume).toBeCloseTo(0.95, 2)
    await page.keyboard.press('ArrowUp')
    await expect.poll(volume).toBeCloseTo(1, 2)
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
  await walk()

  const list = page.getByRole('dialog', { name: 'Atalhos do teclado' })
  const listed = async () => {
    await page.keyboard.press('?')
    await expect(list).toBeVisible()
    await expect(list.getByText('Avançar 10 segundos')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(list).toHaveCount(0)
  }
  const whole = () => page.evaluate(() => Boolean(document.fullscreenElement))
  await page.keyboard.press('f')
  await expect.poll(whole).toBe(true)
  await walk()
  await listed()
  await expect(frame).toBeFocused()
  await page.keyboard.press('f')
  await expect.poll(whole).toBe(false)

  // Over an open panel, which stays under it with the choice she was on.
  await frame.getByRole('button', { name: 'Velocidade', exact: true }).click()
  const speed = page.getByRole('dialog', { name: 'Velocidade' })
  const choice = speed.getByRole('radio', { name: '1,5×' })
  await choice.focus()
  await page.keyboard.press('?')
  await expect(list).toBeVisible()
  await snap(page, info, 'keys', frame)
  await page.keyboard.press('l')
  await expect.poll(() => media('currentTime')).toBeCloseTo(10, 0)
  await page.keyboard.press('?')
  await expect(list).toHaveCount(0)
  await expect(choice).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(speed).toHaveCount(0)

  // The browser's: a digit with Alt changes its tab, with Control its zoom.
  await frame.focus()
  for (const key of ['Alt+5', 'Control+5', 'Control+k', 'Alt+ArrowUp'])
    await page.keyboard.press(key)
  expect(await media('paused')).toBe(true)
  await at('ArrowRight', 20)

  await frame.getByRole('button', { name: 'Opções', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Opções' })
    .getByRole('button', { name: 'Relatar problema' })
    .click()
  const field = page
    .getByRole('dialog', { name: 'Relatar problema' })
    .getByRole('textbox', { name: 'O que aconteceu?' })
  await field.pressSequentially('k?5m')
  await expect(field).toHaveValue('k?5m')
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

/** One file per language, best first, as the resolver lists them. */
function filesIn(...tags: string[]) {
  return tags.map((tag, i) => ({
    next: i + 1,
    fileId: String(i + 1).repeat(64),
    audio: [tag],
  }))
}

/** The film's page, and its button once a press works. */
async function filmPage(page: Page) {
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  return start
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
  await expect(audio.getByRole('alert')).toContainText('Real-Debrid bloqueou')
  await snap(page, info, 'audio-restricted')
  await expect(audio.getByRole('radio', { name: /Alemão/ })).toHaveCount(0)
  await expect(
    audio.getByRole('radio', { name: /Inglês e Hindi/ }),
  ).toBeChecked()
  expect(await original?.evaluate((v) => v.isConnected)).toBe(true)
  await page.keyboard.press('Escape')
  const panel = await openSources(page)
  await expect(panel.getByRole('radio', { name: /Fonte 2/ })).toHaveCount(0)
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
        await expect(
          sources.getByRole('radio', { name: /Fonte 10/ }),
        ).toHaveCount(0)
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
  const off = panel.getByRole('radio', { name: /Sem legendas/ })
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
    await expect(
      page.locator(':fullscreen').getByRole('link', { name: 'Abrir no app' }),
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
    await page.getByRole('button', { name: 'Voz', exact: true }).click()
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
