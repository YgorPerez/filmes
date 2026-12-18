import { describe, expect, it } from 'vite-plus/test'
import { cardVersion, DEFAULT_CARD } from '#/ui/link-preview'
import { previewForBot } from './preview-bot'

// A link to a page behind login, previewed (#2058): a link-preview bot sent to `/entrar` reads the site's default
// preview; a person, a search engine, a POST and any other answer pass untouched.

const ORIGIN = 'https://finder.example'
const WHATSAPP = 'WhatsApp/2.23.20.0'
const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const GOOGLEBOT =
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'

const ask = (userAgent: string, method = 'GET') =>
  new Request('http://localhost:3000/sessoes?aba=abertas', {
    method,
    headers: { 'User-Agent': userAgent },
  })

const toLogin = () =>
  new Response(null, {
    status: 307,
    headers: { Location: '/entrar?voltar=%2Fsessoes' },
  })

/** The `<meta>` of the HTML, by `property` or `name`. */
const metaOf = (html: string) =>
  new Map(
    [
      ...html.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)">/g),
    ].map(([, key, content]) => [key, content]),
  )

describe('a link-preview bot sent to the login', () => {
  it('reads the default preview of the page it asked for', async () => {
    const response = previewForBot(ask(WHATSAPP), toLogin(), ORIGIN)

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toMatch(/^text\/html/)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(response.headers.get('Vary')).toBe('User-Agent')
    const html = await response.text()
    expect(html).toContain('<title>Finder</title>')
    const meta = metaOf(html)
    expect(meta.get('og:title')).toBe('Finder')
    expect(meta.get('og:description')).toMatch(/^O Finder escolhe/)
    expect(meta.get('description')).toBe(meta.get('og:description'))
    expect(meta.get('og:type')).toBe('website')
    expect(meta.get('og:site_name')).toBe('Finder')
    expect(meta.get('og:locale')).toBe('pt_BR')
    expect(meta.get('og:url')).toBe(`${ORIGIN}/sessoes`)
    expect(meta.get('og:image')).toBe(
      `${ORIGIN}/cartao/finder.jpg?v=${cardVersion(DEFAULT_CARD.shows)}`,
    )
    expect(meta.get('twitter:card')).toBe('summary_large_image')
    expect(meta.get('robots')).toBe('noindex')
  })

  it('without a configured origin, reads the address it was asked at', async () => {
    const response = previewForBot(ask(WHATSAPP), toLogin(), undefined)
    expect(metaOf(await response.text()).get('og:url')).toBe(
      'http://localhost:3000/sessoes',
    )
  })
})

describe('the redirect stays', () => {
  for (const [who, request] of [
    ['for a person', ask(CHROME)],
    ['for a search engine', ask(GOOGLEBOT)],
    ['for a POST', ask(WHATSAPP, 'POST')],
  ] as const)
    it(`${who}`, () => {
      const redirect = toLogin()
      expect(previewForBot(request, redirect, ORIGIN)).toBe(redirect)
    })

  it('to anywhere but the login, and a page is untouched', () => {
    const elsewhere = new Response(null, {
      status: 307,
      headers: { Location: '/entrar-depois' },
    })
    expect(previewForBot(ask(WHATSAPP), elsewhere, ORIGIN)).toBe(elsewhere)
    const page = new Response('<html></html>', { status: 200 })
    expect(previewForBot(ask(WHATSAPP), page, ORIGIN)).toBe(page)
  })
})
