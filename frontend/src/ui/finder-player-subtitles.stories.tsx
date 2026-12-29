import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import {
  expect,
  fireEvent,
  fn,
  userEvent,
  waitFor,
  within,
} from 'storybook/test'
import { subtitleLines } from '@filmes/finder/language-lines'
import { PADRAO } from '@filmes/finder/subtitle-appearance'
import FinderPlayer from './finder-player'
import { SubtitlesMenu, type SubtitleTime } from './finder-player-subtitles'
import { useWait } from './player-loading'
import clip from '../../e2e/fixture.webm?url'
import { profile, storyPlayer } from './player.fixture'
import { dark } from './ds/theme-decorators'
import { choicesLabel } from './player-choices'
import { hold, wholeBar } from './player-device.fixture'

// Legenda (#3551): it opens on the subtitles; the languages, the time and the look are a page each. Which line is on
// which page is in finder-player-subtitles.test.tsx, by the table the app reads too.

const still = () => undefined

const tracks = (
  [
    ['pt-BR', 'hash', 'combina com este arquivo', 'Subdl'],
    ['pt-BR', 'imdb', 'mesmo lançamento', 'OpenSubtitles'],
    ['pt-PT', 'imdb', undefined, 'Subdl'],
    ['es-419', 'embedded', 'embutida'],
    ['es', 'imdb', undefined, 'Subdl'],
    ['de', 'embedded', 'embutida'],
    ['fr', 'imdb', undefined, 'OpenSubtitles'],
  ] as const
).map(([language, origin, short, provider], index) => ({
  value: String(index),
  language,
  origin,
  short,
  provider,
  description: '',
}))

function Legenda({
  on = '0',
  sync,
  none = false,
  only = false,
  before,
}: {
  on?: string
  sync?: SubtitleTime['sync']
  none?: boolean
  /** "Só estes". */
  only?: boolean
  before?: SubtitleTime['before']
}) {
  const [value, choose] = useState(on)
  const [appearance, change] = useState(PADRAO)
  const [delay, setDelay] = useState(3)
  return (
    <SubtitlesMenu
      group={{
        label: 'Legenda',
        value,
        tracks: none ? [] : tracks,
        choices: none
          ? []
          : [
              { value: 'off', label: 'Desligada' },
              ...subtitleLines(
                tracks,
                {
                  subtitleLanguage: 'pt-BR',
                  subtitleFallbacks: ['es'],
                  onlySubtitleLanguages: only,
                },
                value,
              ),
            ],
        empty: 'Nenhuma legenda disponível nesta fonte.',
        choose,
      }}
      time={{
        value: `+0,${delay} s`,
        less: () => setDelay(delay - 1),
        more: () => setDelay(delay + 1),
        original: () => setDelay(0),
        sync,
        before,
        again: still,
      }}
      look={{ appearance, change, preview: still }}
      onClose={still}
    />
  )
}

const meta = {
  title: 'Finder/Legenda',
  component: Legenda,
  decorators: [
    dark,
    (Story) => (
      <div className="relative aspect-video w-full overflow-hidden rounded-md bg-sunken">
        <Story />
      </div>
    ),
  ],
  beforeEach: wholeBar,
} satisfies Meta<typeof Legenda>
export default meta
type Story = StoryObj<typeof meta>

const panel = (name: string) =>
  within(document.body).findByRole('dialog', { name })

async function openPage(line: RegExp, title: string) {
  const list = await panel('Legenda')
  await userEvent.click(within(list).getByRole('button', { name: line }))
  return panel(title)
}

/** A line per language: the one that is on has the focus. */
export const Languages: Story = {
  play: async () => {
    const list = within(await panel('Legenda'))
    await expect(list.getByRole('radio', { checked: true })).toHaveFocus()
    await expect(
      list.getAllByRole('radio').map((r) => r.getAttribute('aria-label')),
    ).toEqual([
      null,
      'Português, combina com este arquivo',
      'Espanhol latino, embutida',
      'Alemão, embutida',
      'Francês',
    ])
  },
}

/** Behind the arrow, the versions of the language; ← is the way back. */
export const Versions: Story = {
  play: async () => {
    const list = await panel('Legenda')
    await userEvent.keyboard('{ArrowRight}')
    const page = within(await panel('Português'))
    await expect(page.getAllByRole('radio')).toHaveLength(3)
    await userEvent.keyboard('{ArrowLeft}')
    await expect(
      within(list).getByRole('radio', { checked: true }),
    ).toHaveFocus()
    await userEvent.click(
      within(list).getByRole('button', { name: 'Versões: Português' }),
    )
    await panel('Português')
  },
}

/** "Só estes": the others are gone, but not the one that is on. */
export const OnlyHers: Story = {
  args: { only: true, on: '6' },
  play: async () => {
    const list = within(await panel('Legenda'))
    await expect(list.getByRole('radio', { name: 'Francês' })).toBeChecked()
    await expect(list.queryByRole('radio', { name: /Alemão/ })).toBeNull()
  },
}

export const Time: Story = {
  args: { sync: 'synced' },
  play: async () => {
    const page = await openPage(/^Legenda fora/, 'Legenda fora de tempo?')
    await userEvent.click(
      within(page).getByRole('button', { name: 'Voltar ao tempo original' }),
    )
    await expect(within(page).getByText('+0,0 s')).toBeVisible()
  },
}

/** It took the place of another by itself, which may come back (#5462). */
export const TimeReplaced: Story = {
  args: { sync: 'synced', before: fn() },
  play: async ({ args }) => {
    const page = await openPage(/^Legenda fora/, 'Legenda fora de tempo?')
    await userEvent.click(
      within(page).getByRole('button', { name: 'Voltar à legenda anterior' }),
    )
    await expect(args.before).toHaveBeenCalledOnce()
  },
}

/** The audio of another site, which this page cannot read (#2641). */
export const TimeUnreadable: Story = {
  args: { sync: 'unreadable' },
  play: async () => {
    const page = await openPage(/^Legenda fora/, 'Legenda fora de tempo?')
    await expect(
      within(page).getByText(/^Não deu para ler o áudio/),
    ).toBeVisible()
  },
}

/** On mobile data nothing is read until she asks (#5464). */
export const TimeMetered: Story = {
  args: { sync: 'metered' },
  play: async () => {
    const page = await openPage(/^Legenda fora/, 'Legenda fora de tempo?')
    await expect(
      within(page).getByText(/^Para poupar seus dados móveis/),
    ).toBeVisible()
    await expect(
      within(page).getByRole('button', { name: 'Sincronizar automaticamente' }),
    ).toBeVisible()
  },
}

export const Look: Story = {
  play: async () => {
    const page = await openPage(/^Aparência/, 'Aparência')
    await expect(
      within(page).getByRole('radio', { name: 'Padrão' }),
    ).toHaveFocus()
  },
}

/** A source with no subtitle. */
export const None: Story = { args: { none: true } }

function HighPlayer() {
  return (
    <FinderPlayer
      film="story"
      player={storyPlayer}
      wait={useWait()}
      source={{ url: clip, next: 1, sources: [1] }}
      profile={{ ...profile, subtitlePosition: '80%' }}
      details={{ title: 'Vila Serena' }}
    />
  )
}

/** At the greatest height, four rows fit in the picture in every size, and
 * the height she chose still reads 80%. */
export const Highest: Story = {
  decorators: [],
  // The panel under the picture, which keeps its whole width.
  beforeEach: hold('upright'),
  render: () => <HighPlayer />,
  play: async ({ canvasElement }) => {
    // The film's own panel, once the loading screen leaves.
    await within(canvasElement).findByRole(
      'group',
      { name: 'Controles' },
      { timeout: 10_000 },
    )
    const video = canvasElement.querySelector('video')!
    const track = video.addTextTrack('subtitles', 'Português', 'pt-BR')
    for (const text of ['Eu vi', 'uma luz', 'perto', 'do farol.'])
      track.addCue(new VTTCue(0, 600, text))
    track.mode = 'showing'
    const frame = canvasElement.querySelector('[data-player]')!
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: choicesLabel }),
    )
    const choices = within(await panel(choicesLabel))
    await userEvent.click(choices.getByRole('button', { name: /^Legenda/ }))
    const page = within(await openPage(/^Aparência/, 'Aparência'))
    await expect(page.getByText(/80%/)).toBeVisible()
    for (const value of ['50', '100', '150', '200']) {
      await fireEvent.change(page.getByRole('slider', { name: 'Tamanho' }), {
        target: { value },
      })
      await waitFor(async () => {
        const rows = [...frame.querySelectorAll('[data-cue]')].map((row) =>
          row.getBoundingClientRect(),
        )
        await expect(rows).toHaveLength(4)
        await expect(rows[0]!.top).toBeGreaterThanOrEqual(
          video.getBoundingClientRect().top,
        )
      })
    }
    await expect(page.getByText(/80%/)).toBeVisible()
  },
}
