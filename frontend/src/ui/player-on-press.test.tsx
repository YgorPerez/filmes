// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import type { FilmPlayerProps } from '@filmes/finder/web-player'
import { FilmPlayer } from './film-watch'

// Not the shared fixture, which brings the player with it.
const film: FilmPlayerProps = {
  household: 'home',
  person: 'bruno',
  film: 'tt9000101',
  position: 0,
  profile: {
    preferredAudioLanguage: 'pt-BR',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 1080,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleSize: 'medium',
    subtitleStyle: 'white',
    subtitleAutosync: true,
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
}
const asked = vi.hoisted(() => ({ screen: 0, player: 0 }))
vi.mock('./player-loading-screen', () => {
  asked.screen++
  return { Searching: () => <p>Procurando fonte</p> }
})
vi.mock('./finder-player', () => {
  asked.player++
  return { default: () => null }
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async () => Response.json({}))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const pass = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

// Apart from `early-play.test.tsx`: the page keeps the player it loaded.
it('brings the player as the finger goes down on play, before the tap ends (#4827)', async () => {
  render(<FilmPlayer {...film} />)
  await pass(500)
  await vi.dynamicImportSettled()
  await pass(0)
  const play = screen.getByRole('button', { name: 'Assistir filme' })
  // Tab goes on past the button: no play is coming.
  fireEvent.keyDown(play, { key: 'Tab' })
  await vi.dynamicImportSettled()
  expect(asked.player).toBe(0)
  fireEvent.pointerDown(play)
  await vi.dynamicImportSettled()
  expect(asked.player).toBe(1)
  // Only the tap plays.
  expect(screen.getByRole('button', { name: 'Assistir filme' })).toBe(play)
})
