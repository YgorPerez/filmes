// Capture both vhosts on loopback. See .github/workflows/nginx.yml for setup.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser } from 'playwright'
import { click, vhost, withNginx } from './admission.ts'

async function capture(
  browser: Browser,
  output: string,
  source: string,
  revision: string,
  mobile: boolean,
) {
  await withNginx(source, async ({ port, hold, finish }) => {
    await using page = await browser.newPage({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1280, height: 768 },
      isMobile: mobile,
      hasTouch: mobile,
    })
    const requests: string[] = []
    page.on('request', (request) => requests.push(request.url()))
    // Older vhosts held two clicks. Saturate the revision being captured.
    const slots = source.match(/limit_conn finder_catalog (\d+);/)
    assert(slots)
    for (let i = 0; i < Number(slots[1]); i++) await hold('/nome/hold', click)
    const url = `http://127.0.0.1:${port}/filme/teste?q=um%20dois&tag=1&tag=2`
    const response = await page.goto(url)
    assert(response)
    assert.equal(response.status(), 429)
    const device = mobile ? 'mobile' : 'desktop'
    await page.screenshot({ path: join(output, `${revision}-${device}.png`) })
    if (revision === 'before') return
    assert.equal(response.headers()['retry-after'], '5')
    assert(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight,
      ),
    )
    const link = page.getByRole('link', { name: 'Tentar novamente' })
    await page.keyboard.press('Tab')
    assert(
      await link.evaluate(
        (a) =>
          a === document.activeElement &&
          getComputedStyle(a).outlineStyle === 'solid',
      ),
    )
    const box = await link.boundingBox()
    assert(box && box.height >= 44)
    assert.deepEqual(requests, [url])
    await finish()
    const [retry] = await Promise.all([
      page.waitForResponse(url),
      mobile ? link.tap() : page.keyboard.press('Enter'),
    ])
    assert.equal(retry.status(), 200)
    assert.deepEqual(requests, [url, url])
  })
}

const [, , base, output] = process.argv
await using browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN,
})
for (const [revision, source] of [
  ['before', readFileSync(base, 'utf8')],
  ['after', vhost],
])
  for (const mobile of [false, true])
    await capture(browser, output, source, revision, mobile)
