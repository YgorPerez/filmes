// Início and Explorar while they load (#2710, spec #2709 D13/D14), over the
// build and the fixture copy. A return to Início she has seen paints it at
// once and reads it again in place: no page skeleton, no shelf skeleton.
// Explorar keeps the tab bar while it opens, and a read that fails or takes
// long says so, with Tentar de novo, instead of a skeleton for good. Reads
// only, apart from Bruno's Notas up to the shelves (the same on a retry and
// in the other project, as in `home.e2e.ts`).

import { personRate } from '@filmes/engine'
import type { Page, Route } from '@playwright/test'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  tab,
  test,
} from './support'

// The service worker would answer the reads before `page.route` sees them.
test.use({ serviceWorkers: 'block' })

/** Films Bruno had not rated, so that "Para você" has rows. */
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

/** A page skeleton (`PageSkeleton`), or Início's shelves
 * (`ShelvesLoading`) or recommendation (`FinderHeroSkeleton`) on their way. */
const SKELETON =
  'main[aria-busy="true"], div[aria-busy="true"]:has(> p[role="status"]), [data-hero-skeleton]'

/** Records every skeleton the page draws from now on, on `window.__busy`. */
async function recordBusy(page: Page) {
  await page.evaluate((skeleton) => {
    const seen: string[] = []
    Object.assign(window, { __busy: seen })
    const note = (node: Node) => {
      if (!(node instanceof Element)) return
      for (const busy of [
        ...(node.matches(skeleton) ? [node] : []),
        ...node.querySelectorAll(skeleton),
      ])
        seen.push(busy.outerHTML.slice(0, 160))
    }
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') note(record.target)
        record.addedNodes.forEach(note)
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-busy'],
    })
  }, SKELETON)
}

const busySeen = (page: Page) =>
  page.evaluate(() => (window as unknown as { __busy: string[] }).__busy)

/** Holds the answers of the server functions that `match` picks while a
 * gate is shut (`shut`, then `open`); the others pass. One route for the
 * whole test: a route taken away while it holds a read loses it. */
async function gates(page: Page, match: (body: string) => boolean) {
  let gate: PromiseWithResolvers<void> | null = null
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    // A read the page gave up on (it left, or read again) is let go.
    try {
      const response = await route.fetch()
      const body = await response.text()
      if (gate && match(body)) await gate.promise
      await route.fulfill({ response, body })
    } catch {
      await route.abort().catch(() => undefined)
    }
  })
  return {
    shut: () => {
      gate = Promise.withResolvers<void>()
    },
    open: () => {
      gate?.resolve()
      gate = null
    },
  }
}

/** Bruno's Início with "Para você", which it gives. */
async function openForYou(page: Page) {
  await engineRun((engine) =>
    engine.run(
      personRate({
        person: 'bruno',
        ratings: MORE.map((film) => ({ film, rating: 6 })),
      }),
    ),
  )
  await loginAsBruno(page)
  return page.getByRole('region', { name: 'Para você', exact: true })
}

test(
  'a return to Início paints it at once, and its shelves stay while they are read again',
  { tag: '@layout' },
  async ({ page }) => {
    const forYou = await openForYou(page)
    await expect(forYou).toBeVisible()

    // The shelves read again, behind the page, take their time.
    const shelves = await gates(page, (body) => body.includes('Para você'))
    for (const origin of ['Sessões', 'Amigos', 'Você', 'Explorar']) {
      await reactHydrated(tab(page, origin))
      await tab(page, origin).click()
      await expect(forYou, `to ${origin}`).toHaveCount(0)
      await expect(page.locator(SKELETON)).toHaveCount(0)
      shelves.shut()
      await recordBusy(page)
      try {
        await tab(page, 'Início').click()
        await expect(page).toHaveURL(/\/$/)
        await expect(forYou).toBeVisible()
        await expect(
          page.getByRole('link', { name: 'Pedir filme', exact: true }),
        ).toBeVisible()
        expect(await busySeen(page), `back from ${origin}`).toEqual([])
      } finally {
        shelves.open()
      }
      await expect(forYou).toBeVisible()
      expect(await busySeen(page), `back from ${origin}`).toEqual([])
    }

    // Shelves still on their way never hold her on Início.
    shelves.shut()
    try {
      await tab(page, 'Sessões').click()
      await tab(page, 'Início').click()
      await expect(forYou).toBeVisible()
      await tab(page, 'Amigos').click()
      await expect(page).toHaveURL(/\/amigos/)
      await expect(forYou).toHaveCount(0)
    } finally {
      shelves.open()
    }
  },
)

test(
  'Início keeps its shelves when she leaves before the new ones arrive',
  { tag: '@layout' },
  async ({ page }) => {
    const forYou = await openForYou(page)
    await expect(forYou).toBeVisible()
    const shelves = await gates(page, (body) => body.includes('Para você'))
    shelves.shut()
    try {
      // The first return reads them again, and the read is held; the next
      // ones open on it (#2877).
      for (const time of ['first', 'second', 'third']) {
        await tab(page, 'Sessões').click()
        await expect(page).toHaveURL(/\/sessoes/)
        await expect(forYou).toHaveCount(0)
        // Sessões' own skeleton is not Início's.
        await expect(page.locator(SKELETON)).toHaveCount(0)
        await recordBusy(page)
        const landing = page.waitForResponse('**/_serverFn/**')
        await tab(page, 'Início').click()
        await expect(forYou).toBeVisible()
        await landing
        expect(await busySeen(page), `${time} return`).toEqual([])
      }
    } finally {
      shelves.open()
    }
    await expect(forYou).toBeVisible()
    expect(await busySeen(page)).toEqual([])
  },
)

test(
  'Explorar opens inside the app shell, from Início and from a Dono page',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    const reads = await gates(page, () => true)
    for (const origin of ['Início', 'Sessões']) {
      await page.goto(origin === 'Início' ? '/' : '/sessoes')
      // Every read Explorar does on its way waits.
      await reactHydrated(tab(page, 'Explorar'))
      reads.shut()
      try {
        await tab(page, 'Explorar').click()
        await expect(
          page.locator('main[aria-busy="true"]'),
          `from ${origin}`,
        ).toBeVisible()
        await expect(tab(page, 'Início')).toBeVisible()
        await expect(tab(page, 'Explorar')).toBeVisible()
        await snap(
          page,
          info,
          `explorar-abrindo-${origin === 'Início' ? 'inicio' : 'sessoes'}`,
        )
      } finally {
        reads.open()
      }
      await expect(page).toHaveURL(/\/explorar/)
      await expect(page.locator('[data-chip-row]')).toBeVisible()
    }
  },
)

/** A chip of Explorar's bar opens its menu, whose choice is a link. On
 * the phone Gênero opens its facet's screen (#2717): the value goes in
 * the draft and Ver N títulos applies it. */
async function pick(page: Page, menu: string, choice: string) {
  if (menu === 'Gênero' && (page.viewportSize()?.width ?? 0) < 900) {
    const chip = page
      .locator('[data-chip-row]')
      .getByRole('button', { name: /^Gênero/ })
    const facet = page.getByRole('dialog', { name: 'Gênero' })
    await reactHydrated(chip)
    await expect(async () => {
      await chip.click()
      await expect(facet).toBeVisible({ timeout: 1000 })
    }).toPass()
    await facet.getByRole('button', { name: new RegExp(`^${choice}`) }).click()
    await facet.getByRole('button', { name: /^Ver|Contando/ }).click()
    return
  }
  const summary = page
    .locator('button[aria-haspopup="menu"]')
    .filter({ visible: true, hasText: new RegExp(`^${menu}`) })
  const link = page
    .getByRole('menu', { name: menu })
    .getByRole('menuitem', { name: choice, exact: true })
  await reactHydrated(summary)
  await expect(async () => {
    if (!(await link.isVisible())) await summary.click()
    await expect(link).toBeVisible({ timeout: 1000 })
  }).toPass()
  await link.click()
  await expect(page.getByRole('menu', { name: menu })).toBeHidden()
}

/** A read of the grid for the filter `value`. */
const gridRead = (route: Route, value: string) =>
  route.request().method() === 'GET' &&
  decodeURIComponent(route.request().url()).includes(value)

test(
  'a grid read that is slow says so, and one that fails offers Tentar de novo',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await tab(page, 'Explorar').click()
    const grid = page.getByRole('list', { name: 'Títulos' }).getByRole('link')
    await expect(grid.first()).toBeVisible()
    const retry = page.getByRole('button', { name: 'Tentar de novo' })

    // A slow read: the grid says it is taking long.
    const { promise, resolve } = Promise.withResolvers<void>()
    await page.route('**/_serverFn/**', async (route) => {
      if (gridRead(route, 'Drama')) await promise
      await route.continue()
    })
    try {
      await pick(page, 'Gênero', 'Drama')
      await expect(page.getByText('A busca está demorando')).toBeVisible({
        timeout: 10_000,
      })
      await expect(retry).toBeVisible()
      await expect(tab(page, 'Explorar')).toBeVisible()
      await snap(page, info, 'explorar-demorando')
    } finally {
      resolve()
    }
    await expect(page.getByText('A busca está demorando')).toHaveCount(0)
    await expect(grid.first()).toBeVisible()
    await page.unrouteAll({ behavior: 'wait' })

    // A failed read: the message and Tentar de novo, in the shell, never
    // a skeleton for good.
    let failing = true
    await page.route('**/_serverFn/**', (route) =>
      failing && route.request().method() === 'GET'
        ? route.fulfill({ status: 500, body: 'down' })
        : route.continue(),
    )
    await pick(page, 'Onde assistir', 'Netflix')
    await expect(retry).toBeVisible({ timeout: 15_000 })
    await expect(tab(page, 'Explorar')).toBeVisible()
    await snap(page, info, 'explorar-falhou')
    await expect(page.locator('main[aria-busy="true"]')).toHaveCount(0)
    failing = false
    await retry.click()
    await expect(retry).toHaveCount(0)
    await expect(grid.first()).toBeVisible()
  },
)

test('Back from a page whose code never came keeps the focus on the link she opened', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/voce')
  const review = page.getByRole('link', { name: /^Retrospectiva/ })
  await reactHydrated(review)
  const { promise, resolve } = Promise.withResolvers<void>()
  await page.route('**/assets/**', async (route) => {
    await promise
    await route.continue()
  })
  try {
    await review.press('Enter')
    await expect(page).toHaveURL(/\/retrospectiva\/\d{4}/)
    // Você is hidden, not gone, so she comes back to the same one.
    await expect(review).toBeHidden()
    await page.goBack()
    await expect(review).toBeFocused()
  } finally {
    resolve()
  }
  await page.unrouteAll({ behavior: 'wait' })
})
