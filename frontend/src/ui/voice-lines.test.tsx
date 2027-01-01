// @vitest-environment happy-dom
// Voz and Legenda in the player that is on the screen (#3938): what the lines
// say of the source that plays, and what a tap on one asks for. Which lines
// there are is language-lines.test.ts in packages/finder.
import {
  usePlayer,
  type FilmPlayerProps,
  type Source,
} from '@filmes/finder/web-player'
import {
  act,
  cleanup,
  renderHook,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'
import { filmingVideo } from './filming-video.fixture'
import FinderPlayer from './finder-player'
import type { OpenPanel } from './player-loading'
import { profile, storyPlayer } from './player.fixture'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const files = [['pt-BR', 'en'], ['de'], ['fr'], ['de']].map((audio, index) => ({
  next: index + 1,
  fileId: String(index + 1),
  audio,
}))

function open(
  kind: OpenPanel['kind'],
  player: Partial<ReturnType<typeof usePlayer>> = {},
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
        url: 'data:video/mp4;base64,AAAA',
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

it.each(
  ['click', 'Enter', ' '].flatMap((key) =>
    [true, false].map((anime) => ({ key, anime })),
  ),
)(
  'confirming the current row with $key saves only an observed voice (anime $anime)',
  async ({ key, anime: isAnime }) => {
    const saved: unknown[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.endsWith('audio-anime'))
        saved.push(JSON.parse(init.body as string))
      if (url.endsWith('resolver'))
        return Response.json({
          ...files[2],
          url: 'data:video/mp4;base64,AAAA',
          originalAudio: ['fr'],
          sourceDetails: files,
          sources: [1, 2, 3, 4],
        })
      return Response.json({ position: 0, revisions: [1] })
    })
    const anime = {
      ...film,
      film: 'tt900010' + ['click', 'Enter', ' '].indexOf(key),
      profile: {
        ...film.profile,
        preferredAudioLanguage: 'original',
        animeAudio: 'subtitled',
      },
      details: { title: 'Show', anime: isAnime },
      episode: { season: 1, episode: 1, episodeId: 'tt1', code: 'S01E01' },
    }
    const { result } = renderHook(() => usePlayer(anime, () => {}))
    await act(() => result.current.play(0, false, 'error', false))
    expect(result.current.source?.next).toBe(3)
    const { video } = filmingVideo()
    const tracks = Object.assign(new EventTarget(), { length: 0 })
    Object.assign(video, { audioTracks: tracks })
    await act(async () => {
      result.current.attach(video)
    })
    open('voice', { audioChosen: result.current.audioChosen }, {}, { next: 3 })
    const on = screen.getByRole('radio', { checked: true })
    const confirm = () =>
      key === 'click' ? fireEvent.click(on) : fireEvent.keyDown(on, { key })
    const next = () =>
      renderHook(() =>
        usePlayer(
          {
            ...anime,
            episode: { ...anime.episode, episode: 2, episodeId: 'tt2' },
          },
          () => {},
        ),
      ).result.current.viewing.audio
    confirm()
    expect(saved).toEqual([])
    expect(next()).toBe('original')
    // A native track without an HLS id now confirms what the file advertised.
    Object.assign(tracks, { 0: { language: 'fr', enabled: true }, length: 1 })
    act(() => {
      confirm()
    })
    expect(saved).toMatchObject(isAnime ? [{ language: 'fr' }] : [])
    expect(next()).toBe('fr')
  },
)

it('the line that is on, pressed again, is a voice she picked', () => {
  const audioChosen = vi.fn<typeof storyPlayer.audioChosen>()
  const source = { sourceDetails: [{ ...files[2]!, next: 1 }] }
  open('voice', { audioChosen }, {}, source)
  const [on] = screen.getAllByRole('radio', { checked: true })
  expect(audioChosen).not.toHaveBeenCalled()
  fireEvent.click(on!)
  expect(audioChosen).toHaveBeenCalledExactlyOnceWith('fr', undefined, 'hint')
})

it.each([' ', 'Enter'])(
  'a source label alone cannot confirm the voice by the key %j',
  (key) => {
    const audioChosen = vi.fn<typeof storyPlayer.audioChosen>()
    open('voice', { audioChosen }, {}, { next: 3 })
    const on = screen.getByRole('radio', { checked: true })
    fireEvent.keyDown(on, { key })
    fireEvent.keyDown(on, { key, repeat: true })
    const off = screen.getAllByRole('radio', { checked: false })[0]!
    fireEvent.keyDown(off, { key })
    expect(audioChosen.mock.calls).toEqual([['fr', undefined, 'hint']])
  },
)
