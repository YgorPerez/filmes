// The shelves of Início on the web (#4428): a row keeps its place, and the
// timings of a command on it, which opt in with E2E_SHELF_LAUNCHES.

import { loadavg } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { personRate } from '@filmes/engine'
import type { Locator, Page } from '@playwright/test'
import { longestGap } from '../scripts/command-timing'
import { shelfAnswer, type Wanted } from '../scripts/shelf-timing'
import {
  CATEGORIES,
  HOLD_MS,
  placeOf,
  press,
  pressKey,
  readiness,
  slowDown,
  swipe,
  type Input,
} from './command-launch'
import { addShelfProbe, forget, rest, seen } from './shelf-probe'
import { engineRun, expect, loginAsBruno, reactHydrated, test } from './support'
import {
  arrive,
  endTrace,
  inputsOf,
  timingStage,
  waitUntil,
  writeLines,
  type Stage,
} from './timing-launch'

const ROW = 'Para você'
/** Films Bruno had not rated, so that the row comes (`home.e2e.ts`). */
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

const rowOf = (page: Page) =>
  page.getByRole('region', { name: ROW, exact: true })

/** A page of the row ahead, by its arrow or by its own scroll. */
async function turnPage(row: Locator, phone: boolean) {
  if (phone)
    await row.getByRole('list').evaluate((list) => {
      list.scrollLeft = list.clientWidth
    })
  else await row.getByRole('button', { name: 'Próximos' }).click()
}

/** Where the row's first card stands, once it rests. */
async function placeOfRow(row: Locator) {
  let place = NaN
  await expect
    .poll(async () => {
      const last = place
      place = (await row.locator('li').first().boundingBox())!.x
      return place === last
    })
    .toBe(true)
  return place
}

test(
  'back from a title, its row is where she left it',
  { tag: '@layout' },
  async ({ page, isMobile }) => {
    await homeWithShelves(page)
    const row = rowOf(page)
    await reactHydrated(row.locator('li a').first())
    const start = await placeOfRow(row)
    await turnPage(row, isMobile)
    await expect.poll(() => placeOfRow(row)).toBeLessThan(start)
    const left = await placeOfRow(row)
    const cards = row.locator('li a')
    const inView = await cards.evaluateAll((links) =>
      links.findIndex((link) => link.getBoundingClientRect().left > 0),
    )
    const card = cards.nth(inView)
    const name = await card.getByRole('heading').innerText()
    await card.click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    await page.goBack()
    await expect(row).toBeVisible()
    await expect.poll(() => placeOfRow(row)).toBe(left)
  },
)

// The service worker would answer for the drag engine before the route.
const networkTest = test.extend({ serviceWorkers: 'block' })

networkTest.describe('a turn before the drag engine arrives (#4956)', () => {
  // Two pages fit in the row's first 12 cards, so the ones it brings near its
  // end do not move the second.
  networkTest.use({ viewport: { width: 900, height: 900 } })

  for (const arrives of [true, false])
    networkTest(
      arrives
        ? 'the first mouse turn holds its page when the engine comes'
        : 'the first mouse turn holds its page when the engine fails',
      async ({ page, isMobile }) => {
        networkTest.skip(isMobile, 'Only a mouse gets the drag engine')
        const asked = Promise.withResolvers<void>()
        const answer = Promise.withResolvers<void>()
        await page.route('**/assets/embla-*.js', async (route) => {
          asked.resolve()
          await answer.promise
          await (arrives ? route.continue() : route.abort())
        })
        await homeWithShelves(page)
        const row = rowOf(page)
        await reactHydrated(row.locator('li a').first())
        const start = await placeOfRow(row)
        await turnPage(row, false)
        await asked.promise
        const turned = await placeOfRow(row)
        expect(turned).toBeLessThan(start)
        answer.resolve()
        const back = row.getByRole('button', { name: 'Anteriores' })
        if (arrives) await expect(back).toBeEnabled()
        else await expect(row.locator('[data-carousel=on]')).toHaveCount(0)
        expect(await placeOfRow(row)).toBe(turned)
        if (!arrives) return
        await back.click()
        await expect.poll(() => placeOfRow(row)).toBe(start)
      },
    )
})

// The timings: E2E_SHELF_LAUNCHES launches of each input, one JSON line per
// command in E2E_SHELF_OUT. `docs/research/2026-12-27-web-shelf-navigation.md`
// has the procedure.
const launches = Number(process.env.E2E_SHELF_LAUNCHES ?? 0)
const out = process.env.E2E_SHELF_OUT ?? 'test-results/shelf-navigation.jsonl'
const traced = process.env.E2E_SHELF_TRACE === '1'
/** Between the presses of a burst. */
const BURST_MS = 120
const NEVER_MS = 4000

type Direction = 1 | -1

/** What the launches share. */
interface NamedStage extends Stage {
  /** The title each card opens, to know its page by. */
  readonly names: ReadonlyMap<string, string>
}

/** The names of the titles on `page`, by their ids. */
async function namesOn(page: Page, baseURL: string) {
  const names = new Map<string, string>()
  for (const card of await page.locator('main li a').all())
    names.set(
      new URL((await card.getAttribute('href'))!, baseURL).pathname
        .split('/')
        .at(-1)!,
      (await card.getByRole('heading').textContent())!,
    )
  return names
}

/** Início on the profile's network and processor, with the row at rest. */
async function openShelf({ chrome, origin, ...stage }: NamedStage, by: Input) {
  const context = await chrome.newContext(stage.context)
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await slowDown(cdp, stage.project === 'mobile')
  await addShelfProbe(page, ROW)
  await arrive(page, origin)
  const row = rowOf(page)
  await row.evaluate((one) => one.scrollIntoView({ block: 'center' }))
  await rest(page)
  if (traced) await chrome.startTracing(page, { categories: CATEGORIES })
  return {
    page,
    cdp,
    row,
    by,
    viewport: stage.context.viewport!,
    about: {
      project: stage.project,
      build: process.env.E2E_SHELF_BUILD,
      traced,
      by,
    },
    start: await page.evaluate(() => performance.timeOrigin),
    lines: [] as object[],
  }
}
type Shelf = Awaited<ReturnType<typeof openShelf>>

const latest = async (page: Page) => (await seen(page)).samples.at(-1)!

/** The cards of the row, in order. */
const orderOf = (row: Locator) =>
  row
    .locator('li a')
    .evaluateAll((links) =>
      links.map((a) => (a as HTMLAnchorElement).pathname.split('/').at(-1)!),
    )

/** The first card out of the row on the side of `dir`. */
async function outside({ page, row }: Shelf, dir: Direction) {
  const [cards, { whole }] = [await orderOf(row), await latest(page)]
  return dir > 0
    ? cards[cards.indexOf(whole.at(-1)!) + 1]
    : cards[cards.indexOf(whole[0]!) - 1]
}

/** What came of the last command so far. */
async function outcome(page: Page, wanted: Wanted) {
  const all = await seen(page)
  const last = all.heard.findLast(({ type }) => type !== 'touchend')
  const at = last?.at
  // A swipe starts at touchmove, even though it also fires pointerdown.
  const first = all.heard.find(({ type }) => type === last?.type)?.at
  const lift = all.heard.findLast(({ type }) => type === 'touchend')?.at
  return {
    ...all,
    at,
    lifted: lift && at && lift - at,
    answer:
      at === undefined ? null : shelfAnswer(all.samples, at, wanted, first),
  }
}

/** Gives a command and writes what came of it. */
async function command(
  { page, about, lines }: Shelf,
  name: string,
  wanted: Wanted,
  give: () => Promise<unknown>,
) {
  await forget(page)
  await give()
  if (wanted.kind === 'title')
    await page
      .waitForURL((url) => wanted.href.startsWith(url.pathname), {
        timeout: 10_000,
      })
      .catch(() => undefined)
  // Not there yet: a row that waits for its code is still too.
  await waitUntil(NEVER_MS, async () => {
    const { answer } = await outcome(page, wanted)
    return answer !== null && answer.landed !== null
  })
  await rest(page, NEVER_MS)
  const { samples, cost, heard, at, lifted, answer } = await outcome(
    page,
    wanted,
  )
  lines.push({
    ...about,
    name,
    first: lines.length === 0,
    wanted,
    load: loadavg()[0],
    at,
    heard: heard.length,
    lifted,
    gap: longestGap(samples),
    frames: samples.length,
    cost,
    ...answer,
  })
}

/** The middle of the window, over the row. */
async function middleOf({ row, viewport: { width, height } }: Shelf) {
  const box = await placeOf(row.getByRole('list'))
  return { x: width / 2, y: Math.min(box.y + 80, height - 100) }
}

/** A page of the row, by the input of the launch. */
async function turn(shelf: Shelf, dir: Direction) {
  const { page, cdp, row, by } = shelf
  if (by === 'keyboard')
    return pressKey(page, dir > 0 ? 'ArrowRight' : 'ArrowLeft')
  if (by === 'pointer') {
    const name = dir > 0 ? 'Próximos' : 'Anteriores'
    return press(page, cdp, row.getByRole('button', { name }), by)
  }
  const from = await middleOf(shelf)
  return swipe(cdp, { ...from, x: from.x + dir * 120 }, { x: dir * -240, y: 0 })
}

/** Down or up the page, by the input of the launch. */
async function scroll(shelf: Shelf, dir: Direction) {
  const { page, cdp, by } = shelf
  if (by === 'keyboard')
    return pressKey(page, dir > 0 ? 'ArrowDown' : 'ArrowUp')
  const from = await middleOf(shelf)
  if (by === 'touch')
    return swipe(
      cdp,
      { ...from, y: from.y + dir * 60 },
      { x: 0, y: dir * -120 },
    )
  await page.mouse.move(from.x, from.y)
  return page.mouse.wheel(0, dir * 120)
}

/** A page at a time, there and back; where the row stood at each. */
async function turnPages(shelf: Shelf) {
  const places = [(await latest(shelf.page)).x]
  for (const dir of [1, 1, 1, -1, -1, -1] as const) {
    const card = await outside(shelf, dir)
    // The end of the row: nothing to ask for.
    if (!card) continue
    await command(
      shelf,
      dir > 0 ? 'next' : 'back',
      { kind: 'page', dir, card },
      () => turn(shelf, dir),
    )
    places.push((await latest(shelf.page)).x)
  }
  return places
}

/** Two ahead and one back, before the first arrived. */
async function burst(shelf: Shelf, to: number | undefined) {
  const card = await outside(shelf, 1)
  if (!card) return
  await command(
    shelf,
    'burst',
    { kind: 'page', dir: 1, card, to },
    async () => {
      for (const dir of [1, 1, -1] as const) {
        await turn(shelf, dir)
        await sleep(BURST_MS - HOLD_MS)
      }
    },
  )
}

/** From card to card: each has its ⋯ between it and the next. */
async function walkCards(shelf: Shelf) {
  const { page, row } = shelf
  for (const dir of [1, 1, 1, -1, -1] as const) {
    const cards = await orderOf(row)
    const on = await row
      .locator('li a:focus')
      .evaluate((a) => (a as HTMLAnchorElement).pathname.split('/').at(-1)!)
      .catch(() => cards[0]!)
    const tab = dir > 0 ? 'Tab' : 'Shift+Tab'
    await page.keyboard.press(tab)
    await command(
      shelf,
      'card',
      { kind: 'focus', card: cards[cards.indexOf(on) + dir]! },
      () => pressKey(page, tab),
    )
  }
}

/** Opens a title off the first page, which stands at `start`; where the row
 * was then. */
async function openTitle(
  shelf: Shelf,
  names: NamedStage['names'],
  start: number,
) {
  const { page, cdp, row, by } = shelf
  if ((await latest(page)).x === start) {
    await turn(shelf, 1)
    await sleep(HOLD_MS)
    await rest(page)
  }
  const { whole } = await latest(page)
  const card = whole.at(by === 'touch' ? 0 : 2)!
  const target = row.locator(`a[href^="/filme/${card}"]`)
  if (by === 'keyboard') await target.focus()
  const kept = (await latest(page)).x
  await command(
    shelf,
    'open',
    { kind: 'title', href: `/filme/${card} ${names.get(card)}` },
    () => press(page, cdp, target, by),
  )
  return kept
}

/** Back to Início, where the row was `kept` from its start. */
async function comeBack({ page, about, lines }: Shelf, kept: number) {
  await page.goBack({ waitUntil: 'commit' })
  await page.waitForSelector('nav a[data-tab]')
  await readiness(page)
  await waitUntil(NEVER_MS, async () => (await latest(page)).x === kept)
  const { samples } = await seen(page)
  const drawn = samples.findIndex(({ whole }) => whole.length > 0)
  const back = samples.findLastIndex(({ x }) => x !== kept) + 1
  lines.push({
    ...about,
    name: 'return',
    kept,
    came: samples.at(-1)!.x,
    // From the row's first frame to the one at its place, to stay.
    after: samples[back] && samples[back].at - samples[drawn]!.at,
  })
}

async function launch(stage: NamedStage, by: Input) {
  const shelf = await openShelf(stage, by)
  const { page, row, about, start, lines } = shelf
  if (by === 'keyboard') {
    await row.locator('li a').first().focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await rest(page)
  }
  const places = await turnPages(shelf)
  if (by !== 'touch') await burst(shelf, places[1])
  for (const dir of [1, -1, 1, -1] as const)
    await command(shelf, dir > 0 ? 'down' : 'up', { kind: 'scroll', dir }, () =>
      scroll(shelf, dir),
    )
  if (by === 'keyboard') await walkCards(shelf)
  await comeBack(shelf, await openTitle(shelf, stage.names, places[0]!))
  if (traced) {
    const { frames, drawn } = await endTrace(stage.chrome, page)
    lines.push({ ...about, name: 'trace', start, frames, drawn })
  }
  writeLines(out, lines)
  await page.context().close()
}

test(
  'the time of a command on a shelf',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!launches, 'Set E2E_SHELF_LAUNCHES to time the shelves')
    test.setTimeout(60_000 + launches * 120_000)
    await homeWithShelves(login)
    const names = await namesOn(login, baseURL!)
    const painter = await browser.newPage()
    await using shared = await timingStage({
      painter,
      login,
      info,
      baseURL: baseURL!,
    })
    for (const id of names.keys())
      await Promise.all(
        [92, 154, 185, 342].map((w) => shared.posters.draw(id, w)),
      )
    const stage: NamedStage = { ...shared, names }
    for (let turn = 0; turn < launches; turn++)
      for (const by of inputsOf(info.project.name === 'mobile'))
        await launch(stage, by)
  },
)
