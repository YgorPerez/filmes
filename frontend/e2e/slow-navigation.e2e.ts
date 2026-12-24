// A page the router opens from a slow server (#3169): held reads, over the
// browser's clock. The document's own load is `pwa.e2e.ts`'s.
//
// The timings on a slow network opt in with E2E_SLOW_SAMPLES=20. Each sample
// starts in a fresh Chrome context. Keep HTTP caches and history intact for
// the second opening.
import { once } from 'node:events'
import { createServer, get } from 'node:http'
import { createGzip } from 'node:zlib'
import type { Page } from '@playwright/test'
import { expect, loginAsBruno, reactHydrated, snap, tab, test } from './support'

test.describe('a slow page', () => {
  test.use({ serviceWorkers: 'block' })

  /** Bruno's Você, with every read of the next page held by the test. */
  async function heldReads(page: Page) {
    await loginAsBruno(page)
    await page.goto('/voce')
    await reactHydrated(tab(page, 'Explorar'))
    await page.clock.install()
    const release = Promise.withResolvers<void>()
    const asked: string[] = []
    let answer: 'hold' | 'fail' = 'hold'
    await page.route('**/_serverFn/**', async (route) => {
      asked.push(route.request().url())
      if (answer === 'fail') return route.fulfill({ status: 502 })
      await release.promise
      await route.continue()
    })
    return { release, asked, fail: () => (answer = 'fail') }
  }
  const skeleton = (page: Page) => page.locator('main[aria-busy=true]')

  test('a slow page shows only its skeleton, asks once and opens @layout', async ({
    page,
  }, info) => {
    const { release, asked } = await heldReads(page)
    try {
      await tab(page, 'Explorar').click()
      await expect(page).toHaveURL(/\/explorar$/)
      await page.clock.fastForward(5000)
      await expect(skeleton(page)).toBeVisible()
      await expect(skeleton(page)).toHaveText('Abrindo a página')
      await expect(page.getByRole('alert')).toHaveCount(0)
      await snap(page, info, 'slow-page')
    } finally {
      release.resolve()
    }
    await expect(
      page.getByRole('searchbox', { name: 'Buscar no Catálogo' }),
    ).toBeVisible()
    expect(new Set(asked).size).toBe(asked.length)
  })

  test('at 10 s the page did not open, with the way home alone @layout', async ({
    page,
  }, info) => {
    const { release, asked } = await heldReads(page)
    try {
      await tab(page, 'Explorar').click()
      await expect(skeleton(page)).toBeVisible()
      await page.clock.fastForward(10_000)
      const error = page.getByRole('alert')
      await expect(
        error.getByRole('heading', { name: 'Esta página não abriu' }),
      ).toBeVisible()
      await expect(error.getByRole('button')).toHaveCount(0)
      await expect(page).toHaveURL(/\/explorar$/)
      await snap(page, info, 'page-not-opened')
      expect(new Set(asked).size).toBe(asked.length)
      release.resolve()
      await error.getByRole('link', { name: 'Ir para o início' }).click()
      await expect(page).toHaveURL(/\/$/)
      await expect(error).toHaveCount(0)
    } finally {
      release.resolve()
    }
  })

  test('a read that fails is asked once more, then the page did not open', async ({
    page,
  }) => {
    const { asked, fail } = await heldReads(page)
    fail()
    await tab(page, 'Amigos').click()
    await expect(
      page.getByRole('heading', { name: 'Esta página não abriu' }),
    ).toBeVisible()
    for (const url of new Set(asked))
      expect(asked.filter((other) => other === url)).toHaveLength(2)
  })
})

const samples = Number(process.env.E2E_SLOW_SAMPLES ?? 0)
const targets = {
  explore: 3000,
  title: 3000,
  back: 200,
  repeat: 500,
  login: 3000,
}
type Step = keyof typeof targets

// The fixture serves raw assets. Mirror the production Nginx compression
// for these reads without Playwright routing, which disables HTTP caching.
async function compressedSite(origin: string) {
  const server = createServer((request, response) => {
    const upstream = get(
      origin + (request.url ?? '/'),
      { headers: request.headers },
      (reply) => {
        const headers = { ...reply.headers }
        const compress =
          !headers['content-encoding'] &&
          /text\/|javascript|json|svg/.test(headers['content-type'] ?? '')
        if (compress) {
          headers['content-encoding'] = 'gzip'
          delete headers['content-length']
        }
        response.writeHead(reply.statusCode ?? 502, headers)
        const body = compress ? reply.pipe(createGzip({ level: 5 })) : reply
        body.pipe(response)
      },
    )
    upstream.on('error', () => response.destroy())
    response.on('close', () => upstream.destroy())
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Missing HTTP port')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    [Symbol.dispose]() {
      server.close()
      server.closeAllConnections()
    },
  }
}

async function journey(page: Page, origin: string) {
  const network = await page.context().newCDPSession(page)
  await network.send('Network.enable')
  await network.send('Network.setBlockedURLs', { urls: ['https://*'] })
  await network.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: 125000,
    uploadThroughput: 125000,
  })
  page.setDefaultTimeout(10000)
  const poster = page
    .locator('[aria-label="Títulos"] a[href^="/filme/"]')
    .first()
  // Sample on animation frames. Playwright locator retries can add hundreds
  // of milliseconds to these short intervals, especially as the intro ends.
  const grid = async () => {
    await page.waitForFunction(
      () =>
        !document.documentElement.hasAttribute('data-intro') &&
        document.querySelector('[data-chip-row] a')?.checkVisibility() &&
        document
          .querySelector('[aria-label="Títulos"] a[href^="/filme/"]')
          ?.checkVisibility(),
    )
  }
  const title = async (step: 'title' | 'repeat') => {
    await poster.scrollIntoViewIfNeeded()
    const box = await poster.boundingBox()
    if (!box) throw new Error('No visible film')
    await measure(step, async () => {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await page.waitForURL('**/filme/tt9000601', { waitUntil: 'commit' })
      await page.waitForFunction(() => {
        const heading = document.querySelector('h1')
        return (
          heading?.checkVisibility() &&
          heading.textContent.includes('Pequenos Milagres') &&
          [...document.querySelectorAll('a[href^="/entrar"]')].some(
            (link) =>
              link.textContent.trim() === 'Já vi' && link.checkVisibility(),
          )
        )
      })
    })
  }
  const times: Record<Step, number> = {
    explore: Infinity,
    title: Infinity,
    back: Infinity,
    repeat: Infinity,
    login: Infinity,
  }
  async function measure(step: Step, run: () => Promise<void>) {
    const start = performance.now()
    await run()
    times[step] = Math.ceil(performance.now() - start)
  }
  try {
    await measure('explore', async () => {
      await page.goto(origin + '/explorar', { waitUntil: 'commit' })
      await grid()
    })
    await title('title')
    await measure('back', async () => {
      await page.goBack({ waitUntil: 'commit' })
      await grid()
    })
    await title('repeat')
    await measure('login', async () => {
      await page.goto(origin + '/entrar', { waitUntil: 'commit' })
      await page.getByRole('link', { name: 'Entrar com Google' }).waitFor()
    })
  } catch (error) {
    console.log(page.url(), String(error))
  }
  return times
}

test(
  'Explore → title → Back on 1 Mbps and 400 ms RTT',
  { tag: '@layout' },
  async ({ browser, baseURL }, info) => {
    test.skip(!samples, 'Set E2E_SLOW_SAMPLES to collect navigation timings')
    test.setTimeout(samples * 90000)
    if (!baseURL) throw new Error('Missing fixture origin')
    using site = await compressedSite(baseURL)
    const runs = []
    for (let i = 0; i < samples; i++) {
      const page = await browser.newPage({
        viewport: info.project.use.viewport,
        isMobile: info.project.use.isMobile,
        hasTouch: info.project.use.hasTouch,
        userAgent: info.project.use.userAgent,
        deviceScaleFactor: info.project.use.deviceScaleFactor,
      })
      try {
        runs.push(await journey(page, site.origin))
      } finally {
        await page.close()
      }
    }
    for (const step of Object.keys(targets) as Step[]) {
      const values = runs.map((run) => run[step]).sort((a, b) => a - b)
      const p95 = values[Math.ceil(samples * 0.95) - 1]
      const misses = values.filter((value) => value > targets[step]).length
      console.log(step, { values, p95, misses })
      expect.soft(p95, step).toBeLessThanOrEqual(targets[step])
    }
  },
)
