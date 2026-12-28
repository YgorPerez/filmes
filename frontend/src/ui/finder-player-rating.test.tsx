// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ratingAtStart } from './opening-rating'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import FinderPlayer from './finder-player'
import { OpeningRating } from './finder-player-panel'
import { profile, storyPlayer } from './player.fixture'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const later = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

it('waits for the controls, yields to a pause and stays gone across sources', () => {
  const start = ratingAtStart()
  const corner = (clear: boolean, source = 1, playing = true) => (
    <OpeningRating
      key={source}
      start={start}
      rating="14"
      playing={playing}
      clear={clear}
      high={false}
    />
  )
  const { rerender } = render(corner(false))
  later(5000)
  expect(screen.queryByText('14')).toBeNull()
  rerender(corner(true))
  later(400)
  expect(screen.getByRole('status').textContent).toContain('14 anos')
  expect(screen.getByText('14').closest('[aria-hidden]')).toBeTruthy()
  rerender(corner(false, 1, false))
  expect(screen.queryByText('14')).toBeNull()
  rerender(corner(true))
  later(400)
  expect(screen.queryByText('14')).toBeNull()
  rerender(corner(true, 2))
  later(400)
  expect(screen.queryByText('14')).toBeNull()
})

it('leaves after five seconds and never starts after a minute of controls', () => {
  const start = ratingAtStart()
  const card = (clear: boolean) => (
    <OpeningRating start={start} rating="L" playing clear={clear} high />
  )
  const { rerender } = render(card(true))
  later(300)
  expect(screen.getByRole('status').textContent).toContain(
    'Classificação indicativa: Livre',
  )
  later(5000)
  expect(screen.queryByText('L')).toBeNull()
  const next = ratingAtStart()
  rerender(
    <OpeningRating start={next} rating="12" playing clear={false} high />,
  )
  later(61000)
  rerender(<OpeningRating start={next} rating="12" playing clear high />)
  later(400)
  expect(screen.queryByText('12')).toBeNull()
})

it('leaves the picture to a skip button and never takes focus', async () => {
  const start = ratingAtStart()
  const view = (skip: boolean) => (
    <div>
      <OpeningRating start={start} rating="16" playing clear high={false} />
      {skip && <button data-skip>Pular</button>}
    </div>
  )
  const { rerender } = render(view(false))
  later(300)
  expect(screen.getByText('16')).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
  await act(async () => {
    rerender(view(true))
  })
  expect(screen.queryByText('16')).toBeNull()
})

it('dismisses the card when a source replaces the one on screen', () => {
  const start = ratingAtStart()
  const source = (key: number) => (
    <OpeningRating key={key} start={start} rating="12" playing clear high />
  )
  const { rerender } = render(source(1))
  later(300)
  expect(screen.getByText('12')).toBeTruthy()
  rerender(source(2))
  later(400)
  expect(screen.queryByText('12')).toBeNull()
})

it.each([false, true])(
  'never comes over the film while another file she picked is tried (picked: %s)',
  (picked) => {
    const pick = {
      kind: 'quality',
      told: { changing: true, notice: 'Mudando para 720p…' },
    } as const
    const shown = (changing: boolean) => (
      <FinderPlayer
        film="tt9000101"
        player={{ ...storyPlayer, pick: changing ? pick : undefined }}
        wait={{
          cut: undefined,
          setCut: () => undefined,
          panel: undefined,
          show: () => undefined,
          over: () => undefined,
          leave: () => undefined,
        }}
        source={{ url: 'https://link.example/film.mp4', next: 1, sources: [1] }}
        profile={profile}
        details={{ title: 'Maré', brazilianRating: '14' }}
      />
    )
    render(shown(picked))
    const video = document.querySelector('video')!
    Object.defineProperties(video, {
      readyState: { value: 4 },
      paused: { value: false },
      currentTime: { value: 1, writable: true },
    })
    for (const heard of ['loadedmetadata', 'loadeddata', 'play', 'playing'])
      fireEvent(video, new Event(heard))
    let seen = false
    for (let second = 0; second < 20; second++) {
      later(1000)
      seen ||= screen.queryByText('14') !== null
    }
    expect(seen).toBe(!picked)
  },
)
