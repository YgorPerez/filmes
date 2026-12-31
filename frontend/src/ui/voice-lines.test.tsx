// @vitest-environment happy-dom
// Voz and Legenda in the player that is on the screen (#3938): what the lines
// say of the source that plays, and what a tap on one asks for. Which lines
// there are is language-lines.test.ts in packages/finder.
import type { FilmPlayerProps, Source } from '@filmes/finder/web-player'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import FinderPlayer from './finder-player'
import type { OpenPanel } from './player-loading'
import { profile, storyPlayer } from './player.fixture'

afterEach(cleanup)

const files = [['pt-BR', 'en'], ['de'], ['fr'], ['de']].map((audio, index) => ({
  next: index + 1,
  fileId: String(index + 1),
  audio,
}))

function open(
  kind: OpenPanel['kind'],
  player: Partial<typeof storyPlayer> & { pending?: boolean } = {},
  lists: Partial<FilmPlayerProps['profile']> = {},
  source: Partial<Source> = {},
) {
  const chooseSource = vi.fn<typeof storyPlayer.chooseSource>(async () => {})
  render(
    <FinderPlayer
      film="tt9000101"
      player={{ ...storyPlayer, ...player, chooseSource }}
      wait={{
        cut: undefined,
        setCut: () => undefined,
        panel: { kind },
        show: () => undefined,
        over: () => undefined,
        leave: () => undefined,
      }}
      source={{
        url: 'https://link.example/film.mp4',
        next: 1,
        sources: [1, 2, 3, 4],
        sourceDetails: files,
        originalAudio: ['de'],
        ...source,
      }}
      profile={{ ...profile, ...lists }}
      details={{ title: 'Maré' }}
    />,
  )
  return chooseSource
}

const lines = () =>
  screen
    .getAllByRole<HTMLInputElement>('radio')
    .map((radio) => [radio.closest('label')!.textContent, radio.checked])

it('a source with two languages is two lines, and the others say no count', () => {
  const chooseSource = open('voice')
  expect(lines()).toEqual([
    ['Português', true],
    ['Inglês', false],
    ['Alemão (original)', false],
    ['Francês', false],
  ])
  expect(screen.queryByText(/indica/)).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: 'Alemão (original)' }))
  expect(chooseSource).toHaveBeenLastCalledWith(2, 'de')
  // No file but the one that plays has it: the search starts from there.
  fireEvent.click(screen.getByRole('radio', { name: 'Inglês' }))
  expect(chooseSource).toHaveBeenLastCalledWith(1, 'en')
})

it('the row that says the voice in use says it is the original', () => {
  open('choices', {}, {}, { next: 2 })
  expect(
    within(screen.getByRole('dialog')).getByRole('button', { name: /^Voz/ })
      .textContent,
  ).toContain('Alemão (original)')
})

it('Só estes leaves her languages and the one that plays', () => {
  open(
    'voice',
    {},
    { audioLanguages: ['original'], onlyAudioLanguages: true },
    { next: 3 },
  )
  expect(lines()).toEqual([
    ['Francês', true],
    ['Alemão (original)', false],
  ])
})

it('a source that names no language says so', () => {
  open('voice', {}, {}, { sourceDetails: [{ next: 1, fileId: '1' }] })
  expect(lines()).toEqual([['Idioma não informado', true]])
})

it('the line she tapped is on while its file opens, and says which', () => {
  open('voice', {
    pending: true,
    selectedLanguage: 'de',
    selectedSource: 4,
  } as object)
  expect(lines()).toContainEqual(['Alemão (original)Abrindo Fonte 4', true])
})

it('the line that is on, pressed again, is a voice she picked', () => {
  const audioChosen = vi.fn<typeof storyPlayer.audioChosen>()
  const source = { sourceDetails: [{ ...files[2]!, next: 1 }] }
  open('voice', { audioChosen }, {}, source)
  const [on] = screen.getAllByRole('radio', { checked: true })
  expect(audioChosen).not.toHaveBeenCalled()
  fireEvent.click(on!)
  expect(audioChosen).toHaveBeenCalledExactlyOnceWith('fr')
})

it.each([' ', 'Enter'])(
  'the voice that is on already is hers by the key %j too, once',
  (key) => {
    const audioChosen = vi.fn<typeof storyPlayer.audioChosen>()
    open('voice', { audioChosen }, {}, { next: 3 })
    const on = screen.getByRole('radio', { checked: true })
    fireEvent.keyDown(on, { key })
    fireEvent.keyDown(on, { key, repeat: true })
    const off = screen.getAllByRole('radio', { checked: false })[0]!
    fireEvent.keyDown(off, { key })
    expect(audioChosen.mock.calls).toEqual([['fr']])
  },
)
