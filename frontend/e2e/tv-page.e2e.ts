// The page a TV's own browser opens at `/tv` (#4024, #4025): a TV with no
// login pairs by a phone's confirmation, waits, plays what is sent to it, and
// is told by the server when it is out. What its cookie must not open is in `platform/web-tv.test.ts` and
// `server/live.test.ts`; here the browser itself sends it.
import {
  type Browser,
  devices,
  type Locator,
  type Page,
} from '@playwright/test'
import { filmPage, openOptions, startFilm } from './playback-steps'
import { keepPositionsInPage } from './playback-support'
import { GOOGLE_PORT } from './servers'
import { setHouseholdLogin } from '@filmes/engine'
import {
  engineRun,
  expect,
  keepStart,
  loginAsBruno,
  notice,
  reactHydrated,
  snap,
  startsKept,
  test,
} from './support'

// These tests pair LG browsers in the same Casa. Disconnect the first one
// before another test adds a second match to the device list.
test.describe.configure({ mode: 'default' })

test.skip(
  ({ isMobile }) => Boolean(isMobile),
  'One grant on the shared Casa of one fixture run',
)

const CASA = 'casa-do-bruno'
const LG =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0.3440.106 Safari/537.36 WebAppManager'

/** What the page's policy refused, or its script threw. */
function troubles(tv: Page) {
  const found: string[] = []
  tv.on('pageerror', ({ message }) => found.push(message))
  tv.on('console', (said) => {
    if (/Content Security Policy/i.test(said.text())) found.push(said.text())
  })
  return found
}

test("a TV's browser pairs at /tv, stays paired after a reload, and goes back to the QR when disconnected", async ({
  page,
  browser,
  baseURL,
}, info) => {
  const living = await browser.newContext({
    baseURL,
    userAgent: LG,
    viewport: { width: 1920, height: 1080 },
  })
  try {
    const tv = await living.newPage()
    const refused = troubles(tv)
    await tv.goto('/tv')
    await expect(tv.getByRole('heading', { level: 1 })).toHaveText(
      'Conecte esta TV à sua Casa',
    )
    const code = (await tv.getByLabel(/^Código /).textContent())!
    expect(code).toMatch(/^[A-HJ-NP-Z]{8}$/)
    // The QR is drawn, and not a broken image.
    const drawn = () =>
      tv
        .getByRole('img', { name: /^QR/ })
        .evaluate((image) => (image as HTMLImageElement).naturalWidth)
    await expect.poll(drawn).toBeGreaterThan(0)
    await snap(tv, info, 'tv-page-pairing')

    // The phone, signed in: the approval page, as before.
    await loginAsBruno(page)
    await page.goto('/tv?codigo=' + code)
    await page
      .getByRole('combobox', { name: 'Casa' })
      .selectOption('casa-do-bruno')
    await page.getByRole('button', { name: 'Conectar TV' }).click()
    await expect(notice(page)).toHaveText('TV conectada.')

    const ready = tv.getByRole('heading', { name: 'Pronta para assistir' })
    await expect(ready).toBeVisible({ timeout: 15_000 })
    await expect(tv.getByRole('main')).toContainText('Navegador de Bruno')
    await expect.poll(drawn).toBeGreaterThan(0)
    await snap(tv, info, 'tv-page-waiting')

    // Nothing of the token where a script reads, and no service worker.
    const kept = () =>
      tv.evaluate(async () => ({
        cookie: document.cookie,
        stored: [
          ...Object.keys(localStorage),
          ...Object.keys(sessionStorage),
        ].sort(),
        workers: (await navigator.serviceWorker.getRegistrations()).length,
        styles: document.querySelectorAll('style, script:not([src])').length,
      }))
    expect(await kept()).toEqual({
      cookie: '',
      // Random marks of this pairing, which end with it (#6262).
      stored: ['finder.starts-login.tv', 'finder:playback-code:tv:generation'],
      workers: 0,
      styles: 0,
    })
    const [cookie] = await living.cookies()
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' })

    await tv.reload()
    await expect(ready).toBeVisible()

    // The browser that confirmed takes the TV with no other code.
    await page.goto('/casas/casa-do-bruno?ajustes=tecnicos#tvs')
    const panel = page.getByRole('region', { name: 'Aparelhos' })
    const device = panel.getByRole('link', { name: /Navegador da TV LG/ })
    await expect(device).toBeVisible()
    await snap(page, info, 'tv-page-device', panel)
    await expect(async () => {
      await panel.getByRole('button', { name: 'Controlar TV' }).click()
      await expect(
        panel.getByRole('application', { name: 'Setas e OK da TV' }),
      ).toBeVisible({ timeout: 2000 })
    }).toPass()
    await expect(tv.getByRole('main')).toContainText('(conectado)')

    await keepStart(tv, 'tv')
    await device.click()
    await page.getByRole('button', { name: 'Desconectar', exact: true }).click()
    await expect(notice(page)).toHaveText('Aparelho desconectado.')
    await expect(
      tv.getByRole('heading', { name: 'Conecte esta TV à sua Casa' }),
    ).toBeVisible()
    // Its access ended, and what it had played with it (#6262).
    expect(await startsKept(tv)).toEqual([])
    expect(refused).toEqual([])
  } finally {
    await living.close()
  }
})

test("whoever has the Casa's password connects a TV and sends to it with no login (#4068)", async ({
  page,
  browser,
  baseURL,
}, info) => {
  const password = 'uma senha da fixture'
  await engineRun((engine) =>
    engine.run(setHouseholdLogin(CASA, 'sala-tv', password), {
      owner: 'bruno',
    }),
  )
  const living = await browser.newContext({ baseURL, userAgent: LG })
  try {
    const tv = await living.newPage()
    await tv.goto('/tv')
    const code = (await tv.getByLabel(/^Código /).textContent())!
    // The QR, read by a phone nobody signed in to.
    await page.goto('/tv?codigo=' + code)
    await page.getByRole('link', { name: 'Entrar com uma Casa' }).click()
    const enter = page.getByRole('button', { name: 'Entrar na Casa' })
    await reactHydrated(enter)
    await page.getByLabel('Identificador da Casa').fill('sala-tv')
    await page.getByLabel('Senha da Casa').fill(password)
    await enter.click()
    await page.getByRole('link', { name: 'Teo' }).click()

    await expect(page).toHaveURL('/tv?codigo=' + code)
    const connect = page.getByRole('button', { name: 'Conectar TV' })
    await reactHydrated(connect)
    await expect(page.getByRole('combobox', { name: 'Casa' })).toHaveCount(0)
    await snap(page, info, 'tv-casa-confirm')
    await connect.click()
    await expect(notice(page)).toHaveText('TV conectada.')
    const tvs = page.getByRole('region', { name: 'TV', exact: true })
    await expect(
      tvs.getByRole('button', { name: 'Controlar TV' }),
    ).toBeVisible()
    await snap(page, info, 'tv-casa-section', tvs)

    await expect(
      tv.getByRole('heading', { name: 'Pronta para assistir' }),
    ).toBeVisible({ timeout: 15_000 })
    await expect(tv.getByRole('main')).toContainText('Navegador de Teo')
    // On the title's page and on the Casa's own.
    const send = page.getByRole('button', { name: 'Assistir na TV' })
    await filmPage(page)
    await expect(send).toBeVisible({ timeout: 15_000 })
    await snap(page, info, 'tv-casa-title')
    await page.goto('/perfis?pessoa=teo&sessao=&filme=tt9000101')
    await expect(send).toBeVisible({ timeout: 15_000 })
    await snap(page, info, 'tv-casa-perfis')
  } finally {
    await living.close()
  }
})

/** A TV's page in Bruno's Casa, confirmed on `page`. */
async function pairedTv(browser: Browser, page: Page, baseURL: string) {
  const living = await browser.newContext({
    baseURL,
    userAgent: LG,
    viewport: { width: 1920, height: 1080 },
  })
  const tv = await living.newPage()
  const refused = troubles(tv)
  await keepPositionsInPage(tv)
  await tv.goto('/tv')
  const code = (await tv.getByLabel(/^Código /).textContent())!
  await page.goto('/tv?codigo=' + code)
  await page.getByRole('combobox', { name: 'Casa' }).selectOption(CASA)
  await page.getByRole('button', { name: 'Conectar TV' }).click()
  await expect(notice(page)).toHaveText('TV conectada.')
  await expect(
    tv.getByRole('heading', { name: 'Pronta para assistir' }),
  ).toBeVisible({ timeout: 15_000 })
  return { living, tv, refused }
}

/** Ver na TV, from the site's player. */
async function sendsFilm(page: Page) {
  const here = await startFilm(page, await filmPage(page))
  const options = await openOptions(page)
  await options.getByRole('button', { name: 'Ver na TV' }).click()
  return here
}

test("the site sends its film to a TV's browser, which plays it and obeys both remotes", async ({
  page,
  browser,
  baseURL,
}, info) => {
  await loginAsBruno(page)
  const { living, tv, refused } = await pairedTv(browser, page, baseURL!)
  try {
    await keepPositionsInPage(page)
    const here = await sendsFilm(page)
    // This player closes only once the TV has the film.
    await expect(here).toHaveCount(0)

    const video = tv.locator('video')
    const now = () =>
      video.evaluate((v: HTMLVideoElement) => ({
        paused: v.paused,
        at: v.currentTime,
        picture: v.videoWidth > 0,
      }))
    await expect.poll(async () => (await now()).at).toBeGreaterThan(0)
    expect(await now()).toMatchObject({ picture: true })

    // The remote on the site.
    await page.getByRole('button', { name: 'Pausar' }).click()
    await expect.poll(async () => (await now()).paused).toBe(true)
    await expect(tv.getByText('Pausado')).toBeVisible()
    await snap(tv, info, 'tv-page-player')

    // The one of the TV: OK, and then its Back.
    await tv.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible()
    await tv.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent('keydown', { keyCode: 461 } as KeyboardEventInit),
      ),
    )
    await expect(
      tv.getByRole('heading', { name: 'Pronta para assistir' }),
    ).toBeVisible()
    expect(await video.evaluate((v) => v.getAttribute('src'))).toBeNull()
    expect(refused).toEqual([])
  } finally {
    await living.close()
  }
})

test('the paired TV draws the selected PT-BR track across seeks and switches', async ({
  page,
  browser,
  baseURL,
}, info) => {
  await loginAsBruno(page)
  const { living, tv, refused } = await pairedTv(browser, page, baseURL!)
  try {
    await keepPositionsInPage(page)
    const pairing = (await living.cookies()).find(
      ({ name }) => name === 'local-tv',
    )
    if (!pairing) throw new Error('Missing TV pairing cookie')
    const tracks = ['i-full', 'external'].map((id) => ({
      id,
      url: '/api/legendas/' + id + '.vtt',
      language: 'pt-BR',
      match: 'hash',
    }))
    await tv.route('**/api/tv/legendas', (route) =>
      route.fulfill({ json: { subtitles: tracks } }),
    )
    for (const { id, url } of tracks) {
      await tv.route('**' + url, async (route) => {
        const cookie = await route.request().headerValue('cookie')
        if (
          id === 'i-full' &&
          !cookie?.split('; ').includes('local-tv=' + pairing.value)
        )
          return route.fulfill({ status: 404 })
        const [first, later] =
          id === 'i-full' ? ['Oi!', 'Até amanhã!'] : ['Olá!', 'Tchau!']
        return route.fulfill({
          contentType: 'text/vtt',
          body: `WEBVTT\n\n00:00.000 --> 00:08.000\n${first}\n\n00:08.000 --> 00:59.000\n${later}\n`,
        })
      })
    }
    await sendsFilm(page)
    const line = tv.locator('.cues span')
    await expect(line).toHaveText('Oi!')
    await page.getByRole('button', { name: 'Pausar' }).click()
    await expect(tv.getByText('Pausado')).toBeVisible()
    await page.getByRole('button', { name: 'Avançar 10 s' }).click()
    await expect(line).toHaveText('Até amanhã!')
    await snap(page, info, 'paired-remote')
    await snap(tv, info, 'paired-cue')
    const captions = page.getByRole('button', { name: 'Legenda', exact: true })
    const sheet = page.getByRole('dialog', { name: 'Legenda' })
    const versions = sheet.getByRole('button', { name: /Português/ })
    await captions.press('Enter')
    await expect(versions).toHaveCount(2)
    await expect(versions.first()).toHaveAttribute('aria-pressed', 'true')
    await snap(page, info, 'paired-versions')
    await versions.last().press('Enter')
    await expect(line).toHaveText('Tchau!')
    await expect(line).toBeVisible()
    await snap(tv, info, 'paired-external')
    await page.getByRole('button', { name: 'Voltar 10 s' }).click()
    await expect(line).toHaveText('Olá!')
    await captions.click()
    await expect(versions.last()).toHaveAttribute('aria-pressed', 'true')
    await versions.first().click()
    await expect(line).toHaveText('Oi!')
    expect(refused).toEqual([])
  } finally {
    await living.close()
  }
})

test("a TV's browser asks for the PIN and for OK, draws the subtitle, and says what the Casa lacks", async ({
  page,
  browser,
  baseURL,
}, info) => {
  await loginAsBruno(page)
  const { living, tv, refused } = await pairedTv(browser, page, baseURL!)
  try {
    await keepPositionsInPage(page)
    // The answers of a locked profile, of a Casa with a subtitle and, later,
    // of one with no debrid; and a browser that wants a key before any sound.
    await tv.route('**/api/tv/perfis', async (route) => {
      const response = await route.fetch()
      const json = (await response.json()) as { profiles: object[] }
      const profiles = json.profiles.map((each) => ({ ...each, locked: true }))
      await route.fulfill({ response, json: { ...json, profiles } })
    })
    await tv.route('**/api/tv/desbloquear', (route) => {
      const { pin } = route.request().postDataJSON() as { pin: string }
      return pin === '0482'
        ? route.fulfill({ json: { confirmed: true } })
        : route.fulfill({ status: 403, json: {} })
    })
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
          ],
        },
      }),
    )
    await tv.route('**/api/legendas/a.vtt', (route) =>
      route.fulfill({
        contentType: 'text/vtt',
        body: 'WEBVTT\n\n00:00.000 --> 00:59.000\nO farol <i>apagou</i>.\nCorre!\n',
      }),
    )
    await tv.evaluate(() => {
      const play = Reflect.get(
        HTMLMediaElement.prototype,
        'play',
      ) as () => Promise<void>
      let first = true
      HTMLMediaElement.prototype.play = function () {
        if (!first) return play.call(this)
        first = false
        return Promise.reject(new DOMException('', 'NotAllowedError'))
      }
    })

    await sendsFilm(page)
    await expect(
      tv.getByRole('heading', { name: 'PIN de Bruno' }),
    ).toBeVisible()
    await expect(
      page.getByRole('dialog', { name: /Confirme na TV/ }),
    ).toBeVisible()
    await tv.keyboard.type('1111')
    await expect(tv.getByRole('alert')).toHaveText(
      'Confira o PIN e tente de novo.',
    )
    // The arrows and OK of a remote with no numbers: Apagar, and then 0.
    await tv.keyboard.type('9')
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight'])
      await tv.keyboard.press(key)
    await tv.keyboard.press('ArrowRight')
    await expect(tv.getByRole('button', { name: 'Apagar' })).toBeFocused()
    await tv.keyboard.press('Enter')
    await tv.keyboard.press('ArrowLeft')
    await tv.keyboard.press('Enter')
    await expect(tv.getByLabel('1 de 4 números')).toBeVisible()
    await snap(tv, info, 'tv-page-pin')
    await tv.keyboard.type('482')

    await expect(
      tv.getByRole('heading', { name: 'Aperte OK para começar' }),
    ).toBeVisible()
    await snap(tv, info, 'tv-page-sound')
    await tv.keyboard.press('Enter')
    const line = tv.locator('.cues span')
    await expect(line).toHaveText('O farol apagou.\nCorre!')
    await expect(line).toBeVisible()
    await expect(tv.locator('.bar')).toHaveCount(0)
    await snap(tv, info, 'tv-page-subtitle')

    // Back in the history, as some remotes do.
    await tv.goBack()
    const ready = tv.getByRole('heading', { name: 'Pronta para assistir' })
    await expect(ready).toBeVisible()
    await tv.unroute('**/api/tv/perfis')
    await tv.route('**/api/tv/resolver', (route) =>
      route.fulfill({
        status: 422,
        json: { error: 'torrent_only', torrents: [] },
      }),
    )
    await sendsFilm(page)
    await expect(tv.getByRole('alert')).toContainText(
      '“Pedir a Chave do Finder”',
    )
    await snap(tv, info, 'tv-page-no-debrid')
    await tv.keyboard.press('Enter')
    await expect(ready).toBeVisible()
    expect(refused).toEqual([])
  } finally {
    await living.close()
  }
})

test("a TV's browser that opens no file plays the converted version, with its languages", async ({
  page,
  browser,
  baseURL,
}, info) => {
  await loginAsBruno(page)
  const { living, tv, refused } = await pairedTv(browser, page, baseURL!)
  try {
    await keepPositionsInPage(page)
    let converts = true
    await tv.route('**/api/tv/resolver', async (route) => {
      const { from } = route.request().postDataJSON() as { from: number }
      if (from > 0)
        return route.fulfill({ status: 404, json: { error: 'no_source' } })
      const answer = await route.fetch()
      const json = (await answer.json()) as object
      const file = converts ? { download: 'E2EDOWNLOAD1' } : { converts: false }
      return route.fulfill({
        json: {
          ...json,
          ...file,
          url: '/nada.mp4',
          originalAudio: ['de'],
          fileLines: 'e'.repeat(32),
        },
      })
    })
    await tv.route('**/api/tv/conversao', (route) =>
      route.fulfill({
        json: {
          url: `http://localhost:${GOOGLE_PORT}/converted/{audio}/{subtitles}/{audioCodec}/{quality}.{format}`,
          duration: 40,
          video: 'h264',
          audio: ['eng', 'ger'].map((language) => ({
            track: language + '1',
            language,
          })),
        },
      }),
    )
    // Found by the title: the server says its time while the film plays (#5449).
    const fitted = Promise.withResolvers<void>()
    const [found, moved] = ['a', 'b'].map((id) => id.repeat(32)) as [
      string,
      string,
    ]
    await tv.route('**/api/tv/legendas', async (route) => {
      const { alignment } = route.request().postDataJSON() as {
        alignment?: object
      }
      if (alignment) {
        expect(alignment).toEqual({
          subtitle: found,
          fileLines: 'e'.repeat(32),
        })
        await fitted.promise
        return route.fulfill({
          json: { answer: 'fitted', url: `/api/legendas/${moved}.vtt` },
        })
      }
      return route.fulfill({
        json: {
          subtitles: [
            {
              id: found,
              url: `/api/legendas/${found}.vtt`,
              language: 'pt-BR',
              match: 'imdb',
            },
          ],
        },
      })
    })
    const lines = (text: string) =>
      Array.from({ length: 39 }, (_, i) => {
        const at = (second: number) =>
          `00:${String(second).padStart(2, '0')}.000`
        return `${at(i)} --> ${at(i + 1)}\n${text}\n`
      }).join('\n')
    for (const [id, text] of [
      [found, 'O farol apagou.'],
      [moved, 'O farol acendeu.'],
    ] as const)
      await tv.route(`**/api/legendas/${id}.vtt`, (route) =>
        route.fulfill({
          contentType: 'text/vtt',
          body: 'WEBVTT\n\n' + lines(text),
        }),
      )
    const asked: string[] = []
    tv.on('request', (request) => {
      const { pathname, search } = new URL(request.url())
      if (pathname.startsWith('/converted/'))
        asked.push(pathname.split('/')[2]! + search)
    })

    await sendsFilm(page)
    const video = tv.locator('video')
    const at = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
    await expect.poll(at).toBeGreaterThan(0.5)
    await expect(video).toHaveAttribute('src', /^blob:/)
    expect(asked[0]).toMatch(/^ger1/)
    expect(
      await video.evaluate((v: HTMLVideoElement) => v.videoWidth),
    ).toBeGreaterThan(0)
    await expect(tv.locator('.cues span')).toHaveText('O farol apagou.')

    // The arrows of the TV: it goes on past the end of the first piece.
    for (const _ of [1, 2]) await tv.keyboard.press('ArrowRight')
    await expect.poll(at).toBeGreaterThan(20.5)
    await snap(tv, info, 'tv-page-converted')

    // The corrected one takes its place with the film on, and down undoes it.
    const before = await at()
    fitted.resolve()
    const says = tv.locator('.cues span')
    await expect(says).toHaveText('O farol acendeu.')
    await expect(
      tv.getByText('Legenda sincronizada automaticamente'),
    ).toBeVisible()
    // Her subtitles do not cover what it says.
    const box = async (part: Locator) => (await part.boundingBox())!
    const notice = await box(tv.locator('.notice'))
    expect(notice.y + notice.height).toBeLessThan((await box(says)).y)
    await snap(tv, info, 'tv-page-subtitle-fitted')
    await tv.keyboard.press('ArrowDown')
    await expect(says).toHaveText('O farol apagou.')
    expect(await at()).toBeGreaterThan(before)
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)

    // Voz, on the site's remote.
    await page.getByRole('button', { name: 'Voz' }).click()
    const voices = page.getByRole('dialog', { name: 'Voz' })
    const voice = (name: string) => voices.getByRole('button', { name })
    await expect(voice('Alemão')).toHaveAttribute('aria-pressed', 'true')
    // A page has nothing to update.
    await expect(voices).not.toContainText('Atualize')
    await snap(page, info, 'tv-page-converted-voice')
    await voice('Inglês').click()
    await expect
      .poll(() => asked.filter((each) => each.startsWith('eng1')).length)
      .toBeGreaterThan(0)
    const changed = await at()
    expect(changed).toBeGreaterThan(20)
    await expect.poll(at).toBeGreaterThan(changed + 0.5)

    await tv.keyboard.press('Escape')
    await expect(
      tv.getByRole('heading', { name: 'Pronta para assistir' }),
    ).toBeVisible()
    converts = false
    await sendsFilm(page)
    await expect(tv.getByRole('alert')).toContainText('não converte vídeos')
    await snap(tv, info, 'tv-page-no-conversion')
    expect(refused).toEqual([])
  } finally {
    await living.close()
  }
})

test('a phone that types /tv signed out finds the way to confirm a code', async ({
  browser,
  baseURL,
}, info) => {
  const { defaultBrowserType: _, ...pixel } = devices['Pixel 7']
  const phone = await browser.newContext({ ...pixel, baseURL })
  try {
    const page = await phone.newPage()
    await page.goto('/tv')
    await expect(page.getByLabel(/^Código /)).toBeVisible()
    await snap(page, info, 'tv-page-phone')
    await page.getByRole('link', { name: 'Entre para conectar uma TV' }).click()
    await expect(page).toHaveURL(/\/entrar\?voltar=%2Ftv$/)
    await snap(page, info, 'tv-page-login')
    // Signed in, the same address is the approval page.
    await loginAsBruno(page)
    await page.goto('/tv')
    await expect(page.getByLabel('Código da TV')).toBeVisible()
  } finally {
    await phone.close()
  }
})
