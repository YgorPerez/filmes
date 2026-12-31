import { expect, test } from 'vite-plus/test'
import { getNormalizedURL } from '@tanstack/react-router/ssr/server'
import { Route as PublicSubtitle } from '../routes/api/legendas/$file'
import { getRouter } from '../router'

const id = 'a1'.repeat(16)
/** The route the router matches at `path`, and what it reads of it. */
const at = (path: string) => {
  const [, params, route] = getRouter().getMatchedRoutes(path)
  return [route?.id, { ...params }]
}

test('a private subtitle has its own route at the address every client knows (#5884)', () => {
  // `FinderRequests.kt` sends the device's token to this address alone.
  expect(at(`/api/legendas/i-${id}.vtt`)).toEqual([
    '/api/legendas/i-{$id}.vtt',
    { id },
  ])
  expect(at(`/api/legendas/${id}.vtt`)).toEqual([
    '/api/legendas/$file',
    { file: `${id}.vtt` },
  ])
})

test.each([`%69-${id}.vtt`, `i-${id}%2Evtt`, `i-${id}`])(
  'an odd address of a private subtitle is not found by the public route: %s',
  async (name) => {
    const path = `/api/legendas/${name}`
    const [route, params] = at(path)
    expect(route).toBe('/api/legendas/$file')
    const handlers = PublicSubtitle.options.server?.handlers as {
      GET: (ctx: { request: Request; params: unknown }) => Promise<Response>
    }
    const request = new Request(`https://finder.example${path}`)
    expect((await handlers.GET({ request, params })).status).toBe(404)
  },
)

test.each([`%69-${id}.vtt`, `i-${id}%2Evtt`])(
  'the server decodes an address first, so %s meets the private route and its check',
  (name) => {
    const { url } = getNormalizedURL(
      `https://finder.example/api/legendas/${name}`,
    )
    expect(at(url.pathname)).toEqual(['/api/legendas/i-{$id}.vtt', { id }])
  },
)
