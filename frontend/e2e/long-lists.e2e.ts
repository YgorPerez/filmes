// Explorar's long list on the web (#4440): the timings of a command on it,
// and how it holds in a long scroll, which opt in with E2E_LISTS_LAUNCHES.

import { appendFileSync, mkdirSync } from 'node:fs'
import { loadavg } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type CDPSession, type Page } from '@playwright/test'
import { readTrace } from '../scripts/command-timing'
import { listAnswer, listMotion, type ListWanted } from '../scripts/list-timing'
import {
  CATEGORIES,
  contextOptions,
  HOLD_MS,
  press,
  readiness,
  slowDown,
  swipe,
  type Input,
} from './command-launch'
import { compressedSite } from './compressed-site'
import { addListProbe, forget, rest, seen } from './list-probe'
import { posterSite } from './shelf-posters'
import { expect, loginAsBruno, reactHydrated, test } from './support'

const LIST = 'main ul.poster-grid[data-first]'

test(
  'far down the list, a title closes and Back returns where she was',
  { tag: '@layout' },
  async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/explorar')
    const cards = page.locator(`${LIST} a[data-card-title]`)
    await reactHydrated(cards.first())
    // Past the titles the server drew: several pages were read since.
    await expect(async () => {
      await page.evaluate(() =>
        scrollTo(0, document.documentElement.scrollHeight),
      )
      expect(
        Number(await page.locator(LIST).getAttribute('data-first')),
      ).toBeGreaterThan(100)
    }).toPass()
    const inSight = () =>
      cards.evaluateAll((links) =>
        links.findIndex((link) => link.getBoundingClientRect().top > 80),
      )
    const link = cards.nth(await inSight())
    const name = (await link.getAttribute('data-card-title'))!
    const card = page.locator(
      `${LIST} a[href="${await link.getAttribute('href')}"]`,
    )
    const placeOf = async () => Math.round((await card.boundingBox())?.y ?? NaN)
    let place = NaN
    await expect
      .poll(async () => {
        const last = place
        place = await placeOf()
        return place === last
      })
      .toBe(true)

    await card.click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('heading', { name, level: 2 })).toBeVisible()
    await sheet.getByRole('button', { name: 'Fechar' }).click()
    await expect(sheet).toBeHidden()
    expect(await placeOf()).toBe(place)

    await card.click()
    await sheet.getByRole('link', { name: 'Abrir página' }).click()
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
    await page.goBack()
    await expect.poll(placeOf).toBe(place)
  },
)

// The timings: E2E_LISTS_LAUNCHES launches of each input, one JSON line per
// command or run in E2E_LISTS_OUT. `docs/research/2026-12-27-web-long-lists.md`
// has the procedure.
const launches = Number(process.env.E2E_LISTS_LAUNCHES ?? 0)
const out = process.env.E2E_LISTS_OUT ?? 'test-results/long-lists.jsonl'
const traced = process.env.E2E_LISTS_TRACE === '1'
/** The trips from one end to the other and back: more of them, for the
 * memory. */
const trips = Number(process.env.E2E_LISTS_TRIPS ?? 1)
/** One input alone; both of the profile's without it. */
const only = process.env.E2E_LISTS_BY
const NEVER_MS = 5000
/** From one turn of the wheel, one swipe or one repeat of a held key to the
 * next. */
const EVERY_MS = { pointer: 40, touch: 120, keyboard: 33 }
const WHEEL_PX = 120
/** The moves of a finger in a hurry to get to the end of the list. */
const FLICK_MOVES = 4

interface Title {
  readonly id: string
  readonly name: string
}

/** Every title of the list, in order, as the page draws it with no hurry. */
async function wholeList(page: Page) {
  const titles: Title[] = []
  for (;;) {
    const drawn = await page.locator(LIST).evaluate((list) => ({
      from: Number((list as HTMLElement).dataset.first),
      titles: [
        ...list.querySelectorAll<HTMLAnchorElement>('a[data-card-title]'),
      ].map((link) => ({
        id: link.pathname.split('/').at(-1)!,
        name: link.dataset.cardTitle!,
        width: Number(
          /\/w(\d+)\//u.exec(link.querySelector('img')?.src ?? '')?.[1],
        ),
      })),
      ends: list.nextElementSibling === null,
    }))
    drawn.titles.forEach((title, i) => (titles[drawn.from + i] = title))
    await page.evaluate(() => scrollBy(0, innerHeight))
    await rest(page)
    const { samples } = await seen(page)
    if (drawn.ends && samples.at(-1)!.left <= 1) return titles
  }
}

/** What the page holds once its garbage is gone. */
async function memoryOf(cdp: CDPSession) {
  await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
  return { heap: usedSize, nodes, listeners: jsEventListeners }
}

test(
  'the time of a command on a long list',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!launches, 'Set E2E_LISTS_LAUNCHES to time the long list')
    test.setTimeout(300_000 + launches * trips * 300_000)
    const phone = info.project.name === 'mobile'
    await loginAsBruno(login)
    const storageState = await login.context().storageState()
    using site = await compressedSite(baseURL!)
    const origin = site.origin.replace('127.0.0.1', 'localhost')
    mkdirSync(info.outputDir, { recursive: true })
    using posters = await posterSite(await browser.newPage(), info.outputDir)
    await using chrome = await chromium.launch({
      channel: 'chrome',
      args: [
        `--host-resolver-rules=MAP image.tmdb.org:443 127.0.0.1:${posters.port}, MAP www.youtube-nocookie.com ~NOTFOUND`,
        '--ignore-certificate-errors',
      ],
    })
    const open = async () => {
      const context = await chrome.newContext({
        ...contextOptions(info.project.use),
        storageState,
        // Its reads are out of reach of the page's slow network.
        serviceWorkers: 'block',
      })
      const page = await context.newPage()
      await addListProbe(page)
      return { context, page }
    }
    /** Explorar with its first titles and their pictures. */
    const explore = async (page: Page) => {
      await page.goto(`${origin}/explorar`, { waitUntil: 'commit' })
      await page.waitForSelector('nav a[data-tab]')
      await readiness(page)
      await rest(page)
    }

    // The list and, as they are asked for here, its pictures: no timing waits
    // for one to be drawn.
    const { context: first, page: all } = await open()
    await explore(all)
    const titles = await wholeList(all)
    const order = titles.map(({ id }) => id)
    await first.close()

    async function launch(by: Input) {
      const { context, page } = await open()
      const cdp = await context.newCDPSession(page)
      await slowDown(cdp, phone)
      await explore(page)
      const line = {
        project: info.project.name,
        build: process.env.E2E_LISTS_BUILD ?? 'base',
        traced,
        by,
      }
      const lines: object[] = []
      const memory = async (at: string) => {
        if (traced) return
        await forget(page)
        lines.push({
          ...line,
          name: 'memory',
          when: at,
          ...(await memoryOf(cdp)),
        })
      }
      await memory('ready')
      if (traced) await chrome.startTracing(page, { categories: CATEGORIES })
      const onset = {
        pointer: 'wheel',
        touch: 'touchmove',
        keyboard: 'keydown',
      }[by]
      const now = async () => (await seen(page)).samples.at(-1)!
      const { width, height } = info.project.use.viewport!
      const middle = { x: width / 2, y: height / 2 }
      if (by === 'pointer') await page.mouse.move(middle.x, middle.y)
      let isFirst = true

      const key = async (name: string) => {
        await page.keyboard.down(name)
        await sleep(HOLD_MS)
        await page.keyboard.up(name)
      }
      /** One turn of the wheel, one swipe, or a page by its key. */
      const step = (dir: 1 | -1, moves?: number) => {
        if (by === 'keyboard') return key(dir > 0 ? 'PageDown' : 'PageUp')
        if (by === 'pointer') return page.mouse.wheel(0, dir * WHEEL_PX)
        const drag = height * 0.55
        return swipe(
          cdp,
          { x: middle.x, y: middle.y + (dir * drag) / 2 },
          { x: 0, y: -dir * drag },
          moves,
        )
      }

      /** Writes what came of a command given at `at`, by its outcome. */
      const told = (
        name: string,
        wanted: ListWanted,
        at: number | undefined,
        { samples, cost }: Awaited<ReturnType<typeof seen>>,
      ) => {
        const answer =
          at === undefined
            ? { answered: null, landed: null }
            : listAnswer(samples, at, wanted)
        const till = answer.landed ?? Infinity
        const after = samples.filter((one) => one.at >= (at ?? 0))
        lines.push({
          ...line,
          name,
          first: isFirst,
          wanted,
          at,
          load: loadavg()[0],
          cost,
          frames: samples.length,
          gap: Math.max(
            0,
            ...after
              .slice(1)
              .filter((one) => one.at - (at ?? 0) <= till)
              .map((one, i) => one.at - after[i]!.at),
          ),
          ...answer,
        })
        isFirst = false
      }
      /** Gives a command and writes what came of it. */
      async function command(
        name: string,
        wanted: ListWanted,
        give: () => Promise<unknown>,
        type = onset,
      ) {
        await forget(page)
        await give()
        const until = Date.now() + NEVER_MS
        const came = async () => {
          const all = await seen(page)
          return { all, at: all.heard.find((one) => one.type === type)?.at }
        }
        for (;;) {
          const { all, at } = await came()
          if (at !== undefined && listAnswer(all.samples, at, wanted).landed)
            break
          if (Date.now() > until) break
          await sleep(50)
        }
        await rest(page, NEVER_MS)
        const { all, at } = await came()
        told(name, wanted, at, all)
      }

      /** One long motion, `give` after `give`, and how the list held. */
      async function run(
        name: string,
        dir: 1 | -1,
        give: () => Promise<unknown>,
      ) {
        await forget(page)
        await give()
        await rest(page, NEVER_MS)
        const all = await seen(page)
        const [from, last] = [
          all.heard.find(({ type }) => type === onset)?.at,
          all.heard.findLast(
            ({ type }) => type === onset || type === 'touchend',
          )?.at,
        ]
        if (from === undefined || last === undefined)
          throw new Error(`${name} moved nothing`)
        lines.push({
          ...line,
          name,
          run: true,
          at: from,
          load: loadavg()[0],
          whole: titles.length,
          ...listMotion(all.samples, { from, last, dir, order }),
          ended: {
            y: all.samples.at(-1)!.y,
            left: all.samples.at(-1)!.left,
            card: all.samples.at(-1)!.cards.at(dir > 0 ? -1 : 0)?.[1],
          },
        })
        return all
      }

      for (const dir of [1, 1, 1, -1, -1, -1] as const)
        await command(dir > 0 ? 'down' : 'up', { kind: 'scroll', dir }, () =>
          step(dir),
        )

      // Several screens down and, still moving, back up.
      const [there, back] = {
        pointer: [40, 15],
        touch: [6, 3],
        keyboard: [90, 45],
      }[by] as [number, number]
      {
        await forget(page)
        const every = async (count: number, dir: 1 | -1) => {
          const held = dir > 0 ? 'ArrowDown' : 'ArrowUp'
          for (let i = 0; i < count; i++) {
            if (by === 'keyboard') await page.keyboard.down(held)
            else await step(dir)
            await sleep(EVERY_MS[by])
          }
          if (by === 'keyboard') await page.keyboard.up(held)
        }
        await every(there, 1)
        await every(back, -1)
        await rest(page, NEVER_MS)
        const all = await seen(page)
        const given = all.heard.filter(({ type }) => type === onset)
        const turn = given[there]?.at
        told('reverse', { kind: 'scroll', dir: -1 }, turn, all)
        const [from, last] = [given[0]!.at, given.at(-1)!.at]
        const load = loadavg()[0]
        lines.push(
          {
            ...line,
            name: 'several screens',
            run: true,
            at: from,
            load,
            ...listMotion(
              all.samples.filter(({ at }) => at <= turn!),
              { from, last: turn!, dir: 1, order },
            ),
          },
          {
            ...line,
            name: 'several screens, back',
            run: true,
            at: turn,
            load,
            // Where it turns, the list still goes the other way.
            ...listMotion(all.samples.slice(farthest(all.samples)), {
              from: turn!,
              last,
              dir: -1,
              order,
            }),
          },
        )
      }

      // From one end to the other and back.
      const ended = async (dir: 1 | -1) => {
        const { y, left, waiting } = await now()
        return dir > 0 ? left <= 1 && !waiting : y <= 1
      }
      for (let trip = 1; trip <= trips; trip++) {
        for (const dir of [1, -1] as const)
          await run(dir > 0 ? 'to the end' : 'to the start', dir, async () => {
            const until = Date.now() + 120_000
            while (!(await ended(dir)) && Date.now() < until)
              if (by === 'keyboard') {
                await key(dir > 0 ? 'End' : 'Home')
                await sleep(300)
              } else
                for (let i = 0; i < (by === 'touch' ? 1 : 8); i++) {
                  await step(dir, FLICK_MOVES)
                  await sleep(EVERY_MS[by])
                }
          })
        await memory(`trip ${trip}`)
      }

      // A title in the middle of the list, all of it read.
      const toTheMiddle = async () => {
        await page.evaluate(() =>
          scrollTo(0, document.documentElement.scrollHeight / 2),
        )
        await rest(page)
      }
      await toTheMiddle()
      const inSight = async () => {
        const { cards } = await now()
        const tops = cards.filter(([, , top]) => top > 80)
        return tops[0]!
      }
      const cardOf = (id: string) => page.locator(`${LIST} a[href$="/${id}"]`)
      /** The title that has the page's focus, on it or on its ⋯. */
      const held = () =>
        page.evaluate(
          () =>
            document.activeElement
              ?.closest('[data-index]')
              ?.querySelector<HTMLAnchorElement>('a[data-card-title]')
              ?.pathname.split('/')
              .at(-1) ?? null,
        )
      /** Writes which title has the focus, and how far from the one that
       * should. */
      const keeps = async (name: string, wanted: string) => {
        const kept = await held()
        lines.push({
          ...line,
          name,
          selection: true,
          wanted,
          kept,
          off:
            kept === null ? null : order.indexOf(kept) - order.indexOf(wanted),
        })
      }
      if (by === 'keyboard') {
        const [start] = await inSight()
        await cardOf(order[start]!).focus()
        // Each title has its ⋯ between it and the next.
        for (const dir of [1, 1, 1, 1, -1, -1] as const) {
          const on = order.indexOf((await held())!)
          const tab = dir > 0 ? 'Tab' : 'Shift+Tab'
          await page.keyboard.press(tab)
          await command('card', { kind: 'focus', card: order[on + dir]! }, () =>
            page.keyboard.press(tab, { delay: HOLD_MS }),
          )
        }
        // Tab held through more rows than the page draws ahead.
        for (const dir of [1, -1] as const) {
          const on = order.indexOf((await held())!)
          await forget(page)
          if (dir < 0) await page.keyboard.down('Shift')
          for (let i = 0; i < 80; i++) {
            await page.keyboard.down('Tab')
            await sleep(EVERY_MS.keyboard)
          }
          await page.keyboard.up('Tab')
          if (dir < 0) await page.keyboard.up('Shift')
          await rest(page)
          await keeps('tabs held', order[on + dir * 40]!)
        }
        // The title with the focus goes far out of sight, and back.
        const [index] = await inSight()
        await cardOf(order[index]!).focus()
        await rest(page)
        for (const dir of [1, -1] as const)
          for (let i = 0; i < 5; i++) {
            await key(dir > 0 ? 'PageDown' : 'PageUp')
            await rest(page)
          }
        await keeps('focus out of sight', order[index]!)
        // The next stop of the title that had it is its own ⋯.
        await page.keyboard.press('Tab')
        await keeps('tab after it', order[index]!)
        await toTheMiddle()
      }

      const button = by === 'keyboard' ? 'keydown' : 'pointerdown'
      const [index, id] = await inSight()
      const { name } = titles[index]!
      const link = cardOf(id)
      if (by === 'keyboard') await link.focus()
      await rest(page)
      const place = { y: (await now()).y, card: id }
      for (const open of ['open, first', 'open']) {
        await command(
          open,
          { kind: 'sheet', name },
          () => press(page, cdp, link, by),
          button,
        )
        // The last one goes on to the title's page.
        if (open === 'open') break
        await command(
          'close',
          { kind: 'closed', ...place },
          () =>
            by === 'keyboard'
              ? key('Escape')
              : press(
                  page,
                  cdp,
                  page
                    .getByRole('dialog')
                    .getByRole('button', { name: 'Fechar' }),
                  by,
                ),
          button,
        )
        if (by === 'keyboard') await keeps('focus after close', id)
      }
      await command(
        'page',
        { kind: 'title', name },
        () =>
          press(
            page,
            cdp,
            page
              .getByRole('dialog')
              .getByRole('link', { name: 'Abrir página' }),
            by,
          ),
        button,
      )
      await forget(page)
      const left = await page.evaluate(() => {
        const at = performance.timeOrigin + performance.now()
        setTimeout(() => history.back())
        return at
      })
      const until = Date.now() + NEVER_MS
      const wanted = { kind: 'place', ...place } as const
      while (
        !listAnswer((await seen(page)).samples, left, wanted).landed &&
        Date.now() < until
      )
        await sleep(50)
      await rest(page, NEVER_MS)
      const back_ = await seen(page)
      told('back', wanted, left, back_)
      lines.push({
        ...line,
        name: 'return',
        wanted: place,
        kept: back_.samples.at(-1)?.y,
        cards: back_.samples.at(-1)?.cards.map(([, one]) => one),
        sheet: back_.samples.at(-1)?.sheet,
        document: (await page.evaluate(() => performance.timeOrigin)) > left,
      })
      if (traced) {
        const at = await page.evaluate(
          () =>
            performance.timeOrigin +
            performance.mark('command-clock').startTime,
        )
        const { traceEvents } = JSON.parse(
          String(await chrome.stopTracing()),
        ) as { traceEvents: Parameters<typeof readTrace>[0] }
        const { frames, drawn } = readTrace(traceEvents, {
          name: 'command-clock',
          at,
        })
        lines.push({ ...line, name: 'trace', frames, drawn })
      }
      lines.push({ ...line, name: 'launch', load: loadavg() })
      appendFileSync(
        out,
        lines.map((one) => JSON.stringify(one) + '\n').join(''),
      )
      await context.close()
    }

    for (let turn = 0; turn < launches; turn++)
      for (const by of phone
        ? (['touch'] as const)
        : (['pointer', 'keyboard'] as const))
        if (!only || only === by) await launch(by)
  },
)

/** Where the list was farthest from its start. */
const farthest = (samples: readonly { y: number }[]) =>
  samples.reduce((best, { y }, i) => (y > samples[best]!.y ? i : best), 0)
