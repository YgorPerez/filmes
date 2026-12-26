import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import type { usePlayer } from '@filmes/finder/web-player'
import farolBackdrop from './fixture-posters/tt9000101-backdrop.svg?url'
import { useWait } from './player-loading'
import { Searching } from './player-loading-screen'
import { DetailsBody } from './player-panels'
import { PlayerPanel } from './finder-player-panel'
import { profile, storyPlayer } from './player.fixture'
import { dark } from './ds/theme-decorators'
import { hold, wholeBar } from './player-device.fixture'

// The loading screen with the player's own buttons and panels over it
// (#3466): each where the player has it.

const searched = fn()
const left = fn()

/** The search as the page runs it, without a server. */
function Opening({
  recovering = '',
  other = false,
  made = [],
  supplied = false,
}: {
  recovering?: string
  /** Her language is still being looked for, and there are other sources. */
  other?: boolean
  /** The languages the title was made in, by code. */
  made?: string[]
  /** Her own file or link, which nothing was searched for. */
  supplied?: boolean
}) {
  const wait = useWait()
  const [audio, setAudio] = useState('pt-BR')
  const [subtitles, setSubtitles] = useState<string | null>()
  const [pickedQuality, setQuality] = useState<number>()
  const player: ReturnType<typeof usePlayer> = {
    ...storyPlayer,
    recovering,
    watchAnotherLanguage: other ? left : undefined,
    source: other
      ? { url: '', next: 1, sources: [1, 2] }
      : supplied
        ? { url: '', next: 1, sources: [1], supplied }
        : undefined,
    pickedQuality,
    ceiling: 1080,
    viewing: {
      profile,
      audio,
      subtitles: subtitles === undefined ? 'pt-BR' : subtitles,
      picked: subtitles !== undefined,
      pickAudio(language) {
        setAudio(language)
        searched(language)
      },
      pickSubtitles: setSubtitles,
      pickQuality(quality) {
        setQuality(quality)
        searched(quality)
      },
    },
  }
  return (
    <Searching
      player={player}
      wait={wait}
      onDetails={left}
      details={{
        title: 'O Farol de Areia',
        year: 2010,
        duration: '1 h 52 min',
        genres: ['Drama'],
        synopsis: 'Um faroleiro guarda a última luz de uma praia que some.',
        backdrop: farolBackdrop,
        originalLanguages: made.map((code) => ({ code })),
      }}
    />
  )
}

const meta = {
  title: 'Finder/Opening title',
  component: Opening,
  decorators: [dark],
  parameters: { axe: true },
  beforeEach: () => {
    searched.mockClear()
    left.mockClear()
    localStorage.removeItem('finder.cut-game.record')
    return wholeBar()
  },
} satisfies Meta<typeof Opening>
export default meta
type Story = StoryObj<typeof meta>

const button = (canvas: HTMLElement, name: string) =>
  within(canvas).getByRole('button', { name })
// A phone's panel is a sheet, out of the player.
const panel = (name: string) =>
  within(document.body).findByRole('dialog', { name })

export const Buttons: Story = {
  play: async ({ canvasElement }) => {
    const names = within(canvasElement)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'))
    await expect(names).toEqual([
      'Voltar',
      'Detalhes',
      'Fechar o player',
      'Qualidade: Auto',
      'Voz',
      'Legenda',
      'Tela cheia',
    ])
  },
}

/** Her own file has nothing to pick, and Tela cheia all the same (#3779). */
export const OwnFile: Story = {
  args: { supplied: true },
  play: async ({ canvasElement }) => {
    const names = within(canvasElement)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'))
    await expect(names).toEqual([
      'Voltar',
      'Detalhes',
      'Fechar o player',
      'Tela cheia',
    ])
  },
}

/** The ways out of a slow search stay, clear of the buttons. */
export const Recovering: Story = {
  args: { recovering: 'Procurando em 6 fontes em alemão', other: true },
  play: async ({ canvasElement }) => {
    const boxes = within(canvasElement)
      .getAllByRole('button')
      .map((b) => [b.textContent, b.getBoundingClientRect()] as const)
    await expect(boxes).toHaveLength(10)
    const together = boxes.flatMap(([name, a], i) =>
      boxes
        .slice(i + 1)
        .filter(
          ([, b]) =>
            a.left < b.right &&
            b.left < a.right &&
            a.top < b.bottom &&
            b.top < a.bottom,
        )
        .map(([other]) => [name, other]),
    )
    await expect(together).toEqual([])
  },
}

/** Held sideways, an open panel leaves the loading screen what is beside it
 * (#3780): the title, the step and the game are whole there. */
export const BesideThePanel: Story = {
  args: { recovering: 'Procurando em 6 fontes em alemão', other: true },
  beforeEach: hold('sideways'),
  decorators: [
    (Story) => (
      <div style={{ width: 640 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const title = canvas.getByText('O Farol de Areia')
    await userEvent.click(title)
    const game = canvas.getByText(/Toque ou Espaço/)
    await userEvent.click(button(canvasElement, 'Legenda'))
    const list = (await panel('Legenda')).getBoundingClientRect()
    const frame = canvasElement
      .querySelector('[data-player]')!
      .getBoundingClientRect()
    for (const part of [
      title,
      canvas.getByRole('status'),
      game,
      canvasElement.querySelector('[data-cut-marker]')!.parentElement!,
      ...canvas.getAllByRole('button').filter((b) => !b.closest('dialog')),
    ]) {
      const box = part.getBoundingClientRect()
      await expect(box.left).toBeGreaterThanOrEqual(frame.left)
      await expect(box.right).toBeLessThanOrEqual(list.left)
    }
    await expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth)
    await expect(title.scrollHeight).toBeLessThanOrEqual(title.clientHeight)
  },
}

/** A tap on a button never starts the game. The one she was playing stops
 * under the panel, and goes on with its Sequência. */
export const PausesTheGame: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(button(canvasElement, 'Detalhes'))
    await panel('Detalhes')
    await userEvent.keyboard('{Escape}')
    await expect(canvas.queryByText(/Toque ou Espaço/)).toBeNull()
    await expect(button(canvasElement, 'Detalhes')).toHaveFocus()

    await userEvent.click(canvas.getByText('O Farol de Areia'))
    await expect(canvas.getByText(/Toque ou Espaço/)).toBeVisible()
    await userEvent.click(button(canvasElement, 'Voz'))
    const voice = await panel('Voz')
    const marker = canvasElement.querySelector('[data-cut-marker]')!
    const at = marker.getBoundingClientRect().left
    await userEvent.click(within(voice).getByRole('heading', { name: 'Voz' }))
    await userEvent.keyboard(' ')
    await expect(marker.getBoundingClientRect().left).toBe(at)
    await expect(canvas.getByText(/Toque ou Espaço/)).toBeInTheDocument()
    await userEvent.click(within(voice).getByRole('button', { name: 'Fechar' }))
    await expect(button(canvasElement, 'Voz')).toHaveFocus()
    await expect(canvas.queryByText(/Sequência/)).toBeNull()
  },
}

/** Another voice searches at once, and the panel stays. */
export const Voice: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(button(canvasElement, 'Voz'))
    const voice = within(await panel('Voz'))
    await userEvent.click(voice.getByRole('radio', { name: 'Inglês' }))
    await expect(searched).toHaveBeenLastCalledWith('en')
    await expect(voice.getByRole('radio', { name: 'Inglês' })).toBeChecked()
  },
}

/** A title made in one language: the original and that language are one line,
 * which asks for the original. */
export const VoiceOfAGermanTitle: Story = {
  args: { made: ['de'] },
  play: async ({ canvasElement }) => {
    await userEvent.click(button(canvasElement, 'Voz'))
    const voice = within(await panel('Voz'))
    const original = voice.getByRole('radio', {
      name: 'Áudio original (alemão)',
    })
    await expect(voice.queryByRole('radio', { name: 'Alemão' })).toBeNull()
    await userEvent.click(original)
    await expect(searched).toHaveBeenLastCalledWith('original')
    await expect(original).toBeChecked()
  },
}

/** Made in two: the original takes either, and each name only its own. */
export const VoiceOfATitleInTwoLanguages: Story = {
  args: { made: ['de', 'en'] },
  play: async ({ canvasElement }) => {
    await userEvent.click(button(canvasElement, 'Voz'))
    const voice = within(await panel('Voz'))
    const original = voice.getByRole('radio', {
      name: 'Áudio original (alemão e inglês)',
    })
    await userEvent.click(original)
    await expect(original).toBeChecked()
    await userEvent.click(voice.getByRole('radio', { name: 'Alemão' }))
    await expect(searched).toHaveBeenLastCalledWith('de')
  },
}

/** Another subtitle, or none, searches nothing. */
export const Subtitles: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(button(canvasElement, 'Legenda'))
    const list = within(await panel('Legenda'))
    await expect(
      list.getByRole('radio', { name: /Português \(Brasil\)/ }),
    ).toBeChecked()
    await userEvent.click(list.getByRole('radio', { name: 'Desligada' }))
    await expect(list.getByRole('radio', { name: 'Desligada' })).toBeChecked()
    await expect(searched).not.toHaveBeenCalled()
  },
}

/** Before the title has a list: what she can ask for, up to her ceiling. */
export const Quality: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(button(canvasElement, 'Qualidade: Auto'))
    const list = within(await panel('Qualidade'))
    await expect(
      list.getAllByRole('radio').map((r) => r.closest('label')?.textContent),
    ).toEqual(['Automática', '1080p', '720p'])
    await userEvent.click(list.getByRole('radio', { name: '720p' }))
    await expect(searched).toHaveBeenLastCalledWith(720)
    await expect(list.getByRole('radio', { name: '720p' })).toBeChecked()
    await expect(button(canvasElement, 'Qualidade: 720p')).toBeVisible()
  },
}

export const Details: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(button(canvasElement, 'Detalhes'))
    const about = within(await panel('Detalhes'))
    await userEvent.click(
      about.getByRole('button', { name: 'Ver mais detalhes' }),
    )
    await expect(left).toHaveBeenCalledOnce()
  },
}

/** During the film: the way to the page comes before Fonte. */
export const DetailsOfTheFilm: Story = {
  decorators: [
    (Story) => (
      <div className="relative aspect-video w-full overflow-hidden rounded-md bg-sunken">
        <Story />
      </div>
    ),
  ],
  render: () => (
    <PlayerPanel
      title="Detalhes"
      groups={[]}
      onClose={() => undefined}
      footer={
        <DetailsBody
          onDetails={left}
          details={{ title: 'O Farol de Areia', year: 2010 }}
          playing={[{ label: 'Fonte', value: 'Fonte 1 · 1080p · H.264' }]}
        />
      }
    />
  ),
}
