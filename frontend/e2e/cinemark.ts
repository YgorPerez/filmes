import { readMap } from '../server/cinemark-browser.ts'
import type { ExpectedShowtime } from '../server/cinemark-map.ts'
import { renderedMap, offlinePage } from './cinemark-pages.ts'

process.env.E2E_CINEMARK = '1'
let checked = false
let moocaChecked = false
Object.assign(globalThis, {
  offlineCinemark(expected: ExpectedShowtime) {
    if (expected.cinema === 'mooca') return readMap(expected, moocaPage)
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

const films = new Map([
  ['/filme/orbita-de-vidro', 'Órbita de Vidro'],
  ['/filme/outro-filme', 'Outro filme'],
  ['/filme/um-desencontro', 'Um desencontro'],
])

function moocaPage(url: URL) {
  const path = url.pathname.replace(/\/assentos$/, '')
  const title = films.get(path)
  if (!title) throw new Error('Unexpected film')
  const headers = { 'Content-Type': 'text/html; charset=utf-8' }
  if (url.pathname === path) {
    const language = title === 'Um desencontro' ? 'LEGENDADO' : 'DUBLADO'
    const room = `<div><div><p>D-BOX · 2D · ${language} · ROOM 4</p></div>
    <div><div onclick="location.href='${path}/assentos?sessionId=00000000-0000-4000-8000-000000000999'"><div><p>Hoje, 20 Nov</p><p>13h10</p></div></div></div></div>`
    return new Response(
      `<button>${title}</button><div><div><p>SHOWTIMES AT: MOOCA PLAZA SHOPPING</p><p>3.2KM AWAY</p><button>PRICING</button></div>
    <div>${room}${title === 'Outro filme' ? room : ''}</div></div>`,
      { headers },
    )
  }
  const map = renderedMap(moocaChecked)
    .replace('Órbita de Vidro', title)
    .replace('Cinemark Internacional Shopping', 'Mooca Plaza Shopping')
    .replace('Sala 2', 'Sala 4')
    .replace('17h20', '13h10')
    .replace('2D - Legendado', 'D-Box, 2D - Dublado')
  if (title === 'Órbita de Vidro') moocaChecked = true
  return new Response(map, { headers })
}
