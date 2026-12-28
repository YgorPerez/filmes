// Explorar's title search on the web (#4434): a late answer never takes the
// place of the latest one, and the timings of its commands, which opt in with
// E2E_SEARCH_LAUNCHES.

import { appendFileSync, mkdirSync } from 'node:fs'
import { loadavg } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page } from '@playwright/test'
import { readTrace } from '../scripts/command-timing'
import { searchAnswer, type SearchWanted } from '../scripts/search-timing'
import {
  CATEGORIES,
  contextOptions,
  HOLD_MS,
  press,
  readiness,
  slowDown,
  type Input,
} from './command-launch'
import { compressedSite } from './compressed-site'
import { forget, rest } from './frame-probe'
import { addSearchProbe, readOf, seen } from './search-probe'
import { posterSite } from './shelf-posters'
import { expect, loginAsBruno, reactHydrated, test } from './support'

const boxOf = (page: Page) =>
  page.getByRole('searchbox', { name: 'Buscar no Catálogo' })
const titlesOf = (page: Page) => page.locator('main a[data-card-title]')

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
      const titles = await titlesOf(page).allTextContents()

      release.resolve()
      await late.promise
      // The page has taken the late answer by the time it is asked again.
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          ),
      )
      expect(await titlesOf(page).allTextContents()).toEqual(titles)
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

test(
  'the time of a command on the search',
  { tag: '@layout' },
  async ({ browser, page: login, baseURL }, info) => {
    test.skip(!launches, 'Set E2E_SEARCH_LAUNCHES to time the search')
    test.setTimeout(60_000 + launches * 120_000)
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
    /** The file of each title's picture. */
    const files: Record<string, string> = {}
    const open = async () => {
      const context = await chrome.newContext({
        ...contextOptions(info.project.use),
        storageState,
        // Its reads are out of reach of the page's slow network.
        serviceWorkers: 'block',
      })
      const page = await context.newPage()
      await addSearchProbe(page, files)
      return { context, page }
    }

    // What each text finds, as the server alone draws its page, and the name
    // of each title.
    const listOf = new Map<string, readonly string[]>()
    const names = new Map<string, string>()
    {
      const { context, page } = await open()
      for (const text of ['', ONE, MANY, NONE]) {
        await page.goto(`${origin}/explorar${text && `?q=${text}`}`)
        await rest(page)
        listOf.set(text, (await seen(page)).samples.at(-1)!.cards)
        for (const [id, name, file] of await titlesOf(page).evaluateAll(
          (links) =>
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
      await context.close()
    }
    expect(listOf.get(NONE)).toEqual([])
    expect(listOf.get(MANY)!.length).toBeGreaterThan(2)
    await Promise.all(
      Object.values(files).flatMap((file) =>
        [92, 154, 185, 342, 500].map((width) =>
          posters.draw(file.replace('.jpg', ''), width),
        ),
      ),
    )

    async function launch(by: Input) {
      const { context, page } = await open()
      const cdp = await context.newCDPSession(page)
      await slowDown(cdp, phone)
      await page.goto(`${origin}/explorar`, { waitUntil: 'commit' })
      await page.waitForSelector('nav a[data-tab]')
      await readiness(page)
      await rest(page)
      const pictures = await page.locator('main .poster-grid img').count()
      if (traced) await chrome.startTracing(page, { categories: CATEGORIES })
      const box = boxOf(page)
      const lines: object[] = []
      let first = true
      const line = {
        project: info.project.name,
        build: process.env.E2E_SEARCH_BUILD ?? 'base',
        traced,
      }

      /** Gives a command, waits for the last of what it asks and writes what
       * came of each. */
      async function command(
        asked: readonly Asked[],
        give: () => Promise<unknown>,
        /** The event each input starts with. */
        onset: Onset,
      ) {
        await forget(page)
        await give()
        const until = Date.now() + NEVER_MS
        const came = async () => {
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
        while (
          (await came()).answers.at(-1)?.landed == null &&
          Date.now() < until
        )
          await sleep(50)
        await rest(page, NEVER_MS)
        const { samples, cost, answers } = await came()
        const slid = samples.filter(
          ({ shown }, i) => i > 0 && shown !== samples[i - 1]!.shown,
        )
        for (const [i, { name, wanted, taken, reads }] of asked.entries()) {
          const answer = answers[i]
          const after = samples.filter(({ at }) => at >= (answer?.at ?? 0))
          const till = answer?.landed ?? Infinity
          lines.push({
            ...line,
            by: onset === 'pointerdown' ? by : phone ? 'touch' : 'keyboard',
            name,
            first,
            wanted,
            load: loadavg()[0],
            cost,
            frames: samples.length,
            /** The longest without a frame until it landed. */
            gap: Math.max(
              0,
              ...after
                .slice(1)
                .filter(({ at }) => at - (answer?.at ?? 0) <= till)
                .map((one, n) => one.at - after[n]!.at),
            ),
            slid: slid.length ? [slid[0]!.at, slid.at(-1)!.at] : undefined,
            ...answer,
            response: taken ? answer?.acknowledged : answer?.answered,
            read:
              reads !== undefined && answer
                ? await readOf(page, reads, answer.at)
                : undefined,
          })
          first = false
        }
      }

      const list = (text: string) => ({ text, cards: listOf.get(text)! })
      const key = async (name: string) => {
        await page.keyboard.down(name)
        await sleep(HOLD_MS)
        await page.keyboard.up(name)
      }
      const typed = phone ? 'beforeinput' : 'keydown'
      /** Types `keys` one after the other; `before` is in the box. */
      async function type(
        before: string,
        keys: readonly string[],
        then?: 'Enter',
      ) {
        let text = before
        const texts = keys.map((one) => {
          text = one === 'Backspace' ? text.slice(0, -1) : text + one
          return text
        })
        const last = then ? keys.length : keys.length - 1
        await command(
          [
            ...keys.map((one, nth) => ({
              name: one === 'Backspace' ? 'erase' : 'letter',
              wanted: { kind: 'text', texts: texts.slice(nth) } as const,
              nth,
            })),
            ...(then
              ? [
                  {
                    name: 'enter',
                    wanted: { kind: 'list', ...list(text) } as const,
                    nth: phone ? 0 : last,
                    onset: 'keydown' as const,
                    taken: true as const,
                    reads: text,
                  },
                ]
              : [
                  {
                    name: text === NONE ? 'search, none' : 'search',
                    wanted: { kind: 'list', ...list(text) } as const,
                    nth: last,
                    reads: text,
                  },
                ]),
          ],
          async () => {
            for (const one of keys) {
              // The phone's keyboard gives a text, not a key.
              if (phone && one !== 'Backspace')
                await cdp.send('Input.insertText', { text: one })
              else await page.keyboard.press(one)
              await sleep(TYPE_MS)
            }
            if (then) await key(then)
          },
          typed,
        )
      }

      if (by === 'keyboard') {
        await page.getByRole('button', { name: /^Filtros/ }).focus()
        await command(
          [{ name: 'box', wanted: { kind: 'focus' } }],
          () => page.keyboard.press('Shift+Tab', { delay: HOLD_MS }),
          'keydown',
        )
      } else
        await command(
          [{ name: 'box', wanted: { kind: 'focus' } }],
          () => press(page, cdp, box, by),
          'pointerdown',
        )
      await type('', NONE.split(''))
      await type(NONE, ['Backspace', 'Backspace', ...ONE.slice(3).split('')])
      const cleared = [
        { name: 'clear', wanted: { kind: 'text', texts: [''] } as const },
        {
          name: 'search, cleared',
          wanted: { kind: 'list', ...list('') } as const,
        },
      ]
      if (by === 'keyboard')
        await command(cleared, () => key('Escape'), 'keydown')
      else
        await command(
          cleared,
          () =>
            press(
              page,
              cdp,
              page.getByRole('button', { name: 'Limpar a busca' }),
              by,
            ),
          'pointerdown',
        )
      await box.focus()
      await type('', MANY.split(''), 'Enter')
      const result = (n: number) => {
        const id = listOf.get(MANY)![n]!
        return {
          name: names.get(id)!,
          link: page.locator(`main .poster-grid a[href$="/${id}"]`),
        }
      }
      for (const [n, name] of ['open, first', 'open'].entries()) {
        const { name: title, link } = result(n)
        if (by === 'keyboard') await link.focus()
        const onset = by === 'keyboard' ? 'keydown' : 'pointerdown'
        await command(
          [{ name, wanted: { kind: 'sheet', name: title } }],
          () => press(page, cdp, link, by),
          onset,
        )
        await command(
          [{ name: 'close', wanted: { kind: 'closed', ...list(MANY) } }],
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
          onset,
        )
      }
      if (traced) {
        const at = await page.evaluate(
          () =>
            performance.timeOrigin +
            performance.mark('command-clock').startTime,
        )
        const { traceEvents } = JSON.parse(
          String(await chrome.stopTracing()),
        ) as { traceEvents: Parameters<typeof readTrace>[0] }
        const { frames } = readTrace(traceEvents, {
          name: 'command-clock',
          at,
        })
        lines.push({ ...line, by, name: 'trace', frames })
      }
      lines.push({ ...line, by, name: 'launch', pictures, load: loadavg() })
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
        await launch(by)
  },
)
