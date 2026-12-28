// Transmitir to an old Chromecast (#4029): the site's player, the page Google
// would open on the device, and the server between them. Google's two scripts
// answer from here, and each side's messages go to the other as Cast would
// take them; nothing reaches Google. What the grant must not open is in
// `platform/cast.test.ts`.
import type { Browser, Page } from '@playwright/test'
import { filmPage, openOptions, startFilm } from './playback-steps'
import { keepPositionsInPage } from './playback-support'
import { expect, loginAsBruno, snap, test } from './support'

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

test.use({ hasTouch: true })

for (const late of [false, true])
  test('shots ' + late, async ({ page, browser, baseURL }, info) => {
    const kind = late ? 'late' : '502'
    await loginAsBruno(page)
    const { room, tv, namespace } = await besideChromecast(
      browser,
      page,
      baseURL!,
    )
    if (late) await tv.clock.install()
    await keepPositionsInPage(page)
    await tv.route('**/api/tv/resolver', (route) =>
      late
        ? undefined
        : route.fulfill({
            status: 502,
            contentType: 'text/html',
            body: '<html><h1>502 Bad Gateway</h1></html>',
          }),
    )
    await startFilm(page, await filmPage(page))
    const asked = tv.waitForRequest('**/api/tv/resolver')
    await (
      await openOptions(page)
    )
      .getByRole('button', { name: 'Ver na TV' })
      .press('Enter')
    await page.getByRole('button', { name: 'Chromecast pelo Chrome' }).tap()
    await namespace
    await asked
    if (late) await tv.clock.runFor(90_000)
    await expect(tv.getByRole('alert')).toBeVisible()
    await snap(tv, info, 'cast-receiver-title-' + kind)
    await expect(
      page.getByRole('button', { name: 'Tentar de novo' }),
    ).toBeVisible()
    await snap(page, info, 'cast-sender-title-' + kind)
    await room.close()
  })
