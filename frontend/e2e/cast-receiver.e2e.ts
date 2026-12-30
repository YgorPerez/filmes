// Transmitir to an old Chromecast (#4029): the site's player, the page Google
// would open on the device, and the server between them. Google's two scripts
// answer from here, and each side's messages go to the other as Cast would
// take them; nothing reaches Google. What the grant must not open is in
// `platform/cast.test.ts`.
import { audioProfile, audioProfileSet } from '@filmes/engine'
import { askLanguage } from '@filmes/finder/ask-language'
import { preparingNote } from '@filmes/finder/preparation-words'
import type { Browser, Page } from '@playwright/test'
import {
  instrument,
  markSubtitles,
  listen,
  expectMarks,
  type Log,
} from './playback-marks'
import { GOOGLE_PORT } from './servers'
import {
  advancingVideo,
  filmPage,
  openOptions,
  startFilm,
} from './playback-steps'
import { keepPositionsInPage } from './playback-support'
import {
  expect,
  engineRun,
  googleLogin,
  loginAsBruno,
  snap,
  snapSizes,
  test,
} from './support'

test.beforeEach(async ({ isMobile, page }, info) => {
  test.skip(
    Boolean(isMobile) && !info.tags.includes('@layout'),
    'Desktop only, including shared profile changes',
  )
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
})

const CHROMECAST =
  'Mozilla/5.0 (X11; Linux armv7l) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0.3440.106 Safari/537.36 CrKey/1.36.159268'

/** `cast.framework` of a page that casts, with one Chromecast. */
const SENDER = `
  const heard = { caststatechanged: new Set(), sessionstatechanged: new Set() }
  const channel = new Set()
  let session = null
  const tell = (sessionState) => heard.sessionstatechanged.forEach((hear) => hear({ sessionState }))
  const end = () => { session = null; tell('SESSION_ENDED') }
  const context = {
    setOptions: (options) => { window.castOptions = options },
    getCastState: () => 'NOT_CONNECTED',
    getCurrentSession: () => session,
    requestSession: async () => {
      await window.castOpens()
      session = {
        getSessionId: () => 'e2e',
        getCastDevice: () => ({ friendlyName: 'Chromecast da sala' }),
        getVolume: () => 0.5,
        setVolume: async () => {},
        isMute: () => false,
        setMute: async () => {},
        sendMessage: (_, message) => window.castSends(JSON.stringify(message)),
        addMessageListener: (_, hear) => channel.add(hear),
        removeMessageListener: (_, hear) => channel.delete(hear),
        addEventListener: () => {},
        removeEventListener: () => {},
        endSession: () => { void window.castEnds(); end() },
      }
      tell('SESSION_STARTED')
    },
    addEventListener: (type, hear) => heard[type].add(hear),
    removeEventListener: (type, hear) => heard[type].delete(hear),
  }
  window.castSays = (message) => channel.forEach((hear) => hear('urn:x-cast:cloud.temestudo.finder', message))
  window.castLost = end
  window.cast = { framework: { CastContext: { getInstance: () => context } } }
  window.__onGCastApiAvailable(true)
`

/** `cast.framework` of the page on the device. */
const RECEIVER = `
  const events = {}
  const context = {
    start: (options) => { window.castStarted(Object.keys(options.customNamespaces)[0]) },
    stop: () => {},
    addCustomMessageListener: (_, hear) => { window.castHears = (data) => hear({ data: JSON.parse(data) }) },
    sendCustomMessage: (_, sender, message) => { void window.castReplies(JSON.stringify(message)) },
    addEventListener: (type, hear) => { events[type] = hear },
  }
  window.castShutsDown = () => events.shutdown()
  window.cast = { framework: { CastReceiverContext: { getInstance: () => context } } }
`

type Fake = Record<
  'castSays' | 'castHears' | 'castLost' | 'castShutsDown',
  (message?: string) => void
>
const tell = (page: Page, name: keyof Fake, message?: string) =>
  page.evaluate(([call, said]) => (window as unknown as Fake)[call](said), [
    name,
    message,
  ] as const)
const google = (page: Page, script: string) =>
  page.route('https://www.gstatic.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: script }),
  )

/** The site on `page`, beside a Chromecast that opens Finder's receiver. */
async function besideChromecast(browser: Browser, page: Page, baseURL: string) {
  const room = await browser.newContext({
    baseURL,
    userAgent: CHROMECAST,
    viewport: { width: 1280, height: 720 },
  })
  const tv = await room.newPage()
  const refused: string[] = []
  tv.on('pageerror', ({ message }) => refused.push(message))
  tv.on('console', (said) => {
    if (/Content Security Policy/i.test(said.text())) refused.push(said.text())
  })
  await keepPositionsInPage(tv)
  await google(tv, RECEIVER)
  await google(page, SENDER)
  const { promise: namespace, resolve: started } =
    Promise.withResolvers<string>()
  await tv.exposeFunction('castStarted', started)
  await tv.exposeFunction('castReplies', (said: string) =>
    tell(page, 'castSays', said),
  )
  let sessions = 0
  await page.exposeFunction('castOpens', async () => {
    sessions++
    await tv.goto('/receptor')
    await namespace
  })
  await page.exposeFunction('castSends', (said: string) =>
    tell(tv, 'castHears', said),
  )
  await page.exposeFunction('castEnds', () => tell(tv, 'castShutsDown'))
  async function shutdown() {
    await tell(tv, 'castShutsDown')
    await expect.poll(async () => (await room.cookies()).length).toBe(0)
    expect(refused).toEqual([])
  }
  return { room, tv, refused, namespace, sessions: () => sessions, shutdown }
}

async function offerSubtitles(tv: Page) {
  await tv.route('**/api/tv/legendas', (route) =>
    route.fulfill({
      json: {
        subtitles: [
          {
            id: 'a',
            url: '/api/legendas/a.vtt',
            language: 'pt-BR',
            match: 'hash',
          },
          {
            id: 'b',
            url: '/api/legendas/b.vtt',
            language: 'en',
            match: 'imdb',
          },
        ],
      },
    }),
  )
  await tv.route('**/api/legendas/a.vtt', (route) =>
    route.fulfill({
      contentType: 'text/vtt',
      body: 'WEBVTT\n\n00:10.000 --> 00:59.000\nO farol apagou.\n',
    }),
  )
  await tv.route('**/api/legendas/b.vtt', (route) =>
    route.fulfill({ status: 404 }),
  )
}

function offerCastFile(tv: Page) {
  // The web player gets the fixture in WebM. Cast needs an MP4.
  return tv.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const file = (await response.json()) as { url: string }
    await route.fulfill({
      response,
      json: { ...file, url: new URL('/cast.mp4', file.url).href },
    })
  })
}

test.use({ hasTouch: true })

test("the site's player sends its film to Finder's receiver on a Chromecast, from the same point, and stays as its remote", async ({
  page,
  browser,
  baseURL,
}, info) => {
  await loginAsBruno(page)
  const { room, tv, refused, namespace } = await besideChromecast(
    browser,
    page,
    baseURL!,
  )
  try {
    await offerCastFile(tv)
    await keepPositionsInPage(page)
    await offerSubtitles(tv)
    const here = await startFilm(page, await filmPage(page))
    await here.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 20
    })
    const options = await openOptions(page)
    const choose = options.getByRole('button', { name: 'Ver na TV' })
    await expect(choose).toBeVisible()
    await expect(
      options.getByRole('button', { name: 'Transmitir' }),
    ).toHaveCount(0)
    await snap(page, info, 'cast-options')
    await choose.press('Enter')
    const cast = page.getByRole('button', { name: 'Chromecast pelo Chrome' })
    await expect(cast).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Finder na sua TV' }),
    ).toBeVisible()
    await snap(page, info, 'cast-choices')
    await cast.tap()
    expect(await namespace).toBe('urn:x-cast:cloud.temestudo.finder')

    const video = tv.locator('video')
    const now = () =>
      video.evaluate((v: HTMLVideoElement) => ({
        paused: v.paused,
        at: v.currentTime,
        picture: v.videoWidth > 0,
      }))
    await expect.poll(async () => (await now()).at).toBeGreaterThan(19)
    expect(await now()).toMatchObject({ paused: false, picture: true })
    // This player closes once the Chromecast has the film.
    await expect(here).toHaveCount(0)
    await expect(tv.locator('.cues span')).toHaveText('O farol apagou.')
    await snap(tv, info, 'cast-receiver-playing')

    await page.getByRole('button', { name: 'Pausar' }).click()
    await expect.poll(async () => (await now()).paused).toBe(true)
    await expect(tv.getByText('Pausado')).toBeVisible()
    await snapSizes(page, info, 'cast-remote')
    const paused = await now()
    const captions = page.getByRole('button', { name: 'Legenda', exact: true })
    const sheet = page.getByRole('dialog', { name: 'Legenda' })
    const off = sheet.getByRole('button', { name: 'Desligada' })
    const portuguese = sheet.getByRole('button', { name: /Português/ })
    await captions.press('Enter')
    await expect(portuguese).toHaveAttribute('aria-pressed', 'true')
    await snap(page, info, 'cast-subtitles-1280', sheet)
    const cue = tv.locator('.cues span')
    const size = () =>
      cue.evaluate((line) => parseFloat(getComputedStyle(line).fontSize))
    const start = () =>
      video.evaluate(
        (v: HTMLVideoElement) => v.textTracks[0]!.cues![0]!.startTime,
      )
    const original = await size()
    await sheet
      .getByRole('button', { name: 'Aumentar a legenda' })
      .press('Enter')
    await expect.poll(size).toBeGreaterThan(original)
    await snap(tv, info, 'cast-receiver-paused')
    await sheet
      .getByRole('button', { name: /Atrasar a legenda/ })
      .press('Enter')
    await expect.poll(start).toBeCloseTo(10.1)
    await expect(sheet.getByText('+0,1 s')).toBeVisible()
    await page.setViewportSize({ width: 390, height: 844 })
    const earlier = sheet.getByRole('button', { name: /Adiantar a legenda/ })
    await earlier.tap()
    await expect(sheet.getByText('0,0 s')).toBeVisible()
    await earlier.tap()
    await expect(sheet.getByText('−0,1 s')).toBeVisible()
    await expect.poll(start).toBeCloseTo(9.9)
    await snap(page, info, 'cast-adjustments-390', sheet)
    await sheet.getByRole('button', { name: 'Restaurar padrão' }).tap()
    await expect.poll(size).toBe(original)
    await expect(sheet.getByText('0,0 s')).toBeVisible()
    await expect.poll(start).toBe(10)
    expect(await now()).toEqual(paused)
    await off.press('Enter')
    await expect(tv.locator('.cues span')).toBeEmpty()
    await page.setViewportSize({ width: 390, height: 844 })
    await captions.tap()
    await expect(off).toHaveAttribute('aria-pressed', 'true')
    await snap(page, info, 'cast-subtitles-390', sheet)
    await portuguese.tap()
    await expect(tv.locator('.cues span')).toHaveText('O farol apagou.')
    await captions.tap()
    await sheet.getByRole('button', { name: 'Inglês' }).tap()
    await expect(
      page.getByText('Não foi possível carregar a legenda.'),
    ).toBeVisible()
    await expect(tv.locator('.cues span')).toHaveText('O farol apagou.')
    expect(await now()).toEqual(paused)
    await page.getByRole('button', { name: 'Reproduzir' }).click()
    await expect.poll(async () => (await now()).paused).toBe(false)

    // Its grant is a cookie no script reads, and nothing else is kept.
    const [cookie, ...others] = await room.cookies()
    expect(others).toEqual([])
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' })
    expect(
      await tv.evaluate(() => ({
        cookie: document.cookie,
        stored: localStorage.length + sessionStorage.length,
      })),
    ).toEqual({ cookie: '', stored: 0 })

    // Someone else takes the Chromecast.
    await tell(tv, 'castShutsDown')
    await tell(page, 'castLost')
    await expect(page.getByText('A transmissão terminou.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pausar' })).toHaveCount(0)
    await snap(page, info, 'cast-ended')
    await expect.poll(async () => (await room.cookies()).length).toBe(0)
    expect(refused).toEqual([])

    await tv.goto('/receptor')
    await expect(tv.getByRole('heading', { level: 1 })).toBeVisible()
    await snap(tv, info, 'cast-receiver-waiting')
  } finally {
    await room.close()
  }
})

test('the title the app opens in Chrome signs in, casts with one tap and stays as the remote (#4030)', async ({
  page,
  browser,
  baseURL,
}, info) => {
  const { room, tv, refused } = await besideChromecast(browser, page, baseURL!)
  const address = '/transmitir?titulo=tt9000101&ponto=20'
  try {
    await offerSubtitles(tv)
    // Signed out: the login comes back to the title, and to its point.
    await page.goto(address)
    await expect(page).toHaveURL(
      '/entrar?voltar=' + encodeURIComponent(address),
    )
    await googleLogin(page, 'bruno@example.org')
    await tv.clock.install()
    let preparing = 0
    // The first 48p file changes the voice. Only the third keeps English.
    await tv.route('**/api/tv/resolver', async (route) => {
      const request = route.request().postDataJSON() as { from: number }
      const { from } = request
      if (from === 1 && preparing++ < 2)
        return route.fulfill({ status: 409, json: { error: 'preparing' } })
      if (from === 4)
        return route.fulfill({ status: 404, json: { error: 'no_source' } })
      if (from === 3)
        return route.fulfill({
          status: 451,
          json: { error: 'file_restricted' },
        })
      const response = await route.fetch({
        postData: {
          ...request,
          from: 0,
          manual: false,
        },
      })
      const file = (await response.json()) as { url: string }
      await route.fulfill({
        json: {
          ...file,
          audio: [from === 1 ? 'de' : 'en'],
          selfSufficient: false,
          fileId: String(from + 1).repeat(64),
          url:
            new URL(from === 0 ? '/cast-96.mp4' : '/cast.mp4', file.url).href +
            '#source-' +
            (from + 1),
          next: from + 1,
          sources: [1, 2, 3, 4, 5],
          sourceDetails: [96, 48, 48, 48, 48].map((resolution, index) => ({
            next: index + 1,
            resolution,
            fileId: String(index + 1).repeat(64),
            audio: [index === 1 ? 'de' : 'en'],
            codec: 'H.264',
            release: 'Film.AAC',
          })),
        },
      })
    })
    await expect(page).toHaveURL(address)
    // On first login googleLogin records playback consent after the redirect.
    await page.reload()

    const cast = page.getByRole('button', { name: 'Transmitir' })
    await expect(cast).toBeEnabled()
    await snapSizes(page, info, 'cast-page')
    await cast.click()
    const video = tv.locator('video')
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(19)
    await page.getByRole('button', { name: 'Pausar' }).click()
    await expect(tv.getByText('Pausado')).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Legenda', exact: true }),
    ).toBeVisible()
    await snapSizes(page, info, 'cast-page-remote')
    const sheet = page.getByRole('dialog', { name: 'Legenda' })
    await page
      .getByRole('button', { name: 'Legenda', exact: true })
      .press('Enter')
    await sheet
      .getByRole('button', { name: 'Aumentar a legenda' })
      .press('Enter')
    await expect(sheet.getByText('102,5%')).toBeVisible()
    await sheet
      .getByRole('button', { name: /Atrasar a legenda/ })
      .press('Enter')
    await expect(sheet.getByText('+0,1 s')).toBeVisible()
    await page.keyboard.press('Escape')
    const preview = async (start: number) => {
      const cue = tv.locator('.cues span')
      await expect(cue).toHaveText('O farol apagou.')
      expect(await cue.evaluate((line) => line.style.fontSize)).toBe('1.025em')
      await expect
        .poll(() =>
          video.evaluate(
            (v: HTMLVideoElement) => v.textTracks[0]?.cues?.[0]?.startTime,
          ),
        )
        .toBeCloseTo(start)
    }
    // Size follows the session, but only the first file has a manual delay (#5607).
    await preview(10.1)
    const source = page.getByRole('button', { name: 'Fonte', exact: true })
    const second = page.getByRole('button', { name: 'Fonte 2 · 48p' })
    await source.press('Enter')
    await expect(second).toHaveAttribute('aria-pressed', 'false')
    await snapSizes(page, info, 'cast-sources')
    const restricted = page.getByRole('button', { name: 'Fonte 4 · 48p' })
    await restricted.press('Enter')
    for (const screen of [page, tv.locator('#tv')])
      await expect(screen.getByText(/bloqueou o arquivo/)).toBeVisible()
    await snap(page, info, 'cast-blocked')
    await snap(tv, info, 'cast-receiver-blocked')
    await source.press('Enter')
    await expect(restricted).toHaveCount(0)
    await page.getByRole('button', { name: 'Fonte 5 · 48p' }).press('Enter')
    for (const screen of [page, tv.locator('#tv')])
      await expect(
        screen.getByText(/Esta fonte não está disponível/),
      ).toBeVisible()
    await source.press('Enter')
    await second.press('Enter')
    await expect(tv.getByText(preparingNote('paused'))).toBeVisible()
    const cancel = page.getByRole('button', { name: 'Cancelar troca' })
    await snap(page, info, 'cast-preparing')
    await snap(tv, info, 'cast-receiver-preparing')
    await cancel.press('Enter')
    await expect(page.getByText('Troca cancelada.')).toBeVisible()
    await tv.clock.runFor(10_000)
    expect(preparing).toBe(1)
    await expect(video).toHaveAttribute('src', /#source-1$/)
    await source.press('Enter')
    const at = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
    const stillPaused = async () => {
      await expect(video).toHaveJSProperty('paused', true)
      expect(
        await video.evaluate((v: HTMLVideoElement) => v.currentTime),
      ).toBeCloseTo(at, 1)
    }
    await second.press('Enter')
    await expect(cancel).toBeVisible()
    await tv.clock.runFor(10_000)
    await expect(cancel).toHaveCount(0)
    await expect(page.getByText('Tocando na Fonte 2.')).toBeVisible()
    await expect(video).toHaveAttribute('src', /#source-2$/)
    await preview(10)
    await stillPaused()
    await page.setViewportSize({ width: 390, height: 844 })
    await source.tap()
    await expect(second).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Fonte 1 · 96p' }).tap()
    await expect(page.getByText('Tocando na Fonte 1.')).toBeVisible()
    await preview(10.1)
    const voice = page.getByRole('button', { name: 'Voz', exact: true })
    const voices = page.getByRole('dialog', { name: 'Voz' })
    const german = voices.getByRole('button', { name: 'Alemão' })
    await voice.tap()
    await expect(
      voices.getByRole('button', { name: 'Inglês' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await snap(page, info, 'cast-voice-390', voices)
    await german.tap()
    await expect(video).toHaveAttribute('src', /#source-2$/)
    await expect(page.getByText('Tocando na Fonte 2.')).toBeVisible()
    await preview(10)
    await page.setViewportSize({ width: 1280, height: 800 })
    await voice.press('Enter')
    await expect(german).toHaveAttribute('aria-pressed', 'true')
    await snap(page, info, 'cast-voice-1280', voices)
    await voices.getByRole('button', { name: 'Inglês' }).press('Enter')
    await expect(page.getByText('Tocando na Fonte 1.')).toBeVisible()
    await expect(video).toHaveAttribute('src', /#source-1$/)
    await preview(10.1)
    await stillPaused()
    await page.setViewportSize({ width: 390, height: 844 })
    const quality = page.getByRole('button', { name: 'Qualidade', exact: true })
    await quality.tap()
    await expect(page.getByRole('button', { name: /^48p/ })).toBeVisible()
    await snapSizes(page, info, 'cast-quality')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: /^48p/ }).tap()
    await expect(video).toHaveAttribute('src', /#source-3$/)
    await expect(video).toHaveJSProperty('videoHeight', 48)
    await expect(page.getByText('Tocando em 48p.')).toBeVisible()
    await stillPaused()
    await page.setViewportSize({ width: 1280, height: 800 })
    await quality.press('Enter')
    await expect(page.getByRole('button', { name: /^48p/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.getByRole('button', { name: /^96p/ }).press('Enter')
    await expect(video).toHaveAttribute('src', /#source-1$/)
    await expect(tv.getByText('Pausado')).toBeVisible()
    await expect(video).toHaveJSProperty('videoHeight', 96)
    await expect(page.getByText('Tocando em 96p.')).toBeVisible()
    await stillPaused()
    // From now on the server knows the point.
    await expect(page).toHaveURL('/transmitir?titulo=tt9000101')

    await tell(tv, 'castShutsDown')
    await tell(page, 'castLost')
    await expect(page.getByText('A transmissão terminou.')).toBeVisible()
    await expect(cast).toBeEnabled()
    await snapSizes(page, info, 'cast-page-ended')
    expect(refused).toEqual([])
  } finally {
    await room.close()
  }
})

/** What the receiver finds for the title: the clip behind each file's name. */
const WIDESCREEN = [
  { resolution: 1080, clip: 'cast-wide-1080.mp4', audio: 'en' },
  // Another voice, listed before the 720p that keeps hers.
  { resolution: 720, clip: 'cast-wide-720.mp4', audio: 'de' },
  { resolution: 720, clip: 'cast-wide-720.mp4', audio: 'en' },
  // Named 480p, and 48 lines tall.
  { resolution: 480, clip: 'cast.mp4', audio: 'en' },
]

test('a quality pick on the Chromecast plays a widescreen file, and gives back the film for one that is not of that quality (#4605)', async ({
  page,
  browser,
  baseURL,
}, info) => {
  await loginAsBruno(page)
  const { room, tv, refused } = await besideChromecast(browser, page, baseURL!)
  try {
    await offerSubtitles(tv)
    await tv.route('**/api/tv/resolver', async (route) => {
      const request = route.request().postDataJSON() as { from: number }
      const { from } = request
      const response = await route.fetch({
        postData: { ...request, from: 0, manual: false },
      })
      const file = (await response.json()) as { url: string }
      const { clip, audio } = WIDESCREEN[from]!
      const fileId = (index: number) => String(index + 1).repeat(64)
      await route.fulfill({
        json: {
          ...file,
          audio: [audio],
          selfSufficient: false,
          fileId: fileId(from),
          url: new URL('/' + clip, file.url).href + '#source-' + (from + 1),
          next: from + 1,
          sources: [1, 2, 3, 4],
          sourceDetails: WIDESCREEN.map((each, index) => ({
            next: index + 1,
            resolution: each.resolution,
            fileId: fileId(index),
            audio: [each.audio],
            codec: 'H.264',
            release: 'Film.AAC',
          })),
        },
      })
    })
    await page.goto('/transmitir?titulo=tt9000101&ponto=20')
    await page.getByRole('button', { name: 'Transmitir' }).click()
    const video = tv.locator('video')
    const now = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
    await expect.poll(now).toBeGreaterThan(19)
    await page.getByRole('button', { name: 'Pausar' }).click()
    await expect(tv.getByText('Pausado')).toBeVisible()

    const quality = page.getByRole('button', { name: 'Qualidade', exact: true })
    // With what the receiver knows of the quality after its name (#4672), and
    // that the film has none in the language it was made in (#4669).
    const choice = (name: string) =>
      page.getByRole('button', { name: new RegExp('^' + name) })
    const plays = async (source: number, height: number, at: number) => {
      await expect(video).toHaveAttribute(
        'src',
        new RegExp('#source-' + source + '$'),
      )
      await expect(video).toHaveJSProperty('videoHeight', height)
      await expect(video).toHaveJSProperty('paused', true)
      expect(await now()).toBeCloseTo(at, 1)
    }
    const at = await now()
    await quality.press('Enter')
    await expect(choice('1080p')).toHaveAttribute('aria-pressed', 'true')
    // The lines of the picture are no quality of their own.
    await expect(choice('800p')).toHaveCount(0)
    await expect(choice('1080p só em inglês · já tocou')).toBeVisible()
    await expect(choice('720p só em inglês · a confirmar')).toBeVisible()
    await snap(page, info, 'cast-quality-widescreen')
    await choice('720p').press('Enter')
    await expect(page.getByText('Tocando em 720p.')).toBeVisible()
    await plays(3, 534, at)
    await snap(page, info, 'cast-quality-widescreen-picked')

    // The file that took over still seeks, and the next pick keeps that point.
    await page.getByRole('button', { name: 'Avançar 10 s' }).click()
    await expect.poll(now).toBeCloseTo(at + 10, 1)
    await quality.press('Enter')
    await expect(choice('720p')).toHaveAttribute('aria-pressed', 'true')
    await choice('1080p').press('Enter')
    await expect(page.getByText('Tocando em 1080p.')).toBeVisible()
    await plays(1, 800, at + 10)

    await quality.press('Enter')
    await choice('480p').press('Enter')
    await expect(
      page.getByText('A qualidade 480p não abriu. Continua na Fonte 1.'),
    ).toBeVisible()
    await plays(1, 800, at + 10)
    await quality.press('Enter')
    await expect(choice('1080p')).toHaveAttribute('aria-pressed', 'true')
    await expect(choice('720p só em inglês · já tocou')).toBeVisible()
    // Its only file was of another quality.
    await expect(choice('480p')).toHaveCount(0)
    await snap(page, info, 'cast-quality-retired')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Voz', exact: true }).press('Enter')
    await expect(
      page
        .getByRole('dialog', { name: 'Voz' })
        .getByRole('button', { name: 'Inglês' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(refused).toEqual([])
  } finally {
    await room.close()
  }
})

async function offerConversion(tv: Page) {
  await tv.route('**/api/tv/conversao', (route) =>
    route.fulfill({
      json: {
        url: `http://localhost:${GOOGLE_PORT}/converted/{audio}/{subtitles}/{audioCodec}/{quality}.{format}`,
        duration: 40,
        video: 'h264',
        audio: [{ language: 'eng', track: 'eng1' }],
      },
    }),
  )
}

async function offerAliasedFiles(tv: Page, origin: string) {
  const ids = ['a', 'a', 'b'].map((id) => id.repeat(64))
  const clips = ['/sustained.mkv', '/fixture.webm', '/cast.mp4']
  let aliasOpened = false
  tv.on('request', (request) => {
    if (request.url() === origin + '/fixture.webm') aliasOpened = true
  })
  await tv.route('**/api/tv/resolver', (route) => {
    const { from, failedFiles } = route.request().postDataJSON() as {
      from: number
      failedFiles?: string[]
    }
    if (!ids[from])
      return route.fulfill({ status: 404, json: { error: 'no_source' } })
    return route.fulfill({
      json: {
        url: origin + clips[from]!,
        next: from + 1,
        fileId: failedFiles && ids[from],
        download: from === 0 ? 'E2EDOWNLOAD1' : undefined,
        audio: ['en'],
        originalAudio: ['en'],
        sourceDetails: ids.map((_, index) => ({
          next: index + 1,
          resolution: 720,
          codec: index === 0 ? 'HEVC' : 'H.264',
          audio: ['en'],
          release: 'Film.AAC',
        })),
      },
    })
  })
  return () => aliasOpened
}

test('a Chromecast resumes from an earlier converter piece at the point sent by its remote (#4785)', async ({
  page,
  browser,
  baseURL,
}) => {
  await loginAsBruno(page)
  const { room, tv, refused } = await besideChromecast(browser, page, baseURL!)
  try {
    await offerSubtitles(tv)
    await tv.route('**/api/tv/resolver', async (route) => {
      const { from } = route.request().postDataJSON() as { from: number }
      if (from > 0)
        return route.fulfill({ status: 404, json: { error: 'no_source' } })
      const file = (await (await route.fetch()).json()) as object
      return route.fulfill({
        json: {
          ...file,
          download: 'E2EDOWNLOAD1',
          remux: true,
          originalAudio: ['en'],
          audio: ['en'],
          selfSufficient: false,
          sourceDetails: undefined,
        },
      })
    })
    await offerConversion(tv)
    const requested: string[] = []
    await tv.route('**/converted/**', (route) => {
      const { pathname, search } = new URL(route.request().url())
      requested.push(pathname + search)
      if (search !== '?t=20') return route.continue()
      return route.fulfill({
        body: '',
        headers: { 'access-control-allow-origin': '*' },
      })
    })
    await page.goto('/transmitir?titulo=tt9000101&ponto=20')
    await page.getByRole('button', { name: 'Transmitir' }).click()
    const video = tv.locator('video')
    const now = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
    await expect
      .poll(() => requested.length, { timeout: 15_000 })
      .toBeGreaterThan(3)
    expect(requested[3]).toBe('/converted/eng1/none/aac/full.mp4?t=17')
    await expect(video).toHaveAttribute('src', /^blob:/)
    await expect.poll(now).toBeGreaterThan(20.5)
    await expect(tv.locator('.cues span')).toHaveText('O farol apagou.')
    await page.getByRole('button', { name: 'Pausar' }).click()
    await expect(video).toHaveJSProperty('paused', true)
    expect(refused).toEqual([])
  } finally {
    await room.close()
  }
})

test('the receiver skips an alias after empty conversion and keeps picture, sound and subtitles together on the next file (#4788)', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(60_000)
  await loginAsBruno(page)
  const { room, tv, refused } = await besideChromecast(browser, page, baseURL!)
  try {
    const origin = `http://localhost:${GOOGLE_PORT}`
    await instrument(tv, origin)
    await markSubtitles(tv, 60)
    const aliasOpened = await offerAliasedFiles(tv, origin)
    await offerConversion(tv)
    let empty = 0
    await tv.route('**/converted/**', (route) => {
      empty++
      return route.fulfill({
        body: '',
        headers: { 'access-control-allow-origin': '*' },
      })
    })
    await page.goto('/transmitir?titulo=tt9000101&ponto=20')
    await page.getByRole('button', { name: 'Transmitir' }).click()
    const video = tv.locator('video')
    await expect(video).toHaveAttribute('src', /cast\.mp4$/, {
      timeout: 25_000,
    })
    expect(empty).toBeGreaterThan(0)
    await listen(video)
    const first = await expectMarks(tv, 'eng')
    expect(first.time).toBeGreaterThanOrEqual(20)
    const stalls = () =>
      tv.evaluate(() => (window as unknown as Log).sustained.waiting.length)
    const before = await stalls()
    for (const seconds of [5, 10]) {
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
          timeout: 8500,
        })
        .toBeGreaterThan(first.time + seconds)
      await expectMarks(tv, 'eng')
      await expect(video).toHaveJSProperty('muted', false)
    }
    expect(await stalls()).toBe(before)
    expect(aliasOpened()).toBe(false)
    await page.getByRole('button', { name: 'Pausar' }).click()
    await expect(video).toHaveJSProperty('paused', true)
    expect(refused).toEqual([])
  } finally {
    await room.close()
  }
})

test('Cast finishes the last released episode without opening the next one (#5499)', async ({
  page,
  browser,
  baseURL,
}) => {
  await loginAsBruno(page)
  const { room, tv, shutdown } = await besideChromecast(browser, page, baseURL!)
  try {
    // Keep the grant and use a Cast-compatible copy with a future successor.
    const opened = new Set<string>()
    let checked = false
    await tv.route('**/api/tv/resolver', async (route) => {
      const request = route.request().postDataJSON() as {
        season: number
        episode: number
        navigationOnly?: boolean
      }
      const { season, episode, navigationOnly } = request
      if (navigationOnly) checked = true
      else opened.add(`T${season}E${episode}`)
      const response = await route.fetch()
      const file = (await response.json()) as { url: string }
      await route.fulfill({
        response,
        json: {
          ...file,
          ...(!navigationOnly && { url: new URL('/cast.mp4', file.url).href }),
          nextEpisode: undefined,
          stillToAir: 'tt9050733',
        },
      })
    })
    await page.goto(
      '/transmitir?titulo=tt9050703&episodio=tt9050732&temporada=1&numero=2&ponto=20',
    )
    await page.getByRole('button', { name: 'Transmitir' }).tap()
    const video = tv.locator('video')
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(19)
    await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible()
    await video.evaluate((v: HTMLVideoElement) => {
      v.currentTime = v.duration - 1
    })
    await expect(tv.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pausar' })).toHaveCount(0)
    expect(checked).toBe(true)
    expect([...opened]).toEqual(['T1E2'])
    await shutdown()
  } finally {
    await room.close()
  }
})

test(
  'the title the app opens in Chrome lets the Cast remote retry the same selection by touch and keyboard without reconnecting (#5539)',
  { tag: '@layout' },
  async ({ page, browser, baseURL }, info) => {
    await loginAsBruno(page)
    const { room, tv, shutdown } = await besideChromecast(
      browser,
      page,
      baseURL!,
    )
    try {
      await offerCastFile(tv)
      const blocked = askLanguage([{ audio: ['de'] }], {
        list: ['en', 'pt'],
        tried: 2,
        restricted: true,
      })!
      let requests = 0
      await tv.route('**/api/tv/resolver', (route) => {
        if (++requests > 2) return route.fallback()
        if (requests === 1)
          return route.fulfill({
            status: 451,
            json: { error: 'file_restricted', asks: blocked },
          })
        return route.fulfill({
          status: 404,
          json: {
            error: 'no_source',
            asks: {
              message: 'Ainda não abriu. Quer assistir em outro idioma?',
              languages: [{ code: 'de', label: 'Alemão' }],
            },
          },
        })
      })
      await page.goto('/transmitir?titulo=tt9000101&ponto=20')
      await page.getByRole('button', { name: 'Transmitir' }).click()
      await expect(page.getByRole('button', { name: 'Alemão' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Cancelar' })).toBeVisible()
      for (const screen of [page, tv])
        await expect(
          screen.getByText(blocked.message, { exact: true }),
        ).toBeVisible()
      await snap(tv, info, 'cast-restricted')
      await snap(page, info, 'cast-retry')
      const retry = page.getByRole('button', { name: 'Tentar de novo' })
      await expect(retry).toBeInViewport({ ratio: 1 })
      await retry.tap()
      await expect(page.getByText(/Ainda não abriu/)).toBeVisible()
      await retry.press('Enter')
      const video = tv.locator('video')
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeGreaterThan(20.5)
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth))
        .toBeGreaterThan(0)
      expect(requests).toBe(3)
      await shutdown()
    } finally {
      await room.close()
    }
  },
)

test(
  'the title the app opens in Chrome reports a confirmed Cast outage on both screens without a language prompt',
  { tag: '@layout' },
  async ({ page, browser, baseURL }, info) => {
    await loginAsBruno(page)
    const { room, tv, shutdown } = await besideChromecast(
      browser,
      page,
      baseURL!,
    )
    try {
      const conversionMessage =
        'O conversor do Real-Debrid está fora do ar: tente de novo em alguns minutos.'
      await tv.route('**/api/tv/resolver', (route) => {
        const { from } = route.request().postDataJSON() as { from: number }
        if (from)
          return route.fulfill({
            status: 404,
            json: { error: 'no_source', conversionMessage },
          })
        return route.fulfill({
          json: {
            url: new URL('/cast.mp4', baseURL).href,
            download: 'a',
            next: 1,
            sourceDetails: [{ next: 1, codec: 'HEVC' }],
          },
        })
      })
      await refuseConversion(tv)
      await page.goto('/transmitir?titulo=tt9000101&ponto=20')
      await page.getByRole('button', { name: 'Transmitir' }).click()
      for (const screen of [tv, page])
        await expect(
          screen.getByText(conversionMessage, { exact: true }),
        ).toBeVisible()
      await snap(tv, info, 'cast-receiver-outage')
      await snap(page, info, 'cast-remote-outage')
      await shutdown()
    } finally {
      await room.close()
    }
  },
)

const episodePath =
  '/transmitir?titulo=tt9050703&episodio=tt9050732&temporada=1&numero=2&ponto=20'
const outage =
  'O conversor do Real-Debrid está fora do ar: tente de novo em alguns minutos. Quer assistir em outro idioma, só neste episódio?'

const profile = async () =>
  (
    await engineRun((engine) =>
      engine.run(audioProfile({ person: 'bruno' }), { owner: 'bruno' }),
    )
  ).profile

const saveProfile = (next: object) =>
  engineRun((engine) =>
    engine.run(audioProfileSet({ person: 'bruno', profile: next }), {
      owner: 'bruno',
    }),
  )

async function unavailable(tv: Page) {
  const searches: object[] = []
  let grants = 0
  tv.on('request', (request) => {
    if (request.url().endsWith('/api/tv/receber')) grants++
  })
  await tv.route('**/api/tv/resolver', (route) => {
    const body = route.request().postDataJSON() as { from: number }
    if (body.from)
      return route.fulfill({
        status: 404,
        json: {
          error: 'no_source',
          asks: {
            message: outage,
            languages: [{ code: 'de', label: 'Alemão' }],
          },
        },
      })
    searches.push(body)
    return route.fulfill({
      json: {
        url: `http://localhost:${GOOGLE_PORT}/sustained.mkv`,
        download: 'E2EDOWNLOAD1',
        next: 1,
        audio: ['en'],
        originalAudio: ['en'],
        sourceDetails: [
          { next: 1, codec: 'HEVC', resolution: 720, audio: ['en'] },
        ],
      },
    })
  })
  return {
    searches,
    grants: () => grants,
    failures: await refuseConversion(tv),
  }
}

async function refuseConversion(tv: Page) {
  let failures = 0
  await tv.route('**/api/tv/conversao', (route) => {
    failures++
    return route.fulfill({ status: 503 })
  })
  return () => failures
}

test('Cast retries a silent media request after successful metadata without another tap (#5831)', async ({
  page,
  browser,
  baseURL,
}) => {
  await loginAsBruno(page)
  const { room, tv, shutdown, sessions } = await besideChromecast(
    browser,
    page,
    baseURL!,
  )
  try {
    const attempt = await unavailable(tv)
    await offerConversion(tv)
    const reads: string[] = []
    await tv.route('**/converted/**', (route) => {
      reads.push(route.request().url())
      // Leave the first response pending until the receiver cancels it.
      if (reads.length > 1) return route.continue()
    })
    const dropped = tv.waitForEvent(
      'requestfailed',
      (request) => request.url() === reads[0],
    )
    await page.goto(episodePath)
    await page.getByRole('button', { name: 'Transmitir' }).click()
    await dropped
    const video = tv.locator('video')
    const first = await advancingVideo(video, 20)
    expect(reads[0]).toContain('/converted/eng1/none/aac/full.mp4?t=20')
    expect(reads[1]).toBe(reads[0])
    await expect(video).toHaveAttribute('src', /^blob:/)
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth))
      .toBeGreaterThan(0)
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
        timeout: 13_000,
      })
      .toBeGreaterThan(first + 10)
    expect(attempt.searches).toHaveLength(1)
    expect(sessions()).toBe(1)
    await shutdown()
  } finally {
    await room.close()
  }
})

test('the title the app opens in Chrome recovers from a Cast outage in the same session (#5540)', async ({
  page,
  browser,
  baseURL,
}, info) => {
  await loginAsBruno(page)
  const original = await profile()
  const { room, tv, shutdown, sessions } = await besideChromecast(
    browser,
    page,
    baseURL!,
  )
  try {
    const { profile: saved } = await saveProfile({
      ...original,
      preferredAudioLanguage: 'en',
      audioLanguages: ['en'],
      onlyAudioLanguages: true,
      maxResolution: 720,
    })
    const attempt = await unavailable(tv)
    await page.goto(episodePath)
    await page.getByRole('button', { name: 'Transmitir' }).tap()
    for (const screen of [page, tv])
      await expect(screen.getByText(outage, { exact: true })).toBeVisible()
    expect(attempt.failures()).toBeGreaterThan(0)
    await expect(page.getByRole('button', { name: 'Alemão' })).toBeVisible()
    await snap(tv, info, 'cast-receiver-retry')
    await offerConversion(tv)
    const pieces: string[] = []
    tv.on('request', (request) => {
      const { pathname, search } = new URL(request.url())
      if (pathname.startsWith('/converted/')) pieces.push(pathname + search)
    })
    await page.getByRole('button', { name: 'Tentar de novo' }).press('Enter')
    const video = tv.locator('video')
    await expect(video).toHaveAttribute('src', /^blob:/)
    const frame = () =>
      video.evaluate(async (v: HTMLVideoElement) => {
        const stamp = await new Promise<number>((resolve) => {
          v.requestVideoFrameCallback((_, data) => resolve(data.mediaTime))
        })
        const canvas = document.createElement('canvas')
        canvas.width = 32
        canvas.height = 18
        canvas.getContext('2d')!.drawImage(v, 0, 0, 32, 18)
        return { stamp, time: v.currentTime, image: canvas.toDataURL() }
      })
    const first = await frame()
    expect(first.time).toBeGreaterThanOrEqual(20)
    expect(first.time).toBeLessThan(22)
    let previous = first
    for (const seconds of [5, 10]) {
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
          timeout: 8500,
        })
        .toBeGreaterThan(first.time + seconds)
      const next = await frame()
      expect(next.stamp).toBeGreaterThan(previous.stamp)
      expect(next.image).not.toBe(previous.image)
      previous = next
    }
    expect(pieces[0]).toBe('/converted/eng1/none/aac/full.mp4?t=20')
    expect(attempt.searches).toHaveLength(2)
    for (const search of attempt.searches)
      expect(search).toMatchObject({
        film: 'tt9050703',
        season: 1,
        episode: 2,
        from: 0,
        failedFiles: [],
        audio: 'en',
        acceptedAudio: ['en'],
        maxResolution: 720,
      })
    expect(sessions()).toBe(1)
    expect(attempt.grants()).toBe(1)
    await shutdown()
    expect(await profile()).toEqual(saved)
  } finally {
    await room.close()
    await saveProfile(original)
  }
})

test(
  'cancelling a Cast retry discards a late source without saving progress (#5540)',
  { tag: '@layout' },
  async ({ page, browser, baseURL }, info) => {
    await loginAsBruno(page)
    const { room, tv, shutdown } = await besideChromecast(
      browser,
      page,
      baseURL!,
    )
    try {
      await unavailable(tv)
      await page.goto(episodePath)
      await page.getByRole('button', { name: 'Transmitir' }).tap()
      await expect(page.getByText(outage)).toBeVisible()
      await snap(page, info, 'cast-outage-retry')
      for (const name of ['Tentar de novo', 'Alemão', 'Cancelar'])
        await expect(page.getByRole('button', { name })).toBeInViewport({
          ratio: 1,
        })
      await offerCastFile(tv)
      // Hold a complete, playable answer past cancellation, even if the
      // receiver aborts its request. Count writes before keepPositionsInPage.
      const late = await tv.evaluateHandle(() => {
        const ready = Promise.withResolvers<boolean>()
        const release = Promise.withResolvers<void>()
        const request = window.fetch.bind(window)
        const seen = { writes: 0, plays: 0, loads: 0 }
        document.addEventListener(
          'loadstart',
          (event) => {
            if (
              event.target instanceof HTMLVideoElement &&
              event.target.currentSrc
            )
              seen.loads++
          },
          true,
        )
        document.addEventListener('playing', () => seen.plays++, true)
        window.fetch = async (input, init) => {
          if (input === '/api/tv/posicao' && typeof init?.body === 'string') {
            const body = JSON.parse(init.body)
            if (typeof body === 'object' && body !== null && 'position' in body)
              seen.writes++
          }
          const response = await request(input, init)
          if (input !== '/api/tv/resolver') return response
          const file = (await response.json()) as { url: string }
          ready.resolve(response.ok && file.url.endsWith('/cast.mp4'))
          await release.promise
          return Response.json(file)
        }
        return { ready: ready.promise, release: release.resolve, seen }
      })
      await page.getByRole('button', { name: 'Tentar de novo' }).tap()
      expect(await late.evaluate(({ ready }) => ready)).toBe(true)
      const idle = tv.getByRole('heading', { name: 'Pronto para transmitir' })
      await expect(tv.getByRole('heading', { name: /T1E2/ })).toBeVisible()
      await page.getByRole('button', { name: 'Cancelar' }).tap()
      await expect(idle).toBeVisible()
      await late.evaluate(({ release }) => release())
      await expect(tv.locator('video[src]')).toHaveCount(0)
      await expect(idle).toBeVisible()
      await expect(page.getByRole('button', { name: 'Pausar' })).toHaveCount(0)
      await shutdown()
      expect(await late.evaluate(({ seen }) => seen)).toEqual({
        writes: 0,
        plays: 0,
        loads: 0,
      })
    } finally {
      await room.close()
    }
  },
)

test(
  'a compatible Cast episode plays during an outage without conversion or a language choice (#5540)',
  { tag: '@layout' },
  async ({ page, browser, baseURL }) => {
    await loginAsBruno(page)
    const { room, tv, shutdown } = await besideChromecast(
      browser,
      page,
      baseURL!,
    )
    try {
      const failures = await refuseConversion(tv)
      await offerCastFile(tv)
      await page.goto(episodePath)
      await page.getByRole('button', { name: 'Transmitir' }).tap()
      const video = tv.locator('video')
      await expect(video).toHaveAttribute('src', /cast\.mp4$/)
      await advancingVideo(video, 20)
      await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible()
      await expect(
        page.getByRole('button', { name: 'Tentar de novo' }),
      ).toHaveCount(0)
      expect(failures()).toBe(0)
      await shutdown()
    } finally {
      await room.close()
    }
  },
)
