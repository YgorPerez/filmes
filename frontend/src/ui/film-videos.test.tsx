// @vitest-environment happy-dom
// "Vídeos" on a title's page (#3838): what it asks the server and YouTube for, and when. The list is the test's, and
// happy-dom loads no frame, and says so in the log.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { MANY_VIDEOS } from '../../../packages/finder/story-other-videos'
import type { readOtherVideos } from '#/content/other-videos'
import { FilmVideos } from './film-videos'
import { stubSight } from './sight.fixture'

const read = vi.hoisted(() => vi.fn<typeof readOtherVideos>())
vi.mock('#/content/other-videos', () => ({ readOtherVideos: read }))

let sight: ReturnType<typeof stubSight>

beforeEach(() => {
  sight = stubSight()
  read.mockResolvedValue([...MANY_VIDEOS])
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  read.mockReset()
})

const row = (name: RegExp) => screen.findByRole('button', { name })
const frame = () => document.querySelector('iframe')

test('nothing loads until she comes near it, and nothing of YouTube until she taps one', async () => {
  render(<FilmVideos film="tt9000101" />)
  expect(read).not.toHaveBeenCalled()
  await sight(true)
  const teaser = await row(/Teaser/)
  expect(read).toHaveBeenCalledTimes(1)
  expect(document.body.innerHTML).not.toMatch(/youtube|ytimg/)

  fireEvent.click(teaser)
  expect(frame()?.src).toBe(
    'https://www.youtube-nocookie.com/embed/storyVideo1?autoplay=1',
  )
  expect(frame()?.title).toBe('O Farol de Areia | Teaser')
})

test('one plays at a time; closing it gives the focus back to its row', async () => {
  render(<FilmVideos film="tt9000102" />)
  await sight(true)
  fireEvent.click(await row(/Teaser/))
  fireEvent.click(await row(/Bloopers/))
  expect(document.querySelectorAll('iframe')).toHaveLength(1)
  expect(frame()?.src).toContain('storyVideo6')

  fireEvent.click(await row(/^Fechar o vídeo/))
  expect(frame()).toBeNull()
  expect(document.activeElement).toBe(await row(/Bloopers/))
})

test('a video stops when its tab closes', async () => {
  let resized = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(tell: () => void) {
        resized = tell
      }
      observe() {}
      disconnect() {}
    },
  )
  render(<FilmVideos film="tt9000103" />)
  await sight(true)
  fireEvent.click(await row(/Teaser/))
  expect(frame()).not.toBeNull()
  // Hidden with its tab, the player has no width.
  act(() => resized())
  expect(frame()).toBeNull()
})

test('after "Tentar de novo" the focus stays in the section: on the button while it reads or fails, then on the list', async () => {
  read.mockRejectedValue(new Error('no answer'))
  render(<FilmVideos film="tt9000104" />)
  await sight(true)
  const again = await row(/Tentar de novo/)
  again.focus()
  const answer =
    Promise.withResolvers<Awaited<ReturnType<typeof readOtherVideos>>>()
  read.mockReturnValueOnce(answer.promise)
  fireEvent.click(again)
  await screen.findByRole('status')
  expect(document.activeElement?.textContent).toContain('Tentar de novo')
  // A tap while it reads asks nothing more.
  fireEvent.click(document.activeElement!)
  expect(read).toHaveBeenCalledTimes(2)
  await act(async () => answer.reject(new Error('no answer')))
  await screen.findByRole('alert')
  expect(document.activeElement?.textContent).toContain('Tentar de novo')

  read.mockResolvedValue([...MANY_VIDEOS])
  fireEvent.click(document.activeElement!)
  const teaser = await row(/Teaser/)
  expect(document.activeElement).not.toBe(document.body)
  expect(document.activeElement?.contains(teaser)).toBe(true)
  expect(document.activeElement?.closest('#videos')).not.toBeNull()
})

test('a list that comes after she went elsewhere leaves her focus alone', async () => {
  read.mockRejectedValueOnce(new Error('no answer'))
  render(
    <>
      <input aria-label="Busca" />
      <FilmVideos film="tt9000105" />
    </>,
  )
  await sight(true)
  const answer =
    Promise.withResolvers<Awaited<ReturnType<typeof readOtherVideos>>>()
  const again = await row(/Tentar de novo/)
  read.mockReturnValueOnce(answer.promise)
  again.focus()
  fireEvent.click(again)
  screen.getByLabelText('Busca').focus()
  await act(async () => answer.resolve([...MANY_VIDEOS]))
  await row(/Teaser/)
  expect(document.activeElement).toBe(screen.getByLabelText('Busca'))
})
