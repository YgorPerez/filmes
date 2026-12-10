// @vitest-environment happy-dom
// Which links the router opens (#995), over the app's real route tree.
import { describe, expect, it } from 'vite-plus/test'
import { getRouter } from '#/router'
import { routerHref } from './client-links'

const router = getRouter()
const here = new URL('http://localhost/sessoes?ano=2025') as unknown as Location

function link(href: string, attributes: Record<string, string> = {}) {
  const anchor = document.createElement('a')
  anchor.setAttribute('href', href)
  for (const [name, value] of Object.entries(attributes))
    anchor.setAttribute(name, value)
  return anchor
}

describe('routerHref', () => {
  it('opens the app pages through the router, with the query and the part', () => {
    expect(routerHref(link('/explorar'), router, here)).toBe('/explorar')
    expect(routerHref(link('/filme/tt9000101?feito=nota'), router, here)).toBe(
      '/filme/tt9000101?feito=nota',
    )
    expect(routerHref(link('/u/bruno#diario-1'), router, here)).toBe(
      '/u/bruno#diario-1',
    )
  })

  it('leaves the server routes, the same page, rewritten queries, other sites and new tabs to the browser', () => {
    for (const href of [
      '/meus-dados.zip',
      '/saude',
      '/trakt/conectar',
      '/auth/google',
      '/u/bruno/retrospectiva/2025/imagem.png',
      'https://www.themoviedb.org/',
      '#diario-1',
      '/sessoes?ano=2025#fim',
      '/sessoes',
      '/sessoes?ano=2024',
      '/estatisticas/grupo?p=bruno,rosa,vera',
    ])
      expect(routerHref(link(href), router, here)).toBeNull()
    expect(
      routerHref(link('/explorar', { target: '_blank' }), router, here),
    ).toBeNull()
    expect(
      routerHref(link('/explorar', { download: '' }), router, here),
    ).toBeNull()
    expect(
      routerHref(link('/explorar', { 'data-reload': '' }), router, here),
    ).toBeNull()
  })

  it('opens a tab of the same page through the router when the link says so', () => {
    expect(
      routerHref(link('/sessoes?ano=2024', { 'data-route': '' }), router, here),
    ).toBe('/sessoes?ano=2024')
    // A query the router would write its own way still goes to the browser.
    expect(
      routerHref(
        link('/estatisticas/grupo?p=bruno,rosa', { 'data-route': '' }),
        router,
        new URL('http://localhost/estatisticas/grupo') as unknown as Location,
      ),
    ).toBeNull()
  })
})
