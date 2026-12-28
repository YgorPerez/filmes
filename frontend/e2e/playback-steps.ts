// What more than one of the `playback-*.e2e.ts` files does with the player.
import { shownSubtitle, openPlayerPanel, wholePlayer } from './playback-support'
import type { BrowserContext, Locator, Page } from '@playwright/test'
import { setHouseholdLogin } from '@filmes/engine'
import { engineRun, expect, reactHydrated } from './support'

export function playbackRequests(page: Page, action: 'assistida' | 'posicao') {
  const methods: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/' + action))
      methods.push(request.method())
  })
  return methods
}

/** What the addons say of the fixture's two sources, as the server reads it
 * from their release names (#2046). */
export const SOURCE_DETAILS = [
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
export async function describedSources(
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

/** Voz' tracks. */
export async function audioGroup(page: Page) {
  await openPlayerPanel(page, 'Voz')
  return page
    .getByRole('dialog', { name: 'Voz', exact: true })
    .getByRole('group', { name: 'Voz', exact: true })
}

/** Picks one version of a language, behind the arrow of its line in Voz or
 * Legenda, already open, and comes back to the line. */
export async function pickVersion(
  page: Page,
  language: string,
  version: RegExp,
) {
  await page.getByRole('button', { name: 'Versões: ' + language }).click()
  await page
    .getByRole('dialog', { name: language, exact: true })
    .getByRole('radio', { name: version })
    .click()
  await page.getByRole('button', { name: 'Voltar ao menu' }).click()
}

/** Legenda, open. */
export async function subtitlesPanel(page: Page) {
  await openPlayerPanel(page, 'Legenda')
  return page.getByRole('dialog', { name: 'Legenda', exact: true })
}

const TIME = 'Legenda fora de tempo?'

/** From Legenda, already open: the page that moves the subtitle in time. */
export async function subtitleTime(page: Page) {
  await page.getByRole('button', { name: TIME }).press('Enter')
  return page.getByRole('dialog', { name: TIME })
}

export async function pauseWithSubtitles(video: Locator, position = 56) {
  await video.evaluate((v: HTMLVideoElement, time) => {
    v.pause()
    v.currentTime = time
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR').mode = 'showing'
  }, position)
  await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
}

/** Detalhes (#2055), from the top bar, with "Dados técnicos" opened by the
 * keyboard (#3760): Space is not the player's pause there. */
export async function openTechnical(page: Page) {
  await wholePlayer(page)
  await page.getByRole('button', { name: 'Detalhes', exact: true }).click()
  const panel = page.getByRole('dialog', { name: 'Detalhes' })
  const paused = () =>
    page.evaluate(() => document.querySelector('video')?.paused)
  const before = await paused()
  await panel.locator('summary').press('Space')
  await expect(panel.locator('details')).toHaveAttribute('open')
  expect(await paused()).toBe(before)
  return panel
}

/** Lines of "Dados técnicos", by name. */
export async function expectPlaying(
  page: Page,
  facts: Record<string, (string | RegExp)[]>,
) {
  await page.keyboard.press('Escape')
  const panel = await openTechnical(page)
  for (const [label, lines] of Object.entries(facts))
    await expect(
      panel
        .locator('dl > div')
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
export async function holdClock(page: Page, ahead = 1000) {
  // The page's clock goes on between the read and the pause: on a busy machine
  // it gets past the time asked for, which `pauseAt` refuses, and it is read
  // again (#4821).
  await expect(async () =>
    page.clock.pauseAt(await page.evaluate((ms) => Date.now() + ms, ahead)),
  ).toPass()
}
export const CUT_PROMPT = /^Acertar o corte · Toque ou Espaço/

export const inFullscreen = (page: Page) =>
  page.evaluate(() => Boolean(document.fullscreenElement))

/** Qualidade › Ver todas as fontes, the list of the other sources (#3652). */
export async function openSources(page: Page) {
  await openPlayerPanel(page, 'Qualidade')
  await page
    .getByRole('dialog', { name: 'Qualidade' })
    .getByRole('button', { name: /^Ver todas as fontes/ })
    // A new player may take the panel away here: `choosePlaying` opens it again.
    .click({ timeout: 5000 })
  return page.getByRole('dialog', { name: 'Fonte' })
}

/** A source of the list, by its number: the card does not say it (#3645). */
export const sourceRadio = (panel: Locator, next: number) =>
  panel.locator(`input[type="radio"][value="${next}"]`)

/** The player's side panel offers the other sources (#1939). */
export async function switchSource(page: Page, shown?: () => Promise<void>) {
  const panel = await openSources(page)
  await expect(sourceRadio(panel, 1)).toBeChecked()
  await shown?.()
  await sourceRadio(panel, 2).click()
}

/** The new source plays in a new player, whose panel has it checked. The panel
 * checks a pick at once (#3914), so the change is over when its mark goes. */
export async function choosePlaying(page: Page) {
  const panel = page.getByRole('dialog', { name: 'Fonte' })
  // A fallback after a media error swaps the player on its own time.
  await expect(async () => {
    if (!(await panel.count())) await openSources(page)
    await expect(sourceRadio(panel, 2)).toBeChecked({
      timeout: 1000,
    })
  }).toPass()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(page.locator('[data-changing]')).toHaveCount(0)
}

export async function enterCasa(page: Page) {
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

/** Play or resume, on a film's page. */
export const START = /^(Assistir filme|Continuar de )/u

/** VLC, folded under the way out that works on this device (#2762). */
export async function vlcLink(page: Page) {
  const link = page.getByRole('link', { name: 'Abrir no VLC' })
  const fold = page.getByText('Usar outro player')
  await expect(link.or(fold).first()).toBeVisible()
  if (!(await link.isVisible())) await fold.click()
  return link
}

/** Chrome on an Android phone. */
export const ANDROID_PHONE = {
  userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile',
  viewport: { width: 390, height: 844 },
}

/** Plays another source from the panel: the new player has it checked. */
export async function chooseSource(page: Page, name: string) {
  const panel = await openSources(page)
  const source = sourceRadio(panel, Number(name.replace('Fonte ', '')))
  await source.click()
  await expect(panel).toHaveCount(0)
  await openSources(page)
  await expect(source).toBeChecked()
  await page.keyboard.press('Escape')
}

export function playbackTracks(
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

/** Saves Bruno's position in Estação Norte T2E1 through the browser's API. */
export async function saveEpisodePosition(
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

export async function closeDuringPause(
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

export async function startFilm(page: Page, start: Locator) {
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

export async function advancingVideo(video: Locator, savedSeconds: number) {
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

// Pausing in the mobile audio tests must leave Bruno's next episode
// unchanged for the desktop project, which shares the same fixture.
export async function isolateEpisodePosition(page: Page) {
  await page.route('**/api/tv/posicao', (route) =>
    route.fulfill({ json: { revisions: [1], position: 0 } }),
  )
}

/** The film's page, and its button once a press works. */
export async function filmPage(page: Page) {
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  return start
}

/** A finger or the mouse on the player's bar (#3762), at seconds of the film.
 * `cancel` is the browser taking the finger away, not she letting go. */
export async function barPointer(page: Page, video: Locator, finger: boolean) {
  const touch = finger ? await page.context().newCDPSession(page) : undefined
  // The slider itself has no size.
  const bar = page.getByRole('slider', { name: 'Buscar' }).locator('xpath=..')
  if (!finger) await bar.hover()
  const at = async (second: number, beside = 0, up = 0) => {
    const { x, y, width, height } = (await bar.boundingBox())!
    const duration = await video.evaluate((v: HTMLVideoElement) => v.duration)
    return {
      x: x + (second / duration) * width + beside,
      y: y + height / 2 - up,
    }
  }
  const send = (
    type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
    touchPoints: { x: number; y: number }[] = [],
  ) => touch!.send('Input.dispatchTouchEvent', { type, touchPoints })
  return {
    bar,
    async press(second: number) {
      const point = await at(second)
      if (touch) return send('touchStart', [point])
      await page.mouse.move(point.x, point.y)
      await page.mouse.down()
    },
    async move(second: number, beside = 0, up = 0) {
      const point = await at(second, beside, up)
      if (touch) return send('touchMove', [point])
      await page.mouse.move(point.x, point.y, { steps: 4 })
    },
    release: () => (touch ? send('touchEnd') : page.mouse.up()),
    cancel: () => send('touchCancel'),
  }
}

/** What the browser heard of the TVs is in: the row is there, or never will be. */
export async function openOptions(page: Page) {
  const heard = page
    .waitForEvent('websocket')
    .then((socket) => socket.waitForEvent('framereceived'))
  await openPlayerPanel(page, 'Opções')
  await heard
  return page.getByRole('dialog', { name: 'Opções' })
}
