// The installable app (#576): the manifest, its icons, the service worker
// and the offline page, as a browser asks for them.

import { describe, expect, it } from 'vite-plus/test'
import { pwaRequest } from './pwa'

const get = (path: string, method = 'GET') =>
  pwaRequest(new Request(`https://cinema.example${path}`, { method }))

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

describe('the manifest', () => {
  it('names the app in pt-BR, standalone from /, in the design colours', async () => {
    const response = get('/manifest.webmanifest')

    expect(response?.status).toBe(200)
    expect(response?.headers.get('content-type')).toBe(
      'application/manifest+json',
    )
    expect(response?.headers.get('cache-control')).toBe('no-cache')
    expect(await response!.json()).toMatchObject({
      name: 'filmes',
      short_name: 'filmes',
      lang: 'pt-BR',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#17181b',
      background_color: '#eef1f4',
    })
  })

  it('lists icons of 192 and 512, and a maskable 512, each one served as PNG', async () => {
    const { icons } = (await get('/manifest.webmanifest')!.json()) as {
      icons: { src: string; sizes: string; type: string; purpose?: string }[]
    }

    expect(
      icons.map(({ sizes, purpose }) => [sizes, purpose ?? 'any']),
    ).toEqual([
      ['192x192', 'any'],
      ['512x512', 'any'],
      ['512x512', 'maskable'],
    ])
    for (const icon of [...icons, { src: '/apple-touch-icon.png' }]) {
      const response = get(icon.src)
      expect(response?.status).toBe(200)
      expect(response?.headers.get('content-type')).toBe('image/png')
      const bytes = new Uint8Array(await response!.arrayBuffer())
      expect(bytes.slice(0, 4)).toEqual(PNG)
    }
  })
})

describe('the offline page', () => {
  it('says the connection is gone, as a whole page with the app styles', async () => {
    const response = get('/sem-conexao')
    const html = await response!.text()

    expect(response?.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    )
    expect(html).toMatch(/^<!DOCTYPE html><html lang="pt-BR">/u)
    expect(html).toContain('Sem conexão')
    expect(html).toContain('O filmes volta quando a internet voltar.')
    expect(html).toContain('href="/fonts/fonts.css"')
    expect(html).not.toContain('<script')
  })
})

describe('the service worker', () => {
  it('is served at the root, never cached by the browser', async () => {
    const response = get('/sw.js')

    expect(response?.status).toBe(200)
    expect(response?.headers.get('content-type')).toBe(
      'text/javascript; charset=utf-8',
    )
    expect(response?.headers.get('cache-control')).toBe('no-cache')
    expect(response?.headers.get('service-worker-allowed')).toBe('/')
  })

  it('precaches the offline page and the shell under a versioned cache', async () => {
    const source = await get('/sw.js')!.text()

    expect(source).toMatch(/const CACHE = 'filmes-[0-9a-f]{12}'/u)
    expect(source).toContain('"/sem-conexao"')
    expect(source).toContain('"/fonts/fonts.css"')
    expect(source).toContain('"/icons/app-icon-192.png"')
    // One path the cache cannot fetch fails the install, and the browser
    // drops the worker.
    const shell = JSON.parse(
      /const SHELL = (\[.*\])/u.exec(source)![1]!,
    ) as string[]
    for (const path of shell) expect(path).toMatch(/^\/[^/]/u)
    expect(source).toContain("addEventListener('push'")
    expect(source).toContain("addEventListener('notificationclick'")
  })
})

describe('other paths', () => {
  it('are left to the app', () => {
    expect(get('/sessoes')).toBeNull()
    expect(get('/icons/nada.png')?.status).toBe(404)
  })

  it('refuse anything but GET and HEAD', () => {
    expect(get('/sw.js', 'POST')?.status).toBe(405)
    expect(get('/manifest.webmanifest', 'HEAD')?.status).toBe(200)
  })
})
