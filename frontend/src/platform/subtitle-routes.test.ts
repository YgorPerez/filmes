import { expect, test } from 'vite-plus/test'
import { getRouter } from '../router'

test('a private subtitle has its own route at the address every client knows (#5884)', () => {
  const router = getRouter()
  const at = (path: string) => {
    const [, params, route] = router.getMatchedRoutes(path)
    return [route?.id, { ...params }]
  }
  const id = 'a1'.repeat(16)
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
