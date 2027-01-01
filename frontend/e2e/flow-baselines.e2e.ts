// The settings, the player, the profiles and the votes of the site: what a
// late or a hurried answer never does (#4443, #4449, #4452), and the timings
// of their commands (#4446 too), which opt in with E2E_FLOW_LAUNCHES.

import { setTimeout as sleep } from 'node:timers/promises'
import { recommendSession } from '@filmes/engine'
import type { Locator, Page } from '@playwright/test'
import {
  firstTouchPair,
  profileMenuMotion,
  type TouchArm,
} from '../scripts/flow-timing'
import { measureGesture } from './vote-gestures'
import { gestures, verifyGesture } from '../scripts/phone-timing/gestures'
import { seenOf } from './frame-probe'
import { placeOf, type Input } from './command-launch'
import { benchmarkIndex, openLaunch } from './flow-launch'
import {
  playerLook,
  profileLook,
  settingsLook,
  voteLook,
  type PlayerLook,
  type ProfileLook,
  type SettingsLook,
  type VoteLook,
} from './flow-looks'
import { keepPositionsInPage } from './playback-support'
import { START } from './playback-steps'
import {
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  openFaces,
  ownCasa,
  ownOwner,
  ownPerson,
  pastTutorial,
  reactHydrated,
  roomForOpenSessions,
  sessionLinkOn,
  tab,
  test,
} from './support'
import {
  armVotes,
  checkDeck,
  deck,
  voteEvents,
  votePoint,
  voteIds,
} from './vote-touch'
import {
  voteClock,
  voteDue,
  voteFailure,
  voteTimes,
  type VoteClock,
  type VoteReason,
} from '../scripts/vote-timing'
import { writePack } from './phone-pack'
import { inputsOf, launchContext, timingStage } from './timing-launch'

test.beforeAll(() => roomForOpenSessions(200))

const NEXT = 'Reproduzir o próximo episódio automaticamente'
const SKIP = 'Pular aberturas e resumos automaticamente'
const THEME = 'Tema no celular e na web'
const SAVED = 'Preferências salvas.'

const switchOf = (page: Page, name: string) =>
  page.getByRole('checkbox', { name })
const isSave = (request: { method(): string; url(): string }) =>
  request.method() === 'POST' && request.url().includes('/_serverFn/')

/** A Session of its own with a link: the deck of `guest`, past the
 * tutorial, which is hers alone and kept in her file. */
async function voteDeck(page: Page, host: { person: string }, guest: string) {
  const { person } = await ownPerson(guest, host.person)
  const { session } = await engineRun((engine) =>
    engine.run(
      recommendSession({ attendees: [host.person, person], count: 10 }),
      { owner: host.person },
    ),
  )
  await page.goto(`/sessoes/${session.id}`)
  const link = new URL(await sessionLinkOn(page))
  link.pathname = '/participar/votar'
  link.searchParams.set('presente', person)
  await page.goto(link.href)
  // A fresh participant skips once. Opening the timed tab before the save
  // can replace its first card with the tutorial during hydration (#4846).
  const saved = page.waitForResponse((response) => isSave(response.request()))
  expect(await pastTutorial(page)).toBe(true)
  expect((await saved).ok()).toBe(true)
  return link
}

test.describe('a slow or a hurried answer', () => {
  test.use({ serviceWorkers: 'block' })

  test('a save that takes long shows it, and the last of three quick changes is the one kept', async ({
    page,
  }) => {
    const { email } = await ownOwner('Ajuste')
    await loginAs(page, email)
    await page.goto('/reproducao')
    const box = switchOf(page, SKIP)
    await reactHydrated(box)
    const was = await box.isChecked()
    const gate = Promise.withResolvers<void>()
    await page.route('**/_serverFn/**', async (route) => {
      if (isSave(route.request())) await gate.promise
      await route.continue()
    })
    await box.click()
    await expect(box).toBeChecked({ checked: !was })
    await expect(page.getByText('Salvando…')).toBeVisible()
    await box.click()
    await box.click()
    gate.resolve()
    await expect(page.getByText(SAVED)).toBeVisible()
    await page.reload()
    await expect(box).toBeChecked({ checked: !was })
  })

  test('a save says so before the page is read again, and what she chose is there as she comes back', async ({
    page,
  }) => {
    const { email } = await ownOwner('Volta')
    await loginAs(page, email)
    await page.goto('/reproducao')
    const box = switchOf(page, SKIP)
    await reactHydrated(box)
    const was = await box.isChecked()
    const gate = Promise.withResolvers<void>()
    await page.route('**/_serverFn/**', async (route) => {
      if (!isSave(route.request())) await gate.promise
      await route.continue()
    })
    await box.click()
    await expect(page.getByText(SAVED)).toBeVisible()
    // She leaves with the page still being read.
    await page.locator('main a[href="/voce/ajustes"]').first().click()
    gate.resolve()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ajustes' }),
    ).toBeVisible()
    await page.locator('main a[href="/reproducao"]').first().click()
    await expect(box).toBeChecked({ checked: !was })
  })

  for (const { screen, path, saved, choose, kept } of [
    {
      screen: 'Reprodução',
      path: '/reproducao',
      saved: SAVED,
      choose: (page: Page) =>
        page.locator('select[name=qualidade]').selectOption('720'),
      kept: (page: Page) =>
        expect(page.locator('select[name=qualidade]')).toHaveValue('720'),
    },
    {
      screen: 'Editar perfil',
      path: '/voce/perfil',
      saved: SAVED,
      choose: (page: Page) => page.getByLabel(THEME).selectOption('dark'),
      kept: (page: Page) => expect(page.getByLabel(THEME)).toHaveValue('dark'),
    },
    {
      screen: 'the Avatar',
      path: '/voce/perfil',
      saved: 'Avatar salvo.',
      choose: async (page: Page) => {
        await page.getByText('Trocar avatar').click()
        await page.getByText('Raposa', { exact: true }).click()
      },
      kept: (page: Page) =>
        expect(page.getByRole('radio', { name: 'Raposa' })).toBeChecked(),
    },
  ])
    test(`${screen} keeps what was saved when the page fails to be read again`, async ({
      page,
    }) => {
      const { email } = await ownOwner('Falha')
      await loginAs(page, email)
      await page.goto(path)
      await reactHydrated(page.locator('main form').first())
      let refused = 0
      await page.route('**/_serverFn/**', async (route) => {
        if (isSave(route.request())) return route.continue()
        refused++
        await route.abort()
      })
      await choose(page)
      await expect(page.getByText(saved)).toBeVisible()
      // The read and its second try.
      await expect.poll(() => refused).toBeGreaterThan(1)
      await sleep(500)
      await expect(page.getByText(saved)).toBeVisible()
      await kept(page)
      await page.unroute('**/_serverFn/**')
      await page.reload()
      if (saved !== SAVED) await page.getByText('Trocar avatar').click()
      await kept(page)
    })

  test('a choice made after coming back keeps the one whose save has no answer yet', async ({
    page,
  }) => {
    const { email } = await ownOwner('Pendente')
    await loginAs(page, email)
    await page.goto('/reproducao')
    const picture = page.locator('select[name=qualidade]')
    const box = switchOf(page, SKIP)
    await reactHydrated(box)
    const was = await box.isChecked()
    const gate = Promise.withResolvers<void>()
    await page.route('**/_serverFn/**', async (route) => {
      if (isSave(route.request())) await gate.promise
      await route.continue()
    })
    await picture.selectOption('720')
    await expect(page.getByText('Salvando…')).toBeVisible()
    await page.locator('main a[href="/voce/ajustes"]').first().click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ajustes' }),
    ).toBeVisible()
    await page.locator('main a[href="/reproducao"]').first().click()
    // The page waits a while for the answer, and opens without it.
    await expect(picture).toHaveValue('720', { timeout: 10_000 })
    await box.click()
    gate.resolve()
    await expect(page.getByText(SAVED)).toBeVisible()
    await page.reload()
    await expect(picture).toHaveValue('720')
    await expect(box).toBeChecked({ checked: !was })
  })

  test('two faces pressed in a row open one profile, the same everywhere', async ({
    page,
  }) => {
    const { bruno, iara, teo } = await ownCasa()
    await loginAs(page, bruno.email)
    const menu = await openFaces(page)
    const face = (name: string) =>
      menu.getByRole('button', { name: new RegExp(`^${name}`, 'u') })
    await expect(face(iara.name)).toBeVisible()
    const gate = Promise.withResolvers<void>()
    await page.route('**/*', async (route) => {
      if (route.request().method() === 'POST') await gate.promise
      await route.continue()
    })
    await face(teo.name).click()
    await expect(face(teo.name)).toHaveAttribute('aria-busy', 'true')
    await face(iara.name).click()
    gate.resolve()
    const root = page.locator('html')
    await expect(root).toHaveAttribute('data-profile', teo.person)
    await tab(page, 'Você').click()
    await expect(
      page.getByRole('heading', { level: 1, name: teo.name }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', {
        name: `Perfil de ${teo.name}, trocar perfil`,
      }),
    ).toBeVisible()
  })

  test('two quick votes bring up the poster already waiting on a phone @layout', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 840 })
    const gate = Promise.withResolvers<void>()
    const asked: string[] = []
    let held: string | undefined
    await page.route('https://image.tmdb.org/**', async (route) => {
      const file = new URL(route.request().url()).pathname.split('/').at(-1)!
      if (held) asked.push(file)
      if (file === held) await gate.promise
      await route.fulfill({ path: 'src/ui/fixture-posters/tt9000101.svg' })
    })
    const host = await ownOwner('Cartazes')
    await loginAs(page, host.email)
    const link = await voteDeck(page, host, 'Cartaz')
    const dialog = page.locator('dialog[open]')
    const ahead = dialog.locator('img[fetchpriority=low]')
    const front = dialog.locator('article:not([aria-hidden]) img')
    const behind = dialog.locator('article[aria-hidden] img')
    const loaded = async (image: Locator) => {
      await expect
        .poll(() =>
          image.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
        )
        .toBe(true)
      return image.evaluate((img: HTMLImageElement) => img.currentSrc)
    }
    const first = (await loaded(front)).split('/').at(-1)!
    const second = (await loaded(behind)).split('/').at(-1)!
    await expect(ahead).toHaveCount(0)
    try {
      await page.goto('about:blank')
      await page.setViewportSize({ width: 390, height: 840 })
      held = second
      await page.goto(link.href, { waitUntil: 'domcontentloaded' })
      expect(await pastTutorial(page)).toBe(false)
      await reactHydrated(voteButton(page, 'Topo'))
      await loaded(front)
      await expect.poll(() => asked.includes(second)).toBe(true)
      await expect(ahead).toHaveCount(0)
      expect(new Set(asked)).toEqual(new Set([first, second]))
    } finally {
      gate.resolve()
    }
    await loaded(behind)
    const poster = await loaded(ahead)
    await expect(ahead).toBeHidden()
    expect(asked).toContain(poster.split('/').at(-1))
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowUp')
    await expect(front).toHaveJSProperty('currentSrc', poster)
  })

  test('hurried votes go one to each title, once, while the server is late', async ({
    page,
  }) => {
    const host = await ownOwner('Pressa')
    await loginAs(page, host.email)
    await voteDeck(page, host, 'Voto')
    const card = page.locator('dialog article:not([aria-hidden]) h2')
    const gate = Promise.withResolvers<void>()
    const sent: string[] = []
    await page.route('**/_serverFn/**', async (route) => {
      if (isSave(route.request())) {
        sent.push(route.request().postData() ?? '')
        await gate.promise
      }
      await route.continue()
    })
    const titles = [await card.textContent()]
    await page.keyboard.press('ArrowLeft')
    await expect(page.getByText(/^Título 2 de/u).first()).toBeVisible()
    titles.push(await card.textContent())
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowRight')
    await expect(page.getByText(/^Título 4 de/u).first()).toBeVisible()
    titles.push(await card.textContent())
    expect(new Set(titles).size).toBe(3)
    gate.resolve()
    // The two nãos, each on its own title; a sim waits for the end.
    await expect.poll(() => sent.length).toBe(2)
    const films = sent.map((body) => /tt\d+/u.exec(body)?.[0])
    expect(new Set(films).size).toBe(2)
    await expect(card).toHaveText(titles[2]!)
  })
})

// The timings: E2E_FLOW_LAUNCHES launches of each input, one JSON line per
// command in E2E_FLOW_OUT. `docs/research/2026-12-28-web-flow-baselines.md`
// has the procedure.
const launches = Number(process.env.E2E_FLOW_LAUNCHES ?? 0)
const out = process.env.E2E_FLOW_OUT ?? 'test-results/flow-baselines.jsonl'
const traced = process.env.E2E_FLOW_TRACE === '1'
/** The most a page takes to answer its first command, on a phone's profile. */
const LOAD_MS = 40_000
/** From one quick command to the next. */
const QUICK_MS = 120

/** What the launches of `flow` share on the profile of this project. */
async function timing(login: Page, flow: string, baseURL: string) {
  const info = test.info()
  const painter = await login.context().newPage()
  const stage = await timingStage({ painter, login, info, baseURL })
  const { chrome: browser, project } = stage
  const speed = await benchmarkIndex(await browser.newPage())
  return {
    origin: stage.origin,
    shared: async (by: Input) => ({
      browser,
      // Her login as it is by now.
      context: launchContext(
        info.project.use,
        await login.context().storageState(),
      ),
      line: {
        flow,
        project,
        build: process.env.E2E_FLOW_BUILD ?? 'base',
        round: process.env.E2E_FLOW_ROUND ?? '1',
        speed,
      },
      by,
      traced,
      out,
    }),
    /** Runs `launch` for each turn of each input. */
    async each(launch: (by: Input, turn: number) => Promise<void>) {
      for (let turn = 0; turn < launches; turn++)
        for (const by of inputsOf(project === 'mobile')) await launch(by, turn)
    },
    [Symbol.asyncDispose]: () => stage[Symbol.asyncDispose](),
  }
}
export type Timing = Awaited<ReturnType<typeof timing>>

const settingsRun = async (times: Timing, by: Input) =>
  openLaunch({
    ...(await times.shared(by)),
    reader: settingsLook,
    rests: (now: SettingsLook, before: SettingsLook) =>
      !now.busy &&
      now.status !== 'Salvando…' &&
      now.page === before.page &&
      now.moving === before.moving,
    arg: [NEXT, SKIP],
  })
type SettingsRun = Awaited<ReturnType<typeof settingsRun>>

/** The switch `i` turns, and what she chose is saved. */
const toggled = (i: 0 | 1) => (before: SettingsLook) => ({
  taken: (now: SettingsLook) =>
    now.on[i] !== before.on[i] && now.drawn[i] !== before.drawn[i],
  landed: (now: SettingsLook) =>
    before.whole &&
    now.whole &&
    now.on[i] !== before.on[i] &&
    now.status === SAVED,
})

/** The page called `title` opens, and is `whole`. */
const settingsOpen =
  (title: string, whole: (now: SettingsLook) => boolean = () => true) =>
  (before: SettingsLook) => ({
    taken: (now: SettingsLook) => now.busy || now.page !== before.page,
    landed: (now: SettingsLook) =>
      now.page === title && !now.busy && whole(now),
  })

async function flip(run: SettingsRun, name: string) {
  const box = switchOf(run.page, name)
  if (run.by !== 'keyboard') return run.pressOn(box)
  await box.focus()
  await run.key('Space')
}

async function flipAndSave(run: SettingsRun, name: string, i: 0 | 1) {
  await run.bring(switchOf(run.page, name))
  const answer = await run.command('switch', toggled(i), () => flip(run, name))
  if (answer) run.note('save', { saved: await run.saved(answer.at) })
}

async function changeQuality(run: SettingsRun) {
  const select = run.page.locator('select[name=qualidade]')
  for (const key of ['ArrowDown', 'ArrowUp']) {
    await run.bring(select)
    await select.focus()
    await run.command(
      'quality',
      ({ quality }) => ({
        taken: (now) => now.quality !== quality,
        landed: (now) => now.quality !== quality && now.status === SAVED,
      }),
      () => run.key(key),
    )
  }
}

const showsSwitches =
  (expected: boolean[]) =>
  ({ whole, on }: SettingsLook) =>
    whole && on[0] === expected[0] && on[1] === expected[1]

const settingsReopen = (was: boolean[]) =>
  settingsOpen('Reprodução', showsSwitches(was.map((value) => !value)))

test('reopening playback needs both visible switches with explicit values', async ({
  page,
}) => {
  const { email } = await ownOwner('Preferencia')
  await loginAs(page, email)
  await page.goto('/reproducao')
  await reactHydrated(switchOf(page, NEXT))
  const read = () =>
    page.evaluate<SettingsLook>(
      `(${String(settingsLook)})(${JSON.stringify([NEXT, SKIP])})()`,
    )
  const before = await read()
  expect(before.on).toEqual([true, false])
  const reopen = settingsReopen(before.on)({ ...before, page: 'Ajustes' })
  const next = switchOf(page, NEXT)
  const skip = switchOf(page, SKIP)
  await skip.evaluate((box) => box.removeAttribute('aria-checked'))
  expect(showsSwitches(before.on)(await read())).toBe(false)
  await next.evaluate((box) => box.setAttribute('aria-checked', 'false'))
  await skip.evaluate((box) => box.setAttribute('aria-checked', 'true'))
  expect(reopen.landed(await read())).toBe(true)
  await next.evaluate((box) => box.setAttribute('aria-checked', 'mixed'))
  expect(reopen.landed(await read())).toBe(false)
  await next.evaluate((box) => box.removeAttribute('aria-checked'))
  expect(reopen.landed(await read())).toBe(false)
  await next.evaluate((box) => {
    box.setAttribute('aria-checked', 'false')
    box.setAttribute('style', 'opacity: 0')
  })
  expect(reopen.landed(await read())).toBe(false)
  await next.evaluate((box) => box.remove())
  const missing = await read()
  expect(reopen.taken(missing)).toBe(true)
  expect(reopen.landed(missing)).toBe(false)
  expect(showsSwitches([false, true])(missing)).toBe(false)
  expect(toggled(0)(before).landed({ ...missing, status: SAVED })).toBe(false)
})

export async function settingsLaunch(times: Timing, by: Input) {
  const run = await settingsRun(times, by)
  const { page } = run
  await run.open(`${times.origin}/reproducao`, switchOf(page, NEXT))
  const ready = (now: SettingsLook) =>
    now.page === 'Reprodução' && !now.busy && now.whole
  await run.ready(ready)
  const initial = await run.look()
  if (!ready(initial))
    throw new Error('Playback switches unavailable after settling')
  const was = initial.on
  await flipAndSave(run, NEXT, 0)
  await flipAndSave(run, SKIP, 1)
  if (by === 'keyboard') await changeQuality(run)
  const back = page.locator('main a[href="/voce/ajustes"]').first()
  await run.bring(back)
  await run.command('leave', settingsOpen('Ajustes'), () => run.pressOn(back))
  // What she changed is what she finds.
  const again = page.locator('main a[href="/reproducao"]').first()
  await run.bring(again)
  await run.command('reopen', settingsReopen(was), () => run.pressOn(again))
  await run.bring(switchOf(page, NEXT))
  await run.commands(
    (now) => [
      { name: 'switch, quick', wanted: toggled(0)(now) },
      { name: 'switch, quick', wanted: toggled(1)(now) },
    ],
    async () => {
      await flip(run, NEXT)
      await sleep(QUICK_MS)
      await flip(run, SKIP)
    },
  )
  run.note('restored', { ok: showsSwitches(was)(await run.look()) })
  await run.close()
}

/** Two minutes of film: the first 57 s come at once, and after them the
 * connection is slower than the film. */
const slowFilm = (page: Page) =>
  page.addInitScript(() => {
    const request = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const answer = await request(input, init)
      if (typeof input !== 'string' || !input.endsWith('/resolver'))
        return answer
      const text = await answer.text()
      return new Response(
        text.replaceAll(
          /fixture(?:-96)?\.webm/gu,
          'dialogue-front.webm?rate=400',
        ),
        answer,
      )
    }
  })

const playerRun = async (times: Timing, by: Input) =>
  openLaunch({
    ...(await times.shared(by)),
    reader: playerLook,
    rests: (now: PlayerLook, before: PlayerLook) =>
      now.moving === before.moving,
    arg: undefined,
    before: async (page) => {
      await keepPositionsInPage(page)
      await slowFilm(page)
    },
  })
type PlayerRun = Awaited<ReturnType<typeof playerRun>>

const frameOf = (page: Page) => page.locator('[data-player]')

/** A place of the picture with no control on it. */
async function pictureOf(page: Page) {
  const box = (await frameOf(page).boundingBox())!
  return [box.x + box.width / 2, box.y + box.height * 0.22] as const
}

const controlsFade = (run: PlayerRun) =>
  run.until((now) => now.opacity === 0, 20_000)

const controlsShow = () => ({
  taken: (now: PlayerLook) => now.opacity > 0.05,
  landed: (now: PlayerLook) => now.opacity > 0.99,
})

/** What brings the controls back. */
async function wake(run: PlayerRun) {
  if (run.by === 'keyboard') return run.key('Shift')
  const [x, y] = await pictureOf(run.page)
  if (run.by === 'touch') return run.pressAt(x, y)
  await run.page.mouse.move(x, y)
  return run.page.mouse.move(x + 20, y + 5, { steps: 2 })
}

const controlOf = (page: Page, name: RegExp) =>
  page
    .locator('[data-controls-content]')
    .getByRole('button', { name })
    .filter({ visible: true })
    .first()

/** Pauses the film or lets it go on. */
function toggle(run: PlayerRun, name: string, paused: boolean) {
  const says = paused ? 'Reproduzir' : 'Pausar'
  return run.command(
    name,
    (before) => ({
      taken: (now) => now.says === says,
      landed: (now) =>
        now.says === says &&
        now.paused === paused &&
        (paused || now.time > before.time || now.data < 3),
    }),
    () =>
      run.by === 'keyboard'
        ? run.key('k')
        : run.pressOn(controlOf(run.page, /^(?:Reproduzir|Pausar)/u)),
  )
}

/** Goes `by` seconds ahead, or back. */
function jump(run: PlayerRun, name: string, by: number) {
  const [key, button] =
    by > 0 ? (['l', /^Avançar/u] as const) : (['j', /^Retroceder/u] as const)
  return run.command(
    name,
    ({ clock, time }) => ({
      taken: (now) => Math.abs(now.clock - clock - by) <= 2,
      landed: (now) =>
        Math.abs(now.time - time - by) <= 3 && !now.seeking && now.data > 2,
    }),
    () =>
      run.by === 'keyboard'
        ? run.key(key)
        : run.pressOn(controlOf(run.page, button)),
  )
}

async function hideAndShow(run: PlayerRun) {
  const [x, y] = await pictureOf(run.page)
  await run.command(
    'hide',
    () => ({
      taken: (now) => now.opacity < 0.95,
      landed: (now) => now.opacity === 0,
    }),
    () => run.pressAt(x, y),
  )
  await run.command('show', controlsShow, () => wake(run))
}

/** Past what the connection has: the film stops to wait. */
async function leap(run: PlayerRun) {
  const { duration, track } = await frameOf(run.page).evaluate((node) => {
    const box = node
      .querySelector('[role=slider][aria-label=Buscar]')!
      .parentElement!.getBoundingClientRect()
    return {
      duration: node.querySelector('video')!.duration,
      track: { x: box.x, y: box.y + box.height / 2, width: box.width },
    }
  })
  const target = duration * 0.6
  const seek = await run.command(
    'leap',
    () => ({
      taken: (now) => Math.abs(now.bar - target / duration) < 0.03,
      landed: (now) =>
        Math.abs(now.time - target) < 3 && (now.waiting || now.data > 2),
    }),
    () =>
      run.by === 'keyboard'
        ? run.key('6')
        : run.pressAt(track.x + (track.width * target) / duration, track.y),
  )
  // Keep the timing report even when the seek never reaches its target.
  expect.soft(seek?.landed).toEqual(expect.any(Number))
  await run.until((now) => now.waiting, 10_000)
}

export async function playerLaunch(times: Timing, by: Input) {
  const run = await playerRun(times, by)
  const { page } = run
  const start = page.getByRole('button', { name: START })
  await run.open(`${times.origin}/filme/tt9000101`, start)
  await run.bring(start)
  await run.ready((now) => !now.open)
  await run.command(
    'start',
    () => ({
      taken: (now) => now.open,
      landed: (now) => now.time > 0 && now.data > 2,
    }),
    () => run.pressOn(start),
  )
  if (by === 'keyboard') await frameOf(page).focus()
  await controlsFade(run)
  await run.command(
    'show',
    controlsShow,
    () => wake(run),
    by === 'pointer' ? 'pointermove' : undefined,
  )
  await toggle(run, 'pause', true)
  await toggle(run, 'resume', false)
  await jump(run, 'forward', 10)
  await jump(run, 'forward', 10)
  await jump(run, 'back', -10)
  if (by === 'touch') await hideAndShow(run)
  const controls = page.locator('[data-controls-content]')
  if (by === 'touch')
    await controls.evaluate((node) => {
      const observer = new MutationObserver(() => {
        node.setAttribute('data-faded-during-seek', '')
        observer.disconnect()
      })
      observer.observe(node, { attributeFilter: ['data-idle'] })
    })
  await leap(run)
  if (by === 'touch') {
    await expect(controls).not.toHaveAttribute('data-faded-during-seek')
    await expect(controls).toHaveAttribute('data-visible')
  }
  // A tap on faded controls only brings them back. Wait out the idle delay.
  await sleep(6000)
  await controlsFade(run)
  await wake(run)
  await run.until((now) => now.opacity > 0.99, 5000)
  await toggle(run, 'pause, buffering', true)
  await toggle(run, 'resume, buffering', false)
  run.note('buffering', { still: (await run.look()).data < 3 })
  await run.close()
}

type Casa = Pick<Awaited<ReturnType<typeof ownCasa>>, 'bruno' | 'teo'>

const profileRun = async (times: Timing, by: Input) =>
  openLaunch({
    ...(await times.shared(by)),
    reader: profileLook,
    crosses: true,
    rests: (now: ProfileLook, before: ProfileLook) =>
      !now.busy &&
      !now.picked &&
      now.page === before.page &&
      now.path === before.path &&
      now.moving === before.moving,
    arg: undefined,
  })
type ProfileRun = Awaited<ReturnType<typeof profileRun>>
type ProfileWanted = Parameters<ProfileRun['command']>[1]

/** What the commands on the profiles of a casa ask for. */
function profileWants({ bruno, teo }: Casa, by: Input) {
  const people = { [bruno.person]: bruno.name, [teo.person]: teo.name }
  /** Two places of one frame that name two people. */
  const never = ({ who, shown }: ProfileLook) =>
    shown.some((name) => name !== people[who])
  const isOf = (who: string) => (now: ProfileLook) =>
    now.who === who && !never(now) && !now.busy
  return {
    isOf,
    opens:
      (path: string, who: string): ProfileWanted =>
      (before) => ({
        taken: (now) =>
          now.busy || now.path !== before.path || now.page !== before.page,
        landed: (now) =>
          now.path === path && now.page !== before.page && isOf(who)(now),
        never,
      }),
    you:
      (who: string): ProfileWanted =>
      () => ({
        taken: (now) => now.tab === 'you',
        landed: (now) =>
          now.path === '/voce' &&
          // The URL can change while Home still owns the bar. Its menu
          // disappears when You mounts. On phones the heading is shared.
          (by === 'touch' ? now.page !== '' : now.page === people[who]) &&
          isOf(who)(now),
        never,
      }),
    menu: (() => ({
      taken: (now) => now.menu,
      landed: (now) => now.opacity === 1 && now.faces >= 3,
      never,
    })) satisfies ProfileWanted,
    closed: (() => ({
      taken: (now) => now.opacity < 1,
      landed: (now) => !now.menu,
      never,
    })) satisfies ProfileWanted,
    pick:
      (who: string): ProfileWanted =>
      () => ({
        taken: (now) => now.picked || now.who === who,
        landed: (now) => now.path === '/' && !now.menu && isOf(who)(now),
        never,
      }),
  }
}

type ControlWindow = Window & {
  playDown?: boolean
  plays?: number
  touches?: number
  checkControl?: (brought?: boolean) => number | null
}

/** Run in both documents. Never cancel events or add a hit target. */
function watchHeading(prior: boolean) {
  const ready = performance.now()
  const probe = window as ControlWindow
  const heading = [...document.querySelectorAll('main header h1')].find(
    (node) => node.checkVisibility(),
  )
  if (
    document.activeElement?.id !== 'conteudo' ||
    !heading ||
    heading.closest('a,button,[role=button],[role=link],[contenteditable]')
  )
    throw new Error('No passive heading')
  const box = heading.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  if (document.elementFromPoint(x, y) !== heading || probe.touches !== 0)
    throw new Error('Expected an untouched document and exposed heading')
  const focus = document.activeElement
  const state = () =>
    JSON.stringify([
      location.href,
      history.length,
      history.state,
      visualViewport?.scale,
      document.documentElement.dataset.profile,
    ])
  const initial = state()
  const left = scrollX
  const top = scrollY
  let scrolled = false
  const events: string[] = []
  let down: number | null = null
  const controller = new AbortController()
  const observe = (event: Event) => {
    if (event.type === 'scroll' && event.target === document) {
      scrolled = true
      return
    }
    events.push(
      event.target === heading && event.isTrusted
        ? event.type
        : event.type + '-' + (event.target as Element)?.tagName,
    )
    if (event.type === 'pointerdown') down = event.timeStamp - ready
  }
  for (const type of [
    'pointerdown',
    'pointerup',
    'click',
    'focusin',
    'focusout',
    'scroll',
    'popstate',
    'hashchange',
    'input',
    'change',
  ])
    addEventListener(type, observe, {
      capture: true,
      passive: true,
      signal: controller.signal,
    })
  const changes = new MutationObserver(() => events.push('mutation'))
  changes.observe(heading.closest('main')!, {
    attributes: true,
    childList: true,
    characterData: true,
    subtree: true,
  })
  // The first check precedes bring(). Keep watching until the press deadline.
  probe.checkControl = (brought) => {
    if (brought !== undefined) {
      controller.abort()
      changes.disconnect()
      delete probe.checkControl
    }
    if (
      events.join() !== (prior ? 'pointerdown,pointerup,click' : '') ||
      probe.touches !== Number(prior) ||
      (!brought && (scrolled || scrollX !== left || scrollY !== top)) ||
      focus !== document.activeElement ||
      initial !== state()
    )
      throw new Error('Invalid control: ' + events.slice(0, 6).join())
    return down
  }
  return { x, y, ready: performance.timeOrigin + ready }
}

async function controlTap(
  run: { page: Page; pressAt: (x: number, y: number) => Promise<unknown> },
  prior: boolean,
) {
  const { page } = run
  const { x, y, ready } = await page.evaluate(watchHeading, prior)
  if (prior) await run.pressAt(x, y)
  // Leave a full second for the neutral click, then room for bring().
  // Both deadlines use the page clock, even across a slow CDP connection.
  const waitTo = (ms: number, brought?: boolean) =>
    page.evaluate(
      async ({ deadline, moved }) => {
        await new Promise<void>((done) =>
          setTimeout(
            done,
            deadline - performance.timeOrigin - performance.now(),
          ),
        )
        const check = (window as ControlWindow).checkControl
        if (!check) throw new Error('Control document lost')
        return check(moved)
      },
      { deadline: ready + ms, moved: brought },
    )
  const neutral = await waitTo(1000)
  return { ready, neutral, waitTo }
}

/** Only the synthetic film's primary button changes. Never style the video. */
export async function playTouchLaunch(
  times: Timing,
  prior: boolean,
  policy: boolean | { expected: 'auto' | 'manipulation' },
) {
  const change = policy === true
  const action =
    typeof policy === 'object'
      ? policy.expected
      : change
        ? 'manipulation'
        : 'auto'
  const run = await playerRun(times, 'touch')
  const { page } = run
  const start = page.getByRole('button', {
    name: 'Assistir filme',
    exact: true,
  })
  await run.open(times.origin + '/filme/tt9000101', start)
  await page.evaluate(() =>
    document.getElementById('conteudo')?.focus({ preventScroll: true }),
  )
  // The film's other actions can still hydrate while the player is closed.
  // Require a quiet main before the normal readiness check in both arms.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const finish = () => {
          observer.disconnect()
          clearTimeout(limit)
          clearTimeout(quiet)
        }
        const settled = () => {
          finish()
          resolve()
        }
        let quiet = setTimeout(settled, 1000)
        const limit = setTimeout(() => {
          finish()
          reject(new Error('Film did not settle'))
        }, 10000)
        const observer = new MutationObserver(() => {
          clearTimeout(quiet)
          quiet = setTimeout(settled, 1000)
        })
        observer.observe(document.querySelector('main')!, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        })
      }),
  )
  await run.ready((now) => !now.open)
  await start.evaluate(
    (button, { apply, initial }) => {
      if (getComputedStyle(button).touchAction !== initial)
        throw new Error('Expected Play touch action ' + initial)
      if (apply && button instanceof HTMLElement)
        button.style.touchAction = 'manipulation'
      const probe = window as ControlWindow
      probe.plays = 0
      button.addEventListener(
        'pointerdown',
        (event) => {
          probe.playDown =
            event.isTrusted &&
            event instanceof PointerEvent &&
            event.pointerType === 'touch'
        },
        { once: true, capture: true, passive: true },
      )
      button.addEventListener(
        'click',
        () => {
          probe.plays = (probe.plays ?? 0) + 1
        },
        { capture: true, passive: true },
      )
    },
    { apply: change, initial: change ? 'auto' : action },
  )
  const { ready, neutral, waitTo } = await controlTap(run, prior)
  const answer = await run.command(
    'start',
    () => ({
      taken: (now) => now.open,
      landed: (now) => now.time > 0 && now.data > 2,
    }),
    async () => {
      const point = await start.evaluate((button, expected) => {
        const box = button.getBoundingClientRect()
        const x = box.left + box.width / 2
        const y = box.top + box.height / 2
        const hit = document.elementFromPoint(x, y)
        if (
          hit?.closest('button') !== button ||
          visualViewport?.scale !== 1 ||
          document.querySelector('[data-player]')
        )
          throw new Error('Play control changed')
        for (let node: Element | null = hit; node; node = node.parentElement) {
          if (
            getComputedStyle(node).touchAction !==
            (node === button ? expected : 'auto')
          )
            throw new Error('Unexpected Play touch action')
        }
        return { x, y }
      }, action)
      await waitTo(1500, false)
      await run.pressAt(point.x, point.y)
    },
  )
  const { tap, clicks, scale, origin, hit } = await page.evaluate(() => ({
    hit: (window as ControlWindow).playDown,
    origin: performance.timeOrigin,
    tap: (window as ControlWindow).touches,
    clicks: (window as ControlWindow).plays,
    scale: visualViewport?.scale,
  }))
  if (
    !hit ||
    tap !== Number(prior) + 1 ||
    scale !== 1 ||
    (clicks !== 1 && !(clicks === 0 && answer?.taken == null))
  )
    throw new Error('Invalid Play activation')
  run.note('control', {
    neutral,
    ready,
    tap,
    action,
    scale,
    clicks,
    hit,
    age: answer ? answer.at - origin : null,
    sinceReady: answer ? answer.at - ready : null,
  })
  await run.close()
  return {
    tap,
    clicks,
    action,
    neutral,
    taken: answer?.taken,
    landed: answer?.landed,
  }
}

export async function firstTouchLaunch(
  times: Timing,
  casa: Casa,
  arm: TouchArm,
) {
  const run = await profileRun(times, 'touch')
  const { page } = run
  const wants = profileWants(casa, 'touch')
  const who = casa.bruno.person
  await run.open(times.origin + '/voce', tab(page, 'Você'))
  // A tap on the heading would focus its skip-link container. Give both
  // documents that same focus before readiness, without a user gesture.
  await page.evaluate(() =>
    document.getElementById('conteudo')?.focus({ preventScroll: true }),
  )
  await run.ready(wants.isOf(who))
  const target = page.locator('main a[href="/voce/ajustes"]:visible').first()
  const policy = arm === 'touch-auto' || arm === 'touch-manipulation'
  // Install before watchHeading starts the clock and watches mutations.
  if (policy)
    await target.evaluate((link, change) => {
      if (getComputedStyle(link).touchAction !== 'auto')
        throw new Error('Expected native Settings touch action')
      if (change && link instanceof HTMLElement)
        link.style.touchAction = 'manipulation'
    }, arm === 'touch-manipulation')
  const prior = arm === 'second-touch'
  const { ready, neutral, waitTo } = await controlTap(run, prior)
  const now = await run.look()
  if (now.path !== '/voce' || !wants.isOf(who)(now) || now.menu || now.picked)
    throw new Error('Profile changed before Settings')
  const moved = await run.bring(target)
  const action = policy
    ? await target.evaluate(
        (link, expected) => {
          const box = link.getBoundingClientRect()
          const hit = document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2,
          )
          if (hit?.closest('a') !== link)
            throw new Error('Settings is not the tap target')
          for (
            let node: Element | null = hit;
            node;
            node = node.parentElement
          ) {
            const wanted = node === link ? expected : 'auto'
            if (getComputedStyle(node).touchAction !== wanted)
              throw new Error('Unexpected touch action on ' + node.tagName)
          }
          return getComputedStyle(link).touchAction
        },
        arm === 'touch-auto' ? 'auto' : 'manipulation',
      )
    : undefined
  const answer = await run.command(
    'settings',
    wants.opens('/voce/ajustes', who),
    async () => {
      await waitTo(1500, moved)
      await run.pressOn(target)
    },
  )
  const tap = await page.evaluate(() => (window as ControlWindow).touches)
  const sinceReady = answer ? answer.at - ready : null
  if (policy && tap !== 1) throw new Error('Expected a single Settings tap')
  run.note('control', { neutral, sinceReady, tap, ready, action })
  await run.close()
  return { tap, sinceReady, action, landed: answer?.landed ?? null }
}

export async function profileLaunch(
  times: Timing,
  { bruno, teo }: Casa,
  by: Input,
) {
  const run = await profileRun(times, by)
  const { page } = run
  const wants = profileWants({ bruno, teo }, by)
  const pressed = async (
    name: string,
    wanted: ProfileWanted,
    target: Locator,
  ) => {
    await run.bring(target)
    await run.command(name, wanted, () => run.pressOn(target))
  }
  const go = (name: string, path: string) =>
    pressed(
      name,
      wants.opens(path, bruno.person),
      page.locator(`main a[href="${path}"]:visible`).first(),
    )
  const you = async (who: string) => {
    const answer = await run.command('you', wants.you(who), () =>
      run.pressOn(tab(page, 'Você')),
    )
    if (!answer || answer.landed === null) throw new Error('You did not settle')
  }
  const trigger = page.getByRole('button', { name: /trocar perfil$/u })
  const menu = async (name: string, direction: 'open' | 'close' = 'open') => {
    const closing = direction === 'close'
    const answer = await run.command(
      name,
      closing ? wants.closed : wants.menu,
      () =>
        closing && by === 'keyboard' ? run.key('Escape') : run.pressOn(trigger),
    )
    if (!answer || answer.landed === null)
      throw new Error(name + ' did not settle')
    const { samples } = await seenOf<ProfileLook>(page)
    const { release, transition } = samples.at(-1)!
    const since = (at: number) => (at >= answer.at ? at - answer.at : null)
    run.note('menu motion', {
      command: name,
      at: answer.at,
      release: since(release),
      transition: since(transition),
      ...profileMenuMotion(samples, answer.at, direction),
    })
    if (closing && by === 'keyboard') await expect(trigger).toBeFocused()
  }
  const pick = ({ person, name }: { person: string; name: string }) =>
    pressed(
      'pick',
      wants.pick(person),
      page
        .getByRole('button', { name: new RegExp(`^${name}`, 'u') })
        .filter({ visible: true })
        .first(),
    )

  await run.open(`${times.origin}/voce`, tab(page, 'Você'))
  await run.ready(wants.isOf(bruno.person))
  await go('settings', '/voce/ajustes')
  await go('account', '/meu-gosto/conta')
  await go('return', '/voce/ajustes')
  await go('return', '/voce')
  // The phone has no menu of faces on its bar.
  if (by !== 'touch') {
    await menu('menu, first')
    await menu('menu, close', 'close')
    await menu('menu')
  }
  await pick(teo)
  await you(teo.person)
  if (by !== 'touch') await menu('menu')
  await pick(bruno)
  await you(bruno.person)
  await run.close()
}

const voteRun = async (times: Timing, by: Input, posters?: string[]) =>
  openLaunch({
    ...(await times.shared(by)),
    reader: voteLook,
    rests: (now: VoteLook, before: VoteLook) =>
      now.whole && now.title === before.title && now.moving === before.moving,
    arg: posters,
  })
type VoteRun = Awaited<ReturnType<typeof voteRun>>

/** The arrow that gives each vote. */
const ARROWS = {
  Topo: 'ArrowRight',
  Quero: 'ArrowUp',
  Não: 'ArrowLeft',
  'Já vi': 'ArrowDown',
}
type Vote = keyof typeof ARROWS

const voteButton = (page: Page, name: string) =>
  page.locator('dialog').getByRole('button', { name, exact: true })

const cast = (run: VoteRun, vote: Vote) =>
  run.by === 'keyboard'
    ? run.key(ARROWS[vote])
    : run.pressOn(voteButton(run.page, vote))

/** The card behind comes up, and no other. */
const nextCard = ({ place, title, behind }: VoteLook) => {
  const taken = (now: VoteLook) =>
    now.place === place + 1 && now.title === behind
  return {
    taken,
    landed: (now: VoteLook) => taken(now) && now.whole,
    never: (now: VoteLook) =>
      now.title !== '' && now.title !== title && now.title !== behind,
  }
}

/** What she finds when she comes back is where she was. */
async function reloadDeck(run: VoteRun) {
  const left = await run.look()
  await run.command(
    'reload',
    () => ({
      taken: (now) => now.place > 0,
      landed: (now) =>
        now.place === left.place && now.title === left.title && now.whole,
    }),
    () => run.page.reload(),
    'load',
  )
  await reactHydrated(voteButton(run.page, 'Topo'), LOAD_MS)
  await run.ready((now) => now.whole)
}

const voteTwice = (run: VoteRun) =>
  run.commands(
    ({ place }) =>
      [1, 2].map((more) => ({
        name: 'vote, quick',
        wanted: {
          taken: (now: VoteLook) => now.place >= place + more,
          landed: (now: VoteLook) => now.place === place + 2 && now.whole,
          never: (now: VoteLook) => now.place > place + 2,
        },
      })),
    async () => {
      await cast(run, 'Topo')
      await sleep(QUICK_MS)
      await cast(run, 'Quero')
    },
  )

/** Takes a vote back, and says and unsays that she saw a title. */
async function changeVotes(run: VoteRun) {
  const undo = run.page
    .locator('dialog')
    .getByRole('button', { name: 'Desfazer' })
  await run.command(
    'undo',
    ({ place }) => ({
      taken: (now) => now.place === place - 1,
      landed: (now) => now.place === place - 1 && now.whole,
    }),
    () => run.pressOn(undo),
  )
  const asks = (now: VoteLook) => now.question !== ''
  await run.command(
    'seen',
    () => ({ taken: asks, landed: asks }),
    () => cast(run, 'Já vi'),
  )
  await run.command(
    'cancel',
    ({ place }) => ({
      taken: (now) => now.title !== '',
      landed: (now) => now.place === place && now.title !== '' && now.whole,
    }),
    () => run.pressOn(voteButton(run.page, 'Voltar à votação')),
  )
}

/** Votes with the card itself, dragged off the deck. */
async function dragCard(run: VoteRun) {
  const card = await placeOf(
    run.page.locator('dialog article:not([aria-hidden])'),
  )
  const [x, y] = [card.x + card.width / 2, card.y + card.height * 0.4]
  await run.finger('touchStart', x, y)
  await run.command(
    'drag',
    ({ transform }) => {
      const moves = (now: VoteLook) => now.transform !== transform
      return { taken: moves, landed: moves }
    },
    async () => {
      for (let step = 1; step <= 10; step++) {
        await run.finger('touchMove', x + step * 17, y)
        await sleep(16)
      }
    },
    'touchmove',
  )
  await run.command(
    'let go',
    nextCard,
    () => run.finger('touchEnd'),
    'pointerup',
  )
}

/** How many votes the page keeps as a draft: a não is in the server. */
const drafts = (page: Page) =>
  page.evaluate(
    () =>
      Object.entries(localStorage)
        .filter(([key]) => key.startsWith('filmes-votos:'))
        .flatMap(([, votes]) =>
          Object.values(JSON.parse(votes) as Record<string, unknown>),
        )
        .filter((vote) => vote !== 'no').length,
  )

export async function gestureLaunch(
  times: Timing,
  link: URL,
  action: 'auto' | 'manipulation',
  signal?: AbortSignal,
) {
  for (const gesture of gestures) {
    signal?.throwIfAborted()
    const run = await voteRun(times, 'touch', voteIds)
    try {
      await run.open(
        times.origin + link.pathname + link.search,
        voteButton(run.page, 'Topo'),
      )
      await run.ready((now) => now.place === 1 && now.whole)
      signal?.throwIfAborted()
      const reading = await measureGesture(run.page, action, gesture)
      run.note('gesture', { action, reading })
      verifyGesture(reading, gesture)
    } finally {
      await run.close()
    }
  }
}

// Waiting for the preceding result must never set the pace of the next tap.
export async function voteTouchLaunch(
  times: Timing,
  link: URL,
  change: Parameters<typeof armVotes>[0],
  pairs = false,
) {
  const run = await voteRun(times, 'touch', voteIds)
  const { page } = run
  const action =
    typeof change === 'string' ? change : change ? 'manipulation' : 'auto'
  const { tab } = page as Page & { tab?: { voteClock?: VoteClock } }
  let stage = 'open'
  let reason: VoteReason = 'open'
  let documentTimes: ReturnType<typeof voteTimes> | null = null
  let clock: VoteClock | undefined
  async function verifyReload(count: number) {
    reason = 'reload'
    stage = 'reload'
    await page.reload()
    await reactHydrated(voteButton(page, 'Topo'), LOAD_MS)
    await run.ready((now) => now.place === count + 1 && now.whole)
    reason = 'deck'
    await checkDeck(page, count)
    run.note('vote-reload', { kept: count })
  }
  const diagnostics = () => ({
    document: documentTimes,
    host: clock?.snapshot() ?? null,
  })
  try {
    await run.open(
      times.origin + link.pathname + link.search,
      voteButton(page, 'Topo'),
    )
    await run.ready((now) => now.place === 1 && now.whole)
    reason = 'deck'
    await checkDeck(page, 0)
    reason = 'policy'
    stage = 'policy'
    const ready = await page.evaluate(armVotes, change)
    let first: number | null = null
    const samples = []
    for (const [index, label] of ['Topo', 'Quero'].entries()) {
      documentTimes = null
      clock = undefined
      reason = 'control'
      stage = 'control-' + (index + 1)
      const before = await run.look()
      if (
        before.place !== index + 1 ||
        before.title !== deck[index] ||
        before.behind !== deck[index + 1]
      )
        throw new Error('Unexpected vote order')
      const due = voteDue(ready, first)
      const answer = await run.command('vote', nextCard, async () => {
        if (tab) {
          clock = voteClock(pairs)
          tab.voteClock = clock
        }
        const { x, y, now } = await page.evaluate(votePoint, { label, action })
        clock?.point()
        reason = 'missed-slot'
        if (now > due) throw new Error('Missed vote slot')
        reason = 'gesture'
        stage = 'gesture-' + (index + 1)
        const delay = due - now
        const woke = clock?.timer('down', delay)
        await sleep(delay)
        woke?.()
        await run.pressAt(x, y, (ms) => clock?.timer('up', ms))
      })
      const down = await voteEvents(page, label, false, (events) => {
        documentTimes = voteTimes(events, ready, first)
      })
      stage = 'result-' + (index + 1)
      const late = down - due
      const failure = await voteFailure(
        answer,
        late,
        () => checkDeck(page, index + 1),
        pairs,
      )
      if (failure || !answer) {
        if (pairs && failure === 'cadence') {
          await verifyReload(index + 1)
          stage = 'result-' + (index + 1)
        }
        reason = failure ?? 'missing-answer'
        throw new Error('Invalid vote result')
      }
      const sample = {
        action,
        position: index + 1,
        age: down,
        sinceReady: down - ready,
        interval: first === null ? null : down - first,
        late,
        taken: answer.taken,
        landed: answer.landed,
      }
      run.note('vote-check', { ...sample, ...diagnostics() })
      samples.push(sample)
      first ??= down
    }
    documentTimes = null
    clock = undefined
    await verifyReload(2)
    return samples
  } catch (error) {
    run.note('vote-invalid', {
      stage,
      reason,
      ...(pairs && reason === 'cadence' && { deckVerified: true, action }),
      ...diagnostics(),
    })
    throw error
  } finally {
    await run.close()
  }
}

export async function voteLaunch(times: Timing, link: URL, by: Input) {
  const run = await voteRun(times, by)
  const { page } = run
  const vote = (name: Vote) =>
    run.command('vote', nextCard, () => cast(run, name))
  await run.open(
    times.origin + link.pathname + link.search,
    voteButton(page, 'Topo'),
  )
  await run.ready((now) => now.place === 1 && now.whole)
  await vote('Topo')
  await vote('Quero')
  await reloadDeck(run)
  const no = await run.command('no', nextCard, () => cast(run, 'Não'))
  if (no) run.note('save', { saved: await run.saved(no.at) })
  await voteTwice(run)
  await changeVotes(run)
  if (by === 'touch') await dragCard(run)
  else await vote('Topo')
  // The same after a não, which the server has: the others are a draft.
  const drafted = await drafts(page)
  await page.reload()
  await reactHydrated(voteButton(page, 'Topo'), LOAD_MS)
  await sleep(500)
  run.note('return', { drafted, kept: await drafts(page) })
  await run.close()
}

test.describe('the time of a command', () => {
  test.beforeEach(() => {
    test.skip(!launches, 'Set E2E_FLOW_LAUNCHES to time the flows')
    test.setTimeout(
      Number(process.env.E2E_FLOW_LIMIT ?? 120_000 + launches * 240_000),
    )
  })

  test(
    'built vote policies are read without changing any button',
    { tag: '@layout' },
    async ({ page }) => {
      const arm = (policy: 'auto' | 'manipulation') =>
        page.evaluate(armVotes, policy)
      for (const action of ['auto', 'manipulation'] as const) {
        await page.setContent(
          '<style>.positive { touch-action: ' +
            action +
            ' }</style>' +
            '<dialog open><button>Não</button><button>Já vi</button>' +
            '<button class="positive">Topo</button><button class="positive">Quero</button></dialog>',
        )
        await page.evaluate(() => {
          const observer = new MutationObserver((records) => {
            if (records.length) document.title = 'mutated'
          })
          observer.observe(document, { attributes: true, subtree: true })
        })
        await arm(action)
        await expect(
          arm(action === 'auto' ? 'manipulation' : 'auto'),
        ).rejects.toThrow('Unexpected vote control')
        expect(await page.title()).toBe('')
      }
      await page
        .locator('button')
        .last()
        .evaluate((b) => b.removeAttribute('class'))
      await expect(arm('manipulation')).rejects.toThrow(
        'Unexpected vote control',
      )
      await page
        .locator('button')
        .first()
        .evaluate((b) => b.classList.add('positive'))
      await expect(arm('manipulation')).rejects.toThrow(
        'Unexpected neighboring vote policy',
      )
    },
  )

  test(
    'vote gesture evidence on a built policy',
    { tag: '@layout' },
    async ({ page, baseURL }) => {
      const policy = process.env.E2E_VOTE_GESTURES
      if (policy !== 'auto' && policy !== 'manipulation') return test.skip()
      const host = await ownOwner('Votante')
      await loginAs(page, host.email)
      const link = await voteDeck(page, host, 'Voto')
      await using times = await timing(page, 'vote-' + policy, baseURL!)
      await gestureLaunch(times, link, policy)
    },
  )

  test(
    'vote touch pairs keep both drafts and respect cancel and keyboard',
    { tag: '@layout' },
    async ({ page, baseURL }) => {
      const policy = process.env.E2E_VOTE_TOUCH
      const built = policy === 'auto' || policy === 'manipulation'
      test.skip(
        (!built && policy !== '1') || test.info().project.name !== 'mobile',
      )
      const host = await ownOwner('Votante')
      await loginAs(page, host.email)
      const link = await voteDeck(page, host, 'Voto')
      const policies: Parameters<typeof armVotes>[0][] = built
        ? [policy]
        : [false, true]
      for (const change of policies) {
        const action =
          change === true || change === 'manipulation' ? 'manipulation' : 'auto'
        await using times = await timing(page, `vote-${action}`, baseURL!)
        const samples = await voteTouchLaunch(times, link, change, built)
        expect(samples.map((s) => s.position)).toEqual([1, 2])
        const run = await voteRun(times, 'touch', voteIds)
        await run.open(
          times.origin + link.pathname + link.search,
          voteButton(run.page, 'Topo'),
        )
        await run.ready((now) => now.place === 1 && now.whole)
        await run.page.evaluate(armVotes, change)
        for (const label of ['Topo', 'Quero']) {
          const { x, y } = await run.page.evaluate(votePoint, {
            label,
            action,
          })
          await run.finger('touchStart', x, y)
          await run.finger('touchCancel')
          await voteEvents(run.page, label, true)
          await checkDeck(run.page, 0)
        }
        await run.key('ArrowRight')
        await run.ready((now) => now.place === 2 && now.whole)
        await checkDeck(run.page, 1)
        await run.close()
      }
    },
  )

  test('on the settings', { tag: '@layout' }, async ({ page, baseURL }) => {
    const { email } = await ownOwner('Preferencia')
    await loginAs(page, email)
    await using times = await timing(page, 'settings', baseURL!)
    await times.each((by) => settingsLaunch(times, by))
  })

  test('on the player', { tag: '@layout' }, async ({ page, baseURL }) => {
    await loginAsBruno(page)
    await using times = await timing(page, 'player', baseURL!)
    await times.each((by) => playerLaunch(times, by))
  })

  test(
    'first touch control rejects late focus changes',
    { tag: '@layout' },
    async ({ page }) => {
      test.skip(
        process.env.E2E_FIRST_TOUCH !== '1' ||
          test.info().project.name !== 'mobile',
      )
      await page.setContent(
        '<main id="conteudo" tabindex="-1"><header><h1>You</h1></header><button>Settings</button></main>',
      )
      await page.evaluate(() => {
        Object.assign(window, { touches: 0 })
        document.querySelector('main')!.focus()
      })
      await page.evaluate(watchHeading, false)
      await page.evaluate(() => (window as ControlWindow).checkControl!())
      await page.evaluate(() => {
        document.querySelector('button')!.focus()
        document.querySelector('main')!.focus()
      })
      await expect(
        page.evaluate(() => (window as ControlWindow).checkControl!(false)),
      ).rejects.toThrow('Invalid control')
    },
  )

  test(
    'Play first tap with the built policy',
    { tag: '@layout' },
    async ({ page, baseURL }) => {
      const expected = process.env.E2E_PLAY_FIRST
      test.skip(!expected || test.info().project.name !== 'mobile')
      if (expected !== 'auto' && expected !== 'manipulation')
        throw new Error('Expected E2E_PLAY_FIRST to be auto or manipulation')
      await loginAsBruno(page)
      await using times = await timing(page, 'play-first', baseURL!)
      expect(await playTouchLaunch(times, false, { expected })).toMatchObject({
        action: expected,
        tap: 1,
        clicks: 1,
        neutral: null,
        taken: expect.any(Number),
        landed: expect.any(Number),
      })
    },
  )

  test(
    'Play touch policy on a fresh film and after a passive heading tap',
    { tag: '@layout' },
    async ({ page, baseURL }) => {
      test.skip(
        process.env.E2E_PLAY_TOUCH !== '1' ||
          test.info().project.name !== 'mobile',
      )
      await loginAsBruno(page)
      // The historical experiment needs an untreated button for its control.
      await page.goto('/filme/tt9000101')
      const play = page.getByRole('button', {
        name: 'Assistir filme',
        exact: true,
      })
      await reactHydrated(play)
      if (
        await play.evaluate(
          (button) => getComputedStyle(button).touchAction === 'manipulation',
        )
      ) {
        await using times = await timing(page, 'play-auto-1', baseURL!)
        await expect(playTouchLaunch(times, false, false)).rejects.toThrow(
          'Expected Play touch action auto',
        )
        return
      }
      for (const change of [false, true]) {
        for (const prior of [false, true]) {
          const action = change ? 'manipulation' : 'auto'
          const tap = prior ? 2 : 1
          await using times = await timing(
            page,
            `play-${action}-${tap}`,
            baseURL!,
          )
          const sample = await playTouchLaunch(times, prior, change)
          expect(sample).toMatchObject({
            action,
            tap,
            clicks: 1,
            neutral: prior ? expect.any(Number) : null,
            taken: expect.any(Number),
            landed: expect.any(Number),
          })
        }
      }
    },
  )

  test('first touch control', { tag: '@layout' }, async ({ page, baseURL }) => {
    const policy = process.env.E2E_FIRST_TOUCH === 'policy'
    test.skip(
      (!policy && process.env.E2E_FIRST_TOUCH !== '1') ||
        test.info().project.name !== 'mobile',
    )
    const casa = await ownCasa()
    await loginAs(page, casa.bruno.email)
    await using times = await timing(page, 'profile', baseURL!)
    for (let turn = 0; turn < launches; turn++) {
      for (const arm of firstTouchPair(turn, policy)) {
        const sample = await firstTouchLaunch(
          {
            ...times,
            shared: async (by) => {
              const options = await times.shared(by)
              const line = {
                ...options.line,
                flow: arm,
                round: options.line.round + '-' + turn,
              }
              return { ...options, line }
            },
          },
          casa,
          arm,
        )
        expect(sample.tap).toBe(arm === 'second-touch' ? 2 : 1)
        if (policy)
          expect(sample.action).toBe(
            arm === 'touch-auto' ? 'auto' : 'manipulation',
          )
        expect(sample.sinceReady).toBeGreaterThanOrEqual(1500)
        expect(sample.landed).not.toBeNull()
      }
    }
  })

  test('on the profiles', { tag: '@layout' }, async ({ page, baseURL }) => {
    const casa = await ownCasa()
    await loginAs(page, casa.bruno.email)
    await using times = await timing(page, 'profile', baseURL!)
    await times.each((by) => profileLaunch(times, casa, by))
  })

  test('on the votes', { tag: '@layout' }, async ({ page, baseURL }) => {
    const host = await ownOwner('Sala')
    await loginAs(page, host.email)
    await using times = await timing(page, 'votes', baseURL!)
    await times.each(async (by, turn) => {
      const link = await voteDeck(page, host, `Voto${turn}${by}`)
      await voteLaunch(times, link, by)
    })
  })
})

// What a phone needs to run these launches from another machine: logins and
// voting links, made once on this file's own copy (`scripts/phone-timing`).
test(
  'pack the flows for a phone',
  { tag: '@layout' },
  async ({ page, browser, baseURL }) => {
    const folder = process.env.E2E_PHONE_PACK
    test.skip(!folder, 'Set E2E_PHONE_PACK to a folder')
    test.setTimeout(600_000)
    const loggedIn = async (email: string) => {
      const context = await browser.newContext({ baseURL })
      const one = await context.newPage()
      await loginAs(one, email)
      return one
    }
    const cookies = (one: Page) => one.context().cookies()
    const settings = await ownOwner('Preferencia')
    const casa = await ownCasa()
    const host = await ownOwner('Sala')
    const bruno = await cookies(await loggedIn('bruno@example.org'))
    const hers = await cookies(await loggedIn(settings.email))
    const home = await cookies(await loggedIn(casa.bruno.email))
    const room = await loggedIn(host.email)
    const links: string[] = []
    for (let turn = 0; turn < 24; turn++) {
      const link = await voteDeck(room, host, `Voto${turn}`)
      links.push(link.pathname + link.search)
    }
    await writePack(folder!, 'flows', page, {
      settings: { cookies: hers },
      player: { cookies: bruno },
      search: { cookies: bruno },
      profile: {
        cookies: home,
        casa: { bruno: casa.bruno, teo: casa.teo },
      },
      votes: { cookies: await cookies(room), links },
    })
  },
)
