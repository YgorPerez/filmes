// @vitest-environment happy-dom
// The opening that the player jumps by itself, for who asked for it (#1946).
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, test } from 'vite-plus/test'
import { OverPicture } from './finder-skip'

afterEach(cleanup)

const INTRO = { intro: { start: 10, end: 100 } }

/** The film at `at`, with "pular sozinho" on. */
function film(at: number, { paused = false, autoSkip = true } = {}) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    paused: { get: () => paused },
    currentTime: { value: at, writable: true },
  })
  const page = (markers?: typeof INTRO) => (
    <OverPicture video={video} markers={markers} autoSkip={autoSkip} />
  )
  const view = render(page(INTRO))
  return {
    view,
    video,
    without: () => view.rerender(page()),
    reaches: async (time: number) => {
      video.currentTime = time
      await act(async () => video.dispatchEvent(new Event('timeupdate')))
      return video.currentTime
    },
  }
}

test('jumps the opening by itself as the film gets to it, with no button', async () => {
  const { reaches, view } = film(5)
  expect(await reaches(9)).toBe(9)
  expect(await reaches(11)).toBe(100)
  expect(view.queryByRole('button')).toBeNull()
})

test('jumps an opening whose markers come after the film began in it', () => {
  expect(film(20).video.currentTime).toBe(100)
})

test('leaves a paused film, and one that she skips by hand, where they are', async () => {
  expect(await film(5, { paused: true }).reaches(11)).toBe(11)
  const { reaches, view } = film(5, { autoSkip: false })
  expect(await reaches(11)).toBe(11)
  expect(view.getByRole('button', { name: 'Pular abertura' })).toBeTruthy()
})

test('jumps nothing once the markers are gone', async () => {
  const { reaches, without } = film(5)
  without()
  expect(await reaches(11)).toBe(11)
})
