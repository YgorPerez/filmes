// Explorar's title search on the web (#4434): a late answer never takes the
// place of the latest one, and the timings of its commands, which opt in with
// E2E_SEARCH_LAUNCHES.

import { loadavg } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Page } from '@playwright/test'
import { longestGap } from '../scripts/command-timing'
import {
  searchAnswer,
  type SearchSample,
  type SearchWanted,
} from '../scripts/search-timing'
import {
  CATEGORIES,
  closeSheet,
  HOLD_MS,
  press,
  pressKey,
  slowDown,
  type Input,
} from './command-launch'
import { forget, rest } from './frame-probe'
import { addSearchProbe, readOf, seen } from './search-probe'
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

const boxOf = (page: Page) =>
  page.getByRole('searchbox', { name: 'Buscar no Catálogo' })
const titlesOf = (page: Page) => page.locator('main a[data-card-title]')

// A failed poster adds another copy of the title to the card's text.
const resultsOf = (page: Page) =>
  titlesOf(page).evaluateAll((links) =>
    links.map((link) => [
      link.getAttribute('href'),
      link.getAttribute('data-card-title'),
    ]),
  )

test.describe('a late answer', () => {
  test.use({ serviceWorkers: 'block' })

  test(
    'to an older text never takes the place of the latest results',
    { tag: '@layout' },
    async ({ page }) => {
      await loginAsBruno(page)
      const release = Promise.withResolvers<void>()
      const late = Promise.withResolvers<void>()
      await page.route('**/_serverFn/**', async (route) => {
        const older = decodeURIComponent(route.request().url()).includes(
          '"s":"casa"',
        )
        if (older) await release.promise
        await route.continue()
      })
      page.on('requestfinished', (request) => {
        if (decodeURIComponent(request.url()).includes('"s":"casa"'))
          late.resolve()
      })
      await page.goto('/explorar')
      await reactHydrated(boxOf(page))
      const asked = page.waitForRequest((request) =>
        decodeURIComponent(request.url()).includes('"s":"casa"'),
      )
      await boxOf(page).fill('casa')
      await asked
      await boxOf(page).fill('farol')
      const found = page.getByRole('link', { name: 'O Farol de Areia (2012)' })
      await expect(found).toBeVisible()
      const results = await resultsOf(page)

      release.resolve()
      await late.promise
      // The page has taken the late answer by the time it is asked again.
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      )
      expect(await resultsOf(page)).toEqual(results)
      await expect(boxOf(page)).toHaveValue('farol')
      await expect(page).toHaveURL(/\/explorar\?q=farol$/)
    },
  )
})

// The timings: E2E_SEARCH_LAUNCHES launches of each input, one JSON line per
// command in E2E_SEARCH_OUT. `docs/research/2026-12-27-web-search.md` has the
// procedure.
const launches = Number(process.env.E2E_SEARCH_LAUNCHES ?? 0)
const out = process.env.E2E_SEARCH_OUT ?? 'test-results/search-results.jsonl'
const traced = process.env.E2E_SEARCH_TRACE === '1'
/** From one key to the next: about 100 words a minute. */
const TYPE_MS = 120
const NEVER_MS = 5000
/** One title or two, several, and none. */
const [ONE, MANY, NONE] = ['farol', 'casa', 'farpl']

type Onset = 'keydown' | 'pointerdown' | 'beforeinput'

interface Asked {
  name: string
  wanted: SearchWanted
  /** Which of the inputs it is from, when it takes several. */
  nth?: number
  /** The event it starts with, when it is not the command's. */
  onset?: Onset
  /** Its answer is the first sign of it: what it asks for is on its way. */
  taken?: true
  /** The text whose read it waits for. */
  reads?: string
}

/** What the fixture's search finds. */
interface Found {
  /** The titles of each text, as the server alone draws its page. */
  readonly lists: ReadonlyMap<string, readonly string[]>
  /** The name of each title, and the file of its picture. */
  readonly names: ReadonlyMap<string, string>
  readonly files: Readonly<Record<string, string>>
}

async function openPage(
  { chrome, context }: Stage,
  files: Readonly<Record<string, string>>,
) {
  const page = await (await chrome.newContext(context)).newPage()
  await addSearchProbe(page, files)
  return page
}

export async function findAll(stage: Stage): Promise<Found> {
  const lists = new Map<string, readonly string[]>()
  const names = new Map<string, string>()
  const files: Record<string, string> = {}
  const page = await openPage(stage, files)
  for (const text of ['', ONE, MANY, NONE]) {
    await page.goto(`${stage.origin}/explorar${text && `?q=${text}`}`)
    await rest(page)
    lists.set(text, (await seen(page)).samples.at(-1)!.cards)
    for (const [id, name, file] of await titlesOf(page).evaluateAll((links) =>
      (links as HTMLAnchorElement[]).map((link) => [
        link.pathname.split('/').at(-1)!,
        link.dataset.cardTitle!,
        link.querySelector('img')?.currentSrc.split('/').at(-1),
      ]),
    )) {
      names.set(id!, name!)
      if (file) files[id!] = file
    }
  }
  await page.context().close()
  expect(lists.get(NONE)).toEqual([])
  expect(lists.get(MANY)!.length).toBeGreaterThan(2)
  return { lists, names, files }
}

/** Explorar on the profile's network and processor. */
async function openSearch(stage: Stage, found: Found, by: Input) {
  const page = await openPage(stage, found.files)
  const cdp = await page.context().newCDPSession(page)
  const phone = stage.project === 'mobile'
  await slowDown(cdp, phone)
  await arrive(page, `${stage.origin}/explorar`)
  await rest(page)
  return {
    page,
    cdp,
    by,
    phone,
    found,
    /** What a press of this launch starts with. */
    onset: (by === 'keyboard' ? 'keydown' : 'pointerdown') as Onset,
    pictures: await page.locator('main .poster-grid img').count(),
    line: {
      project: stage.project,
      build: process.env.E2E_SEARCH_BUILD ?? 'base',
      traced,
    },
    lines: [] as object[],
  }
}
type Search = Awaited<ReturnType<typeof openSearch>>

/** What came so far of each thing `asked`; null for one not heard. */
async function outcome(page: Page, asked: readonly Asked[], onset: Onset) {
  const all = await seen(page)
  return {
    ...all,
    answers: asked.map(({ wanted, nth = 0, onset: own = onset }) => {
      const at = all.heard.filter(({ type }) => type === own)[nth]?.at
      return at === undefined
        ? null
        : { at, ...searchAnswer(all.samples, at, wanted) }
    }),
  }
}

/** From the first to the last frame that moved the sheet. */
function slideOf(samples: readonly SearchSample[]) {
  const moved = samples.filter(
    ({ shown }, i) => i > 0 && shown !== samples[i - 1]!.shown,
  )
  return moved.length ? [moved[0]!.at, moved.at(-1)!.at] : undefined
}

type Outcome = Awaited<ReturnType<typeof outcome>>

/** What a line says of the answer to one thing asked. */
async function answerOf(
  page: Page,
  { taken, reads }: Asked,
  answer: Outcome['answers'][number],
) {
  if (!answer) return {}
  return {
    ...answer,
    response: taken ? answer.acknowledged : answer.answered,
    read:
      reads === undefined ? undefined : await readOf(page, reads, answer.at),
  }
}

/** Gives a command, waits for the last of what it asks and writes what came
 * of each. `onset`: the event each input starts with. */
async function command(
  { page, by, phone, line, lines }: Search,
  asked: readonly Asked[],
  give: () => Promise<unknown>,
  onset: Onset,
) {
  await forget(page)
  await give()
  await waitUntil(NEVER_MS, async () => {
    const last = (await outcome(page, asked, onset)).answers.at(-1)
    return !!last && last.landed !== null
  })
  await rest(page, NEVER_MS)
  const { samples, cost, answers } = await outcome(page, asked, onset)
  const typedBy = phone ? 'touch' : 'keyboard'
  for (const [i, one] of asked.entries()) {
    const answer = answers[i] ?? null
    lines.push({
      ...line,
      by: onset === 'pointerdown' ? by : typedBy,
      name: one.name,
      first: lines.length === 0,
      wanted: one.wanted,
      load: loadavg()[0],
      cost,
      frames: samples.length,
      drew: samples.map(({ at, shown }) => [at, shown]),
      /** The longest without a frame until it landed. */
      gap: longestGap(samples, answer?.at, answer?.landed),
      slid: slideOf(samples),
      ...(await answerOf(page, one, answer)),
    })
  }
}

const listOf = ({ found }: Search, text: string) => ({
  text,
  cards: found.lists.get(text)!,
})

/** What typing `keys` asks for: each one's text, and the list of the last;
 * `before` is in the box. */
function typing(
  search: Search,
  before: string,
  keys: readonly string[],
  enters: boolean,
): Asked[] {
  let text = before
  const texts = keys.map((one) => {
    text = one === 'Backspace' ? text.slice(0, -1) : text + one
    return text
  })
  const letters = keys.map((one, nth) => ({
    name: one === 'Backspace' ? 'erase' : 'letter',
    wanted: { kind: 'text', texts: texts.slice(nth) } as const,
    nth,
  }))
  const wanted = { kind: 'list', ...listOf(search, text) } as const
  if (!enters)
    return [
      ...letters,
      {
        name: text === NONE ? 'search, none' : 'search',
        wanted,
        nth: keys.length - 1,
        reads: text,
      },
    ]
  return [
    ...letters,
    {
      name: 'enter',
      wanted,
      // The phone's letters are no keys.
      nth: search.phone ? 0 : keys.length,
      onset: 'keydown',
      taken: true,
      reads: text,
    },
  ]
}

/** Types `keys` one after the other; `before` is in the box. */
async function type(
  search: Search,
  before: string,
  keys: readonly string[],
  then?: 'Enter',
) {
  const { page, cdp, phone } = search
  await command(
    search,
    typing(search, before, keys, then !== undefined),
    async () => {
      for (const one of keys) {
        // The phone's keyboard gives a text, not a key.
        if (phone && one !== 'Backspace')
          await cdp.send('Input.insertText', { text: one })
        else await page.keyboard.press(one)
        await sleep(TYPE_MS)
      }
      if (then) await pressKey(page, then)
    },
    phone ? 'beforeinput' : 'keydown',
  )
}

async function openBox(search: Search) {
  const { page, cdp, by, onset } = search
  if (by === 'keyboard')
    await page.getByRole('button', { name: /^Filtros/ }).focus()
  await command(
    search,
    [{ name: 'box', wanted: { kind: 'focus' } }],
    () =>
      by === 'keyboard'
        ? page.keyboard.press('Shift+Tab', { delay: HOLD_MS })
        : press(page, cdp, boxOf(page), by),
    onset,
  )
}

async function clearBox(search: Search) {
  const { page, cdp, by, onset } = search
  const clear = page.getByRole('button', { name: 'Limpar a busca' })
  await command(
    search,
    [
      { name: 'clear', wanted: { kind: 'text', texts: [''] } },
      {
        name: 'search, cleared',
        wanted: { kind: 'list', ...listOf(search, '') },
      },
    ],
    () =>
      by === 'keyboard'
        ? pressKey(page, 'Escape')
        : press(page, cdp, clear, by),
    onset,
  )
}

/** Opens the `n`th title found, and closes it. */
async function openResult(search: Search, name: string, n: number) {
  const { page, cdp, by, onset, found } = search
  const id = found.lists.get(MANY)![n]!
  const link = page.locator(`main .poster-grid a[href$="/${id}"]`)
  if (by === 'keyboard') await link.focus()
  await command(
    search,
    [{ name, wanted: { kind: 'sheet', name: found.names.get(id)! } }],
    () => press(page, cdp, link, by),
    onset,
  )
  await command(
    search,
    [{ name: 'close', wanted: { kind: 'closed', ...listOf(search, MANY) } }],
    () => closeSheet(page, cdp, by),
    onset,
  )
}

export async function launch(stage: Stage, found: Found, by: Input) {
  const search = await openSearch(stage, found, by)
  const { page, pictures, line, lines } = search
  if (traced) await stage.chrome.startTracing(page, { categories: CATEGORIES })
  await openBox(search)
  await type(search, '', NONE.split(''))
  await type(search, NONE, [
    'Backspace',
    'Backspace',
    ...ONE.slice(3).split(''),
  ])
  await clearBox(search)
  await boxOf(page).focus()
  await type(search, '', MANY.split(''), 'Enter')
  await openResult(search, 'open, first', 0)
  await openResult(search, 'open', 1)
  if (traced) {
    const { frames } = await endTrace(stage.chrome, page)
    lines.push({ ...line, by, name: 'trace', frames })
  }
  lines.push({ ...line, by, name: 'launch', pictures, load: loadavg() })
  writeLines(out, lines)
  await page.context().close()
}

test(
  'the time of a command on the search',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!launches, 'Set E2E_SEARCH_LAUNCHES to time the search')
    test.setTimeout(60_000 + launches * 120_000)
    await loginAsBruno(login)
    const painter = await browser.newPage()
    await using stage = await timingStage({
      painter,
      login,
      info,
      baseURL: baseURL!,
    })
    const found = await findAll(stage)
    await Promise.all(
      Object.values(found.files).flatMap((file) =>
        [92, 154, 185, 342, 500].map((width) =>
          stage.posters.draw(file.replace('.jpg', ''), width),
        ),
      ),
    )
    for (let turn = 0; turn < launches; turn++)
      for (const by of inputsOf(info.project.name === 'mobile'))
        await launch(stage, found, by)
  },
)
