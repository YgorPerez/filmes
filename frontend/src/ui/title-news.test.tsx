// @vitest-environment happy-dom
// Notícias on a film's page (#3850, #4537): when it asks, for whom, and how long the page keeps what came. The
// headlines are the test's.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { TITLE_NEWS } from '@filmes/finder/news-headlines'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import type { readTitleNews } from '#/content/title-news'
import { stubSight } from './sight.fixture'
import { NEWS } from './title-news.fixture'
import { TitleNews } from './title-news'

const read = vi.hoisted(() => vi.fn<typeof readTitleNews>())
vi.mock('#/content/title-news', () => ({ readTitleNews: read }))

let sight: ReturnType<typeof stubSight>

beforeEach(() => {
  sight = stubSight()
  read.mockResolvedValue(NEWS)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  read.mockReset()
})

const section = () => screen.queryByRole('region', { name: TITLE_NEWS.title })
const article = () => screen.findByRole('link', { name: /a slow burn/ })

test('it asks once, as she comes near it', async () => {
  render(<TitleNews id="tt9000101" />)
  expect(read).not.toHaveBeenCalled()
  await sight(true)
  await article()
  await sight(true)
  expect(read).toHaveBeenCalledTimes(1)
})

test('a crawler never asks', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (compatible; Googlebot/2.1) Chrome/143.0.0.0',
  )
  render(<TitleNews id="tt9000102" />)
  await sight(true)
  expect(read).not.toHaveBeenCalled()
})

test.each([
  ['nothing to show', async () => []],
  ['a server that failed', async () => null],
  ['no answer', () => Promise.reject(new Error('no answer'))],
])('%s takes the section away', async (what, answer) => {
  read.mockImplementation(answer as typeof readTitleNews)
  render(<TitleNews id={what} />)
  expect(section()).not.toBeNull()
  await sight(true)
  await waitFor(() => expect(section()).toBeNull())
})

test('a photo that does not load leaves the headline, the byline and the day', async () => {
  render(<TitleNews id="tt9000103" />)
  await sight(true)
  const card = await article()
  const photo = card.querySelector('img')!
  expect(photo.referrerPolicy).toBe('no-referrer')
  fireEvent.error(photo)
  expect(card.querySelector('img')).toBeNull()
  expect(card.textContent).toBe(
    'The Sand Lighthouse review – a slow burnAda Vale · 5 out 2012',
  )
})

test('a page left open lets go of the headlines within the hour, and asks again when she is there', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
  render(<TitleNews id="tt9000104" />)
  await sight(true)
  await act(() => vi.advanceTimersByTimeAsync(10))
  expect(document.body.innerHTML).toContain('theguardian.com/film')
  await act(() => vi.advanceTimersByTimeAsync(3_600_000))
  expect(document.body.innerHTML).not.toContain('theguardian.com/film')
  expect(read).toHaveBeenCalledTimes(1)
  await sight(true)
  expect(read).toHaveBeenCalledTimes(2)
})
