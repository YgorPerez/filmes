// The shelves of Início on the web (#4428): a row keeps its place, and the
// timings of a command on it, which opt in with E2E_SHELF_LAUNCHES.

import { appendFileSync, mkdirSync } from 'node:fs'
import { loadavg } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { personRate } from '@filmes/engine'
import {
  chromium,
  type CDPSession,
  type Locator,
  type Page,
} from '@playwright/test'
import { readTrace } from '../scripts/command-timing'
import { shelfAnswer, type Wanted } from '../scripts/shelf-timing'
import {
  CATEGORIES,
  contextOptions,
  HOLD_MS,
  placeOf,
  press,
  readiness,
  slowDown,
  type Input,
} from './command-launch'
import { compressedSite } from './compressed-site'
import { posterSite } from './shelf-posters'
import { addShelfProbe, forget, rest, seen } from './shelf-probe'
import { engineRun, expect, loginAsBruno, reactHydrated, test } from './support'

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

test.describe('the posters', () => {
  // The worker would ask for them out of the test's sight.
  test.use({ serviceWorkers: 'block' })

  test(
    'of the next page of a row are there before she turns it, and no further',
    { tag: '@layout' },
    async ({ page, isMobile }) => {
      await page.route('https://image.tmdb.org/**', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"/>',
        }),
      )
      await homeWithShelves(page)
      const row = rowOf(page)
      // The server asks for the posters behind its first answer.
      await expect(async () => {
        await page.reload()
        await expect(row.locator('li img').first()).toBeAttached({
          timeout: 1000,
        })
      }).toPass()
      await reactHydrated(row.locator('li a').first())
      await row.scrollIntoViewIfNeeded()
      // A mouse asks for them as it comes over the row.
      if (!isMobile) await row.locator('li a').first().hover()
      /** Whether each card from `from` to `to` widths of the row has asked for
       * its poster: a picture that waits has no address yet. */
      const asked = (from: number, to: number) =>
        row.locator('li').evaluateAll(
          (items, [start, end]) => {
            const { left, width } =
              items[0]!.parentElement!.getBoundingClientRect()
            return items
              .filter((item) => {
                const at = item.getBoundingClientRect().left - left
                return at >= start! * width && at < end! * width
              })
              .map((item) => Boolean(item.querySelector('img')?.currentSrc))
          },
          [from, to],
        )
      await expect
        .poll(async () => [...new Set(await asked(1, 1.9))])
        .toEqual([true])
      // The row ends there on a computer. One that another part of the page
      // shows is there already.
      if (isMobile) expect(await asked(2.1, 9)).toContain(false)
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

/** One finger's drag, `by` px in 12 moves, let go still moving. */
async function swipe(
  cdp: CDPSession,
  from: { x: number; y: number },
  by: { x: number; y: number },
) {
  const touch = (type: string, touchPoints: object[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never)
  await touch('touchStart', [from])
  for (let step = 1; step <= 12; step++) {
    await sleep(16)
    await touch('touchMove', [
      { x: from.x + (by.x * step) / 12, y: from.y + (by.y * step) / 12 },
    ])
  }
  await touch('touchEnd', [])
}

test(
  'the time of a command on a shelf',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!launches, 'Set E2E_SHELF_LAUNCHES to time the shelves')
    test.setTimeout(60_000 + launches * 120_000)
    const phone = info.project.name === 'mobile'
    await homeWithShelves(login)
    const storageState = await login.context().storageState()
    // The title each card opens, to know its page by.
    const names = new Map<string, string>()
    for (const card of await login.locator('main li a').all())
      names.set(
        new URL((await card.getAttribute('href'))!, baseURL).pathname
          .split('/')
          .at(-1)!,
        (await card.getByRole('heading').textContent())!,
      )
    using site = await compressedSite(baseURL!)
    const origin = site.origin.replace('127.0.0.1', 'localhost')
    mkdirSync(info.outputDir, { recursive: true })
    using posters = await posterSite(await browser.newPage(), info.outputDir)
    for (const id of names.keys())
      await Promise.all([92, 154, 185, 342].map((w) => posters.draw(id, w)))
    await using chrome = await chromium.launch({
      channel: 'chrome',
      args: [
        `--host-resolver-rules=MAP image.tmdb.org:443 127.0.0.1:${posters.port}, MAP www.youtube-nocookie.com ~NOTFOUND`,
        '--ignore-certificate-errors',
      ],
    })

    async function launch(by: Input) {
      const context = await chrome.newContext({
        ...contextOptions(info.project.use),
        storageState,
        // Its reads are out of reach of the page's slow network.
        serviceWorkers: 'block',
      })
      const page = await context.newPage()
      const cdp = await context.newCDPSession(page)
      await slowDown(cdp, phone)
      await addShelfProbe(page, ROW)
      await page.goto(origin, { waitUntil: 'commit' })
      await page.waitForSelector('nav a[data-tab]')
      await readiness(page)
      const row = rowOf(page)
      await row.evaluate((one) => one.scrollIntoView({ block: 'center' }))
      await rest(page)
      if (traced) await chrome.startTracing(page, { categories: CATEGORIES })
      const start = await page.evaluate(() => performance.timeOrigin)
      const lines: object[] = []
      let first = true

      const now = async () => (await seen(page)).samples.at(-1)!
      /** The cards of the row, in order, and which are whole in it. */
      const order = () =>
        row
          .locator('li a')
          .evaluateAll((links) =>
            links.map((a) =>
              (a as HTMLAnchorElement).pathname.split('/').at(-1)!,
            ),
          )
      /** The first card out of the row on the side of `dir`. */
      const outside = async (dir: 1 | -1) => {
        const [cards, { whole }] = [await order(), await now()]
        return dir > 0
          ? cards[cards.indexOf(whole.at(-1)!) + 1]
          : cards[cards.indexOf(whole[0]!) - 1]
      }

      /** Gives a command and writes what came of it. */
      async function command(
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
        const until = Date.now() + NEVER_MS
        const came = async () => {
          const all = await seen(page)
          const at = all.heard.findLast(({ type }) => type !== 'touchend')?.at
          const lift = all.heard.findLast(({ type }) => type === 'touchend')?.at
          return {
            ...all,
            at,
            lifted: lift && at && lift - at,
            answer:
              at === undefined ? null : shelfAnswer(all.samples, at, wanted),
          }
        }
        // Not there yet: a row that waits for its code is still too.
        while ((await came()).answer?.landed == null && Date.now() < until)
          await sleep(50)
        await rest(page, NEVER_MS)
        const { samples, cost, heard, at, lifted, answer } = await came()
        lines.push({
          project: info.project.name,
          build: process.env.E2E_SHELF_BUILD,
          traced,
          by,
          name,
          first,
          wanted,
          load: loadavg()[0],
          at,
          heard: heard.length,
          lifted,
          gap: Math.max(
            0,
            ...samples.slice(1).map((one, i) => one.at - samples[i]!.at),
          ),
          frames: samples.length,
          cost,
          ...answer,
        })
        first = false
      }

      const arrow = (dir: 1 | -1) =>
        row.getByRole('button', { name: dir > 0 ? 'Próximos' : 'Anteriores' })
      const key = async (name: string) => {
        const keys = name.split('+')
        for (const one of keys) await page.keyboard.down(one)
        await sleep(HOLD_MS)
        for (const one of keys.toReversed()) await page.keyboard.up(one)
      }
      const middle = async () => {
        const box = await placeOf(row.getByRole('list'))
        const { width, height } = info.project.use.viewport!
        return {
          x: width / 2,
          y: Math.min(box.y + 80, height - 100),
        }
      }
      const page1 = async (dir: 1 | -1) => {
        if (by === 'keyboard') return key(dir > 0 ? 'ArrowRight' : 'ArrowLeft')
        if (by === 'pointer') return press(page, cdp, arrow(dir), 'pointer')
        const from = await middle()
        return swipe(
          cdp,
          { ...from, x: from.x + dir * 120 },
          { x: dir * -240, y: 0 },
        )
      }

      if (by === 'keyboard') {
        await row.locator('li a').first().focus()
        await page.keyboard.press('Tab')
        await page.keyboard.press('Shift+Tab')
        await rest(page)
      }
      // A page at a time, there and back.
      const places = [(await now()).x]
      for (const dir of [1, 1, 1, -1, -1, -1] as const) {
        const card = await outside(dir)
        // The end of the row: nothing to ask for.
        if (!card) continue
        await command(
          dir > 0 ? 'next' : 'back',
          { kind: 'page', dir, card },
          () => page1(dir),
        )
        places.push((await now()).x)
      }
      // Two ahead and one back, before the first arrived.
      if (by !== 'touch') {
        const card = await outside(1)
        if (card)
          await command(
            'burst',
            { kind: 'page', dir: 1, card, to: places[1] },
            async () => {
              for (const dir of [1, 1, -1] as const) {
                await page1(dir)
                await sleep(BURST_MS - HOLD_MS)
              }
            },
          )
      }
      // Up and down the page.
      for (const dir of [1, -1, 1, -1] as const)
        await command(
          dir > 0 ? 'down' : 'up',
          { kind: 'scroll', dir },
          async () => {
            if (by === 'keyboard') return key(dir > 0 ? 'ArrowDown' : 'ArrowUp')
            const from = await middle()
            if (by === 'touch')
              return swipe(
                cdp,
                { ...from, y: from.y + dir * 60 },
                { x: 0, y: dir * -120 },
              )
            await page.mouse.move(from.x, from.y)
            return page.mouse.wheel(0, dir * 120)
          },
        )
      if (by === 'keyboard') {
        // From card to card: each has its ⋯ between it and the next.
        for (const dir of [1, 1, 1, -1, -1] as const) {
          const cards = await order()
          const on = await row
            .locator('li a:focus')
            .evaluate((a) =>
              (a as HTMLAnchorElement).pathname.split('/').at(-1)!,
            )
            .catch(() => cards[0]!)
          const tab = dir > 0 ? 'Tab' : 'Shift+Tab'
          await page.keyboard.press(tab)
          await command(
            'card',
            { kind: 'focus', card: cards[cards.indexOf(on) + dir]! },
            () => key(tab),
          )
        }
      }
      // A title off the first page, and back to it.
      if ((await now()).x === places[0]) {
        await page1(1)
        await sleep(HOLD_MS)
        await rest(page)
      }
      const wholeNow = await now()
      const card = wholeNow.whole.at(by === 'touch' ? 0 : 2)!
      const target = row.locator(`a[href^="/filme/${card}"]`)
      const wanted = {
        kind: 'title',
        href: `/filme/${card} ${names.get(card)}`,
      } as const
      if (by === 'keyboard') await target.focus()
      const kept = (await now()).x
      await command('open', wanted, () => press(page, cdp, target, by))
      await page.goBack({ waitUntil: 'commit' })
      await page.waitForSelector('nav a[data-tab]')
      await readiness(page)
      const until = Date.now() + NEVER_MS
      while ((await now()).x !== kept && Date.now() < until) await sleep(50)
      const { samples } = await seen(page)
      const drawn = samples.findIndex(({ whole }) => whole.length > 0)
      const back = samples.findLastIndex(({ x }) => x !== kept) + 1
      lines.push({
        project: info.project.name,
        build: process.env.E2E_SHELF_BUILD,
        traced,
        by,
        name: 'return',
        kept,
        came: samples.at(-1)!.x,
        // From the row's first frame to the one at its place, to stay.
        after: samples[back] && samples[back].at - samples[drawn]!.at,
      })
      const clock = traced
        ? await page.evaluate(
            () =>
              performance.timeOrigin +
              performance.mark('command-clock').startTime,
          )
        : 0
      if (traced) {
        const trace = readTrace(
          (
            JSON.parse(String(await chrome.stopTracing())) as {
              traceEvents: Parameters<typeof readTrace>[0]
            }
          ).traceEvents,
          { name: 'command-clock', at: clock },
        )
        lines.push({
          project: info.project.name,
          build: process.env.E2E_SHELF_BUILD,
          traced,
          by,
          name: 'trace',
          start,
          frames: trace.frames,
          drawn: trace.drawn,
        })
      }
      appendFileSync(
        out,
        lines.map((line) => JSON.stringify(line) + '\n').join(''),
      )
      await context.close()
    }

    for (let turn = 0; turn < launches; turn++)
      for (const by of phone
        ? (['touch'] as const)
        : (['pointer', 'keyboard'] as const))
        await launch(by)
  },
)
