// PROTOTYPE (#3158). How fast the lanes decode 1080p flat out: 150 frames.
import { chrome, idle, serve } from './chrome.ts'
const site = await serve()
for (const clip of ['count-1080.mkv', 'count-1080-long.mkv'])
  for (const lanes of [1, 2, 3, 4, 6]) {
    const browser = await chrome([])
    try {
      const page = await browser.open(site.url)
      const rest = await idle(800)
      const fps = await page.run(`(async () => {
        void lab.start('drawn', '/clips/${clip}', { lanes: ${lanes}, cap: 260, resume: 1000 })
        for (;;) { await new Promise((r) => setTimeout(r, 50)); if (!lab.film) continue
          const s = await lab.stats(); if (s.decoded >= 150) return Math.round(s.decoded / s.seconds) }
      })()`)
      console.log(clip, 'lanes', lanes, 'fps', fps, 'idle load', rest)
    } finally { await browser.close() }
  }
site.close()
