// The installable app (#576): Chrome reads the manifest every page links
// and finds it installable, the service worker it registers, and the
// offline page a navigation without network gets. The manifest's fields
// and icons are `src/platform/pwa.test.ts`'s.

import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import {
  expect,
  test,
  loginAsBruno,
  offlineEdits,
  tab,
  snap,
  reactHydrated,
} from './support'

// Installing the worker and writing a page are independent. Disconnect
// only after the browser has persisted the page under test.
async function saved(page: Page) {
  await page.evaluate(async () => navigator.serviceWorker.ready)
  await page.waitForFunction(() => {
    const shelf = JSON.parse(
      localStorage.getItem('finder.pages.v1') ?? 'null',
    ) as { pages: { path: string }[] } | null
    return shelf?.pages.some(
      (item) => item.path === location.pathname + location.search,
    )
  })
}

async function serveStableApk(page: Page) {
  await page.route('**/android/estavel/Finder.apk', (route) =>
    route.fulfill({
      contentType: 'application/vnd.android.package-archive',
      headers: { 'content-length': '12345' },
    }),
  )
}

/** The app invite (#2946). */
const inviteOf = (page: Page) =>
  page.getByRole('dialog', { name: 'Instale o Finder' })

/** Everything loaded and five of the page's seconds gone, with no invite. */
async function noInvite(page: Page) {
  await page.clock.install()
  await page.reload({ waitUntil: 'networkidle' })
  await page.clock.runFor(5000)
  await expect(inviteOf(page)).toHaveCount(0)
}

/** Whether Chrome would show its own install prompt on this page: nobody
 * cancelled the event it asks with. */
const promptShows = (page: Page) =>
  page.evaluate(() =>
    window.dispatchEvent(
      new Event('beforeinstallprompt', { cancelable: true }),
    ),
  )

test('Chrome finds nothing that keeps the app from being installed', async ({
  page,
  context,
}) => {
  await page.goto('/entrar')
  await page.evaluate(async () => navigator.serviceWorker.ready)
  const devtools = await context.newCDPSession(page)
  const { installabilityErrors } = await devtools.send(
    'Page.getInstallabilityErrors',
  )
  // Every Playwright context is incognito, where Chrome installs nothing;
  // anything else (the manifest, an icon, the worker) is the app's.
  expect(
    installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito'),
  ).toEqual([])
  const { errors } = await devtools.send('Page.getAppManifest')
  expect(errors).toEqual([])
})

test('without network, a navigation shows the offline page', async ({
  page,
  context,
}) => {
  await page.goto('/entrar')
  const scope = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).scope,
  )
  expect(new URL(scope).pathname).toBe('/')

  await context.setOffline(true)
  await page.goto('/sessoes')

  await expect(
    page.getByRole('heading', { level: 1, name: 'Sem conexão' }),
  ).toBeVisible()
  await expect(
    page.getByText('A página abre sozinha quando a conexão voltar.'),
  ).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByRole('heading', { name: 'Sem conexão' })).toHaveCount(
    0,
  )
})

test(
  'the offline page keeps the tabs, and Voltar goes back',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    await page.goto('/entrar')
    await page.evaluate(async () => navigator.serviceWorker.ready)
    await context.setOffline(true)
    await page.goto('/sessoes')
    await expect(
      page.getByRole('heading', { level: 1, name: 'Sem conexão' }),
    ).toBeVisible()
    await snap(page, info, 'offline-tabs')
    for (const [name, href] of [
      ['Início', '/'],
      ['Explorar', '/explorar'],
      ['Sessões', '/sessoes'],
      ['Amigos', '/amigos'],
      ['Você', '/voce'],
    ])
      await expect(tab(page, name)).toHaveAttribute('href', href)
    // The tabs never cover the buttons: at the foot on the phone, the
    // page's room above them; at the top from 900px.
    const voltar = page.getByRole('button', { name: 'Voltar' })
    const bar = await page
      .getByRole('navigation', { name: 'Principal' })
      .boundingBox()
    const button = await voltar.boundingBox()
    if (info.project.name === 'mobile')
      expect(button!.y + button!.height).toBeLessThanOrEqual(bar!.y)
    else expect(bar!.y + bar!.height).toBeLessThanOrEqual(button!.y)
    // Still offline: the page would open by itself with the connection.
    await voltar.click()
    await expect(page).toHaveURL(/\/entrar$/)
  },
)

for (const [way, role, name, path] of [
  ['Voltar', 'button', 'Voltar', '/entrar'],
  ['a tab', 'link', 'Amigos', '/amigos'],
] as const)
  test(`the connection returning as ${way} leaves the offline page does not hold her there`, async ({
    page,
    context,
  }) => {
    await page.goto('/entrar')
    await page.evaluate(async () => navigator.serviceWorker.ready)
    await context.setOffline(true)
    await page.goto('/sessoes')
    // The site answers again in the instant between the tap and the next page.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { get: () => true })
      window.fetch = () => Promise.resolve(new Response())
      addEventListener(
        'beforeunload',
        () => dispatchEvent(new Event('online')),
        { once: true },
      )
    })
    const asked: string[] = []
    page.on('request', (request) => {
      if (request.isNavigationRequest())
        asked.push(new URL(request.url()).pathname)
    })
    await page.getByRole(role, { name, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`, 'u'))
    // Asking for the old page again undoes her tap whenever it wins the race.
    expect(asked).toEqual([path])
  })

test(
  'offline Explore keeps saved films and opens known facts for an unseen title',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    await page.goto('/explorar')
    await saved(page)
    const film = page
      .locator('[aria-label="Títulos"] a[href^="/filme/"]')
      .first()
    await expect(film).toBeVisible()
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByText(/Cópia salva/)).toBeVisible()
    await snap(page, info, 'saved-explore')
    await context.setOffline(false)
    await expect(
      page.getByRole('button', { name: 'Ver ordem atualizada' }),
    ).toBeVisible()
    await context.setOffline(true)
    await page
      .getByRole('link', { name: /Pequenos Milagres/ })
      .first()
      .click()
    await expect(page.getByText(/Dados do cartão/)).toBeVisible()
    await snap(page, info, 'offline-card')
    await expect(page.locator('main section')).toContainText('2019')
    await expect(page.getByRole('button', { name: 'Voltar' })).toBeVisible()
    // The page opens by itself as the connection returns (#3169).
    await expect(
      page.getByRole('button', { name: 'Tentar de novo' }),
    ).toHaveCount(0)
    await context.setOffline(false)
    await expect(page.getByText(/Dados do cartão/)).toHaveCount(0)
    await expect(page.locator('h1')).toContainText('Pequenos Milagres')
  },
)

test('a visitor can reopen a film from the browser cache, varying by login', async ({
  page,
}) => {
  const response = await page.goto('/filme/tt9000601')
  expect(response?.headers()['cache-control']).toBe('public, max-age=600')
  expect(response?.headers().vary).toMatch(/cookie/i)
})

test('a verified tab can read its saved page but a cold tab cannot', async ({
  page,
  context,
}) => {
  await loginAsBruno(page)
  await saved(page)
  await tab(page, 'Você').click()
  await expect(page).toHaveURL(/\/voce$/)
  await saved(page)
  await expect(page.locator('h1')).toContainText('Bruno')
  const response = await page.goto('/filme/tt9000601')
  expect(response?.headers()['cache-control']).toContain('no-store')
  await saved(page)
  await context.setOffline(true)
  await tab(page, 'Você').click()
  await expect(page.getByText(/Cópia salva/)).toBeVisible()
  await expect(page.locator('h1')).toHaveText('Você')
  const cold = await context.newPage()
  await cold.goto('/voce')
  await expect(cold.getByRole('heading', { name: 'Sem conexão' })).toBeVisible()
  // The connection's return opens the page by itself (#3169).
  await context.setOffline(false)
  await cold.getByRole('button', { name: 'Sair', exact: true }).click()
  await expect(cold).toHaveURL(/\/entrar$/)
  await expect(page.getByText(/Cópia salva/)).toHaveCount(0)
})

test('without network, the tabs open the pages a verified tab saved', async ({
  page,
  context,
}) => {
  await loginAsBruno(page)
  await page.goto('/voce')
  await saved(page)
  await context.setOffline(true)
  const offline = page.getByRole('heading', { name: 'Sem conexão' })
  // Amigos was never opened, so there is no copy of it.
  await reactHydrated(tab(page, 'Amigos'))
  await tab(page, 'Amigos').click()
  await expect(offline).toBeVisible()
  await tab(page, 'Você').click()
  await expect(page.getByText(/Cópia salva/)).toBeVisible()
  await expect(page.locator('h1')).toHaveText('Você')
  await tab(page, 'Amigos').click()
  await expect(offline).toBeVisible()
  // A tab nobody verified gets no copy from the tabs either.
  const cold = await context.newPage()
  await cold.goto('/amigos')
  await tab(cold, 'Você').click()
  await expect(cold).toHaveURL(/\/voce$/)
  await expect(cold.getByRole('heading', { name: 'Sem conexão' })).toBeVisible()
  await expect(cold.getByText(/Cópia salva/)).toHaveCount(0)
})

test('a saved page expires after a week', async ({ page, context }) => {
  await page.goto('/explorar')
  await saved(page)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByText(/Cópia salva/)).toBeVisible()
  await page.clock.setFixedTime(new Date(Date.now() + 8 * 86400000))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sem conexão' })).toBeVisible()
})

// A page the browser loads (#2685): the worker is installed, no page of ours
// is open, and the server holds the document until the test lets it go. The
// hold stands for the slow server, which the fixture's own never is.
async function coldOpen(page: Page, path: string) {
  const context = page.context()
  await page.goto('/entrar')
  await page.evaluate(async () => navigator.serviceWorker.ready)
  const origin = new URL(page.url()).origin
  const held = Promise.withResolvers<'answer' | 'fail'>()
  let asked = 0
  await context.route(origin + path, async (route) => {
    asked += 1
    await ((await held.promise) === 'fail' ? route.abort() : route.continue())
  })
  const cold = await context.newPage()
  await cold.clock.install()
  await page.close()
  const titles: string[] = []
  cold.on('domcontentloaded', () => {
    void cold.title().then(
      (title) => titles.push(title),
      () => undefined,
    )
  })
  await cold.goto(origin + path, { waitUntil: 'commit' })
  await expect(cold.locator('main[aria-busy=true]')).toBeVisible()
  return { cold, held, titles, requests: () => asked }
}

test(
  'a slow cold open shows the skeleton, then the page opens by itself from the one request',
  { tag: '@layout' },
  async ({ page }, info) => {
    const { cold, held, titles, requests } = await coldOpen(
      page,
      '/filme/tt9000601',
    )
    await snap(cold, info, 'slow-cold-open')
    await expect(cold.locator('main')).toHaveText('Abrindo a página')
    await expect(cold.locator('html')).toHaveAttribute('data-theme', 'dark')
    // Kept since the first install: a stalled server cannot hold its paint.
    const styled = await cold.evaluate(async () => {
      const link = document.querySelector<HTMLLinkElement>(
        'link[rel=stylesheet]',
      )
      return (await caches.match(link!.href))?.ok
    })
    expect(styled).toBe(true)

    held.resolve('answer')
    await expect(cold.locator('h1')).toContainText('Pequenos Milagres')
    await expect(cold).toHaveURL(/\/filme\/tt9000601$/)
    expect(requests()).toBe(1)
    expect(titles.join()).not.toContain('Sem conexão')
    // The page took the skeleton's place in the history.
    await cold.goBack()
    expect(cold.url()).toBe('about:blank')
  },
)

test(
  'a cold open that takes 10 s did not open, with the way home alone',
  { tag: '@layout' },
  async ({ page }, info) => {
    const { cold, held, requests } = await coldOpen(page, '/filme/tt9000601')
    try {
      await cold.clock.fastForward(7000)
      const error = cold.getByRole('alert')
      await expect(
        error.getByRole('heading', { name: 'Esta página não abriu' }),
      ).toBeVisible()
      await expect(error.getByRole('button')).toHaveCount(0)
      await snap(cold, info, 'cold-open-not-opened')
      expect(requests()).toBe(1)
      await error.getByRole('link', { name: 'Ir para o início' }).click()
      await expect(cold).toHaveURL(/\/$/)
      await expect(cold.locator('h1')).toBeVisible()
    } finally {
      held.resolve('answer')
    }
  },
)

test('a slow cold open follows the redirect it was waiting for', async ({
  page,
}) => {
  const { cold, held, requests } = await coldOpen(page, '/voce')
  held.resolve('answer')
  await expect(cold).toHaveURL(/\/entrar/)
  await expect(cold.locator('h1')).toBeVisible()
  expect(requests()).toBe(1)
})

test('a slow cold open whose network then fails is asked once more, then says "Sem conexão"', async ({
  page,
}) => {
  const { cold, held, requests } = await coldOpen(page, '/filme/tt9000601')
  held.resolve('fail')
  await expect(cold.getByRole('heading', { name: 'Sem conexão' })).toBeVisible()
  expect(requests()).toBe(2)
})

test('a page she left for a slow one gives way to its skeleton', async ({
  page,
  context,
}) => {
  await page.goto('/explorar')
  await page.evaluate(async () => navigator.serviceWorker.ready)
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  const release = Promise.withResolvers<void>()
  let asked = 0
  await context.route('**/filme/tt9000601', async (route) => {
    asked += 1
    await release.promise
    await route.continue()
  })
  try {
    await page.goto('/filme/tt9000601', { waitUntil: 'commit' })
    await expect(page.locator('main[aria-busy=true]')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  } finally {
    release.resolve()
  }
  await expect(page.locator('h1')).toContainText('Pequenos Milagres')
  expect(asked).toBe(1)
})

test.describe('Android installation', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile' })
  test('an empty channel never falls back to a web install', async ({
    page,
  }) => {
    await page.route('**/android/estavel/Finder.apk', (route) =>
      route.fulfill({ status: 404 }),
    )
    await loginAsBruno(page)
    // This page's own: the invite of the page she leaves asks for it too.
    const probe = page.waitForResponse(
      (response) =>
        response.url().endsWith('/android/estavel/Finder.apk') &&
        response.frame().url().endsWith('/voce/sobre'),
    )
    await page.goto('/voce/sobre')
    expect((await probe).request().method()).toBe('HEAD')
    expect(await promptShows(page)).toBe(false)
    await expect(page.getByText('Instalar o app')).toHaveCount(0)
    await expect(page.getByText('Baixar o Finder para Android')).toHaveCount(0)
  })
  test('no web install shows before the page hydrates, nor on Entrar, which never does (#3275)', async ({
    page,
  }) => {
    await page.route('**/assets/*.js', (route) => route.abort())
    for (const path of ['/explorar', '/entrar']) {
      await page.goto(path)
      expect(await promptShows(page), path).toBe(false)
    }
  })
  test('the installed web app is offered the APK in Sobre o Finder alone, once its edits are sent', async ({
    page,
  }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'standalone', { value: true }),
    )
    await serveStableApk(page)
    await loginAsBruno(page)
    await noInvite(page)
    await page.goto('/voce/sobre')
    const link = page.getByRole('link', {
      name: 'Baixar o Finder para Android',
    })
    await expect(link).toBeVisible()
    await offlineEdits(page, [{ id: 'test', person: 'other' }])
    await expect(link).toHaveCount(0)
    await offlineEdits(page, [])
    await expect(link).toBeVisible()
  })

  test(
    'the first visit opens the invite with the stable APK, and no later one does',
    { tag: '@layout' },
    async ({ page }, info) => {
      await serveStableApk(page)
      await page.goto('/explorar')
      const invite = inviteOf(page)
      await expect(invite).toBeVisible()
      await expect(
        invite.getByRole('link', { name: 'Instalar o app' }),
      ).toHaveAttribute('href', '/android/estavel/Finder.apk')
      await snap(page, info, 'invite-android')
      // Once she took the APK, the way into the installed app (#3198).
      const open = page.getByRole('link', { name: 'Abrir o Finder' })
      await expect(open).toHaveCount(0)
      await invite
        .getByRole('link', { name: 'Instalar o app' })
        .evaluate((link) => {
          link.addEventListener('click', (event) => event.preventDefault())
          ;(link as HTMLElement).click()
        })
      await expect(open).toHaveAttribute('href', 'finder://conectado')
      await snap(page, info, 'invite-downloaded')
      await invite.getByRole('button', { name: 'Fechar' }).click()
      await expect(invite).toHaveCount(0)

      await loginAsBruno(page)
      await noInvite(page)
      await expect(page.getByText('Instalar o app')).toHaveCount(0)
      // The way back.
      await page.goto('/voce/sobre')
      await expect(
        page.getByRole('link', { name: 'Baixar o Finder para Android' }),
      ).toHaveAttribute('href', '/android/estavel/Finder.apk')
      await expect(open).toBeVisible()
      await snap(page, info, 'settings')
    },
  )

  test('without a stable APK the invite waits for one', async ({ page }) => {
    await page.route('**/android/estavel/Finder.apk', (route) =>
      route.fulfill({ status: 404 }),
    )
    await page.goto('/explorar')
    await noInvite(page)
    await page.unroute('**/android/estavel/Finder.apk')
    await serveStableApk(page)
    await page.reload()
    await expect(inviteOf(page)).toBeVisible()
  })

  for (const key of ['finder.android.dismissed', 'filmes:instalar-agora-nao'])
    test(`whoever said Agora não to the old invite (${key}) is not invited`, async ({
      page,
    }) => {
      await page.addInitScript((k) => localStorage.setItem(k, '1'), key)
      await serveStableApk(page)
      await page.goto('/explorar')
      await noInvite(page)
    })
})

test(
  'Sobre o Finder says the version is the latest and keeps the news by date',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/voce')
    // The version is on the row, and nothing else of it is loose on Você.
    const row = page.getByRole('link', { name: /^Sobre o Finder/ })
    await expect(row).toHaveText(/^Sobre o Finder\s*Versão \d+$/)
    await expect(page.getByRole('region', { name: 'Atualização' })).toHaveCount(
      0,
    )
    await expect(page.getByRole('link', { name: 'Termos de uso' })).toHaveCount(
      0,
    )
    await snap(page, info, 'you-current')
    await reactHydrated(row)
    await row.click()
    await expect(page).toHaveURL(/\/voce\/sobre$/)
    const version = page.getByRole('region', { name: 'Versão' })
    await expect(version.getByText('Em dia')).toBeVisible()
    await expect(version.getByText(/^Código para suporte: \w+$/)).toBeVisible()
    await version.getByRole('button', { name: 'Verificar' }).click()
    await expect(version.getByText('Em dia')).toBeVisible()
    await snap(page, info, 'about-current')

    const news = page.getByRole('region', { name: 'Novidades' })
    const dates = await news
      .locator('time')
      .evaluateAll((all) => all.map((time) => time.getAttribute('datetime')!))
    expect(dates).toEqual([...dates].sort().reverse())
    const [latest, previous] = [0, 1].map((at) =>
      news.getByRole('group').nth(at),
    )
    await expect(latest!.getByRole('listitem').first()).toBeVisible()
    await expect(previous!.getByRole('listitem').first()).toBeHidden()
    await previous!.locator('summary').click()
    await expect(previous!.getByRole('listitem').first()).toBeVisible()

    await page.context().setOffline(true)
    await version.getByRole('button', { name: 'Verificar' }).click()
    await expect(version.getByText('Não foi possível verificar')).toBeVisible()
    await page.context().setOffline(false)
  },
)

/** Marks the document: a tab that loads another one loses the mark. */
const mark = (page: Page) =>
  page.evaluate(() => {
    ;(window as { oldTab?: true }).oldTab = true
  })
const marked = (page: Page) =>
  page.evaluate(() => (window as { oldTab?: true }).oldTab === true)

/** The app behind an address of its own, which can go on to a next version:
 * its worker's script and its documents then say so. In front of the server,
 * because Chrome checks for a new script by itself, past Playwright. */
async function siteOf(server: string, run: (site: Site) => Promise<void>) {
  let live = false
  const proxy = createServer((request, response) => {
    void (async () => {
      const {
        host: _host,
        connection: _connection,
        ...headers
      } = request.headers
      const answer = await fetch(server + request.url, {
        method: request.method,
        headers: headers as Record<string, string>,
        redirect: 'manual',
      })
      const type = answer.headers.get('content-type') ?? ''
      let body = Buffer.from(await answer.arrayBuffer())
      if (
        live &&
        /javascript|html/u.test(type) &&
        !request.url!.includes('/assets/')
      )
        body = Buffer.from(
          body
            .toString()
            .replace(/^const BUILD = "\w+"/u, 'const BUILD = "next"')
            .replace(/data-build="\w+"/u, 'data-build="next"'),
        )
      const kept = [...answer.headers].filter(
        ([name]) =>
          !/^(?:content-(?:length|encoding)|transfer-encoding|connection)$/u.test(
            name,
          ),
      )
      response.writeHead(answer.status, Object.fromEntries(kept)).end(body)
    })().catch(() => response.destroy())
  })
  await new Promise<void>((done) => proxy.listen(0, 'localhost', done))
  const { port } = proxy.address() as AddressInfo
  try {
    await run({
      origin: `http://localhost:${port}`,
      async release(page) {
        await page.evaluate(async () => navigator.serviceWorker.ready)
        live = true
        await page.evaluate(async () => {
          await (await navigator.serviceWorker.ready).update()
        })
      },
    })
  } finally {
    proxy.closeAllConnections()
    proxy.close()
  }
}
type Site = {
  origin: string
  /** The next version goes live, and `page` finds it. */
  release: (page: Page) => Promise<void>
}

const updateTest = test.extend<{ site: Site }>({
  site: ({ baseURL }, run) => siteOf(baseURL!, run),
})

const updateNotice = (page: Page) =>
  page.getByRole('region', { name: 'Atualização' })
const onNextVersion = (page: Page) =>
  expect(page.locator('html[data-build="next"]')).toBeAttached()

updateTest(
  'Atualizar changes its own tab and leaves the one playing alone, which changes at its next page',
  async ({ page, context, site }, info) => {
    await loginAsBruno(page)
    await page.goto(site.origin + '/voce')
    const playing = await context.newPage()
    await playing.goto(site.origin + '/explorar')
    await reactHydrated(tab(playing, 'Explorar'))
    await playing.evaluate(() => {
      const video = document.createElement('video')
      const canvas = document.createElement('canvas')
      const pen = canvas.getContext('2d')!
      video.srcObject = canvas.captureStream()
      const draw = () => {
        pen.fillRect(0, 0, 9, 9)
        requestAnimationFrame(draw)
      }
      draw()
      video.muted = true
      document.body.append(video)
      return video.play()
    })
    await mark(playing)
    await site.release(page)

    const notice = updateNotice(page)
    await expect(notice).toContainText('Atualização pronta')
    await snap(page, info, 'you-ready')
    await mark(page)
    await notice.getByRole('button', { name: 'Atualizar' }).click()
    await onNextVersion(page)
    expect(await marked(page)).toBe(false)
    await expect(
      page.getByRole('link', { name: /^Sobre o Finder/ }),
    ).toBeVisible()
    await expect(notice).toHaveCount(0)
    await snap(page, info, 'you-updated')

    // The other tab goes on, with the pages of its own version.
    await tab(playing, 'Você').click()
    await expect(updateNotice(playing)).toBeVisible()
    expect(await marked(playing)).toBe(true)
    await playing.getByRole('link', { name: /^Sobre o Finder/ }).click()
    const version = playing.getByRole('region', { name: 'Versão' })
    await expect(version.getByText('Atualização pronta')).toBeVisible()
    await snap(playing, info, 'about-ready')
    expect(await marked(playing)).toBe(true)
    expect(
      await playing
        .locator('body > video')
        .evaluate((video) => (video as HTMLVideoElement).paused),
    ).toBe(false)

    await playing.locator('body > video').evaluate((video) => video.remove())
    await tab(playing, 'Sessões').click()
    await expect(playing).toHaveURL(/\/sessoes$/)
    await onNextVersion(playing)
    expect(await marked(playing)).toBe(false)
  },
)

updateTest(
  'a waiting version holds for forms, playback, casting and saved edits',
  async ({ page, site }, info) => {
    await loginAsBruno(page)
    await page.goto(site.origin + '/voce')
    await site.release(page)
    await mark(page)
    const notice = updateNotice(page)
    const apply = notice.getByRole('button', { name: 'Atualizar' })
    const sessions = page.getByRole('heading', { name: 'Sessões', level: 1 })
    const blocked = page.getByText(/Conclua as alterações/)
    const pending = page.getByRole('complementary', {
      name: 'Alterações pendentes',
    })
    await expect(apply).toBeVisible()
    // Neither the tap nor the next page takes it.
    for (const kind of ['textarea', 'video', 'cast', 'toast', 'edit']) {
      if (kind === 'edit') {
        // A conflict, which only she can send.
        await offlineEdits(page, [
          {
            id: 'test',
            person: 'bruno',
            version: '',
            conflict: 'other',
            film: 'tt9000601',
            input: { title: 'Pequenos Milagres', action: 'registrar' },
          },
        ])
        await expect(pending).toBeVisible()
      }
      await page.evaluate((what) => {
        if (what === 'edit') return
        const node = document.createElement(
          what === 'textarea' || what === 'video' ? what : 'div',
        )
        node.id = 'busy-test'
        if (what === 'cast') node.dataset.casting = ''
        if (what === 'toast') node.className = 'ds-toast'
        if (node instanceof HTMLTextAreaElement) node.value = 'Ainda escrevendo'
        document.body.append(node)
      }, kind)
      if (kind !== 'toast') {
        await apply.click()
        await expect(blocked).toBeVisible()
        if (kind === 'video') await snap(page, info, 'you-blocked')
      }
      await tab(page, 'Sessões').click()
      await expect(page).toHaveURL(/\/sessoes$/)
      await expect(sessions).toBeVisible()
      await page.goBack()
      await expect(apply).toBeVisible()
      expect(await marked(page)).toBe(true)
      await page.evaluate(() => document.querySelector('#busy-test')?.remove())
      await offlineEdits(page, [])
      await expect(pending).toHaveCount(0)
    }

    // Free, the next page takes it, and Back returns to where she was.
    await tab(page, 'Sessões').click()
    await onNextVersion(page)
    await expect(page).toHaveURL(/\/sessoes$/)
    await expect(sessions).toBeVisible()
    expect(await marked(page)).toBe(false)
    expect(
      await page.evaluate(
        () => (history.state as { __TSR_index?: number }).__TSR_index,
      ),
    ).toBeGreaterThan(0)
    // The only tab: the worker of its version takes over by itself. Before
    // Back: a page asked for while Chrome stops the old worker starts it again,
    // and the new one then waits until the old is idle, 30 s for a person and
    // for good here, where Playwright's debugger keeps it running (#3609).
    await expect
      .poll(() =>
        page.evaluate(
          async () => (await navigator.serviceWorker.ready).waiting === null,
        ),
      )
      .toBe(true)
    await page.goBack()
    await expect(page).toHaveURL(/\/voce$/)
    await expect(
      page.getByRole('link', { name: /^Sobre o Finder/ }),
    ).toBeVisible()
    await page.getByRole('link', { name: /^Sobre o Finder/ }).click()
    await expect(
      page.getByRole('region', { name: 'Versão' }).getByText('Em dia'),
    ).toBeVisible()
  },
)

test.describe('Apple installation', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1.15',
  })
  test('keeps the home screen instructions', async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/voce/sobre')
    await inviteOf(page).getByRole('button', { name: 'Agora não' }).click()
    await expect(inviteOf(page)).toHaveCount(0)
    await page.getByRole('button', { name: /Instalar o app/ }).click()
    await expect(page.getByText('Toque em Compartilhar')).toBeVisible()
  })

  test('the invite shows the steps in the same sheet, once', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 412, height: 915 })
    await page.goto('/explorar')
    const invite = inviteOf(page)
    await expect(invite).toBeVisible()
    await snap(page, info, 'invite-iphone')
    await invite.getByRole('button', { name: 'Instalar o app' }).click()
    await expect(invite.getByText('Toque em Compartilhar')).toBeVisible()
    await snap(page, info, 'invite-iphone-steps')
    await noInvite(page)
  })

  test('the invite waits for the player, another sheet and the link to a vote', async ({
    page,
  }) => {
    await page.clock.install()
    for (const waits of ['video', 'dialog'] as const) {
      await page.addInitScript((tag) => {
        addEventListener('DOMContentLoaded', () => {
          const node = document.createElement(tag)
          node.className = 'in-the-way'
          node.toggleAttribute('open', true)
          document.documentElement.append(node)
        })
      }, waits)
    }
    const invite = inviteOf(page)
    await page.goto('/participar', { waitUntil: 'networkidle' })
    await page.evaluate(() =>
      document.querySelectorAll('.in-the-way').forEach((node) => node.remove()),
    )
    await page.clock.runFor(5000)
    await expect(invite).toHaveCount(0)

    await page.goto('/explorar', { waitUntil: 'networkidle' })
    for (const tag of ['video', 'dialog']) {
      await page.clock.runFor(5000)
      await expect(invite).toHaveCount(0)
      await page.evaluate(
        (name) => document.querySelector(`${name}.in-the-way`)!.remove(),
        tag,
      )
    }
    await page.clock.runFor(1000)
    await expect(invite).toBeVisible()
  })
})

test.describe('inside another app', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22F76 Instagram 385.0.0.29.74',
    viewport: { width: 412, height: 915 },
  })
  test('the invite points to the browser and comes back until Agora não', async ({
    page,
  }, info) => {
    await page.goto('/explorar')
    const invite = inviteOf(page)
    await invite.getByRole('button', { name: 'Abrir no navegador' }).click()
    await expect(
      invite.getByRole('button', { name: 'Copiar o link' }),
    ).toBeVisible()
    await snap(page, info, 'invite-in-app-steps')
    await invite.getByRole('button', { name: 'Fechar' }).click()
    await expect(invite).toHaveCount(0)
    await page.reload()
    await invite.getByRole('button', { name: 'Agora não' }).click()
    await noInvite(page)
  })
})

test('desktop leaves installation to the browser', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'an Android phone gets the Finder app instead')
  await loginAsBruno(page)
  await noInvite(page)
  await page.goto('/voce/sobre')
  await reactHydrated(page.getByRole('button', { name: 'Verificar' }))
  await expect(page.getByText('Aplicativo', { exact: true })).toHaveCount(0)
  const allowed = await page.evaluate(() =>
    window.dispatchEvent(
      new Event('beforeinstallprompt', { cancelable: true }),
    ),
  )
  expect(allowed).toBe(true)
})

test('locked edits require a logout decision without showing their content', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/voce')
  await reactHydrated(page.getByRole('button', { name: 'Sair', exact: true }))
  await offlineEdits(
    page,
    [
      {
        person: 'bruno',
        id: 'private',
        film: 'tt9000601',
        input: { title: 'Segredo', action: 'registrar' },
      },
    ],
    'bruno',
  )
  const leave = page.getByRole('button', { name: 'Sair', exact: true })
  await leave.click()
  await expect(page.getByText('Cancelar', { exact: true })).toBeVisible()
  await expect(page.getByText(/Segredo/)).toHaveCount(0)
  await snap(page, info, 'locked-logout')
  await page.getByText('Cancelar', { exact: true }).click()
  await leave.click()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByText('Descartar e sair').click()
  await expect(page).not.toHaveURL(/\/voce$/)
  expect(await offlineEdits(page)).toEqual([])
})
