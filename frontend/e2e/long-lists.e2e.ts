// Explorar's long list on the web (#4440): the timings of a command on it,
// and how it holds in a long scroll, which opt in with E2E_LISTS_LAUNCHES.

import { loadavg } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import type { CDPSession, Page } from '@playwright/test'
import { longestGap } from '../scripts/command-timing'
import {
  listAnswer,
  listIdle,
  listMotion,
  type ListPlace,
  type ListWanted,
} from '../scripts/list-timing'
import {
  CATEGORIES,
  closeSheet,
  HOLD_MS,
  press,
  pressKey,
  slowDown,
  swipe,
  type Input,
} from './command-launch'
import { writePack } from './phone-pack'
import { addListProbe, forget, latest, rest, seen } from './list-probe'
import { expect, loginAsBruno, reactHydrated, test } from './support'
import {
  arrive,
  endTrace,
  inputsOf,
  timingStage,
  waitUntil,
  writeLines,
  type Stage,
} from './timing-launch'

const LIST = 'main ul.poster-grid[data-first]'

test(
  'the list probe sees the whole viewport between two runs of rows',
  { tag: '@layout' },
  async ({ page }) => {
    await addListProbe(page)
    await page.route('**/gap', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<meta name="viewport" content="width=device-width"><main><ul class="poster-grid" data-first="0"
          style="position: absolute; top: -200px; margin: 0; display: grid; row-gap: 10px">
          <li style="height: 100px"></li>
          <li data-first="20" style="height: 100px; margin-top: 200vh"></li>
        </ul></main>`,
      }),
    )
    await page.goto('/gap')
    const height = await page.evaluate(() => innerHeight)
    const bare = () => latest(page).then((sample) => sample?.bare)
    await expect.poll(bare).toBe(height)
    // Overlapping columns, with a missing stretch beyond the normal gap.
    await page.locator(LIST).evaluate((list) => {
      Object.assign(list.style, { top: '0', gridTemplateColumns: '1fr 1fr' })
      list.prepend(list.firstElementChild!.cloneNode(true))
      const last = list.lastElementChild as HTMLElement
      last.style.marginTop = '40px'
    })
    await expect.poll(bare).toBe(40)
  },
)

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
const idleRun = process.env.E2E_LISTS_IDLE === '1'
/** The trips from one end to the other and back: more of them, for the
 * memory. */
const trips = Number(process.env.E2E_LISTS_TRIPS ?? 1)
/** One input alone; both of the profile's without it. */
const only = process.env.E2E_LISTS_BY
/** Only a title's sheet, its page and Back, with no long scroll before: a
 * launch takes seconds. */
const titlesOnly = process.env.E2E_LISTS_TITLES === '1'
/** No trip from end to end and no memory: a phone lent for minutes. */
const short = process.env.E2E_LISTS_SHORT === '1'
const NEVER_MS = 5000
/** From one turn of the wheel, one swipe or one repeat of a held key to the
 * next. */
const EVERY_MS = { pointer: 40, touch: 120, keyboard: 33 }
const WHEEL_PX = 120
/** The moves of a finger in a hurry to get to the end of the list. */
const FLICK_MOVES = 4
/** The event a move of each input starts with. */
const ONSET = { pointer: 'wheel', touch: 'touchmove', keyboard: 'keydown' }
/** How many moves go several screens down, and how many back up. */
const SCREENS = {
  pointer: [40, 15],
  touch: [6, 3],
  keyboard: [90, 45],
} as const

type Direction = 1 | -1
type Seen = Awaited<ReturnType<typeof seen>>

interface Title {
  readonly id: string
  readonly name: string
}

/** Every title of the list, in order, as the page draws it with no hurry;
 * the first `enough`, when that will do. */
export async function wholeList(page: Page, enough: number) {
  const titles: Title[] = []
  for (;;) {
    const drawn = await page.locator(LIST).evaluate((list) => ({
      from: Number((list as HTMLElement).dataset.first),
      titles: [
        ...list.querySelectorAll<HTMLAnchorElement>('a[data-card-title]'),
      ].map((link) => ({
        id: link.pathname.split('/').at(-1)!,
        name: link.dataset.cardTitle!,
      })),
      ends: list.nextElementSibling === null,
    }))
    drawn.titles.forEach((title, i) => (titles[drawn.from + i] = title))
    await forget(page)
    await page.evaluate(() => scrollBy(0, innerHeight))
    await rest(page)
    const { samples } = await seen(page)
    const ended = drawn.ends && samples.at(-1)!.left <= 1
    if (ended || titles.length >= enough) return titles
  }
}

/** CDP reuses the request id over redirects. Count even a short request
 * between samples, so it restarts the quiet interval. */
function imageTraffic(cdp: CDPSession) {
  const pending = new Set<string>()
  let started = 0
  if (!traced) {
    cdp.on('Network.requestWillBeSent', ({ requestId, type }) => {
      if (type === 'Image') {
        pending.add(requestId)
        started++
      }
    })
    cdp.on('Network.loadingFinished', ({ requestId }) =>
      pending.delete(requestId),
    )
    cdp.on('Network.loadingFailed', ({ requestId }) =>
      pending.delete(requestId),
    )
  }
  return () => ({ pending: pending.size, started })
}

/** What the page holds once its garbage is gone. */
async function memoryOf(page: Page, cdp: CDPSession) {
  await cdp.send('HeapProfiler.collectGarbage')
  const first = await cdp.send('Memory.getDOMCounters')
  await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
  const elements = await page.evaluate(
    () => document.querySelectorAll('*').length,
  )
  return {
    heap: usedSize,
    nodes,
    listeners: jsEventListeners,
    firstNodes: first.nodes,
    elements,
  }
}

export async function openPage({ chrome, context }: Stage) {
  const page = await (await chrome.newContext(context)).newPage()
  // What a command left out of reach fails here, and does not hang.
  page.setDefaultTimeout(20_000)
  await addListProbe(page)
  return page
}

/** Explorar with its first titles and their pictures. */
export async function explore(page: Page, origin: string) {
  await arrive(page, `${origin}/explorar`)
  await rest(page)
}

/** Explorar on the profile's network and processor. */
async function openList(stage: Stage, titles: readonly Title[], by: Input) {
  const page = await openPage(stage)
  const cdp = await page.context().newCDPSession(page)
  const images = imageTraffic(cdp)
  await slowDown(cdp, stage.project === 'mobile')
  await explore(page, stage.origin)
  const { width, height } = stage.context.viewport!
  return {
    page,
    cdp,
    images,
    by,
    onset: ONSET[by],
    height,
    middle: { x: width / 2, y: height / 2 },
    titles,
    order: titles.map(({ id }) => id),
    line: {
      project: stage.project,
      build: process.env.E2E_LISTS_BUILD ?? 'base',
      traced,
      by,
    },
    lines: [] as object[],
    isFirst: true,
  }
}
type List = Awaited<ReturnType<typeof openList>>

async function memory(list: List, when: string) {
  const { page, cdp, line, lines, images } = list
  if (traced || short) return
  await forget(page)
  const pendingBefore = images().pending
  const held = await memoryOf(page, cdp)
  const base = { ...line, name: 'memory', when }
  lines.push({
    ...base,
    phase: idleRun ? 'immediate' : 'regular',
    pendingBefore,
    pending: images().pending,
    ...held,
  })
  if (!idleRun || when === 'ready') return
  const result = await listIdle(
    images,
    async () => {
      await forget(page)
      return memoryOf(page, cdp)
    },
    sleep,
  )
  lines.push({ ...base, ...result })
}

/** One turn of the wheel, one swipe, or a page by its key. */
function step(
  { page, cdp, by, height, middle }: List,
  dir: Direction,
  moves?: number,
) {
  if (by === 'keyboard') return pressKey(page, dir > 0 ? 'PageDown' : 'PageUp')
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
function told(
  list: List,
  name: string,
  wanted: ListWanted,
  at: number | undefined,
  { samples, cost }: Seen,
) {
  const answer =
    at === undefined
      ? { answered: null, landed: null }
      : listAnswer(samples, at, wanted)
  list.lines.push({
    ...list.line,
    name,
    first: list.isFirst,
    wanted,
    at,
    load: loadavg()[0],
    cost,
    frames: samples.length,
    drew: samples.map((now) => [now.at, now.y + now.shown]),
    gap: longestGap(samples, at, answer.landed),
    ...answer,
  })
  list.isFirst = false
}

/** Gives a command and writes what came of it. */
async function command(
  list: List,
  name: string,
  wanted: ListWanted,
  give: () => Promise<unknown>,
  onset = list.onset,
) {
  const { page } = list
  await forget(page)
  await give()
  const came = async () => {
    const all = await seen(page)
    return { all, at: all.heard.find(({ type }) => type === onset)?.at }
  }
  await waitUntil(NEVER_MS, async () => {
    const { all, at } = await came()
    return (
      at !== undefined && listAnswer(all.samples, at, wanted).landed !== null
    )
  })
  await rest(page, NEVER_MS)
  const { all, at } = await came()
  told(list, name, wanted, at, all)
}

/** One long motion, all that `give` does, and how the list held. */
async function motion(
  { page, onset, line, lines, order }: List,
  name: string,
  dir: Direction,
  give: () => Promise<unknown>,
) {
  await forget(page)
  await give()
  await rest(page, NEVER_MS)
  const { samples, heard } = await seen(page)
  const from = heard.find(({ type }) => type === onset)?.at
  const last = heard.findLast(({ type }) => [onset, 'touchend'].includes(type))
  if (from === undefined || last === undefined)
    throw new Error(`${name} moved nothing`)
  const { y, left, cards } = samples.at(-1)!
  lines.push({
    ...line,
    name,
    run: true,
    at: from,
    load: loadavg()[0],
    whole: order.length,
    ...listMotion(samples, { from, last: last.at, dir, order }),
    ended: { y, left, card: cards.at(dir > 0 ? -1 : 0)?.[1] },
  })
}

/** Moves one way `count` times, without a stop. */
async function moveOn(list: List, count: number, dir: Direction) {
  const { page, by } = list
  const held = dir > 0 ? 'ArrowDown' : 'ArrowUp'
  for (let i = 0; i < count; i++) {
    if (by === 'keyboard') await page.keyboard.down(held)
    else await step(list, dir)
    await sleep(EVERY_MS[by])
  }
  if (by === 'keyboard') await page.keyboard.up(held)
}

/** Several screens down and, still moving, back up. */
async function severalScreens(list: List) {
  const { page, by, onset, line, lines, order } = list
  const [there, back] = SCREENS[by]
  await forget(page)
  await moveOn(list, there, 1)
  await moveOn(list, back, -1)
  await rest(page, NEVER_MS)
  const all = await seen(page)
  const given = all.heard.filter(({ type }) => type === onset)
  const turn = given[there]?.at
  told(list, 'reverse', { kind: 'scroll', dir: -1 }, turn, all)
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

/** Where the list was farthest from its start. */
const farthest = (samples: readonly { y: number }[]) =>
  samples.reduce((best, { y }, i) => (y > samples[best]!.y ? i : best), 0)

/** Whether the page stands at the end of the list, or at its start. */
async function isAtEnd(page: Page, dir: Direction) {
  const { y, left, waiting } = await latest(page)
  return dir > 0 ? left <= 1 && !waiting : y <= 1
}

/** Goes to one end of the list as fast as the input does. */
async function hurry(list: List, dir: Direction) {
  const { page, by } = list
  const until = Date.now() + 120_000
  while (!(await isAtEnd(page, dir)) && Date.now() < until)
    if (by === 'keyboard') {
      await pressKey(page, dir > 0 ? 'End' : 'Home')
      await sleep(300)
    } else
      for (let i = 0; i < (by === 'touch' ? 1 : 8); i++) {
        await step(list, dir, FLICK_MOVES)
        await sleep(EVERY_MS[by])
      }
}

/** From one end to the other and back. */
async function endToEnd(list: List) {
  for (let trip = 1; trip <= trips; trip++) {
    for (const dir of [1, -1] as const)
      await motion(list, dir > 0 ? 'to the end' : 'to the start', dir, () =>
        hurry(list, dir),
      )
    await memory(list, `trip ${trip}`)
  }
}

/** The middle of the list, all of it read. */
async function toTheMiddle(page: Page) {
  await forget(page)
  await page.evaluate(() =>
    scrollTo(0, document.documentElement.scrollHeight / 2),
  )
  await rest(page)
}

/** The first title whole under the bar: its place in the list and its id. */
async function inSight(page: Page) {
  const { cards } = await latest(page)
  return cards.find(([, , top]) => top > 80)!
}

const cardOf = (page: Page, id: string) =>
  page.locator(`${LIST} a[href$="/${id}"]`)

/** The title that has the page's focus, on it or on its ⋯. */
const focused = (page: Page) =>
  page.evaluate(
    () =>
      document.activeElement
        ?.closest('[data-index]')
        ?.querySelector<HTMLAnchorElement>('a[data-card-title]')
        ?.pathname.split('/')
        .at(-1) ?? null,
  )

/** Writes which title has the focus, and how far from the one that should. */
async function keeps(
  { page, line, lines, order }: List,
  name: string,
  wanted: string,
) {
  const kept = await focused(page)
  lines.push({
    ...line,
    name,
    selection: true,
    wanted,
    kept,
    off: kept === null ? null : order.indexOf(kept) - order.indexOf(wanted),
  })
}

/** From title to title: each has its ⋯ between it and the next. */
async function walkTitles(list: List) {
  const { page, order } = list
  const [start] = await inSight(page)
  await cardOf(page, order[start]!).focus()
  for (const dir of [1, 1, 1, 1, -1, -1] as const) {
    const on = order.indexOf((await focused(page))!)
    const tab = dir > 0 ? 'Tab' : 'Shift+Tab'
    await page.keyboard.press(tab)
    await command(list, 'card', { kind: 'focus', card: order[on + dir]! }, () =>
      page.keyboard.press(tab, { delay: HOLD_MS }),
    )
  }
}

/** Tab held through more rows than the page draws ahead. */
async function holdTab(list: List) {
  const { page, order } = list
  for (const dir of [1, -1] as const) {
    const on = order.indexOf((await focused(page))!)
    await forget(page)
    if (dir < 0) await page.keyboard.down('Shift')
    for (let i = 0; i < 80; i++) {
      await page.keyboard.down('Tab')
      await sleep(EVERY_MS.keyboard)
    }
    await page.keyboard.up('Tab')
    if (dir < 0) await page.keyboard.up('Shift')
    await rest(page)
    await keeps(list, 'tabs held', order[on + dir * 40]!)
  }
}

/** The title with the focus goes far out of sight, and back. */
async function leaveFocus(list: List) {
  const { page, order } = list
  const [index] = await inSight(page)
  await cardOf(page, order[index]!).focus()
  await rest(page)
  for (const dir of [1, -1] as const)
    for (let i = 0; i < 5; i++) {
      await pressKey(page, dir > 0 ? 'PageDown' : 'PageUp')
      await rest(page)
    }
  await keeps(list, 'focus out of sight', order[index]!)
  // The next stop of the title that had it is its own ⋯.
  await page.keyboard.press('Tab')
  await keeps(list, 'tab after it', order[index]!)
}

/** Opens the sheet of a title twice and goes on to its page; the title and
 * where the list was. */
async function openTitle(list: List) {
  const { page, cdp, by, titles } = list
  const onset = by === 'keyboard' ? 'keydown' : 'pointerdown'
  const [index, id] = await inSight(page)
  const { name } = titles[index]!
  const link = cardOf(page, id)
  // The focus scrolls a title half in sight, a frame later: the place is the
  // one after it.
  await forget(page)
  if (by === 'keyboard') await link.focus()
  await rest(page)
  const { y, cards } = await latest(page)
  const [, , top] = cards.find(([, card]) => card === id)!
  const place = { y, card: id, top }
  const open = (called: string) =>
    command(
      list,
      called,
      { kind: 'sheet', name },
      () => press(page, cdp, link, by),
      onset,
    )
  await open('open, first')
  await command(
    list,
    'close',
    { kind: 'closed', ...place },
    () => closeSheet(page, cdp, by),
    onset,
  )
  if (by === 'keyboard') await keeps(list, 'focus after close', id)
  await open('open')
  const toPage = page
    .getByRole('dialog')
    .getByRole('link', { name: 'Abrir página' })
  await command(
    list,
    'page',
    { kind: 'title', name },
    () => press(page, cdp, toPage, by),
    onset,
  )
  return place
}

/** Back to the list, with the title of `place` where it was. */
async function comeBack(list: List, place: ListPlace) {
  const { page, line, lines } = list
  await forget(page)
  const left = await page.evaluate(() => {
    const at = performance.timeOrigin + performance.now()
    setTimeout(() => history.back())
    return at
  })
  const wanted = { kind: 'place', ...place } as const
  await waitUntil(NEVER_MS, async () => {
    const { samples } = await seen(page)
    return listAnswer(samples, left, wanted).landed !== null
  })
  await rest(page, NEVER_MS)
  const all = await seen(page)
  told(list, 'back', wanted, left, all)
  const last = all.samples.at(-1)
  lines.push({
    ...line,
    name: 'return',
    wanted: place,
    kept: last?.y,
    top: last?.cards.find(([, id]) => id === place.card)?.[2] ?? null,
    cards: last?.cards.map(([, one]) => one),
    sheet: last?.sheet,
    document: (await page.evaluate(() => performance.timeOrigin)) > left,
  })
}

/** Some screens down, past the titles the server drew. */
async function downTheList(page: Page) {
  for (let i = 0; i < 4; i++) {
    await forget(page)
    await page.evaluate(() => scrollBy(0, innerHeight))
    await rest(page)
  }
}

/** Every command on the list itself. */
async function walkTheList(list: List) {
  const { page, by } = list
  for (const dir of [1, 1, 1, -1, -1, -1] as const)
    await command(list, dir > 0 ? 'down' : 'up', { kind: 'scroll', dir }, () =>
      step(list, dir),
    )
  await severalScreens(list)
  if (!short) await endToEnd(list)
  if (idleRun) return
  await toTheMiddle(page)
  if (by === 'keyboard') {
    await walkTitles(list)
    await holdTab(list)
    await leaveFocus(list)
    await toTheMiddle(page)
  }
}

export async function launch(
  stage: Stage,
  titles: readonly Title[],
  by: Input,
) {
  const list = await openList(stage, titles, by)
  const { page, middle, line, lines } = list
  await memory(list, 'ready')
  if (traced) await stage.chrome.startTracing(page, { categories: CATEGORIES })
  if (by === 'pointer') await page.mouse.move(middle.x, middle.y)
  if (titlesOnly) await downTheList(page)
  else await walkTheList(list)
  if (idleRun) {
    // Waiting between trips changes the next command's starting conditions.
    writeLines(
      out,
      lines.filter((row) => 'name' in row && row.name === 'memory'),
    )
    await page.context().close()
    return
  }
  await comeBack(list, await openTitle(list))
  if (traced) {
    const { frames, drawn } = await endTrace(stage.chrome, page)
    lines.push({ ...line, name: 'trace', frames, drawn })
  }
  lines.push({ ...line, name: 'launch', load: loadavg() })
  writeLines(out, lines)
  await page.context().close()
}

test(
  'the time of a command on a long list',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!launches, 'Set E2E_LISTS_LAUNCHES to time the long list')
    if (idleRun && (traced || titlesOnly))
      throw new Error('E2E_LISTS_IDLE requires full trips without a trace')
    test.setTimeout(300_000 + launches * trips * 300_000)
    await loginAsBruno(login)
    const painter = await browser.newPage()
    await using stage = await timingStage({
      painter,
      login,
      info,
      baseURL: baseURL!,
    })
    // The list and, as they are asked for here, its pictures: no timing waits
    // for one to be drawn.
    const all = await openPage(stage)
    await explore(all, stage.origin)
    const titles = await wholeList(all, titlesOnly ? 150 : Infinity)
    await all.context().close()

    const inputs = inputsOf(info.project.name === 'mobile')
    for (let turn = 0; turn < launches; turn++)
      for (const by of inputs)
        if (!only || only === by) await launch(stage, titles, by)
  },
)

test('pack the list for a phone', { tag: '@layout' }, async ({ page }) => {
  const folder = process.env.E2E_PHONE_PACK
  test.skip(!folder, 'Set E2E_PHONE_PACK to a folder')
  test.setTimeout(600_000)
  await loginAsBruno(page)
  await writePack(folder!, 'lists', page, {
    lists: { cookies: await page.context().cookies() },
  })
})
