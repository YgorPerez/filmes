// Throwaway (#4925): what production's /receptor lets a desktop Chrome load from the LAN.
// node desktop.mjs <http://LAN:port/secret>. Run from frontend/, which has Playwright.
import { createRequire } from 'node:module'
const { chromium } = createRequire(process.cwd() + '/')('playwright')
const base = process.argv[2]
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const shapes = {
  'as published': (csp) => csp,
  'media-src + http:': (csp) =>
    csp
      .replace('media-src', 'media-src http:')
      .replace('connect-src', 'connect-src http:'),
}
async function run(name, change, grant) {
  const context = await browser.newContext()
  if (grant)
    for (const p of [
      'local-network-access',
      'local-network',
      'loopback-network',
    ])
      await context
        .grantPermissions([p], { origin: 'https://finder.temestudo.cloud' })
        .catch(() => {})
  const page = await context.newPage()
  const said = []
  page.on(
    'console',
    (m) =>
      /Mixed|Content Security|CORS|network|address space|refused/i.test(
        m.text(),
      ) && said.push(m.text().slice(0, 300)),
  )
  page.on(
    'requestfailed',
    (r) =>
      r.url().includes('/clip') && said.push('FAILED ' + r.failure().errorText),
  )
  await page.route('**/receptor', async (route) => {
    const r = await route.fetch()
    const headers = r.headers()
    headers['content-security-policy'] = change(
      headers['content-security-policy'],
    )
    await route.fulfill({ response: r, headers })
  })
  await page.goto('https://finder.temestudo.cloud/receptor')
  const got = await page.evaluate(async (base) => {
    const play = (src, crossOrigin) =>
      new Promise((done) => {
        const v = document.createElement('video')
        v.muted = true
        if (crossOrigin) v.crossOrigin = crossOrigin
        v.onplaying = () => done('plays')
        v.onerror = () => done(`error ${v.error.code} ${v.error.message}`)
        setTimeout(
          () => done(`nothing in 8 s, networkState ${v.networkState}`),
          8000,
        )
        v.src = src
        document.body.append(v)
        v.play().catch(() => {})
      })
    const get = (url, init) =>
      fetch(url, { headers: { range: 'bytes=0-99' }, ...init }).then(
        (r) => 'status ' + r.status,
        (e) => String(e),
      )
    const [video, videoCors, fetched, fetchedLocal] = await Promise.all([
      play(base + '/clip.mp4'),
      play(base + '/cors/clip.mp4', 'anonymous'),
      get(base + '/cors/clip.mp4'),
      get(base + '/cors/clip.mp4', { targetAddressSpace: 'local' }),
    ])
    return { video, videoCors, fetched, fetchedLocal }
  }, base)
  return { name, grant, ...got, said: [...new Set(said)] }
}
console.log(
  JSON.stringify(
    await Promise.all(
      Object.entries(shapes).flatMap(([n, c]) => [
        run(n, c, false),
        run(n, c, true),
      ]),
    ),
    null,
    1,
  ),
)
await browser.close()
