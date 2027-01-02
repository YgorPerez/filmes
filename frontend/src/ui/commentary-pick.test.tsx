// @vitest-environment happy-dom
// A commentary that the page plays by itself (#6162): the player hears that it
// is one, for its language is not the voice of the next episode.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import FinderPlayer from './finder-player'
import { profile, storyPlayer } from './player.fixture'

vi.mock('./open-file', async (load) => ({
  ...(await load<object>()),
  listTracks: async () => ({
    reader: 'page',
    pictureConverts: false,
    tracks: [
      { id: 1, position: 1, language: 'de', role: 'main' },
      { id: 2, position: 2, language: 'fr', role: 'commentary' },
    ],
    play: async () => ({ stop: () => undefined }),
    dispose: () => undefined,
  }),
}))
afterEach(cleanup)

it('is told as a commentary when she turns to it, and when she presses it again', async () => {
  const audioChosen = vi.fn<typeof storyPlayer.audioChosen>()
  render(
    <FinderPlayer
      film="tt9000101"
      player={{ ...storyPlayer, audioChosen }}
      wait={{
        cut: undefined,
        setCut: () => undefined,
        panel: { kind: 'voice' },
        show: () => undefined,
        over: () => undefined,
        leave: () => undefined,
      }}
      source={{
        url: 'https://link.example/film.mkv',
        next: 1,
        sources: [1],
        originalAudio: ['de'],
      }}
      profile={profile}
      details={{ title: 'Maré' }}
    />,
  )
  const line = await screen.findByRole('radio', { name: /Francês/ })
  fireEvent.click(line)
  await waitFor(() =>
    expect(audioChosen).toHaveBeenLastCalledWith('fr', undefined, 'page', true),
  )
  fireEvent.click(await screen.findByRole('radio', { checked: true }))
  expect(audioChosen).toHaveBeenLastCalledWith('fr', undefined, undefined, true)
  fireEvent.click(screen.getByRole('radio', { name: /Alemão/ }))
  await waitFor(() =>
    expect(audioChosen).toHaveBeenLastCalledWith(
      'de',
      undefined,
      undefined,
      false,
    ),
  )
  const dialogue = screen.getByRole('radio', { checked: true })
  audioChosen.mockClear()
  fireEvent.click(dialogue)
  for (const key of [' ', 'Enter']) {
    fireEvent.keyDown(dialogue, { key })
    fireEvent.keyDown(dialogue, { key, repeat: true })
  }
  expect(audioChosen.mock.calls).toEqual([['de'], ['de'], ['de']])
})
