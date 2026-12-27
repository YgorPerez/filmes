import { readMap } from '../server/cinemark-browser.ts'
import type { Screening } from '../server/cinemark-map.ts'
import { renderedMap, offlinePage } from './cinemark-pages.ts'

process.env.E2E_CINEMARK = '1'
let checked = false
Object.assign(globalThis, {
  offlineCinemark(expected: Screening) {
    if (expected.time === '18:20')
      return readMap(expected, (url) =>
        offlinePage(
          url,
          renderedMap(false)
            .replace('17h20', '18h20')
            .replace('Sala 2', 'Sala 3'),
        ),
      )
    const html = renderedMap(checked)
    checked = true
    return readMap(expected, (url) => offlinePage(url, html))
  },
})
