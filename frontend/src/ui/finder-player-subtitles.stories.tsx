import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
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

const tracks = [
  ['pt-BR', 'combina com este arquivo', 'Subdl'],
  ['pt-BR', 'mesmo lançamento', 'OpenSubtitles'],
  ['pt-PT', undefined, 'Subdl'],
  ['es-419', 'embutida'],
  ['es', undefined, 'Subdl'],
  ['de', 'embutida'],
  ['fr', undefined, 'OpenSubtitles'],
].map(([language = '', short, provider], index) => ({
  value: String(index),
  language,
  short,
  provider,
  description: '',
}))

function Legenda({
  on = '0',
  sync,
  none = false,
}: {
  on?: string
  sync?: SubtitleTime['sync']
  none?: boolean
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
        languages: ['pt-BR', 'es'],
        choices: none ? [] : [{ value: 'off', label: 'Desligada' }],
        empty: 'Nenhuma legenda disponível nesta fonte.',
        choose,
      }}
      time={{
        value: `+0,${delay} s`,
        less: () => setDelay(delay - 1),
        more: () => setDelay(delay + 1),
        original: () => setDelay(0),
        sync,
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

/** The first page: the one that is on has the focus. */
export const Tracks: Story = {
  play: async () => {
    const list = await panel('Legenda')
    await expect(
      within(list).getByRole('radio', { checked: true }),
    ).toHaveFocus()
    // Up and down walk the lines that open a page, from the last choice.
    within(list)
      .getByRole('button', { name: /^Mais em Espanhol/ })
      .focus()
    await userEvent.keyboard('{ArrowDown}')
    await expect(
      within(list).getByRole('button', { name: /^Outros idiomas/ }),
    ).toHaveFocus()
  },
}

export const Languages: Story = {
  play: async () => {
    const languages = await openPage(/^Outros idiomas/, 'Outros idiomas')
    await userEvent.click(
      within(languages).getByRole('button', { name: /^Francês/ }),
    )
    await panel('Francês')
    await userEvent.keyboard('{ArrowLeft}')
    await expect(
      within(await panel('Outros idiomas')).getByRole('button', {
        name: /^Francês/,
      }),
    ).toHaveFocus()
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

/** At the greatest height, three rows fit in the picture in every size, and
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
    for (const text of ['Você disse', 'que ninguém mais', 'lembrava do farol.'])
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
    for (const size of [
      'Muito pequena',
      'Pequena',
      'Média',
      'Grande',
      'Muito grande',
    ]) {
      await userEvent.click(page.getByRole('radio', { name: size }))
      await waitFor(async () => {
        const rows = [...frame.querySelectorAll('[data-cue]')].map((row) =>
          row.getBoundingClientRect(),
        )
        await expect(rows).toHaveLength(3)
        await expect(rows[0]!.top).toBeGreaterThanOrEqual(
          video.getBoundingClientRect().top,
        )
      })
    }
    await expect(page.getByText(/80%/)).toBeVisible()
  },
}
