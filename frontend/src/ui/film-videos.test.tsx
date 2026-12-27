// @vitest-environment happy-dom
// "Vídeos" on a title's page (#3838, #4520): what it asks the server and YouTube for, and when. The list is the test's,
// and happy-dom loads no image nor frame, and says so in the log.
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

const pageOf = (id: string) => ({
  id,
  title: 'O Farol de Areia',
  trailer: 'https://www.youtube.com/watch?v=mainTrail01',
  otherVideos: true as const,
})
const stills = () => [...document.querySelectorAll('img')].map(({ src }) => src)

const row = (name: RegExp) => screen.findByRole('button', { name })
const frame = () => document.querySelector('iframe')

test('nothing of YouTube loads until she comes near the section, and no player until she taps a card', async () => {
  render(<FilmVideos page={pageOf('tt9000101')} />)
  expect(read).not.toHaveBeenCalled()
  expect(document.body.innerHTML).not.toMatch(/youtube|ytimg/)
  await sight(true)
  const teaser = await row(/Teaser/)
  expect(read).toHaveBeenCalledTimes(1)
  // The trailer first, by the title's name.
  const [first] = screen.getAllByRole('listitem')
  expect(first?.textContent).toBe('O Farol de Areia Trailer')
  await sight(true)
  expect(stills()[0]).toBe('https://i.ytimg.com/vi/mainTrail01/hqdefault.jpg')
  expect(stills()).toHaveLength(7)
  expect(frame()).toBeNull()

  fireEvent.click(teaser)
  expect(frame()?.src).toBe(
    'https://www.youtube-nocookie.com/embed/storyVideo1?autoplay=1',
  )
  expect(frame()?.title).toBe('O Farol de Areia | Teaser, Teaser')
  // In its own card, in place of the still.
  expect(frame()?.closest('li')).toBe(screen.getAllByRole('listitem')[1])
  expect(stills()).toHaveLength(6)
})

test('a list she has read before asks YouTube for nothing until the section is near', async () => {
  const page = pageOf('tt9000106')
  const first = render(<FilmVideos page={page} />)
  await sight(true)
  await row(/Teaser/)
  first.unmount()
  render(<FilmVideos page={page} />)
  await row(/Teaser/)
  expect(document.body.innerHTML).not.toMatch(/ytimg/)
  await sight(true)
  expect(stills()).toHaveLength(7)
})

test('the trailer is there before the others are read, and stays when they fail', async () => {
  read.mockRejectedValueOnce(new Error('no answer'))
  render(<FilmVideos page={pageOf('tt9000110')} />)
  const trailer = await row(/^O Farol de Areia Trailer$/)
  // Her address goes to YouTube only near the section.
  expect(document.body.innerHTML).not.toMatch(/ytimg/)
  await sight(true)
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Não deu para carregar os outros vídeos.',
  )
  expect(await row(/^O Farol de Areia Trailer$/)).toBe(trailer)
  fireEvent.click(trailer)
  const player = frame()
  expect(player?.src).toContain('mainTrail01')

  fireEvent.click(await row(/Tentar de novo/))
  await row(/Teaser/)
  // It goes on playing as the others come.
  expect(frame()).toBe(player)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getAllByRole('listitem')).toHaveLength(7)
})

test('a title with only its trailer has the section, and asks for no list', async () => {
  const { otherVideos: _others, ...page } = pageOf('tt9000107')
  render(<FilmVideos page={page} />)
  expect(document.body.innerHTML).not.toMatch(/ytimg/)
  await sight(true)
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  expect(stills()).toHaveLength(1)
  expect(read).not.toHaveBeenCalled()
})

test('a still that fails, or that YouTube no longer has, leaves the name and the type', async () => {
  render(<FilmVideos page={pageOf('tt9000108')} />)
  await sight(true)
  await row(/Teaser/)
  await sight(true)
  const [trailer, teaser] = document.querySelectorAll('img')
  fireEvent.error(trailer!)
  Object.defineProperty(teaser, 'naturalWidth', { value: 120 })
  fireEvent.load(teaser!)
  expect(stills()).toHaveLength(5)
  expect(await row(/^O Farol de Areia Trailer$/)).toBeDefined()
  expect(await row(/^O Farol de Areia \| Teaser Teaser$/)).toBeDefined()
})

test('one plays at a time; closing it gives the focus back to its row', async () => {
  render(<FilmVideos page={pageOf('tt9000102')} />)
  await sight(true)
  fireEvent.click(await row(/Teaser/))
  fireEvent.click(await row(/Bloopers/))
  expect(document.querySelectorAll('iframe')).toHaveLength(1)
  expect(frame()?.src).toContain('storyVideo6')

  fireEvent.click(await row(/^Fechar o vídeo/))
  expect(frame()).toBeNull()
  expect(document.activeElement).toBe(await row(/Bloopers/))

  fireEvent.click(await row(/Bloopers/))
  fireEvent.keyDown(await row(/^Fechar o vídeo/), { key: 'Escape' })
  expect(frame()).toBeNull()
  expect(document.activeElement).toBe(await row(/Bloopers/))
})

test('a video stops when its tab closes', async () => {
  let resized = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      tell: () => void
      constructor(tell: () => void) {
        this.tell = tell
      }
      observe(node: Element) {
        // The player's own, not the rail's.
        if (node.querySelector('iframe') && !node.querySelector('li'))
          resized = this.tell
      }
      disconnect() {}
    },
  )
  render(<FilmVideos page={pageOf('tt9000103')} />)
  await sight(true)
  fireEvent.click(await row(/Teaser/))
  expect(frame()).not.toBeNull()
  // Hidden with its tab, the player has no width.
  act(() => resized())
  expect(frame()).toBeNull()
})

test('after "Tentar de novo" the focus stays in the section: on the button while it reads or fails, then on the list', async () => {
  read.mockRejectedValue(new Error('no answer'))
  render(<FilmVideos page={pageOf('tt9000104')} />)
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
      <FilmVideos page={pageOf('tt9000105')} />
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
