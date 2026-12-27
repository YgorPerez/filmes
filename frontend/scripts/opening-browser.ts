// How long the first film takes to show after Recomendar, in the real page (#4544, spec #4540), and how many
// Recomendações a visit makes the server compute. It is no test: nothing fails for being slow, and no suite runs it.
//
//   node frontend/scripts/opening-browser.ts --engine <checkout> --engine . [--rounds 20] [--films 20000]
//   node frontend/scripts/opening-browser.ts --visits --engine <checkout> --engine .
//
// Build each checkout before (`pnpm --filter frontend build`). Each gets its own server over the same made-up data
// (`opening-data.ts`), with the e2e's stand-in Google and no network (`opening-network.ts`), and Bruno presses the form as
// it opened. The versions take turns, and before each press his last Sessão goes and his Watchlist changes, so no list
// is left from the press before. The times are the page's own, from the click to the frame with the first film, the
// first card to swipe, apart from the engine's, which the server's log says. A row has one kind of list only: one made ready is never averaged
// with one computed. The server and Chrome share this machine, headless: a number compares versions, it does not predict
// the site.
//
// Runs on plain `node`, which reads TypeScript by itself.

import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import {
  chromium,
  devices,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
} from '@playwright/test'
import {
  changeTaste,
  header,
  inTurn,
  openVersion,
  timesRow,
  valueOf,
  varsOf,
  type Version,
} from './opening-data.ts'

const FRONTEND = join(import.meta.dirname, '..')
const WARM_UP_ROUNDS = 1
/** Two more Donos, for the visits at once. */
const MORE_PEOPLE = ['Caio', 'Dora']
const BRUNO = 'bruno@example.org'
const WINDOWS = {
  phone: devices['Pixel 7'],
  desktop: devices['Desktop Chrome'],
} as const
type WindowName = keyof typeof WINDOWS

// The servers

interface Started {
  readonly process: ChildProcess
  /** What it wrote, line by line. */
  readonly said: string[]
}

async function freePort() {
  const probe = createServer().listen(0)
  await once(probe, 'listening')
  const { port } = probe.address() as AddressInfo
  probe.close()
  await once(probe, 'close')
  return port
}

/** Whether `url` answers what it does when `isReady` before it is `late`. */
async function answered(
  url: string,
  isReady: (body: string) => boolean,
  late: () => boolean,
) {
  while (!late()) {
    // Not up yet: `late` says when that is a failure.
    const response = await fetch(url).catch(() => null)
    if (response && isReady(await response.text())) return true
    await sleep(100)
  }
  return false
}

/** A Node process that ends with this one, once `url` answers what it does
 * when `isReady`. */
async function start(
  cwd: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  url: string,
  isReady: (body: string) => boolean = () => true,
): Promise<Started> {
  const child = spawn(
    process.execPath,
    ['--import', join(FRONTEND, 'e2e/end-with-parent.ts'), ...args],
    {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    },
  )
  const said: string[] = []
  for (const output of [child.stdout, child.stderr])
    output.on('data', (data: Buffer) =>
      said.push(...String(data).split('\n').filter(Boolean)),
    )
  const until = Date.now() + 120_000
  const ready = await answered(
    url,
    isReady,
    () => child.exitCode !== null || Date.now() > until,
  )
  if (!ready) {
    child.kill('SIGKILL')
    throw new Error(`the server did not start: ${said.join('\n')}`)
  }
  return { process: child, said }
}

interface Site extends Version {
  readonly origin: string
  readonly server: Started
  /** Whoever is signed in, by e-mail and window. */
  readonly signedIn: Map<string, BrowserContext>
}

/** The built site of `checkout`, over a copy of the data of its own. */
async function startSite(
  checkout: string,
  films: number,
  google: string,
): Promise<Site> {
  const version = await openVersion(resolve(checkout), films, false)
  const { engine, module, folder } = version
  await inTurn(MORE_PEOPLE, async (name) => {
    const email = `${name.toLowerCase()}@example.org`
    valueOf(await engine.run(module.personCreate({ name, owner: true, email })))
  })
  const { FILMES_BANCO, FILMES_DADOS, ...vars } = varsOf(folder)
  const port = await freePort()
  const origin = `http://localhost:${port}`
  const server = await start(
    join(resolve(checkout), 'frontend'),
    [
      '--import',
      join(import.meta.dirname, 'opening-network.ts'),
      '.output/server/index.mjs',
    ],
    {
      ...vars,
      FILMES_DATABASE: FILMES_BANCO,
      DATA_REPO_PATH: FILMES_DADOS,
      AUTH_DATABASE_PATH: join(folder, 'auth.sqlite'),
      APP_ORIGIN: origin,
      PORT: String(port),
      GOOGLE_CLIENT_ID: 'synthetic',
      GOOGLE_CLIENT_SECRET: 'synthetic',
      GOOGLE_STUB_ORIGIN: google,
    },
    `${origin}/saude`,
    // Its warm-up would share the processor with the first press.
    (body) => !body.includes('aquecendo'),
  )
  return { ...version, origin, server, signedIn: new Map() }
}

/** What the server's log says of opens and preparations since `from`: an
 * engine from before #4541 says nothing. */
const openingsSince = ({ server }: Site, from: number) =>
  server.said.slice(from).flatMap((line) => {
    if (line.includes('engine: preparation: rate_limited'))
      return [{ kind: 'prepare', list: 'refused', ended: 'refused', ms: 0 }]
    const [, kind = '', list = '', ended = '', ms = ''] =
      /engine: (open|prepare) (\w+) (\w+) (\d+)ms:/u.exec(line) ?? []
    return kind ? [{ kind, list, ended, ms: Number(ms) }] : []
  })

// The page

/** When, in ms of the page's clock, she pressed Recomendar, the films of the
 * Cartaz were drawn and the first card to swipe was, which opens over it. */
interface Seen {
  readonly pressed: number
  readonly billboard: number
  readonly card: number
}
type SeenWindow = typeof window & { seenFilms: () => Seen | null }

/** Notes in the page what `Seen` says. */
function watchPress() {
  const seen = { pressed: 0, billboard: 0, card: 0 }
  const marks = {
    billboard: 'h3[id^="filme-tt"]',
    card: '[aria-label="Mais sobre o título"]',
  }
  const waiting = new Set(Object.keys(marks) as (keyof typeof marks)[])
  ;(window as SeenWindow).seenFilms = () =>
    seen.billboard && seen.card ? seen : null
  document.addEventListener(
    'click',
    ({ target }) => {
      const button = target instanceof Element && target.closest('button')
      if (button && button.textContent.trim() === 'Recomendar')
        seen.pressed = performance.now()
    },
    true,
  )
  new MutationObserver(() => {
    if (!seen.pressed) return
    for (const mark of waiting) {
      if (!document.querySelector(marks[mark])) continue
      waiting.delete(mark)
      // After the frame it is drawn in.
      requestAnimationFrame(() =>
        setTimeout(() => (seen[mark] = performance.now()), 0),
      )
    }
  }).observe(document, { childList: true, subtree: true })
}

/** Signs `email` in, past the sign-up step, in a window of that size. */
async function signIn(
  browser: Browser,
  { origin, signedIn }: Site,
  email: string,
  size: WindowName,
) {
  const key = `${email} ${size}`
  const known = signedIn.get(key)
  if (known) return known
  const context = await browser.newContext({
    ...WINDOWS[size],
    baseURL: origin,
  })
  const page = await context.newPage()
  await page.goto('/entrar')
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.waitForURL(
    (url) => url.origin === origin && !url.pathname.startsWith('/auth/'),
  )
  if (new URL(page.url()).pathname === '/aceite') {
    await page.waitForLoadState('networkidle')
    await page.getByRole('checkbox', { name: 'Tenho 18 anos' }).check()
    await page.getByRole('checkbox', { name: /Li e aceito os Termos/u }).check()
    await page.getByRole('radio', { name: /^Perfil público/u }).check()
    await page.getByRole('button', { name: 'Continuar' }).click()
    await page.waitForURL((url) => url.pathname !== '/aceite')
  }
  await page.close()
  signedIn.set(key, context)
  return context
}

/** Presses once and skips the practice card, which only a first swipe has;
 * from then on the page notes what `Seen` says. */
async function pastPractice(site: Site, context: BrowserContext) {
  const { page } = await openForm(context)
  await recommendButton(page).click()
  await page.getByRole('button', { name: 'Pular', exact: true }).click()
  await page.getByRole('button', { name: 'Como votar' }).waitFor()
  await leaveSession(site, page)
  await context.addInitScript(watchPress)
}

/** Counts the requests of the form `context` sends until `stop`, which gives
 * how many: before the press, each is a preparation. */
function countSent(context: BrowserContext) {
  let sent = 0
  const count = (request: Request) => {
    // The form's live count sends the same fields without the sentence.
    if (request.postData()?.includes('"request"')) sent += 1
  }
  context.on('request', count)
  return {
    stop: () => {
      context.off('request', count)
      return sent
    },
  }
}

const recommendButton = (page: Page) =>
  page
    .locator('[data-action-bar]')
    .getByRole('button', { name: 'Recomendar', exact: true })

/** O que assistir?, loaded and answering. */
async function openForm(context: BrowserContext) {
  const page = await context.newPage()
  await page.goto('/sessoes/nova', { waitUntil: 'load' })
  const loaded = Date.now()
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-action-bar] button')
    return (
      button !== null &&
      !button.closest('form[inert]') &&
      Object.keys(button).some((key) => key.startsWith('__reactProps$'))
    )
  })
  return { page, loaded }
}

/** Closes the Cartaz `page` is on, and deletes its Sessão: with one open,
 * the form would ask about it first. */
async function leaveSession({ engine, module }: Site, page: Page) {
  const session = new URL(page.url()).pathname.split('/').at(-1)!
  await page.close()
  valueOf(
    await engine.run(module.deleteSession({ session, mode: 'erase' }), {
      owner: 'bruno',
    }),
  )
}

// The time from the press to the first film

/** When she presses, in ms after the page loaded, and whether his
 * Watchlist changes just before. The one seen in production came after 1.3 s. */
const PRESSES = [
  { name: 'at once', after: 0, changed: false },
  { name: 'after 0.8 s', after: 800, changed: false },
  { name: 'after 1.3 s', after: 1300, changed: false },
  { name: 'after 3 s', after: 3000, changed: false },
  { name: 'after 3 s, his Watchlist just changed', after: 3000, changed: true },
]
type Press = (typeof PRESSES)[number]

/** The times the page noted, in ms from the click. */
async function timesOf(page: Page) {
  const seen = await page.waitForFunction(() =>
    (window as SeenWindow).seenFilms(),
  )
  const { pressed, billboard, card } = (await seen.jsonValue())!
  return {
    'to the first film': card - pressed,
    'to the Cartaz under it': billboard - pressed,
  }
}

/** One press: how the list came, and the times from the click. */
async function press(site: Site, context: BrowserContext, how: Press) {
  await changeTaste(site)
  const sent = countSent(context)
  const { page, loaded } = await openForm(context)
  await sleep(Math.max(0, loaded + how.after - Date.now()))
  if (how.changed) await changeTaste(site)
  const from = site.server.said.length
  const prepared = sent.stop() > 0
  await recommendButton(page).click()
  const times = await timesOf(page)
  const opens = openingsSince(site, from).filter(({ kind }) => kind === 'open')
  await leaveSession(site, page)
  // What the page asked last still runs on the server.
  await sleep(300)
  // An engine from before #4541 does not say how the list came: what the
  // page sent before the press tells the two apart.
  const unsaid = prepared ? 'a preparation sent' : 'no preparation sent'
  return {
    list: opens.map(({ list }) => list).join() || unsaid,
    times: [
      ...Object.entries(times),
      ...opens.map(({ ms }) => ['of it, the engine', ms] as const),
    ],
  }
}

/** Presses in every window and way, the versions taking turns, and gives
 * the table. */
async function measurePresses(
  browser: Browser,
  sites: readonly Site[],
  rounds: number,
) {
  const rows = new Map<string, { labels: string[]; ms: number[] }>()
  const keep = (labels: string[], ms: number) => {
    const key = labels.join('\0')
    const row = rows.get(key) ?? { labels, ms: [] }
    row.ms.push(ms)
    rows.set(key, row)
  }
  const windows = Object.keys(WINDOWS) as WindowName[]
  await inTurn(
    sites.flatMap((site) => windows.map((size) => ({ site, size }))),
    async ({ site, size }) =>
      pastPractice(site, await signIn(browser, site, BRUNO, size)),
  )
  const turns = Array.from({ length: WARM_UP_ROUNDS + rounds }, (_, round) =>
    windows.flatMap((size) =>
      PRESSES.flatMap((how) =>
        (round % 2 === 0 ? sites : sites.toReversed()).map((site) => ({
          round,
          size,
          how,
          site,
        })),
      ),
    ),
  ).flat()
  await inTurn(turns, async ({ round, size, how, site }) => {
    const context = await signIn(browser, site, BRUNO, size)
    const { list, times } = await press(site, context, how)
    if (round >= WARM_UP_ROUNDS)
      for (const [time, ms] of times)
        keep([size, how.name, site.name, list, time], ms)
  })
  return [
    ...header(['window', 'press', 'version', 'list', 'time']),
    ...[...rows.values()]
      .toSorted((a, b) => (a.labels.join() < b.labels.join() ? -1 : 1))
      .map(({ labels, ms }) => timesRow(labels, ms)),
  ].join('\n')
}

// What a visit makes the server compute

/** Changes the kind of the request, from film to Série and back. */
const changeKind = (page: Page, turn: number) =>
  page
    .getByRole('radiogroup', { name: 'O que vai ser?' })
    .getByRole('radio', { name: turn % 2 === 0 ? 'Série' : 'Filme' })
    .check()

type Visit = (context: (email: string) => Promise<BrowserContext>) => Promise<{
  readonly pages: readonly Page[]
}>

const REST_MS = 5000

/** One visit that changes the request four times, `rest` ms apart. */
const changing =
  (rest: number): Visit =>
  async (context) => {
    const { page } = await openForm(await context(BRUNO))
    await inTurn([0, 1, 2, 3], async (turn) => {
      await sleep(rest)
      await changeKind(page, turn)
    })
    await sleep(REST_MS)
    return { pages: [page] }
  }

const together =
  (...emails: string[]): Visit =>
  async (context) => {
    const contexts = await Promise.all([...new Set(emails)].map(context))
    const opened = await Promise.all(
      emails.map((email) =>
        openForm(contexts[[...new Set(emails)].indexOf(email)]!),
      ),
    )
    await sleep(REST_MS)
    return { pages: opened.map(({ page }) => page) }
  }

const VISITS: Readonly<Record<string, Visit>> = {
  'the form untouched': together(BRUNO),
  'four changes, 0.4 s apart': changing(400),
  'four changes, 4 s apart': changing(4000),
  'three tabs of one person': together(BRUNO, BRUNO, BRUNO),
  'four people at once': together(
    BRUNO,
    'vera@example.org',
    ...MORE_PEOPLE.map((name) => `${name.toLowerCase()}@example.org`),
  ),
}

/** How many of `openings` are of each kind; a refused one, which has no list,
 * is counted by its own line. */
const tally = (openings: ReturnType<typeof openingsSince>) => {
  const how = openings
    .filter(({ list, ended }) => list !== 'none' || ended === 'interrupted')
    .map(({ list, ended }) => (ended === 'interrupted' ? 'given up' : list))
  return [...new Set(how)]
    .map((one) => `${how.filter((other) => other === one).length} ${one}`)
    .join(', ')
}

/** What each visit asked of the server, and what that computed. */
async function countVisits(
  browser: Browser,
  sites: readonly Site[],
  rounds: number,
) {
  const rows: string[] = []
  const turns = Object.entries(VISITS).flatMap(([name, visit]) =>
    sites.flatMap((site) =>
      Array.from({ length: rounds }, () => ({ name, visit, site })),
    ),
  )
  await inTurn(turns, async ({ name, visit, site }) => {
    await changeTaste(site)
    const contexts = new Map<BrowserContext, ReturnType<typeof countSent>>()
    const from = site.server.said.length
    const { pages } = await visit(async (email) => {
      const context = await signIn(browser, site, email, 'desktop')
      if (!contexts.has(context)) contexts.set(context, countSent(context))
      return context
    })
    const asked = [...contexts.values()].reduce(
      (sum, sent) => sum + sent.stop(),
      0,
    )
    const said = tally(openingsSince(site, from))
    rows.push(`| ${name} | ${site.name} | ${asked} | ${said || 'not said'} |`)
    await Promise.all(pages.map((page) => page.close()))
    await sleep(500)
  })
  return [
    '| visit | version | preparations asked | what the log says of them |',
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n')
}

// The run

async function main() {
  const { values } = parseArgs({
    options: {
      engine: { type: 'string', multiple: true, default: ['.'] },
      films: { type: 'string', default: '20000' },
      rounds: { type: 'string' },
      visits: { type: 'boolean', default: false },
    },
  })
  // With either, the server skips the stop it has in production.
  delete process.env.CI
  delete process.env.TEST
  const port = await freePort()
  const google = `http://localhost:${port}`
  const stop: (() => Promise<void> | void)[] = []
  try {
    const standIn = await start(
      FRONTEND,
      ['e2e/fake-google.ts'],
      { PORT: String(port) },
      google,
    )
    stop.push(() => void standIn.process.kill('SIGKILL'))
    const sites: Site[] = []
    await inTurn(values.engine, async (checkout) => {
      const site = await startSite(checkout, Number(values.films), google)
      sites.push(site)
      stop.push(async () => {
        site.server.process.kill('SIGKILL')
        await site.engine.dispose()
        rmSync(site.folder, { recursive: true, force: true })
      })
    })
    const browser = await chromium.launch({ channel: 'chrome' })
    stop.push(() => browser.close())
    console.log(
      `Node ${process.version}, Chrome ${browser.version()}, headless; the fixture and ${values.films} made-up films.\n`,
    )
    console.log(
      values.visits
        ? await countVisits(browser, sites, Number(values.rounds ?? 3))
        : await measurePresses(browser, sites, Number(values.rounds ?? 20)),
    )
  } finally {
    await inTurn(stop.toReversed(), async (end) => end())
  }
}

if (import.meta.main) await main()
