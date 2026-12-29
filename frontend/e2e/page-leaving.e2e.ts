// What a page gives up as she leaves it is no failure (#548), over this file's
// own fixture copy. Apart from `page-failures.e2e.ts`, whose tests need every
// other failure of their server to be absent.

import { expect, loginAsBruno, test } from './support'

test('a request a page gives up as she leaves it is no failure on the next one', async ({
  page,
  context,
}) => {
  await loginAsBruno(page)
  const told: string[] = []
  context.on('request', (request) => {
    if (request.url().endsWith('/api/falhas') && request.method() === 'POST')
      told.push(request.postData() ?? '')
  })
  const waiting = () =>
    page.evaluate(() => localStorage.getItem('finder.failures'))
  // What the page asks for by itself is still on its way as she leaves, however
  // fast the server is (#5410).
  let leave = () => {}
  const left = new Promise<void>((resolve) => (leave = resolve))
  await context.route('**/_serverFn/**', async (route) => {
    await left
    await route.abort()
  })
  const asked = page.waitForRequest('**/_serverFn/**')
  await page.goto('/filme/tt9000102')
  await asked
  // What watches the speed comes in the same file as the offline reader.
  await page.waitForFunction(() =>
    localStorage.getItem('finder.pages.v1')?.includes('/filme/tt9000102'),
  )
  // As Chrome leaves a page it keeps for Back, which still hears the answer;
  // Playwright turns that off.
  await page.evaluate(() => {
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
  })
  leave()
  await expect.poll(waiting).toContain('"raw":')

  await context.unroute('**/_serverFn/**')
  await page.goto('/privacidade')
  await expect.poll(waiting).toBeNull()
  expect(told).toEqual([])
})

test('a speed sample that gets no answer from a hidden page is no failure', async ({
  page,
  context,
}) => {
  await loginAsBruno(page)
  const told: string[] = []
  context.on('request', (request) => {
    if (request.url().endsWith('/api/falhas') && request.method() === 'POST')
      told.push(request.postData() ?? '')
  })
  await context.route('**/api/velocidade', (route) => route.abort())
  await page.goto('/filme/tt9000102')
  await page.waitForFunction(() =>
    localStorage.getItem('finder.pages.v1')?.includes('/filme/tt9000102'),
  )
  // Another app or tab over it, or a locked phone, fires no `pagehide`.
  const lost = page.waitForEvent('requestfailed', (request) =>
    request.url().endsWith('/api/velocidade'),
  )
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await lost
  // Another request lost after that one, by a file of the site. The page holds
  // each for as long before it tells it, so the sample's would come first.
  await page.evaluate(() => {
    const error = new TypeError('Failed to fetch')
    error.stack = `TypeError: Failed to fetch\n    at later (${location.origin}/assets/later.js:1:1)`
    dispatchEvent(new ErrorEvent('error', { error }))
  })
  await expect.poll(() => told.length).toBeGreaterThan(0)
  expect(told[0]).toContain('"later.js:1:1"')
  expect(told).toHaveLength(1)
})
