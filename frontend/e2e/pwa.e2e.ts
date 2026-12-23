// The installable app (#576): Chrome reads the manifest every page links
// and finds it installable, the service worker it registers, and the
// offline page a navigation without network gets. The manifest's fields
// and icons are `src/platform/pwa.test.ts`'s.

import type { Page } from '@playwright/test'
import { expect, test, loginAsBruno, tab, snap, reactHydrated } from './support'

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
    page.getByText('O Finder volta quando a internet voltar.'),
  ).toBeVisible()
  await context.setOffline(false)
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
    await context.setOffline(false)
    await voltar.click()
    await expect(page).toHaveURL(/\/entrar$/)
  },
)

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
    await context.setOffline(false)
    await page.getByRole('button', { name: 'Tentar de novo' }).click()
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
  await context.setOffline(false)
  await cold.goto('/voce')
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

test.describe('client navigation', () => {
  test.use({ serviceWorkers: 'block' })
  test('a stalled navigation offers recovery and ends the wait', async ({
    page,
  }) => {
    await loginAsBruno(page)
    await page.goto('/voce')
    await page.clock.install()
    const stalled = Promise.withResolvers<void>()
    await page.route('**/_serverFn/**', async (route) => {
      await stalled.promise
      await route.continue()
    })
    await reactHydrated(tab(page, 'Explorar'))
    const request = page.waitForRequest('**/_serverFn/**')
    await tab(page, 'Explorar').click()
    await request
    await expect(page).toHaveURL(/\/explorar$/)
    await page.clock.fastForward(3000)
    await expect(page.getByText('A página está demorando.')).toBeVisible()
    await page.clock.fastForward(7000)
    await expect(page).toHaveURL(/\/voce$/)
    stalled.resolve()
    await expect(page.getByText('O tempo de espera acabou.')).toBeVisible()
    await page.getByRole('button', { name: 'Voltar', exact: true }).click()
    await expect(page).toHaveURL(/\/voce$/)
  })

  test('retry leaves the stalled request behind without reloading the document @layout', async ({
    page,
  }, info) => {
    await loginAsBruno(page)
    await page.goto('/voce')
    await page.clock.install()
    await page.evaluate(() => {
      document.documentElement.dataset.sameDocument = 'yes'
    })
    const release = Promise.withResolvers<void>()
    let stalled = true
    await page.route('**/_serverFn/**', async (route) => {
      if (stalled) await release.promise
      await route.continue()
    })
    try {
      await reactHydrated(tab(page, 'Explorar'))
      const first = page.waitForRequest('**/_serverFn/**')
      await tab(page, 'Explorar').click()
      const initial = await first
      await page.clock.fastForward(3000)
      const retry = page.getByRole('button', { name: 'Tentar de novo' })
      await expect(retry).toBeVisible()
      await snap(page, info, 'retry')
      stalled = false
      const fresh = page.waitForRequest(
        (request) =>
          new URL(request.url()).pathname === new URL(initial.url()).pathname,
      )
      await retry.click()
      await fresh
      await expect(
        page.getByRole('searchbox', { name: 'Buscar no Catálogo' }),
      ).toBeVisible({ timeout: 6000 })
      await page.clock.fastForward(10000)
      await expect(page).toHaveURL(/\/explorar$/)
      await expect(page.locator('html')).toHaveAttribute(
        'data-same-document',
        'yes',
      )
    } finally {
      release.resolve()
    }
  })
})

// A cold open (#2685): the worker is installed, no page of ours is open, and
// the server holds the document until the test lets it go. The hold stands
// for the slow server, which the fixture's own never is.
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
  await page.close()
  const titles: string[] = []
  cold.on('domcontentloaded', () => {
    void cold.title().then(
      (title) => titles.push(title),
      () => undefined,
    )
  })
  await cold.goto(origin + path, { waitUntil: 'commit' })
  await expect(
    cold.getByRole('heading', { level: 1, name: 'A página está demorando.' }),
  ).toBeVisible()
  return { cold, held, titles, requests: () => asked }
}

test(
  'a slow cold open says so, then the page opens by itself from the one request',
  { tag: '@layout' },
  async ({ page }, info) => {
    const { cold, held, titles, requests } = await coldOpen(
      page,
      '/filme/tt9000601',
    )
    await snap(cold, info, 'slow-cold-open')
    // Kept since the first install: a stalled server cannot hold its paint.
    const styled = await cold.evaluate(async () => {
      const link = document.querySelector<HTMLLinkElement>(
        'link[rel=stylesheet]',
      )
      return (await caches.match(link!.href))?.ok
    })
    expect(styled).toBe(true)
    const retry = cold.getByRole('button', { name: 'Tentar de novo' })
    const bar = await cold
      .getByRole('navigation', { name: 'Principal' })
      .boundingBox()
    const button = await retry.boundingBox()
    if (info.project.name === 'mobile')
      expect(button!.y + button!.height).toBeLessThanOrEqual(bar!.y)
    else expect(bar!.y + bar!.height).toBeLessThanOrEqual(button!.y)
    await retry.click()
    await expect(cold.getByRole('status')).toContainText('Ainda sem resposta.')
    expect((await retry.boundingBox())!.y).toBe(button!.y)
    await snap(cold, info, 'slow-cold-open-retry')

    held.resolve('answer')
    await expect(cold.locator('h1')).toContainText('Pequenos Milagres')
    await expect(cold).toHaveURL(/\/filme\/tt9000601$/)
    expect(requests()).toBe(1)
    expect(titles.join()).not.toContain('Sem conexão')
    // The page took the message's place in the history.
    await cold.goBack()
    expect(cold.url()).toBe('about:blank')
  },
)

test('a slow cold open follows the redirect it was waiting for', async ({
  page,
}) => {
  const { cold, held, requests } = await coldOpen(page, '/voce')
  held.resolve('answer')
  await expect(cold).toHaveURL(/\/entrar/)
  await expect(cold.locator('h1')).not.toContainText('demorando')
  expect(requests()).toBe(1)
})

test('a slow cold open whose network then fails says "Sem conexão"', async ({
  page,
}) => {
  const { cold, held, requests } = await coldOpen(page, '/filme/tt9000601')
  held.resolve('fail')
  await expect(cold.getByRole('heading', { name: 'Sem conexão' })).toBeVisible()
  expect(requests()).toBe(1)
})

test('a controlled document can still open after the warning', async ({
  page,
  context,
}) => {
  await page.goto('/explorar')
  await page.evaluate(async () => navigator.serviceWorker.ready)
  const release = Promise.withResolvers<void>()
  await context.route('**/filme/tt9000601', async (route) => {
    await release.promise
    await route.continue()
  })
  const opened: string[] = []
  page.on('response', (response) => {
    if (response.request().isNavigationRequest()) opened.push(response.url())
  })
  try {
    // Playwright locators wait for the new document to commit. Observe
    // the controls on the outgoing page while that request is pending.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const observer = new MutationObserver(() => {
            const warning = document.querySelector('[role=alert]')?.textContent
            if (
              warning?.includes('A página está demorando.') &&
              warning.includes('Tentar de novo') &&
              warning.includes('Voltar')
            ) {
              observer.disconnect()
              // The worker asks about the same 3 s: give it the time to
              // put its own message here, which it must not (#2685).
              setTimeout(resolve, 1000)
            }
          })
          observer.observe(document.body, { childList: true, subtree: true })
          location.assign('/filme/tt9000601')
        }),
    )
  } finally {
    release.resolve()
  }
  await expect(page.locator('h1')).toContainText('Pequenos Milagres')
  expect(opened).toHaveLength(1)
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
    const probe = page.waitForResponse((response) =>
      response.url().endsWith('/android/estavel/Finder.apk'),
    )
    await page.goto('/voce/sobre')
    expect((await probe).request().method()).toBe('HEAD')
    expect(
      await page.evaluate(() =>
        window.dispatchEvent(
          new Event('beforeinstallprompt', { cancelable: true }),
        ),
      ),
    ).toBe(false)
    await expect(page.getByText('Instalar o app')).toHaveCount(0)
    await expect(page.getByText('Baixar o Finder para Android')).toHaveCount(0)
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
    await page.evaluate(() => {
      localStorage.setItem('finder.edits.v1.test', '{"person":"other"}')
      window.dispatchEvent(new Event('finder-edits'))
    })
    await expect(link).toHaveCount(0)
    await page.evaluate(() => {
      localStorage.removeItem('finder.edits.v1.test')
      window.dispatchEvent(new Event('finder-edits'))
    })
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

test('a waiting worker respects other tabs, forms, playback, casting and saved edits', async ({
  page,
  context,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/voce')
  const other = await context.newPage()
  await other.goto('/explorar')
  await reactHydrated(tab(other, 'Explorar'))
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    await navigator.serviceWorker.register('/sw.js?next', { scope: '/' })
  })
  const notice = page.getByRole('region', { name: 'Atualização' })
  await expect(notice).toContainText('Atualização pronta')
  await snap(page, info, 'you-ready')
  // The page says the same, with the one tap on it too.
  const sobre = page.getByRole('link', { name: /^Sobre o Finder/ })
  await sobre.click()
  await expect(
    page
      .getByRole('region', { name: 'Versão' })
      .getByText('Atualização pronta'),
  ).toBeVisible()
  await snap(page, info, 'about-ready')
  await tab(page, 'Você').click()
  const apply = notice.getByRole('button', { name: 'Atualizar' })
  await apply.click()
  await expect(page.getByText(/Feche as outras abas/)).toBeVisible()
  await snap(page, info, 'waiting')
  await other.close()
  for (const tag of ['textarea', 'video', 'div', 'edit']) {
    await page.evaluate((kind) => {
      if (kind === 'edit')
        return localStorage.setItem(
          'finder.edits.v1.test',
          '{"person":"other"}',
        )
      const node = document.createElement(kind)
      node.id = 'busy-test'
      if (kind === 'div') node.dataset.casting = ''
      document.body.append(node)
    }, tag)
    await apply.click()
    await expect(page.getByText(/Conclua as alterações/)).toBeVisible()
    await page.evaluate(() => {
      document.querySelector('#busy-test')?.remove()
      localStorage.removeItem('finder.edits.v1.test')
    })
  }
  await Promise.all([
    page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame()),
    apply.click(),
  ])
  await expect(sobre).toBeVisible()
  await expect(notice).toHaveCount(0)
})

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
  await page.evaluate(() => {
    localStorage.setItem(
      'finder.edits.v1.private',
      JSON.stringify({
        person: 'bruno',
        id: 'private',
        film: 'tt9000601',
        input: { title: 'Segredo', action: 'registrar' },
      }),
    )
    localStorage.setItem('finder.edits.locked', 'bruno')
    window.dispatchEvent(new Event('finder-edits'))
  })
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
  expect(
    await page.evaluate(() => localStorage.getItem('finder.edits.v1.private')),
  ).toBeNull()
})
