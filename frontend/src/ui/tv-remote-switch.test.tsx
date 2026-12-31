// @vitest-environment happy-dom
// A pick on the TV, in the site's remote: it can be left for as long as it
// lasts, and only a file that is downloaded is said to be prepared. A TV that
// waits for the only file of a title is still one player.
import {
  liveController,
  type Playback,
  type RemoteFrame,
} from '@filmes/finder/live'
import { preparingNote } from '@filmes/finder/preparation-words'
import { remoteKeys } from '@filmes/finder/remote-control'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { TvRemoteView } from './tv-remote-view'

afterEach(cleanup)

const none = () => undefined
const tv = { id: 'a1b2c3d4', name: 'TV da sala' }
const film: Playback = {
  type: 'state',
  film: 'tt9000102',
  generation: 1,
  nonce: 'a',
  playing: true,
  position: 1_520_000,
  duration: 6_300_000,
  sources: [1, 2],
  sourceNames: ['1080p', '720p'],
  source: 1,
}

const remote = (
  frame: RemoteFrame,
  sent: (message: object) => void,
  choose: (words: string) => void = none,
) => {
  const playback = liveController(sent)
  playback.receive(frame)
  return (
    <TvRemoteView
      tv={tv}
      tvs={[tv]}
      screen={{ type: 'screen', at: 'player' }}
      frame={frame}
      title={{ title: 'O Farol de Areia' }}
      playback={playback}
      ask={none}
      keys={remoteKeys(none, () => none)}
      volume={none}
      write={none}
      submit={none}
      choose={choose}
      again={none}
      control={none}
      claim={none}
      watchHere={none}
      leave={none}
      close={none}
    />
  )
}

it.each([
  ['a file that only opens', 'Mudando para a qualidade 720p…'],
  ['a file that is downloaded', preparingNote('playing')],
])('%s says so and can be left', (_, pick) => {
  const sent = vi.fn<(message: object) => void>()
  const frame = { ...film, pick, waiting: true }
  const { rerender } = render(remote(frame, sent))
  expect(screen.getByText(pick)).toBeDefined()
  expect(screen.queryAllByText(/está preparando/)).toHaveLength(
    pick.includes('preparando') ? 1 : 0,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar troca' }))
  expect(sent).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: 'cancel' }),
  )
  rerender(remote(film, sent))
  expect(screen.queryByRole('button', { name: 'Cancelar troca' })).toBeNull()
})

it('is one player while the TV waits for the only file', () => {
  const sent = vi.fn<(message: object) => void>()
  const choose = vi.fn<(words: string) => void>()
  const choices = ['Escolher fonte', 'Cancelar']
  const held: Playback = { ...film, buffering: true }
  render(
    remote(
      { type: 'idle', loading: { film: film.film, choices, held } },
      sent,
      choose,
    ),
  )
  const button = (name: string) => screen.getByRole('button', { name })
  // Each of these throws when it finds two.
  screen.getByRole('region', { name: 'Player da TV' })
  screen.getByText('O Farol de Areia')
  screen.getByText('Carregando na TV da sala…')
  for (const name of choices) {
    fireEvent.click(button(name))
    expect(choose).toHaveBeenLastCalledWith(name)
  }
  fireEvent.click(button('Pausar'))
  expect(sent).toHaveBeenLastCalledWith({ type: 'pause', nonce: 'a' })
})
