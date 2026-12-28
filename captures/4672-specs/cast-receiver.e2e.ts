// Captures for #4672: the assertions of the new words are out, so that it runs on both revisions.
// Transmitir to an old Chromecast (#4029): the site's player, the page Google
// would open on the device, and the server between them. Google's two scripts
// answer from here, and each side's messages go to the other as Cast would
// take them; nothing reaches Google. What the grant must not open is in
// `platform/cast.test.ts`.
import type { Browser, Page } from '@playwright/test'
import { filmPage, startFilm } from './playback-steps'
import { keepPositionsInPage } from './playback-support'
import {
  expect,
  loginAsBruno,
  reactHydrated,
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

test.use({ hasTouch: true })

/** What the receiver finds for the title: the clip behind each file's name. */
const WIDESCREEN = [
  { resolution: 1080, clip: 'fixture-wide-1080.webm', audio: 'en' },
  // Another voice, listed before the 720p that keeps hers.
  { resolution: 720, clip: 'fixture-wide-720.webm', audio: 'de' },
  { resolution: 720, clip: 'fixture-wide-720.webm', audio: 'en' },
  // Named 480p, and 48 lines tall.
  { resolution: 480, clip: 'fixture.webm', audio: 'en' },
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
    // With what the receiver knows of the quality after its name (#4672).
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
    await page.waitForTimeout(500) // the sheet's own motion
    await snap(page, info, 'cast-sender-start')
    await choice('720p').press('Enter')
    await expect(page.getByText('Tocando em 720p.')).toBeVisible()
    await plays(3, 534, at)
    await page.waitForTimeout(500) // the sheet's own motion
    await snap(page, info, 'cast-sender-picked')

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
    await page.waitForTimeout(500) // the sheet's own motion
    await snap(page, info, 'cast-sender-after-480p-failed')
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

// Qualidade in the site's player: before any pick, and after 720p played,
// nothing in 480p opened and 4K is still prepared.
const FILES = [
  { resolution: 1080, clip: 'fixture-wide-1080.webm' },
  { resolution: 720, clip: 'fixture-wide-720.webm' },
  { resolution: 2160, clip: 'fixture-wide-1080.webm' },
  { resolution: 480, clip: 'fixture.webm' },
].map((file, index) => ({
  ...file,
  next: index + 1,
  fileId: String(index + 1).repeat(64),
  audio: ['en'],
  size: [8, 3, 21, 1][index]! * 1024 ** 3,
}))

test('the qualities of the site', async ({ page }, info) => {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  let base = ''
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as {
      exactQuality?: number
      list?: boolean
    }
    if (!base) {
      const answer = await route.fetch()
      base = ((await answer.json()) as { url: string }).url
    }
    const { exactQuality: asked = 1080 } = body
    const id = (height: number) =>
      FILES.find((f) => f.resolution === height)!.fileId
    if (asked === 2160)
      return route.fulfill({
        status: 409,
        json: { error: 'preparing', failures: { [id(2160)]: 'preparing' } },
      })
    if (asked === 480)
      return route.fulfill({
        status: 404,
        json: { error: 'no_source', failures: { [id(480)]: 'no_source' } },
      })
    const file = FILES.find((f) => f.resolution === asked)!
    await route.fulfill({
      json: {
        url: new URL('/' + file.clip, base).href,
        fileId: file.fileId,
        next: file.next,
        audio: file.audio,
        originalAudio: ['en'],
        sources: [1, 2, 3, 4],
        sourceDetails: FILES.map((file) => ({ ...file, clip: undefined })),
      },
    })
  })
  await filmPage(page)
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const open = async (now: string) => {
    const button = page.getByRole('button', { name: 'Qualidade: ' + now })
    await page.locator('[data-player]').hover()
    await button.click()
    return page.getByRole('dialog', { name: 'Qualidade' })
  }
  const pick = async (now: string, quality: RegExp) => {
    await (await open(now)).getByRole('radio', { name: quality }).click()
    await page.keyboard.press('Escape')
  }
  await open('1080p')
  await page.waitForTimeout(500)
  await snapSizes(page, info, 'site-start')
  await page.keyboard.press('Escape')
  await pick('1080p', /^720p/)
  await expect(video).toHaveAttribute('src', /wide-720/)
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused))
    .toBe(false)
  await page.waitForTimeout(500)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await pick('720p', /^480p/)
  await expect(
    page.getByText('480p não abriu. Continua em 720p.'),
  ).toBeVisible()
  await pick('720p', /^4K/)
  await expect(page.getByText('Mudando para 4K…')).toBeVisible()
  await pick('4K, mudando', /^720p/)
  await open('720p')
  await page.waitForTimeout(500)
  await snapSizes(page, info, 'site-known')
})
