// Para ver [to watch] on the site (#3683, spec #3671): from Você to the page, back to the same place in it, a started
// film resumed, and one taken out of Continuar assistindo as its sheet closes. The Casa is of this run alone.
import { markEpisodes, pairTv, tvPosition, watchlistAdd } from '@filmes/engine'
import type { Page } from '@playwright/test'
import {
  engineRun,
  expect,
  letPlay,
  loginAs,
  ownCasa,
  reactHydrated,
  snap,
  test,
} from './support'

const STARTED = 'tt9000102'
const SAVED = [101, 103, 104, 105, 106, 201, 202, 203, 301].map(
  (n) => `tt9000${n}`,
)

/** Bruno of a Casa of his own, with films on his list and one he stopped at
 * 40 minutes. */
async function toWatch(page: Page) {
  const { bruno, household, as } = await ownCasa()
  letPlay(household)
  await engineRun(async (engine) => {
    for (const film of SAVED)
      await engine.run(watchlistAdd({ person: bruno.person, film }), as)
    const { output } = await engine.run(pairTv(household), as)
    if (!('deviceToken' in output)) throw new Error('no device')
    return engine.run(
      tvPosition(
        output.deviceToken,
        [bruno.person],
        STARTED,
        2_400_000,
        [0],
        '',
        bruno.person,
        6_000_000,
      ),
    )
  })
  await loginAs(page, bruno.email)
}

const cards = (page: Page) =>
  page.getByRole('list', { name: 'Para ver' }).getByRole('listitem')

test(
  'Para ver opens from Você, and Voltar finds the same filter and the same place',
  { tag: '@layout' },
  async ({ page }, info) => {
    await toWatch(page)
    await page.goto('/voce')
    await page.getByRole('link', { name: 'Ver todos: Para ver' }).click()
    await expect(page).toHaveURL(/\/para-ver$/)
    await expect(page.getByText('10 títulos', { exact: true })).toBeVisible()
    await snap(page, info, 'to-watch')

    await page.getByRole('link', { name: 'Minha lista', exact: true }).click()
    await expect(page).toHaveURL(/\/para-ver\?situacao=minha-lista$/)
    await expect(page.getByText('9 títulos', { exact: true })).toBeVisible()
    const last = cards(page).last().getByRole('link')
    await last.scrollIntoViewIfNeeded()
    const place = await page.evaluate(() => scrollY)
    expect(place).toBeGreaterThan(0)
    await last.click()
    await expect(page).toHaveURL(/\/filme\/tt\d+/)
    await page.goBack()
    await expect(page).toHaveURL(/\/para-ver\?situacao=minha-lista$/)
    await expect(last).toBeInViewport()
    await expect
      .poll(() => page.evaluate(() => scrollY))
      .toBeGreaterThanOrEqual(place - 1)
  },
)

test('a hidden film still resumes from Para ver after reload', async ({
  page,
}, info) => {
  await toWatch(page)
  await page.goto('/para-ver?situacao=comecados')
  await expect(page.getByText('1 título', { exact: true })).toBeVisible()
  const resolver = page.waitForRequest('**/api/tv/resolver')
  await cards(page)
    .getByRole('link', { name: /continuar assistindo$/ })
    .click()
  expect((await resolver).postDataJSON()).toMatchObject({ film: STARTED })

  await page.goto('/para-ver?situacao=comecados')
  const remove = page.getByRole('button', {
    name: 'Remover de Continuar assistindo',
  })
  const options = cards(page).getByRole('button', { name: /^Opções: / })
  await reactHydrated(options)
  const link = cards(page).getByRole('link', { name: /continuar assistindo$/ })
  await link.click({ button: 'right' })
  await expect(remove).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(link).toBeFocused()
  await link.press('Shift+F10')
  await remove.click()
  await expect(remove).toHaveAttribute('aria-pressed', 'true')
  // Until the sheet closes, it is there and nothing was sent.
  await expect(cards(page)).toHaveCount(1)
  const sent = page.waitForResponse('**/api/tv/remover')
  await page.keyboard.press('Escape')
  expect((await sent).ok()).toBe(true)
  await expect(link).toBeFocused()
  await snap(page, info, 'to-watch-removed')
  await page.goto('/')
  await expect(
    page.getByRole('region', { name: 'Continuar assistindo' }),
  ).toHaveCount(0)
  await page.goto('/para-ver?situacao=comecados')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Para ver' })).toBeVisible()
  await expect(cards(page)).toHaveCount(1)
  const again = page.waitForRequest('**/api/tv/resolver')
  await link.click()
  expect((await again).postDataJSON()).toMatchObject({ film: STARTED })
})

test('Começados opens a manually tracked series at its next episode without a playback source', async ({
  page,
}, info) => {
  const { bruno, as } = await ownCasa()
  await engineRun((engine) =>
    engine.run(
      markEpisodes({
        person: bruno.person,
        show: 'tt9050702',
        episodes: ['tt9050721'],
      }),
      as,
    ),
  )
  await loginAs(page, bruno.email)
  await page.goto('/para-ver?situacao=comecados')
  await expect(page.getByRole('heading', { name: 'Para ver' })).toBeVisible()
  await snap(page, info, 'started')
  await expect(cards(page)).toHaveCount(1)
  const options = cards(page).getByRole('button', { name: /^Opções: / })
  await reactHydrated(options)
  await options.click()
  const remove = page.getByRole('button', {
    name: 'Remover de Continuar assistindo',
  })
  await remove.click()
  const sent = page.waitForResponse('**/api/tv/remover')
  await page.keyboard.press('Escape')
  expect((await sent).ok()).toBe(true)
  await page.reload()
  await cards(page).getByRole('link').click()
  await expect(page).toHaveURL(/\/serie\/tt9050702#tt9050722$/)
})

test(
  'holding a resume card opens the drawer without playing',
  { tag: '@layout' },
  async ({ page, isMobile }, info) => {
    await toWatch(page)
    await page.goto('/')
    const card = page
      .getByRole('region', { name: 'Continuar assistindo' })
      .getByRole('link', { name: /continuar assistindo$/ })
    await reactHydrated(card)
    await card.scrollIntoViewIfNeeded()
    const drawer = page.getByRole('dialog')
    if (isMobile) {
      const box = (await card.boundingBox())!
      const touch = await page.context().newCDPSession(page)
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 3 }],
      })
      await expect(drawer).toBeVisible()
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
    } else {
      await card.focus()
      await page.keyboard.down('Enter')
      await expect(drawer).toBeVisible()
      await page.keyboard.up('Enter')
    }
    await expect(
      drawer.getByRole('button', { name: 'Remover de Continuar assistindo' }),
    ).toBeVisible()
    await expect(page).toHaveURL(/\/$/)
    await snap(page, info, 'resume-drawer')
  },
)

test(
  'the eleventh started title advances one episode and finishes through the last',
  { tag: '@layout' },
  async ({ page }, info) => {
    const { bruno, household, as } = await ownCasa()
    const person = bruno.person
    await engineRun(async (engine) => {
      const { output } = await engine.run(pairTv(household), as)
      if (!('deviceToken' in output)) throw new Error('no device')
      for (const film of [STARTED, ...SAVED])
        await engine.run(
          tvPosition(
            output.deviceToken,
            [person],
            film,
            2_400_000,
            [0],
            '',
            person,
            6_000_000,
          ),
        )
      return engine.run(
        markEpisodes({
          person,
          show: 'tt9050701',
          episodes: ['tt9050711'],
          date: '2026-01-01',
        }),
        as,
      )
    })
    await loginAs(page, bruno.email)
    await page.goto('/')
    const row = page.getByRole('region', { name: 'Continuar assistindo' })
    const links = row.getByRole('link', { name: /continuar assistindo$/ })
    await expect(links).toHaveCount(10)
    await expect(row.getByText('Vila Serena')).toHaveCount(0)
    const all = row.getByRole('link', { name: 'Ver todas' })
    await expect(all).toBeVisible()
    const menu = row.getByRole('button', { name: /^Opções:/ }).first()
    const card = await links.first().boundingBox()
    const dots = await menu.boundingBox()
    expect(dots!.y).toBeLessThan(card!.y + card!.height)
    await snap(page, info, 'compact-home', row)
    if (info.project.name === 'mobile') {
      const second = await links.nth(1).boundingBox()
      const width = page.viewportSize()!.width
      expect(second!.x).toBeLessThan(width)
      expect(second!.x + second!.width).toBeGreaterThan(width)
    }
    await all.click()
    await expect(page).toHaveURL(/para-ver\?situacao=comecados/)
    const options = page.getByRole('button', { name: /Opções: Vila Serena/ })
    await reactHydrated(options)
    await expect(
      cards(page)
        .nth(10)
        .getByRole('button', { name: /Vila Serena/ }),
    ).toBeVisible()
    await options.press('Enter')
    await snap(page, info, 'episode-actions')
    await page.getByRole('button', { name: 'Vi T1E2' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(options).toBeFocused()
    await options.click()
    await expect(page.getByRole('button', { name: 'Vi T2E1' })).toBeVisible()
    await page.getByRole('button', { name: 'Marcar episódios' }).click()
    await page.getByRole('combobox').selectOption('tt9050715')
    await snap(page, info, 'episode-picker')
    await page.getByRole('button', { name: 'Vi até aqui' }).click()
    await expect(options).toHaveCount(0)
    await expect(page).toHaveURL(/situacao=comecados/)
    await page.reload()
    await expect(cards(page)).toHaveCount(10)
    await expect(options).toHaveCount(0)
  },
)

test('episode read and write failures leave the same episode to retry', async ({
  page,
}) => {
  const { bruno, as } = await ownCasa()
  await engineRun((engine) =>
    engine.run(
      markEpisodes({
        person: bruno.person,
        show: 'tt9050702',
        episodes: ['tt9050721'],
      }),
      as,
    ),
  )
  await loginAs(page, bruno.email)
  await page.goto('/para-ver?situacao=comecados')
  const options = cards(page).getByRole('button', { name: /Opções:/ })
  await reactHydrated(options)
  await options.click()
  const mark = page.getByRole('button', { name: 'Vi T1E2' })
  let blocked = 'GET'
  await page.route('**/_serverFn/**', (route) =>
    route.request().method() === blocked
      ? route.fulfill({ status: 503 })
      : route.continue(),
  )
  await mark.click()
  await expect(
    page.getByText(/Não foi possível carregar os episódios/),
  ).toBeVisible()
  blocked = 'POST'
  await mark.click()
  await expect(
    page.getByText(/Não foi possível confirmar a marcação/),
  ).toBeVisible()
  await page.unroute('**/_serverFn/**')
  await page.reload()
  await reactHydrated(options)
  await options.click()
  await mark.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(cards(page).getByRole('link')).toHaveAttribute(
    'href',
    /#tt9050723$/,
  )
})
