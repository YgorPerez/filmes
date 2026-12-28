// Transmitir to an old Chromecast (#4029): the site's player, the page Google
// would open on the device, and the server between them. Google's two scripts
// answer from here, and each side's messages go to the other as Cast would
// take them; nothing reaches Google. What the grant must not open is in
// `platform/cast.test.ts`.
import type { Browser, Page } from '@playwright/test'
import { filmPage, openOptions, startFilm } from './playback-steps'
import { keepPositionsInPage, openPlayerPanel } from './playback-support'
import {
  expect,
  googleLogin,
  loginAsBruno,
  snap,
  snapSizes,
  test,
} from './support'

test.skip(
  ({ isMobile }) => Boolean(isMobile),
  'Chrome on a computer is what casts',
)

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
    deviceScaleFactor: 2,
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
  await page.exposeFunction('castOpens', async () => {
    await tv.goto('/receptor')
    await namespace
  })
  await page.exposeFunction('castSends', (said: string) =>
    tell(tv, 'castHears', said),
  )
  await page.exposeFunction('castEnds', () => tell(tv, 'castShutsDown'))
  return { room, tv, refused, namespace }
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

test.use({ hasTouch: true, deviceScaleFactor: 2 })



// The debrid downloads the file, as the server tells each player it does; `asks`
// is what the device sent.
type Look = { unknown?: true }
const FILES = [
  { next: 1, fileId: 'a'.repeat(64), resolution: 720, audio: ['pt-BR'], addons: ['torrentio'] },
  { next: 2, fileId: 'b'.repeat(64), resolution: 1080, audio: ['pt-BR'], addons: ['torrentio'], toFetch: true },
]
async function downloads(page: Page, only?: (body: Record<string, unknown>) => boolean) {
  const look: Look = {}
  await page.route('**/api/{tv,casa}/resolver', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    if (only && !only(body)) {
      const answer = await route.fetch()
      const said = (await answer.json()) as Record<string, unknown>
      return route.fulfill({ json: { ...said, next: 1, fileId: FILES[0]!.fileId, audio: ['pt-BR'], sources: [1, 2], sourceDetails: FILES } })
    }
    const file = { fileId: FILES[1]!.fileId, ...look }
    if (body.step === true && body.manual !== true)
      return route.fulfill({ status: 202, json: { advance: { ...file, next: 2, reason: 'preparing', remaining: 0, links: [] }, sources: [1, 2], sourceDetails: FILES } })
    return route.fulfill({ status: 409, json: { error: 'preparing', ...file } })
  })
  return look
}
async function shots(page: Page, info: Parameters<typeof snap>[1], name: string) {
  for (const [width, height] of [[390, 844], [1280, 800]] as const) {
    await page.setViewportSize({ width, height })
    await snap(page, info, `${name}-${width}`, page.locator('[data-player]').first())
  }
}
/** Long enough for what it says, whichever side of the change this is. */
const settles = (page: Page) => page.waitForTimeout(1500)

test('site, first start', async ({ page }, info) => {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  const look = await downloads(page)
  await filmPage(page)
  await page.getByRole('button', { name: /^(Assistir filme|Continuar de )/u }).first().click()
  await settles(page)
  await shots(page, info, 'site-first-start')
  look.unknown = true
  await page.waitForTimeout(10_500)
  await shots(page, info, 'site-nobody-can-tell')
})

for (const paused of [false, true])
test('site, over a film, paused ' + paused, async ({ page }, info) => {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  const look = await downloads(page, (body) => body.exactQuality === 1080)
  const here = await startFilm(page, await filmPage(page))
  if (paused) await here.evaluate((v: HTMLVideoElement) => v.pause())
  await page.locator('[data-player]').hover()
  await openPlayerPanel(page, 'Qualidade')
  await page.getByRole('dialog', { name: 'Qualidade', exact: true }).getByRole('radio', { name: /^1080p/ }).click()
  await settles(page)
  await snap(page, info, 'site-over-film-' + (paused ? 'paused' : 'playing'), page.locator('[data-player]').first())
  if (paused) return
  look.unknown = true
  await page.waitForTimeout(9_500)
  await snap(page, info, 'site-over-film-nobody-can-tell', page.locator('[data-player]').first())
})

test('cast', async ({ page, browser, baseURL }, info) => {
  await loginAsBruno(page)
  const { room, tv, namespace } = await besideChromecast(browser, page, baseURL!)
  await keepPositionsInPage(page)
  const look = await downloads(tv)
  await startFilm(page, await filmPage(page))
  await (await openOptions(page)).getByRole('button', { name: 'Ver na TV' }).press('Enter')
  await page.getByRole('button', { name: 'Chromecast pelo Chrome' }).tap()
  await namespace
  await settles(tv)
  await tv.waitForTimeout(1000)
  await snap(tv, info, 'cast-receiver-first-start')
  await snap(page, info, 'cast-sender-first-start')
  look.unknown = true
  await tv.waitForTimeout(10_500)
  await snap(tv, info, 'cast-receiver-nobody-can-tell')
  await snap(page, info, 'cast-sender-nobody-can-tell')
  await room.close()
})

for (const paused of [false, true])
test('cast, over a film, paused ' + paused, async ({ page, browser, baseURL }, info) => {
  await loginAsBruno(page)
  const { room, tv, namespace } = await besideChromecast(browser, page, baseURL!)
  await keepPositionsInPage(page)
  const look = await downloads(tv, (body) => body.manual === true || body.exactQuality === 1080)
  await startFilm(page, await filmPage(page))
  await (await openOptions(page)).getByRole('button', { name: 'Ver na TV' }).press('Enter')
  await page.getByRole('button', { name: 'Chromecast pelo Chrome' }).tap()
  await namespace
  const pause = page.getByRole('button', { name: 'Pausar' })
  await expect(pause).toBeVisible({ timeout: 20_000 })
  if (paused) await pause.click()
  await page.getByRole('button', { name: 'Qualidade', exact: true }).click()
  await page.getByRole('button', { name: /^1080p/ }).click()
  await tv.waitForTimeout(2500)
  const name = paused ? 'paused' : 'playing'
  await snap(tv, info, 'cast-receiver-over-film-' + name)
  await snap(page, info, 'cast-sender-over-film-' + name)
  if (!paused) {
    look.unknown = true
    await tv.waitForTimeout(9000)
    await snap(tv, info, 'cast-receiver-over-film-nobody-can-tell')
    await snap(page, info, 'cast-sender-over-film-nobody-can-tell')
  }
  await room.close()
})
