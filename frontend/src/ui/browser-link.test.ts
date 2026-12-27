// @vitest-environment happy-dom
// This browser's connection to the TVs, when the browser refuses to open it.
import { receiveFailures } from '@filmes/finder/failure-report'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { browserLink } from './browser-link'

let refuses: boolean
let opened: string[]
class Socket {
  static OPEN = 1
  readyState = 0
  constructor(url: string) {
    opened.push(url)
    if (refuses) throw new DOMException('refused', 'SecurityError')
  }
  close() {}
}

beforeEach(() => {
  refuses = false
  opened = []
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal('location', new URL('https://finder.example/filme/tt9000101'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const follow = () => {
  const { link } = browserLink({ household: 'casa-do-bruno', person: 'bruno' })
  link.follow({ household: 'casa-do-bruno', person: 'bruno' })
  return link
}

it('names the whole address, which an older browser needs', () => {
  follow()
  expect(opened).toEqual(['wss://finder.example/api/tv/ao-vivo'])
})

it('a connection the browser refuses says why once, and is tried again', () => {
  const send = vi.fn<(failure: object) => void>()
  const stop = receiveFailures({ send, leaves: async () => true })
  refuses = true
  const link = follow()
  expect(link.state().tvs).toBeUndefined()
  vi.advanceTimersByTime(3000)
  expect(opened).toHaveLength(2)
  expect(send.mock.calls.map(([failure]) => failure)).toEqual([
    {
      operation: 'action',
      error: expect.objectContaining({ name: 'SecurityError' }),
    },
  ])
  refuses = false
  vi.advanceTimersByTime(6000)
  expect(opened).toHaveLength(3)
  link.leave()
  vi.advanceTimersByTime(60_000)
  expect(opened).toHaveLength(3)
  stop()
})
