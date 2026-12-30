// @vitest-environment happy-dom
// Voz while the title opens: one line for the original and its language.
import type { FilmPlayerProps, Source } from '@filmes/finder/web-player'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { playerOf } from './episode-player'
import { OpeningPanel } from './player-panels'
import { storyPlayer } from './player.fixture'
import { playable, SHOW_PAGE } from './screens/title-samples.fixture'

afterEach(cleanup)

type Known = NonNullable<FilmPlayerProps['details']>['originalLanguages']

function open(
  audio: string,
  known?: Known,
  source?: Partial<Source>,
  lists: Partial<FilmPlayerProps['profile']> = {},
) {
  const pickAudio = vi.fn<(audio: string) => void>()
  render(
    <OpeningPanel
      player={{
        ...storyPlayer,
        source: source && { url: '', next: 1, sources: [1], ...source },
        viewing: {
          ...storyPlayer.viewing,
          profile: { ...storyPlayer.viewing.profile, ...lists },
          audio,
          pickAudio,
        },
      }}
      wait={{
        cut: undefined,
        setCut: () => undefined,
        panel: { kind: 'voice', opening: true },
        show: () => undefined,
        over: () => undefined,
        leave: () => undefined,
      }}
      details={{ title: 'Maré', originalLanguages: known }}
    />,
  )
  const panel = within(screen.getByRole('dialog', { name: 'Voz' }))
  const lines = panel.getAllByRole<HTMLInputElement>('radio')
  const nameOf = (line: HTMLInputElement) =>
    line.closest('label')?.textContent ?? ''
  return {
    pickAudio,
    labels: lines.map(nameOf),
    checked: lines.filter((line) => line.checked).map(nameOf),
    pick: (name: string) => panel.getByRole('radio', { name }).click(),
  }
}

const GERMAN = { code: 'de' }

it('the page says the language: one line, before any source', () => {
  const { labels, checked } = open('original', [GERMAN])
  expect(labels[0]).toBe('Alemão (original)')
  expect(labels).not.toContain('Alemão')
  expect(checked).toEqual(['Alemão (original)'])
})

it('who asked for that language sees the one line checked', () => {
  expect(open('de', [GERMAN]).checked).toEqual(['Alemão (original)'])
})

it('the one line asks for the original, and another for itself', () => {
  const { pick, pickAudio } = open('pt-BR', [GERMAN])
  pick('Alemão (original)')
  expect(pickAudio).toHaveBeenLastCalledWith('original')
  pick('Inglês')
  expect(pickAudio).toHaveBeenLastCalledWith('en')
})

it('a page that does not know it takes it from the source found', () => {
  // A language with no code is not one the server looks for.
  const { labels } = open('de', [{}], { originalAudio: ['de'] })
  expect(labels[0]).toBe('Alemão (original)')
  expect(labels).not.toContain('Alemão')
})

it('with an unknown original both stay', () => {
  const { labels, checked } = open('de')
  expect(labels[0]).toBe('Áudio original')
  expect(checked).toEqual(['Alemão'])
})

it('an episode opens with the languages of its series', () => {
  const page = playable(SHOW_PAGE)
  const episode = { ...page.seasons[0]!.episodes[0]!, runtime: 58 }
  const player = playerOf(page, episode, 'Piloto')
  expect(player?.episode.runtime).toBe(58)
  const { labels } = open('de', player?.details.originalLanguages)
  expect(labels[0]).toBe('Português (original)')
})

it('Só estes leaves her languages and the one in use (#3938)', () => {
  const { labels } = open('fr', [GERMAN], undefined, {
    audioLanguages: ['original', 'en'],
    onlyAudioLanguages: true,
  })
  expect(labels).toEqual(['Alemão (original)', 'Inglês', 'Francês'])
})
