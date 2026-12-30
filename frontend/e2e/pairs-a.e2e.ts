// TEMPORARY (#4913): A = base, D = native link; adjacent alternating pairs.
import { appendFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { searchAnswer, type SearchWanted } from '../scripts/search-timing'
import { press, pressKey, slowDown } from './command-launch'
import { forget, rest } from './frame-probe'
import { serverFor } from './run'
import { addSearchProbe, seen } from './search-probe'
import { loginAsBruno, test } from './support'
import {
  arrive,
  launchContext,
  timedSite,
  timingStage,
  waitUntil,
} from './timing-launch'

const out = process.env.PAIRS_OUT!
const plan = process.env.PAIRS_PLAN!.split(',') // corrected|direct|focus
const from = Number(process.env.PAIRS_FROM ?? 0)
const clock = () => {
  const all = cpus().map(({ times }) => times)
  const idle = all.reduce((sum, t) => sum + t.idle, 0)
  return {
    idle,
    total: all.reduce(
      (sum, t) => sum + t.idle + t.user + t.sys + t.irq + t.nice,
      0,
    ),
  }
}
const usage = (a: ReturnType<typeof clock>, b = clock()) =>
  Math.round(100 * (1 - (b.idle - a.idle) / Math.max(1, b.total - a.total)))

test('pairs', { tag: '@layout' }, async ({ browser, baseURL }, info) => {
  test.setTimeout(3_600_000)
  const painter = await browser.newPage()
  const first = await browser.newContext({ baseURL })
  const loginA = await first.newPage()
  // Each server has its own login.
  const originD = await serverFor('pairs-d.e2e.ts', 1)
  const second = await browser.newContext({ baseURL: originD })
  const loginD = await second.newPage()
  loginA.setDefaultTimeout(15_000)
  loginD.setDefaultTimeout(15_000)
  await loginAsBruno(loginA)
  process.env.PAIRS_FILE = 'pairs-d.e2e.ts'
  await loginAsBruno(loginD)
  delete process.env.PAIRS_FILE
  await using stage = await timingStage({
    painter,
    login: loginA,
    info,
    baseURL: baseURL!,
  })
  using siteD = await timedSite(originD)
  const sites = {
    A: { origin: stage.origin, context: stage.context },
    D: {
      origin: siteD.origin,
      context: launchContext(info.project.use, await second.storageState()),
    },
  }
  const files: Record<string, string> = {}
  const lists: Record<string, string[]> = {}
  {
    const page = await (
      await stage.chrome.newContext(sites.A.context)
    ).newPage()
    await addSearchProbe(page, files)
    for (const text of ['', 'farol', 'casa']) {
      await page.goto(`${sites.A.origin}/explorar${text && `?q=${text}`}`)
      await rest(page)
      lists[text] = [...(await seen(page)).samples.at(-1)!.cards]
      for (const [id, file] of await page
        .locator('main a[data-card-title]')
        .evaluateAll((links) =>
          (links as HTMLAnchorElement[]).map((l) => [
            l.pathname.split('/').at(-1)!,
            l.querySelector('img')?.currentSrc.split('/').at(-1),
          ]),
        ))
        if (file) files[id!] = file
    }
    await page.context().close()
  }
  await Promise.all(
    Object.values(files).flatMap((f) =>
      [92, 154, 185, 342, 500].map((w) =>
        stage.posters.draw(f.replace('.jpg', ''), w),
      ),
    ),
  )

  const launch = async (v: 'A' | 'D', scenario: string) => {
    // Two calm readings in a row, five minutes at most.
    let before = 100
    let calm = 0
    for (let tries = 0; calm < 2; tries++) {
      if (tries > 600) throw new Error('machine busy')
      const c = clock()
      await sleep(500)
      before = usage(c)
      calm = before <= 25 ? calm + 1 : 0
    }
    const running = clock()
    const context = await stage.chrome.newContext(sites[v].context)
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    const troubles: string[] = []
    page.on('pageerror', (e) => troubles.push(e.name))
    page.on('requestfailed', (r) => troubles.push(`failed ${r.resourceType()}`))
    page.on('response', (r) => {
      if (r.status() >= 400)
        troubles.push(`${r.status()} ${new URL(r.url()).pathname.slice(0, 40)}`)
    })
    const cdp = await context.newCDPSession(page)
    try {
      await addSearchProbe(page, files)
      await page.addInitScript(() => {
        const w = window as any
        w.taps = []
        w.tasks = []
        w.articles = []
        const now = () => performance.timeOrigin + performance.now()
        for (const type of ['pointerdown', 'pointerup', 'click', 'focusin'])
          addEventListener(
            type,
            (e) =>
              w.taps.push([type, performance.timeOrigin + e.timeStamp, now()]),
            true,
          )
        new PerformanceObserver((l) => {
          for (const e of l.getEntries())
            w.tasks.push([performance.timeOrigin + e.startTime, e.duration])
        }).observe({ type: 'longtask', buffered: true })
        let old: Element | null = null
        new MutationObserver(() => {
          const n = document.querySelector('dialog [data-sheet-body] article')
          if (n && n !== old) w.articles.push(now())
          old = n
        }).observe(document, { subtree: true, childList: true })
      })
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
      const ready = await arrive(page, `${sites[v].origin}/explorar`)
      await rest(page)
      const box = page.getByRole('searchbox', { name: 'Buscar no Catálogo' })
      const ask = async (
        type: string,
        wanted: SearchWanted,
        give: () => Promise<unknown>,
        nth = 0,
      ) => {
        await forget(page)
        await page.evaluate(() => {
          ;(window as any).taps.length = 0
        })
        const sent = Date.now()
        await give()
        const read = async () => {
          const { samples, heard } = await seen(page)
          const at = heard.filter((h) => h.type === type)[nth]?.at
          return at === undefined
            ? null
            : { at, samples, ...searchAnswer(samples, at, wanted) }
        }
        await waitUntil(
          8000,
          async () => ((await read())?.landed ?? null) !== null,
        )
        await rest(page, 8000)
        return { sent, ...(await read())! }
      }
      const focus = await ask('pointerdown', { kind: 'focus' }, () =>
        press(page, cdp, box, 'touch'),
      )
      const extra: any = await page.evaluate(
        ({ at, end }) => {
          const w = window as any
          const get = (t: string) => w.taps.find((x: any) => x[0] === t)
          return {
            arrival: at - performance.timeOrigin,
            downDelay: get('pointerdown')?.[2] - at,
            up: get('pointerup')?.[1] - at,
            upSeen: get('pointerup')?.[2] - at,
            click: get('click')?.[2] - at,
            focusin: get('focusin')?.[2] - at,
            tasks: w.tasks
              .filter(([s, d]: number[]) => s + d > at - 5 && s < end)
              .map(([s, d]: number[]) => [Math.round(s - at), d]),
          }
        },
        { at: focus.at, end: focus.at + (focus.answered ?? 0) },
      )
      const row: any = {
        v,
        scenario,
        before,
        usable: ready.usable,
        whole: ready.whole,
        focus: focus.answered,
        wire: focus.at - focus.sent,
        ...extra,
      }
      if (scenario !== 'focus') {
        await slowDown(cdp, true)
        if (scenario === 'direct')
          await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: 150,
            downloadThroughput: -1,
            uploadThroughput: -1,
          })
        const type = async (keys: string[]) => {
          for (const k of keys) {
            if (k === 'Backspace') await page.keyboard.press(k)
            else await cdp.send('Input.insertText', { text: k })
            await sleep(120)
          }
        }
        if (scenario === 'corrected') {
          await type([...'farpl'])
          await page.waitForFunction(
            () =>
              location.search.includes('farpl') &&
              !document.querySelector('main section[aria-busy=true]') &&
              !document.querySelector('main .poster-grid a'),
          )
          await rest(page)
          await type(['Backspace', 'Backspace', 'o', 'l'])
          await page
            .locator('main .poster-grid a[data-card-title]')
            .first()
            .waitFor()
          await rest(page)
          await ask('pointerdown', { kind: 'text', texts: [''] }, () =>
            press(
              page,
              cdp,
              page.getByRole('button', { name: 'Limpar a busca' }),
              'touch',
            ),
          )
          await box.focus()
        }
        await type([...'casa'])
        const enter = await ask(
          'keydown',
          { kind: 'list', text: 'casa', cards: lists.casa! },
          () => pressKey(page, 'Enter'),
        )
        Object.assign(row, {
          titles: enter.answered,
          posters: enter.ready,
          wrong: enter.wrong,
        })
        const link = page.locator(
          `main .poster-grid a[href$="/${lists.casa![0]}"]`,
        )
        const name = (await link.getAttribute('data-card-title'))!
        const opened = await ask(
          'pointerdown',
          { kind: 'sheet', name },
          async () => {
            await press(page, cdp, link, 'touch')
            await page
              .locator('dialog [data-sheet-body] article')
              .first()
              .waitFor()
          },
        )
        row.name = opened.answered
        row.article =
          (await page.evaluate(() => (window as any).articles.at(-1))) -
          opened.at
      }
      return { ...row, during: usage(running), troubles }
    } finally {
      await context.close()
    }
  }
  // ADDA DAAD, by pair within its own scenario too.
  const ORDER = ['AD', 'DA', 'DA', 'AD']
  const turns: Record<string, number> = {}
  const queue = [...plan]
  const until = Date.now() + Number(process.env.PAIRS_MS ?? 3_000_000)
  for (let i = 0; queue.length && Date.now() < until; i++) {
    const scenario = queue.shift()!
    const turn = (turns[scenario] = (turns[scenario] ?? from - 1) + 1)
    const rows: any[] = []
    for (const v of ORDER[turn % 4]! as Iterable<'A' | 'D'>) {
      try {
        rows.push(await launch(v, scenario))
      } catch (e) {
        rows.push({
          v,
          scenario,
          error: String((e as Error).message).slice(0, 200),
        })
      }
    }
    // Judged by the load and by failures alone, never by a time.
    const repeat = rows.some((r) => r.error || r.during > 50)
    if (repeat) {
      queue.push(scenario)
      turns[scenario]!--
    }
    for (const row of rows)
      appendFileSync(
        out,
        JSON.stringify({
          pair: `${scenario}-${turn}`,
          order: ORDER[turn % 4],
          i,
          repeat,
          ...row,
        }) + '\n',
      )
  }
})
