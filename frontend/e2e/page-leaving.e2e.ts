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
  await context.route('**/api/velocidade', (route) => route.abort())
  await page.goto('/filme/tt9000102')
  // What watches the speed comes in the same file as the offline reader.
  await page.waitForFunction(() =>
    localStorage.getItem('finder.pages.v1')?.includes('/filme/tt9000102'),
  )
  // As Chrome leaves a page it keeps for Back, which still hears the answer;
  // Playwright turns that off.
  await page.evaluate(() => {
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    Object.defineProperty(document, 'hidden', { get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(waiting).toContain('"raw":')

  await page.goto('/privacidade')
  await expect.poll(waiting).toBeNull()
  expect(told).toEqual([])
})
