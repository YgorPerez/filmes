// The home's Prateleiras (#654), over the build and the fixture copy:
// Bruno, given 9 Notas more to reach the 20 of `[rating_percentile]
// min_ratings`, sees "Para você" under the counter, and a tap lands on the
// film's page. Writes Bruno's 9 Notas, the same on a retry and in the other
// project. The line of a Dono with few Notas is the component's
// (`src/ui/shelves.test.tsx`).
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { personRate } from '@filmes/engine'
import type { Locator, Page } from '@playwright/test'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  tab,
  velvets,
  test,
  pastSignUpStep,
} from './support'
import { metaOf } from './link-preview-tags'

/** Films Bruno had not rated, none of them a neighbour of his Notas. */
const MORE = [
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

/** Bruno's Notas up to the shelves, and his home. */
async function homeWithShelves(page: Page) {
  await engineRun((engine) =>
    engine.run(
      personRate({
        person: 'bruno',
        ratings: MORE.map((film) => ({ film, rating: 6 })),
      }),
    ),
  )
  await loginAsBruno(page)
}

test('Para você on the home, and a tap opens the film', async ({
  page,
}, info) => {
  await homeWithShelves(page)

  const forYou = page.getByRole('region', { name: 'Para você', exact: true })
  await expect(forYou).toBeVisible()
  await snap(page, info, 'home-shelves')
  // The shelves scroll inside their row; the page never pans sideways
  // (#1279: a card's line for the screen reader widened it to 1,459px).
  const widths = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    screen: window.innerWidth,
  }))
  expect(widths.page).toBeLessThanOrEqual(widths.screen)

  const films = forYou.locator('a[href^="/filme/"]')
  const first = films.first()
  await expect(first.getByRole('heading', { level: 3 })).toBeVisible()
  const href = await first.getAttribute('href')
  expect(href).toMatch(/^\/filme\/tt\d+$/)
  // The page opens on one of the shelf's films, whose Assistir is the
  // screen's one velvet button (#2830). The row under it starts at the next
  // one (#2947).
  const watch = page
    .getByRole('main')
    .getByRole('link', { name: 'Assistir', exact: true })
  const opened = (await watch.getAttribute('href'))!.replace('#continuar', '')
  expect(opened).not.toBe(href)
  await expect(forYou.locator(`a[href="${opened}"]`)).toHaveCount(1)
  await expect(velvets(page)).toHaveText(['Assistir'])
  await expect(
    page.getByRole('link', { name: 'O que assistir?', exact: true }),
  ).toBeVisible()
  // Minha lista answers in place and is there when she comes back (#2943).
  const list = page.getByRole('button', { name: 'Minha lista' })
  const before = await list.getAttribute('aria-pressed')
  const after = String(before === 'false')
  await list.click()
  await expect(list).toHaveAttribute('aria-pressed', after)
  await page.reload()
  await expect(list).toHaveAttribute('aria-pressed', after)
  await list.click()
  await expect(list).toHaveAttribute('aria-pressed', String(before))
  await first.click()
  await expect(page).toHaveURL(new RegExp(`${href}$`))
})

/** YouTube's player, as far as the hero talks to it: it answers the page's
 * hello that it plays, and says back what the page told it of the sound. */
const PLAYER = `<body style="background:teal"><script>
onmessage = ({ data }) => {
  const { event, func } = JSON.parse(data)
  if (event === 'listening')
    parent.postMessage('{"event":"infoDelivery","info":{"playerState":1}}', '*')
  if (func?.endsWith('ute')) document.body.append(func)
}</script>`

/** The home on a stopped clock, with the trailers it asked YouTube for. */
async function homeWithTrailer(page: Page, plays: boolean) {
  await homeWithShelves(page)
  const asked: string[] = []
  await page.route('https://www.youtube-nocookie.com/**', (route) => {
    asked.push(route.request().url())
    return plays
      ? route.fulfill({ contentType: 'text/html', body: PLAYER })
      : route.abort()
  })
  await page.clock.install()
  await page.goto('/')
  const watch = page
    .getByRole('main')
    .getByRole('link', { name: 'Assistir', exact: true })
  await reactHydrated(watch)
  await watch.focus()
  return { asked, watch, trailer: page.getByTitle(/^Trailer de /) }
}

test(
  'after a still moment the hero plays its trailer muted, never on a phone',
  { tag: '@layout' },
  async ({ page }, info) => {
    const { asked, watch, trailer } = await homeWithTrailer(page, true)
    expect(asked).toEqual([])
    await page.clock.runFor(3_500)
    if (info.project.name === 'mobile') {
      await page.clock.runFor(10_000)
      expect(asked).toEqual([])
      await expect(trailer).toHaveCount(0)
      return
    }
    // It says it plays, and only then is it in view, with its sound to turn on.
    const sound = page.getByRole('button', { name: 'Ligar o som' })
    await expect(async () => {
      await page.clock.runFor(1_000)
      await expect(sound).toBeVisible({ timeout: 500 })
    }).toPass()
    expect(new URL(asked[0]!).searchParams.get('mute')).toBe('1')
    await expect(watch).toBeFocused()
    await snap(page, info, 'home-trailer')
    await sound.click()
    const player = page.frameLocator('iframe[title^="Trailer de "]')
    await expect(player.locator('body')).toContainText('unMute')
    await page.getByRole('button', { name: 'Desligar o som' }).click()
    await expect(player.locator('body')).toContainText('unMutemute')

    // She stops it, the still is back, and the same button plays it again.
    await page.getByRole('button', { name: 'Parar trailer' }).click()
    await expect(trailer).toHaveCount(0)
    await expect(sound).toHaveCount(0)
    const again = page.getByRole('button', { name: 'Ver trailer' })
    await expect(again).toBeFocused()
    await page.clock.runFor(10_000)
    await expect(trailer).toHaveCount(0)
    await again.click()
    await expect(async () => {
      await page.clock.runFor(1_000)
      await expect(sound).toBeVisible({ timeout: 500 })
    }).toPass()

    // Out of view it stops, and comes back after another still moment.
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    await expect(trailer).toHaveCount(0)
    await page.evaluate(() => scrollTo(0, 0))
    await expect(async () => {
      await page.clock.runFor(1_000)
      await expect(sound).toBeVisible({ timeout: 500 })
    }).toPass()
    expect(asked).toHaveLength(3)
  },
)

test('a trailer that does not play leaves the still, and says nothing', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'a phone asks for no trailer')
  const { asked, trailer } = await homeWithTrailer(page, false)
  await expect(async () => {
    await page.clock.runFor(1_000)
    expect(asked).toHaveLength(1)
  }).toPass()
  await expect(trailer).toHaveCount(1)
  await page.clock.runFor(21_000)
  await expect(trailer).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Ligar o som' })).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('with reduced motion the still stays until she asks for the trailer', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'a phone asks for no trailer')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { asked } = await homeWithTrailer(page, true)
  await page.clock.runFor(10_000)
  expect(asked).toEqual([])
  await page.getByRole('button', { name: 'Ver trailer' }).click()
  const stop = page.getByRole('button', { name: 'Parar trailer' })
  await expect(stop).toBeFocused()
  await expect(async () => {
    await page.clock.runFor(1_000)
    await expect(page.getByRole('button', { name: 'Ligar o som' })).toBeVisible(
      { timeout: 500 },
    )
  }).toPass()
  await stop.click()
  await expect(page.getByTitle(/^Trailer de /)).toHaveCount(0)
})

// Hoje open to a visitor (#2063, #2989): no taste, but a title's art with the
// invitation to Entrar, an example of the Cartaz, Nos cinemas and the Catálogo's most voted films by genre, each
// poster on the film's page. Her page may be kept 10 minutes, is indexable
// and has the site's preview; Entrar brings her back, to Bruno's Hoje,
// which stays private.
test('a visitor opens Hoje without taste, and Entrar brings her back', async ({
  page,
}, info) => {
  const response = await page.goto('/')
  expect(response?.status()).toBe(200)
  expect(response?.headers()['cache-control']).toBe('public, max-age=600')
  expect(response?.headers()['x-robots-tag']).toBeUndefined()
  const html = await response!.text()
  expect(html).not.toMatch(/noindex/)
  expect(html).not.toMatch(/bruno/i)
  const meta = metaOf(html)
  expect(meta.get('og:title')).toBe('Finder')
  expect(meta.get('description')).toMatch(/^O Finder escolhe/)
  expect(meta.get('og:image')).toMatch(/\/cartao\/finder\.jpg\?v=\w+$/)

  const main = page.getByRole('main')
  await expect(
    main.getByRole('heading', {
      level: 1,
      name: 'Entre e o Finder escolhe o filme da noite para o seu grupo',
    }),
  ).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(
    0,
  )
  // The film whose art it is, asked for at the top of the page.
  const invitation = main.getByRole('region', { name: /^Entre e o Finder/ })
  await expect(invitation.locator('a[href^="/filme/"]')).toBeVisible()
  expect(html).toMatch(
    /<link rel="preload" as="image"[^>]*image\.tmdb\.org[^>]*fetchPriority="high"/i,
  )
  await expect(
    main
      .getByRole('region', { name: 'O Cartaz de uma noite' })
      .getByRole('link', { name: 'Ver o exemplo inteiro' }),
  ).toHaveAttribute('href', '/exemplo')
  const cinema = page.getByRole('region', { name: 'Nos cinemas' })
  await expect(cinema).toBeVisible()
  await expect(page.getByRole('region', { name: 'Drama' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Comédia' })).toBeVisible()
  await expect(page.locator('[aria-label*="Nota prevista"]')).toHaveCount(0)
  // A cold open plays the intro over the page (#1808).
  await expect(page.locator('#intro')).toBeHidden({ timeout: 3000 })
  await snap(page, info, 'home-visitante')

  const film = cinema.locator('a[href^="/filme/"]').first()
  const href = await film.getAttribute('href')
  expect(href).toMatch(/^\/filme\/tt\d+$/)
  await film.click()
  await expect(page).toHaveURL(new RegExp(`${href}$`))
  await page.goBack()

  const signIn = main.getByRole('link', { name: 'Entrar', exact: true })
  await expect(signIn).toHaveAttribute('href', '/entrar?voltar=%2F')
  await signIn.click()
  await expect(page).toHaveURL(/\/entrar\?voltar=%2F$/)
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(page)
  await expect(page).toHaveURL(/\/$/)
  await expect(
    page.getByRole('heading', { name: 'O que vai ser hoje?' }),
  ).toBeVisible()
  await expect(tab(page, 'Início')).toBeVisible()

  const owner = await page.goto('/')
  expect(owner?.headers()['cache-control']).toBe('private, no-store')
})

/** Whether a card is whole inside its row's viewport. */
async function inView(row: Locator, card: Locator): Promise<boolean> {
  const view = await row.locator('[data-slot="carousel-content"]').boundingBox()
  const box = await card.boundingBox()
  if (!view || !box) return false
  return box.x >= view.x - 1 && box.x + box.width <= view.x + view.width + 1
}

// The worker would answer the scripts the test holds.
const heldTest = test.extend({ serviceWorkers: 'block' })

heldTest(
  'Ver todos stays in place as the page hydrates',
  async ({ page }, info) => {
    heldTest.skip(info.project.name === 'mobile', 'a finger has no arrows')
    await homeWithShelves(page)
    const scripts = Promise.withResolvers<void>()
    await page.route('**/assets/*.js', async (route) => {
      await scripts.promise
      await route.continue()
    })
    await page.goto('/', { waitUntil: 'commit' })
    const row = page.getByRole('region', { name: 'Para você', exact: true })
    const all = row.getByRole('link', { name: 'Ver todos de Para você' })
    await expect(all).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const before = (await all.boundingBox())!
    scripts.resolve()
    await expect(row.getByRole('button', { name: 'Próximos' })).toBeEnabled()
    expect((await all.boundingBox())!.x).toBeCloseTo(before.x, 0)
  },
)

test("Ver todos opens the shelf's page, under Hoje", async ({ page }, info) => {
  // Each shelf keeps more than its row (#1479): "Ver todos" beside the
  // arrows opens every film of it, in her taste order.
  await homeWithShelves(page)

  const forYou = page.getByRole('region', { name: 'Para você', exact: true })
  await forYou
    .getByRole('link', { name: 'Ver todos de Para você' })
    .first()
    .click()

  await expect(page).toHaveURL(/\/prateleiras\/para-voce$/u)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Para você' }),
  ).toBeVisible()
  const grid = page.getByRole('list', { name: 'Títulos de Para você' })
  await expect(grid.getByRole('link').first()).toHaveAttribute(
    'href',
    /^\/filme\/tt\d+$/u,
  )
  expect(await grid.getByRole('link').count()).toBeGreaterThan(12)
  await expect(tab(page, 'Início')).toHaveAttribute('aria-current', 'page')
  await snap(page, info, 'shelf-page')
  const links = grid.getByRole('link')
  // The arrows move focus only once the grid hydrated.
  await reactHydrated(links.first())
  await links.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(links.nth(1)).toBeFocused()
  const title = await links
    .nth(1)
    .getByRole('heading', { level: 2 })
    .innerText()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
  await page.goBack()
  await expect(grid).toBeVisible()
})

test.describe('without the service worker', () => {
  // Once it holds the scripts, a reload takes them from its cache, past the route below.
  test.use({ serviceWorkers: 'block' })

  test('Ver todos does not move as the arrows come', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'a finger drags the row')
    // The arrows take the script to show. They used to push the link aside as
    // they came, and a click at that moment ended on an arrow (#3018).
    await homeWithShelves(page)
    const row = page.getByRole('region', { name: 'Para você', exact: true })
    const link = row
      .getByRole('link', { name: 'Ver todos de Para você' })
      .first()
    const next = row.getByRole('button', { name: 'Próximos' })
    await expect(next).toBeVisible()
    const place = await link.boundingBox()

    await page.route('**/assets/*.js', (route) => route.abort())
    await page.reload()
    await expect(link).toBeVisible()
    await expect(next).toHaveCount(0)
    expect((await link.boundingBox())?.x).toBe(place?.x)
  })
})

test(
  'back on Início, a row has what it brought, where she left it',
  { tag: '@layout' },
  async ({ page, isMobile }) => {
    // #3487: a row's later titles stay for her return, and are not read again.
    await homeWithShelves(page)
    const forYou = page.getByRole('region', { name: 'Para você', exact: true })
    const cards = forYou.getByRole('heading', { level: 3 })
    await reactHydrated(forYou.locator('a[href^="/filme/"]').first())
    await cards.last().scrollIntoViewIfNeeded()
    await expect.poll(() => cards.count()).toBeGreaterThan(12)
    const count = await cards.count()
    const place = () =>
      forYou.getByRole('list').evaluate((list) => list.scrollLeft)
    const left = await place()
    if (isMobile) expect(left).toBeGreaterThan(0)

    await tab(page, 'Explorar').click()
    await expect(page).toHaveURL(/\/explorar$/u)
    let read = 0
    page.on('request', (request) => {
      if (request.url().includes('para-voce')) read++
    })
    await page.goBack()
    await expect(cards.first()).toBeVisible()
    expect(await cards.count()).toBe(count)
    // With a finger, the row is the browser's own scroll.
    if (isMobile) await expect.poll(place).toBe(left)
    expect(read).toBe(0)
  },
)

test('with a mouse, the next arrow moves Para você', async ({ page }, info) => {
  // On a desktop, the shelf is shadcn's Carousel (#1337): the arrow beside
  // the title brings in a card that was out of view.
  test.skip(info.project.name === 'mobile', 'a finger drags the row')
  await homeWithShelves(page)

  const forYou = page.getByRole('region', { name: 'Para você', exact: true })
  const next = forYou.getByRole('button', { name: 'Próximos' })
  await expect(next).toBeEnabled()
  const cards = forYou.locator('a[href^="/filme/"]')
  let hidden: Locator | null = null
  for (const card of await cards.all()) {
    if (!(await inView(forYou, card))) {
      hidden = card
      break
    }
  }
  if (!hidden) throw new Error('every card of Para você is in view')
  const outOfView = hidden
  await next.click()
  await expect.poll(() => inView(forYou, outOfView)).toBe(true)
  await expect(forYou.getByRole('button', { name: 'Anteriores' })).toBeEnabled()
  const widths = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    screen: window.innerWidth,
  }))
  expect(widths.page).toBeLessThanOrEqual(widths.screen)
})

// A finger held on a card (#2968) opens its sheet, not the film nor the
// browser's menu; her list changes there and is put back.
test(
  'a long press on a card opens its sheet, and Minha lista answers there',
  { tag: '@layout' },
  async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a finger')
    await homeWithShelves(page)
    const card = page
      .getByRole('region', { name: 'Para você', exact: true })
      .locator('a[href^="/filme/"]')
      .first()
    await reactHydrated(card)
    await card.scrollIntoViewIfNeeded()
    const box = (await card.boundingBox())!
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 3 }
    const touch = await page.context().newCDPSession(page)
    const sheet = page.getByRole('dialog')
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [at],
    })
    await expect(sheet).toBeVisible()
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    })
    const list = sheet.getByRole('button', { name: 'Minha lista' })
    for (const on of ['true', 'false']) {
      await list.click()
      await expect(list).toHaveAttribute('aria-pressed', on)
    }
    await expect(page).toHaveURL(/\/$/)
  },
)

test('the first keyboard action pages the home shelf without a mouse', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'a finger scrolls the native list')
  await homeWithShelves(page)
  const shelf = page.getByRole('region', { name: 'Para você', exact: true })
  const previous = shelf.getByRole('button', { name: 'Anteriores' })
  await expect(previous).toBeDisabled()
  const first = shelf.locator('a[href^="/filme/"]').first()
  await first.focus()
  await page.keyboard.press('ArrowRight')
  await expect(previous).toBeEnabled()
  await page.keyboard.press('ArrowLeft')
  await expect(previous).toBeDisabled()
})

test('the top bar keeps one edge on every tab, wide page or narrow', async ({
  page,
}, info) => {
  // Switching tabs never moves the Finder mark or the tabs (#973).
  test.skip(info.project.name === 'mobile', 'the tabs are at the bottom')
  await page.setViewportSize({ width: 1440, height: 900 })
  await loginAsBruno(page)
  const edges = new Set<string>()
  for (const path of [
    '/',
    '/sessoes',
    '/sessoes/nova',
    '/lancamentos',
    '/filme/tt9000101',
    '/meu-gosto',
  ]) {
    await page.goto(path)
    const bar = page.getByRole('navigation', { name: 'Principal' })
    const brand = await bar.getByRole('img', { name: 'Finder' }).boundingBox()
    const tabs = await tab(page, 'Início').boundingBox()
    edges.add(`${brand?.x} ${tabs?.x}`)
  }
  expect([...edges]).toHaveLength(1)
})

test("every tab's page starts on the bar's edge, wide page or narrow", async ({
  page,
}, info) => {
  // #1360: the 720px pages sat centred under the wide bar, so the left
  // edge of the content jumped between Hoje and Explorar. Each page's title
  // starts where the Finder mark does, and no button of these pages is wider than
  // 400px.
  test.skip(info.project.name === 'mobile', 'the phone has one column')
  await page.setViewportSize({ width: 1440, height: 900 })
  await loginAsBruno(page)
  for (const path of [
    '/',
    '/explorar',
    '/amigos',
    '/voce',
    '/lancamentos',
    '/diario',
    '/listas',
    '/sessoes/nova',
  ]) {
    await page.goto(path)
    const brand = await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('img', { name: 'Finder' })
      .boundingBox()
    // Explorar's heading is the screen reader's (#2715): its search row
    // starts the page. Você starts with her face, beside her name (#2834).
    const title = await (
      /^\/(explorar|lancamentos)/.test(path)
        ? page.getByRole('search')
        : path === '/voce'
          ? page.locator('main header > *').first()
          : page.getByRole('heading', { level: 1 })
    ).boundingBox()
    // The column is a share of the window: the edges round apart by 1/64px.
    expect(title?.x, path).toBeCloseTo(brand!.x, 1)
  }
  // A film Bruno hasn't rated: a rated one has no primary (#1592).
  for (const path of ['/', '/filme/tt9000601']) {
    await page.goto(path)
    const widths = await page
      .locator('main a[class~="bg-brand"], main button[class~="bg-brand"]')
      .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().width))
    expect(widths.length, path).toBeGreaterThan(0)
    for (const width of widths) expect(width, path).toBeLessThanOrEqual(400)
  }
})

test(
  'a tapped tab is marked at once, before its page arrives',
  { tag: '@layout' },
  async ({ page }) => {
    // #1110: right after the tap, Explorar showed with Hoje still lit, and
    // was right ~100 ms later. The bar is read on the frame right after the
    // tap, and again once it has settled: the tapped tab is already marked,
    // in its final colours, and the one left already let go.
    await loginAsBruno(page)
    // Before the page hydrates, a tap loads Explorar whole: wait for React on
    // the tab, and for the browser to be idle after it.
    await page.waitForFunction(() => {
      const link = document.querySelector('nav a[data-tab="explore"]')
      return (
        link !== null && Object.keys(link).some((k) => k.startsWith('__react'))
      )
    })
    await page.evaluate(
      () => new Promise((done) => requestIdleCallback(() => done(null))),
    )
    const loads: string[] = []
    page.on('request', (r) => {
      if (r.resourceType() === 'document') loads.push(r.url())
    })
    const { first, settled } = await page.evaluate(async () => {
      const bar = () =>
        [...document.querySelectorAll<HTMLElement>('nav a[data-tab]')].map(
          (a) => {
            const style = getComputedStyle(a)
            return {
              tab: a.dataset.tab,
              current: a.getAttribute('aria-current'),
              color: style.color,
              background: style.backgroundColor,
            }
          },
        )
      document.querySelector<HTMLElement>('nav a[data-tab="explore"]')?.click()
      await new Promise((done) => requestAnimationFrame(done))
      const first = bar()
      await new Promise((done) => setTimeout(done, 600))
      return { first, settled: bar() }
    })
    expect(first.filter((t) => t.current === 'page').map((t) => t.tab)).toEqual(
      ['explore'],
    )
    expect(first).toEqual(settled)
    await expect(page).toHaveURL(/\/explorar$/)
    await expect(tab(page, 'Explorar')).toHaveAttribute('aria-current', 'page')
    // The router took the tap: no page was loaded whole.
    expect(loads).toEqual([])
  },
)

test(
  'the five destinations keep their order on a round trip to Sessões',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    const links = page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('list')
      .getByRole('link')
    await expect(links).toHaveText([
      'Início',
      'Explorar',
      'Sessões',
      'Amigos',
      // On a phone, after the face of who watches.
      /Você$/,
    ])
    const sessions = tab(page, 'Sessões')
    if (info.project.name === 'mobile') await sessions.tap()
    else {
      await tab(page, 'Explorar').focus()
      await page.keyboard.press('Tab')
      await expect(sessions).toBeFocused()
      await page.keyboard.press('Enter')
    }
    await expect(page).toHaveURL(/\/sessoes$/u)
    await expect(sessions).toHaveAttribute('aria-current', 'page')
    await page.goBack()
    await expect(tab(page, 'Início')).toHaveAttribute('aria-current', 'page')
  },
)

test('the Finder logo goes home without reloading the document', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'the bottom bar has no logo')
  await loginAsBruno(page)
  await page.goto('/sessoes')
  await reactHydrated(tab(page, 'Início'))
  const bar = page.getByRole('navigation', { name: 'Principal' })
  const logo = bar.getByRole('link', { name: 'Finder, início' })
  await expect(logo).toHaveAttribute('href', '/')
  await tab(page, 'Início').focus()
  await page.keyboard.press('Shift+Tab')
  await expect(logo).toBeFocused()
  await expect(logo).toHaveCSS('outline-style', 'solid')
  await snap(page, info, 'finder-bar', bar)
  const start = await page.evaluate(() => performance.timeOrigin)
  await logo.click()
  await expect(page).toHaveURL('/')
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(start)
})
