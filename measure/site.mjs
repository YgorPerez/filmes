// The site on a slow phone, in the machine's own Chrome: 4x slower processor, 1.6 Mbps and 150 ms, 412x839.
// node site.mjs <name=origin=googlePort,…> <scenario…>, from a tree's `frontend` (Playwright comes from there).
import { createRequire } from 'node:module'
const { chromium, devices } = createRequire(process.cwd() + '/package.json')('@playwright/test')
const sites = process.argv[2].split(',').map((s) => s.split('='))
const wanted = process.argv.slice(3)
const RUNS = Number(process.env.RUNS ?? 7)
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

async function login(O, G) {
  const jar = new Map()
  const go = async (url, o = {}) => {
    const mine = url.startsWith(O)
    const r = await fetch(url, { redirect: 'manual', ...o, headers: { cookie: mine ? [...jar].map(([k, v]) => `${k}=${v}`).join('; ') : '', ...o.headers } })
    if (mine) for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)) }
    return r
  }
  const to = new URL((await go(O + '/auth/google')).headers.get('location'))
  const c = new URL('/choose', to)
  for (const k of ['redirect_uri', 'state', 'code_challenge']) c.searchParams.set(k, to.searchParams.get(k))
  c.searchParams.set('email', 'bruno@example.org')
  let r = await go(String(c)); r = await go(new URL(r.headers.get('location'), O).href)
  const termos = /name="termos" value="([^"]+)"/.exec(await (await go(O + '/aceite')).text())?.[1]
  r = await go(O + '/auth/aceite', { method: 'POST', body: new URLSearchParams({ termos, adulto: 'sim', aceito: 'sim', perfil: 'publico' }), headers: { origin: O, 'content-type': 'application/x-www-form-urlencoded' } })
  console.log('signed in', O, r.status, r.headers.get('location'))
  return [...jar].map(([name, value]) => ({ name, value, url: O }))
}

const WATCH = () => {
  const m = (window.__m = { long: [], lcp: 0, frames: [] })
  new PerformanceObserver((l) => { for (const e of l.getEntries()) m.long.push([e.startTime, e.duration]) }).observe({ type: 'longtask', buffered: true })
  new PerformanceObserver((l) => { for (const e of l.getEntries()) m.lcp = e.startTime }).observe({ type: 'largest-contentful-paint', buffered: true })
}
async function opened(context, url, { signed = true } = {}) {
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 75e4 / 8 })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.addInitScript(WATCH)
  const said = new Set(), once = (what) => { if (!said.has(what)) { said.add(what); console.log('PAGE', new URL(url).port, what) } }
  page.on('pageerror', (e) => once(`error ${String(e.stack).slice(0, 400)}`))
  page.on('console', (m) => { if (m.type() === 'error') once(`console ${m.text().slice(0, 300)}`) })
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) once(`went to ${f.url()}`) })
  page.on('response', (r) => { if (r.status() >= 400) once(`${r.status()} ${r.url()}`) })
  await page.route(/^https:\/\/(image\.tmdb\.org|[^/]*ytimg|[^/]*youtube)/, (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="342" height="513"><rect width="342" height="513" fill="#456"/></svg>' }))
  await page.goto(url, { waitUntil: 'commit' })
  return { page, cdp, signed }
}
/** Until 2 s pass with no long task, after `load`. */
async function quiet(page) {
  await page.waitForLoadState('load')
  await page.waitForFunction(() => { const last = window.__m.long.at(-1); return performance.now() - Math.max(last ? last[0] + last[1] : 0, performance.timing.loadEventEnd - performance.timing.navigationStart) > 2000 }, null, { timeout: 60000, polling: 200 })
}
const loadNumbers = (page) => page.evaluate(() => {
  const n = performance.getEntriesByType('navigation')[0], m = window.__m
  const js = performance.getEntriesByType('resource').filter((r) => /\.js(\?|$)/.test(r.name))
  return { 'first byte': n.responseStart, 'first paint': performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0, 'largest paint': m.lcp, load: n.loadEventEnd, 'HTML kB': n.encodedBodySize / 1024, 'JS kB over the wire': js.reduce((s, r) => s + r.encodedBodySize, 0) / 1024,
    'longest task': Math.max(0, ...m.long.map((l) => l[1])), 'time in long tasks': m.long.reduce((s, l) => s + l[1], 0), 'last long task ends': Math.max(0, ...m.long.map((l) => l[0] + l[1])), elements: document.querySelectorAll('*').length }
})
const said = new Set()
const SCENARIOS = {
  /** Opens the page and, after it is quiet, scrolls 12,000 px as a finger does. */
  async scroll(context, url) {
    const { page, cdp } = await opened(context, url); await quiet(page)
    const out = await loadNumbers(page)
    await page.evaluate(() => { window.__m.long.length = 0; const f = window.__m.frames; let last = performance.now(); const tick = (t) => { f.push(t - last); last = t; window.__r = requestAnimationFrame(tick) }; requestAnimationFrame(tick) })
    const started = Date.now()
    await cdp.send('Input.synthesizeScrollGesture', { x: 200, y: 600, yDistance: -12000, speed: 3000, gestureSourceType: 'touch' })
    const s = await page.evaluate(() => { cancelAnimationFrame(window.__r); const f = window.__m.frames.slice(1).sort((a, b) => a - b), l = window.__m.long; return { y: Math.max(scrollY, ...[...document.querySelectorAll('*')].map((n) => n.scrollTop)), title: document.title, cards: document.querySelectorAll('[id^="episodio"], [data-episode]').length, 'scroll: frames': f.length, 'scroll: median frame': f[f.length >> 1], 'scroll: p95 frame': f[Math.floor(f.length * .95)], 'scroll: longest frame': f.at(-1), 'scroll: time in long tasks': l.reduce((a, b) => a + b[1], 0), 'elements after': document.querySelectorAll('*').length } })
    return { ...out, 'scroll: took': Date.now() - started, 'scroll: got to px': s.y, ...s, y: undefined, title: (said.has(s.title) || console.log('TITLE', s.title), said.add(s.title), undefined), cards: undefined }
  },
  async load(context, url) { const { page } = await opened(context, url); await quiet(page); return loadNumbers(page) },
  /** Presses the poster's button every 50 ms from the first paint: the first answer is the dialog. */
  async answer(context, url) {
    const { page } = await opened(context, url)
    const at = await page.evaluate(() => new Promise((done) => { const id = setInterval(() => {
      if (document.querySelector('[role="dialog"] img')) { clearInterval(id); return done(performance.now()) }
      document.querySelector('button[aria-label^="Ampliar o pôster de"]')?.click()
    }, 50) }))
    return { 'first answer to a press': at }
  },
  /** The poster over the whole screen: the first tap loads the library, the second does not. */
  async poster(context, url) {
    const { page } = await opened(context, url); await quiet(page)
    const tap = () => page.evaluate(() => new Promise((done, fail) => {
      const t = performance.now(), b = document.querySelector('button[aria-label^="Ampliar o pôster de"]')
      if (!b) return fail(new Error('no button'))
      b.click()
      const look = () => {
        const i = document.querySelector('[role="dialog"] img')
        if (i && i.complete && i.getBoundingClientRect().width > 100) return requestAnimationFrame(() => done(performance.now() - t))
        if (performance.now() - t > 15000) return fail(new Error('no picture: ' + (document.querySelector('[role="dialog"]')?.outerHTML.slice(0, 900) ?? 'no dialog')))
        setTimeout(look, 4)
      }
      look()
    }))
    await page.waitForFunction(() => { const b = document.querySelector('button[aria-label^="Ampliar o pôster de"]'); return b && Object.keys(b).some((k) => k.startsWith('__reactProps')) })
    const first = await tap(); await wait(800); await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('[role="dialog"]')); await wait(800)
    return { 'first tap to the poster': first, 'second tap to the poster': await tap() }
  },
  /** The line of each month: from coming on screen, with its file still to load, and then a finger over it. */
  async line(context, url) {
    const { page, cdp } = await opened(context, url); await quiet(page)
    const { drawn, at } = await page.evaluate(() => new Promise((done) => {
      window.__m.long.length = 0
      const box = [...document.querySelectorAll('section')].find((x) => x.querySelector('h2, h3')?.textContent?.trim() === 'Mês a mês')
      const t = performance.now(); box.scrollIntoView({ block: 'center' })
      const look = () => { const line = [...box.querySelectorAll('[data-chart] svg path, [data-chart] svg polyline')].find((p) => (p.getAttribute('d') ?? p.getAttribute('points') ?? '').length > 400)
        if (!line) return requestAnimationFrame(look)
        const r = line.closest('svg').getBoundingClientRect(); requestAnimationFrame(() => done({ drawn: performance.now() - t, at: [r.left, r.top + r.height / 2, r.width] })) }
      look()
    }))
    await wait(1500)
    const first = await page.evaluate(() => { const l = window.__m.long.map((x) => x[1]); window.__m.long.length = 0
      const f = window.__m.frames; let last = performance.now(); const tick = (t) => { f.push(t - last); last = t; window.__r = requestAnimationFrame(tick) }; requestAnimationFrame(tick)
      return { 'long tasks as it is drawn': l.reduce((a, b) => a + b, 0) } })
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: at[1] }] })
    await touch('touchStart', at[0] + 20)
    for (let i = 1; i <= 60; i++) { await touch('touchMove', at[0] + 20 + ((at[2] - 40) * i) / 60); await wait(16) }
    await touch('touchEnd')
    const drag = await page.evaluate(() => { cancelAnimationFrame(window.__r); const f = window.__m.frames.slice(1).sort((a, b) => a - b), l = window.__m.long.map((x) => x[1]); return { 'finger: median frame': f[f.length >> 1], 'finger: p95 frame': f[Math.floor(f.length * .95)], 'finger: longest frame': f.at(-1), 'finger: long tasks': l.reduce((a, b) => a + b, 0) } })
    return { 'on screen to drawn': drawn, ...first, ...drag }
  },
}
const middle = (v) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2 }
const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP www.youtube-nocookie.com ~NOTFOUND'] })
console.log('Chrome', browser.version())
const cookies = {}
for (const [name, origin, google] of sites) cookies[name] = await login(origin, google)
for (const one of wanted) {
  // scenario:path[:only,these]
  const [scenario, path, only] = one.split(':')
  const names = only ? only.split(',') : sites.map((s) => s[0])
  const all = Object.fromEntries(names.map((n) => [n, []]))
  for (let run = 0; run <= RUNS; run++)
    for (const [name, origin] of run % 2 ? sites : [...sites].reverse()) {
      if (!names.includes(name)) continue
      const context = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' })
      await context.addCookies(cookies[name])
      try { const got = await SCENARIOS[scenario](context, origin + path); if (run) all[name].push(got) } // the first run warms the server
      catch (error) { console.log(name, scenario, path, String(error).slice(0, 1300)) }
      if (run === 1 && process.env.SHOTS) { const p = context.pages()[0]; const b = await p.screenshot({ type: 'jpeg', quality: 35, scale: 'css' }).catch(() => null); if (b) console.log('SHOT', name, scenario, b.toString('base64')) }
      await context.close()
    }
  console.log(`\n### site, ${scenario} ${path} (GitHub runner, no GPU; Chrome 4x slower, 1.6 Mbps, 150 ms): median (lowest–highest) of ${RUNS}`)
  const f = (x) => (x >= 100 ? x.toFixed(0) : x.toFixed(1))
  for (const k of [...new Set(names.flatMap((n) => all[n].flatMap((r) => Object.keys(r).filter((k) => r[k] !== undefined))))])
    console.log(`${k}: ` + names.map((n) => { const v = all[n].map((r) => r[k]).filter((x) => x !== undefined); return v.length ? `${n} ${f(middle(v))} (${f(Math.min(...v))}–${f(Math.max(...v))})` : `${n} –` }).join(' → '))
}
await browser.close()
