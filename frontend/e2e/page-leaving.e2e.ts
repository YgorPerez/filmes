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
  await page.goto('/filme/tt9000102')
  // What watches the speed comes in the same file as the offline reader.
  await page.waitForFunction(() =>
    localStorage.getItem('finder.pages.v1')?.includes('/filme/tt9000102'),
  )
  await context.route('**/_serverFn/**', (route) => route.abort())
  // As Chrome leaves a page it keeps for Back, which still hears the answer;
  // Playwright turns that off. What is further down is asked for as it comes
  // near.
  await page.evaluate(() => {
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    scrollTo(0, document.body.scrollHeight)
  })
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
  // A lost request waits a second before it is told: this failure comes after
  // that, and is the only one.
  await page.evaluate(() => {
    const error = new TypeError('later')
    // Only what one of the site's files throws is told.
    error.stack = `TypeError: later\n    at later (${location.origin}/assets/later.js:1:1)`
    setTimeout(() => dispatchEvent(new ErrorEvent('error', { error })), 1500)
  })
  await expect.poll(() => told.length).toBeGreaterThan(0)
  expect(told).toHaveLength(1)
  expect(told[0]).toContain('"type_error"')
})
