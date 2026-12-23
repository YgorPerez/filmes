// PROTOTYPE (#3158). Not a gate: whether drawing keeps up with a 1080p film,
// by lanes and by decoded frames kept. node sustain.ts <clip> <soft|gpu> <lanes:cap>...
import { chrome, idle, load, serve, sleep, SOFTWARE } from './chrome.ts'
const [clip, mode, ...pairs] = process.argv.slice(2)
const site = await serve()
for (const pair of pairs) {
  const [lanes, cap] = pair.split(':').map(Number)
  const browser = await chrome(mode === 'soft' ? SOFTWARE : [])
  try {
    const page = await browser.open(site.url)
    const rest = await idle(1000)
    await page.run(`lab.start('drawn', '${clip}', {lanes: ${lanes}, cap: ${cap}})`)
    const read = load()
    const from = await page.run<number>('lab.video.currentTime')
    const a = await page.run<any>('lab.stats()')
    await sleep(12_000)
    const to = await page.run<number>('lab.video.currentTime')
    const b = await page.run<any>('lab.stats()')
    const events = await page.run<any[]>('lab.film.events')
    console.log(JSON.stringify({ clip, mode, lanes, cap, idle: rest, load: read(), pace: +((to - from) / 12).toFixed(2), decodedPerSecond: Math.round((b.decoded - a.decoded) / (b.seconds - a.seconds)), holds: events.filter((e) => e.why === 'no frame').length, dropped: b.dropped, peakFrames: b.peak, peakMB: Math.round((b.peak * 1920 * 1080 * 3) / 1e6), drawMs: +((b.drawMs - a.drawMs) / (b.drawn - a.drawn)).toFixed(1) }))
  } finally {
    await browser.close()
  }
}
site.close()
