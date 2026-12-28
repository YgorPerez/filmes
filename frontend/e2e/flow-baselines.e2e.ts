// The settings, the player, the profiles and the votes of the site: what a
// late or a hurried answer never does (#4443, #4449, #4452), and the timings
// of their commands (#4446 too), which opt in with E2E_FLOW_LAUNCHES.

import { mkdirSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { recommendSession } from '@filmes/engine'
import {
  chromium,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test'
import { contextOptions, placeOf, type Input } from './command-launch'
import { compressedSite } from './compressed-site'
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
import { posterSite } from './shelf-posters'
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

test.beforeAll(() => roomForOpenSessions(200))

const NEXT = 'Reproduzir o próximo episódio automaticamente'
const SKIP = 'Pular aberturas e resumos automaticamente'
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
  await pastTutorial(page)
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

test.describe('the time of a command', () => {
  test.beforeEach(() => {
    test.skip(!launches, 'Set E2E_FLOW_LAUNCHES to time the flows')
    test.setTimeout(
      Number(process.env.E2E_FLOW_LIMIT ?? 120_000 + launches * 240_000),
    )
  })

  /** What the launches of `flow` share on the profile of this project. */
  async function timing(login: Page, flow: string, baseURL: string) {
    const info = test.info()
    const project = info.project.name
    const site = await compressedSite(baseURL)
    mkdirSync(info.outputDir, { recursive: true })
    const posters = await posterSite(
      await login.context().newPage(),
      info.outputDir,
    )
    const browser: Browser = await chromium.launch({
      channel: 'chrome',
      args: [
        `--host-resolver-rules=MAP image.tmdb.org:443 127.0.0.1:${posters.port}, MAP www.youtube-nocookie.com ~NOTFOUND`,
        '--ignore-certificate-errors',
      ],
    })
    const speed = await benchmarkIndex(await browser.newPage())
    const inputs: readonly Input[] =
      project === 'mobile' ? ['touch'] : ['pointer', 'keyboard']
    return {
      origin: site.origin.replace('127.0.0.1', 'localhost'),
      inputs,
      shared: async (by: Input) => ({
        browser,
        context: {
          ...contextOptions(info.project.use),
          storageState: await login.context().storageState(),
          // Its reads are out of reach of the page's slow network.
          serviceWorkers: 'block' as const,
        },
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
      async [Symbol.asyncDispose]() {
        await browser.close()
        posters[Symbol.dispose]()
        site[Symbol.dispose]()
      },
    }
  }

  test(
    'on the settings',
    { tag: '@layout' },
    async ({ page: login, baseURL }) => {
      const { email } = await ownOwner('Preferencia')
      await loginAs(login, email)
      await using times = await timing(login, 'settings', baseURL!)

      async function launch(by: Input) {
        const run = await openLaunch({
          ...(await times.shared(by)),
          reader: settingsLook,
          rests: (now: SettingsLook, before: SettingsLook) =>
            !now.busy &&
            now.status !== 'Salvando…' &&
            now.page === before.page &&
            now.moving === before.moving,
          arg: [NEXT, SKIP],
        })
        const { page } = run
        await run.open(`${times.origin}/reproducao`, switchOf(page, NEXT))
        await run.ready((now) => now.page === 'Reprodução' && !now.busy)
        const toggled = (i: 0 | 1) => (before: SettingsLook) => ({
          taken: (now: SettingsLook) =>
            now.on[i] !== before.on[i] && now.drawn[i] !== before.drawn[i],
          landed: (now: SettingsLook) =>
            now.on[i] !== before.on[i] && now.status === SAVED,
        })
        const flip = async (name: string) => {
          if (by !== 'keyboard') return run.pressOn(switchOf(page, name))
          await switchOf(page, name).focus()
          await run.key('Space')
        }
        const save = async (name: string, i: 0 | 1, which: string) => {
          await run.bring(switchOf(page, name))
          const answer = await run.command(which, toggled(i), () => flip(name))
          if (answer) run.note('save', { saved: await run.saved(answer.at) })
        }
        const was = (await run.look()).on
        await save(NEXT, 0, 'switch')
        await save(SKIP, 1, 'switch')
        if (by === 'keyboard')
          for (const key of ['ArrowDown', 'ArrowUp']) {
            const quality = page.locator('select[name=qualidade]')
            await run.bring(quality)
            await quality.focus()
            await run.command(
              'quality',
              ({ quality }) => ({
                taken: (now) => now.quality !== quality,
                landed: (now) =>
                  now.quality !== quality && now.status === SAVED,
              }),
              () => run.key(key),
            )
          }
        const opens =
          (title: string, whole: (now: SettingsLook) => boolean = () => true) =>
          (before: SettingsLook) => ({
            taken: (now: SettingsLook) => now.busy || now.page !== before.page,
            landed: (now: SettingsLook) =>
              now.page === title && !now.busy && whole(now),
          })
        const back = page.locator('main a[href="/voce/ajustes"]').first()
        await run.bring(back)
        await run.command('leave', opens('Ajustes'), () => run.pressOn(back))
        // What she changed is what she finds.
        const again = page.locator('main a[href="/reproducao"]').first()
        await run.bring(again)
        await run.command(
          'reopen',
          opens('Reprodução', ({ on }) => on[0] !== was[0] && on[1] !== was[1]),
          () => run.pressOn(again),
        )
        await run.bring(switchOf(page, NEXT))
        await run.commands(
          (now) => [
            { name: 'switch, quick', wanted: toggled(0)(now) },
            { name: 'switch, quick', wanted: toggled(1)(now) },
          ],
          async () => {
            await flip(NEXT)
            await sleep(QUICK_MS)
            await flip(SKIP)
          },
        )
        run.note('restored', {
          ok: (await run.look()).on.join() === was.join(),
        })
        await run.close()
      }

      for (let turn = 0; turn < launches; turn++)
        for (const by of times.inputs) await launch(by)
    },
  )

  test(
    'on the player',
    { tag: '@layout' },
    async ({ page: login, baseURL }) => {
      await loginAsBruno(login)
      await using times = await timing(login, 'player', baseURL!)

      async function launch(by: Input) {
        const run = await openLaunch({
          ...(await times.shared(by)),
          reader: playerLook,
          rests: (now: PlayerLook, before: PlayerLook) =>
            now.moving === before.moving,
          arg: undefined,
          before: async (page) => {
            await keepPositionsInPage(page)
            // Two minutes of film: the first 57 s come at once, and after them
            // the connection is slower than the film.
            await page.addInitScript(() => {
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
          },
        })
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
        const frame = page.locator('[data-player]')
        /** A place of the picture with no control on it. */
        const picture = async () => {
          const box = (await frame.boundingBox())!
          return [box.x + box.width / 2, box.y + box.height * 0.22] as const
        }
        const faded = () => run.until((now) => now.opacity === 0, 20_000)
        const shows = () => ({
          taken: (now: PlayerLook) => now.opacity > 0.05,
          landed: (now: PlayerLook) => now.opacity > 0.99,
        })
        const wake = async () => {
          if (by === 'keyboard') return run.key('Shift')
          const [x, y] = await picture()
          if (by === 'touch') return run.pressAt(x, y)
          await page.mouse.move(x, y)
          return page.mouse.move(x + 20, y + 5, { steps: 2 })
        }
        const button = (name: RegExp) =>
          page
            .locator('[data-controls-content]')
            .getByRole('button', { name })
            .filter({ visible: true })
            .first()
        const plays = (paused: boolean) => (before: PlayerLook) => ({
          taken: (now: PlayerLook) =>
            now.says === (paused ? 'Reproduzir' : 'Pausar'),
          landed: (now: PlayerLook) =>
            now.says === (paused ? 'Reproduzir' : 'Pausar') &&
            now.paused === paused &&
            (paused || now.time > before.time || now.data < 3),
        })
        const toggle = (name: string, paused: boolean) =>
          run.command(name, plays(paused), () =>
            by === 'keyboard'
              ? run.key('k')
              : run.pressOn(button(/^(?:Reproduzir|Pausar)/u)),
          )
        const jumps = (name: string, by_: number) =>
          run.command(
            name,
            ({ clock, time }) => ({
              taken: (now) => Math.abs(now.clock - clock - by_) <= 2,
              landed: (now) =>
                Math.abs(now.time - time - by_) <= 3 &&
                !now.seeking &&
                now.data > 2,
            }),
            () =>
              by === 'keyboard'
                ? run.key(by_ > 0 ? 'l' : 'j')
                : run.pressOn(button(by_ > 0 ? /^Avançar/u : /^Retroceder/u)),
          )

        if (by === 'keyboard') await frame.focus()
        await faded()
        await run.command(
          'show',
          shows,
          wake,
          by === 'pointer' ? 'pointermove' : undefined,
        )
        await toggle('pause', true)
        await toggle('resume', false)
        await jumps('forward', 10)
        await jumps('forward', 10)
        await jumps('back', -10)
        if (by === 'touch') {
          const [x, y] = await picture()
          await run.command(
            'hide',
            () => ({
              taken: (now) => now.opacity < 0.95,
              landed: (now) => now.opacity === 0,
            }),
            () => run.pressAt(x, y),
          )
          await run.command('show', shows, wake)
        }
        // Past what the connection has: the film stops to wait.
        const { duration, track } = await frame.evaluate((node) => {
          const box = node
            .querySelector('[role=slider][aria-label=Buscar]')!
            .parentElement!.getBoundingClientRect()
          return {
            duration: node.querySelector('video')!.duration,
            track: { x: box.x, y: box.y + box.height / 2, width: box.width },
          }
        })
        const target = duration * 0.6
        await run.command(
          'leap',
          () => ({
            taken: (now) => Math.abs(now.bar - target / duration) < 0.03,
            landed: (now) =>
              Math.abs(now.time - target) < 3 && (now.waiting || now.data > 2),
          }),
          () =>
            by === 'keyboard'
              ? run.key('6')
              : run.pressAt(
                  track.x + (track.width * target) / duration,
                  track.y,
                ),
        )
        await run.until((now) => now.waiting, 10_000)
        // A tap on faded controls only brings them back. After the leap they go
        // and come again, for 5 s: wait those out.
        await sleep(6000)
        await faded()
        await wake()
        await run.until((now) => now.opacity > 0.99, 5000)
        await toggle('pause, buffering', true)
        await toggle('resume, buffering', false)
        run.note('buffering', { still: (await run.look()).data < 3 })
        await run.close()
      }

      for (let turn = 0; turn < launches; turn++)
        for (const by of times.inputs) await launch(by)
    },
  )

  test(
    'on the profiles',
    { tag: '@layout' },
    async ({ page: login, baseURL }) => {
      const { bruno, teo } = await ownCasa()
      await loginAs(login, bruno.email)
      await using times = await timing(login, 'profile', baseURL!)

      async function launch(by: Input) {
        const run = await openLaunch({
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
        const { page } = run
        const phone = by === 'touch'
        const people = { [bruno.person]: bruno.name, [teo.person]: teo.name }
        /** Two places of one frame that name two people. */
        const never = ({ who, shown }: ProfileLook) =>
          shown.some((name) => name !== people[who])
        const isOf = (who: string) => (now: ProfileLook) =>
          now.who === who && !never(now) && !now.busy
        const opens = (path: string, who: string) => (before: ProfileLook) => ({
          taken: (now: ProfileLook) =>
            now.busy || now.path !== before.path || now.page !== before.page,
          landed: (now: ProfileLook) =>
            now.path === path && now.page !== before.page && isOf(who)(now),
          never,
        })
        const pressed = async (
          name: string,
          wanted: Parameters<typeof run.command>[1],
          target: Locator,
        ) => {
          await run.bring(target)
          return run.command(name, wanted, () => run.pressOn(target))
        }
        const go = (name: string, path: string, who: string) =>
          pressed(
            name,
            opens(path, who),
            page.locator(`main a[href="${path}"]:visible`).first(),
          )
        const you = (who: string) =>
          run.command(
            'you',
            () => ({
              taken: (now) => now.tab === 'you',
              landed: (now) =>
                now.path === '/voce' && now.page !== '' && isOf(who)(now),
              never,
            }),
            () => run.pressOn(tab(page, 'Você')),
          )
        const trigger = page.getByRole('button', { name: /trocar perfil$/u })
        const menu = (name: string) =>
          run.command(
            name,
            () => ({
              taken: (now) => now.menu,
              landed: (now) => now.menu && now.faces >= 3,
              never,
            }),
            () => run.pressOn(trigger),
          )
        const pick = (person: { person: string; name: string }) =>
          pressed(
            'pick',
            () => ({
              taken: (now) => now.picked || now.who === person.person,
              landed: (now) =>
                now.path === '/' && !now.menu && isOf(person.person)(now),
              never,
            }),
            page
              .getByRole('button', { name: new RegExp(`^${person.name}`, 'u') })
              .filter({ visible: true })
              .first(),
          )

        await run.open(`${times.origin}/voce`, tab(page, 'Você'))
        await run.ready(isOf(bruno.person))
        await go('settings', '/voce/ajustes', bruno.person)
        await go('account', '/meu-gosto/conta', bruno.person)
        await go('return', '/voce/ajustes', bruno.person)
        await go('return', '/voce', bruno.person)
        if (!phone) {
          await menu('menu, first')
          await run.command(
            'menu, close',
            () => ({
              taken: (now) => !now.menu,
              landed: (now) => !now.menu,
              never,
            }),
            () =>
              by === 'keyboard' ? run.key('Escape') : run.pressOn(trigger),
          )
          await menu('menu')
        }
        await pick(teo)
        await you(teo.person)
        if (!phone) await menu('menu')
        await pick(bruno)
        await you(bruno.person)
        await run.close()
      }

      for (let turn = 0; turn < launches; turn++)
        for (const by of times.inputs) await launch(by)
    },
  )

  test('on the votes', { tag: '@layout' }, async ({ page: login, baseURL }) => {
    const host = await ownOwner('Sala')
    await loginAs(login, host.email)
    await using times = await timing(login, 'votes', baseURL!)

    async function launch(by: Input, guest: string) {
      const link = await voteDeck(login, host, guest)
      const run = await openLaunch({
        ...(await times.shared(by)),
        reader: voteLook,
        rests: (now: VoteLook, before: VoteLook) =>
          now.whole &&
          now.title === before.title &&
          now.moving === before.moving,
        arg: undefined,
      })
      const { page } = run
      const answer = (name: string) =>
        page.locator('dialog').getByRole('button', { name, exact: true })
      await run.open(times.origin + link.pathname + link.search, answer('Topo'))
      await run.ready((now) => now.place === 1 && now.whole)
      const arrows: Record<string, string> = {
        Topo: 'ArrowRight',
        Quero: 'ArrowUp',
        Não: 'ArrowLeft',
        'Já vi': 'ArrowDown',
      }
      const cast = (name: string) =>
        by === 'keyboard' ? run.key(arrows[name]!) : run.pressOn(answer(name))
      /** The card behind comes up, and no other. */
      const next = ({ place, title, behind }: VoteLook) => {
        const taken = (now: VoteLook) =>
          now.place === place + 1 && now.title === behind
        return {
          taken,
          landed: (now: VoteLook) => taken(now) && now.whole,
          never: (now: VoteLook) =>
            now.title !== '' && now.title !== title && now.title !== behind,
        }
      }
      await run.command('vote', next, () => cast('Topo'))
      await run.command('vote', next, () => cast('Quero'))
      // What she finds when she comes back is where she was.
      const left = await run.look()
      await run.command(
        'reload',
        () => ({
          taken: (now) => now.place > 0,
          landed: (now) =>
            now.place === left.place && now.title === left.title && now.whole,
        }),
        () => page.reload(),
        'load',
      )
      await reactHydrated(answer('Topo'), LOAD_MS)
      await run.ready((now) => now.whole)
      const no = await run.command('no', next, () => cast('Não'))
      if (no) run.note('save', { saved: await run.saved(no.at) })
      await run.commands(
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
          await cast('Topo')
          await sleep(QUICK_MS)
          await cast('Quero')
        },
      )
      await run.command(
        'undo',
        ({ place }) => ({
          taken: (now) => now.place === place - 1,
          landed: (now) => now.place === place - 1 && now.whole,
        }),
        () =>
          run.pressOn(
            page.locator('dialog').getByRole('button', {
              name: 'Desfazer',
            }),
          ),
      )
      await run.command(
        'seen',
        () => ({
          taken: (now) => now.question !== '',
          landed: (now) => now.question !== '',
        }),
        () => cast('Já vi'),
      )
      await run.command(
        'cancel',
        ({ place }) => ({
          taken: (now) => now.title !== '',
          landed: (now) => now.place === place && now.title !== '' && now.whole,
        }),
        () => run.pressOn(answer('Voltar à votação')),
      )
      if (by === 'touch') {
        const card = await placeOf(
          page.locator('dialog article:not([aria-hidden])'),
        )
        const [x, y] = [card.x + card.width / 2, card.y + card.height * 0.4]
        await run.finger('touchStart', x, y)
        await run.command(
          'drag',
          ({ transform }) => ({
            taken: (now) => now.transform !== transform,
            landed: (now) => now.transform !== transform,
          }),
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
          next,
          () => run.finger('touchEnd'),
          'pointerup',
        )
      } else await run.command('vote', next, () => cast('Topo'))
      // The same after a não, which the server has: the others are a draft.
      const kept = () =>
        page.evaluate(
          () =>
            Object.entries(localStorage)
              .filter(([key]) => key.startsWith('filmes-votos:'))
              .flatMap(([, votes]) =>
                Object.values(JSON.parse(votes) as Record<string, unknown>),
              )
              .filter((vote) => vote !== 'no').length,
        )
      const drafted = await kept()
      await page.reload()
      await reactHydrated(answer('Topo'), LOAD_MS)
      await sleep(500)
      run.note('return', { drafted, kept: await kept() })
      await run.close()
    }

    for (let turn = 0; turn < launches; turn++)
      for (const by of times.inputs) await launch(by, `Voto${turn}${by}`)
  })
})
