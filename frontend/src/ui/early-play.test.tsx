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

// The page keeps what it loaded: this one comes first.
it('brings nothing to a page left before the browser rests', async () => {
  const { unmount } = render(<FilmPlayer {...film} />)
  unmount()
  await pass(5000)
  expect(asked).toEqual({ screen: 0, player: 0 })
})

it('shows the loading screen with the tap on a page that rested, and brings the player only then (#4827)', async () => {
  render(<FilmPlayer {...film} />)
  await pass(500)
  await vi.dynamicImportSettled()
  await pass(0)
  expect(asked).toEqual({ screen: 1, player: 0 })
  // Nothing is waited for between the tap and the screen.
  fireEvent.click(screen.getByRole('button', { name: 'Assistir filme' }))
  expect(screen.getByText('Procurando fonte')).toBeTruthy()
})
