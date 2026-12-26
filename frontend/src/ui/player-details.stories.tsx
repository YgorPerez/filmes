import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import FinderPlayer from './finder-player'
import { useWait } from './player-loading'
import clip from '../../e2e/fixture.webm?url'
import { profile, storyPlayer } from './player.fixture'
import { hold } from './player-device.fixture'
import { dark } from './ds/theme-decorators'

// Detalhes during the film (#3760): the film, then what plays as a card, then "Dados técnicos", closed. The panel of the
// loading screen is in player-panels.stories.tsx, and the examples of what each line says in details-panel-golden.json.

const FILE =
  'Vila.Serena.S01E02.A.Volta.2160p.UHD.BluRay.REMUX.DV.HDR10.MULTi.TrueHD.Atmos.7.1.H265-LUA.EXAMPLE.mkv'

const LANGUAGES =
  'en fr de it es-ES es-419 pt-BR pt-PT ja ko zh ru pl cs hu ro tr ar he hi th vi sv da fi'

function Player(props: Omit<ComponentProps<typeof FinderPlayer>, 'wait'>) {
  return <FinderPlayer {...props} wait={useWait()} />
}

const meta = {
  title: 'Finder/Details',
  component: Player,
  decorators: [
    dark,
    // The narrowest phone the site is drawn for, whatever the browser.
    (Story: () => React.ReactNode) => (
      <div className="mx-auto max-w-[390px]">
        <Story />
      </div>
    ),
  ],
  parameters: { axe: true },
  args: {
    film: 'story',
    player: storyPlayer,
    source: {
      url: clip,
      next: 2,
      sources: [1, 2],
      originalAudio: ['en'],
      sourceDetails: [
        { next: 1, resolution: 1080 },
        {
          next: 2,
          resolution: 2160,
          release: FILE,
          codec: 'HEVC',
          hdr: ['DV', 'HDR10'],
          size: 95_100_000_000,
          audio: LANGUAGES.split(' '),
          channels: '7.1',
          addons: ['torrentio', 'mediafusion'],
        },
      ],
    },
    profile,
    details: {
      title: 'Vila Serena',
      episodeTitle: 'A volta',
      year: 2019,
      duration: '45min',
      genres: ['Drama'],
      ageRating: '14',
      score: { predicted: true, text: '8' },
      imdbRating: 7.9,
      synopsis: 'Na cidade pequena, a chegada de uma família muda o verão.',
      directors: [{ name: 'Ana Souza' }],
      cast: [{ name: 'Bia Lima' }, { name: 'Caio Reis' }],
    },
    episode: { episodeId: 'tt9000602', season: 1, episode: 2, code: 'T1E2' },
  },
  beforeEach: hold('sideways'),
} satisfies Meta<typeof Player>
export default meta
type Story = StoryObj<typeof meta>

/** Detalhes, once the film's first frame took the loading screen away. */
async function open(canvas: HTMLElement) {
  await waitFor(
    async () => {
      const video = canvas.querySelector('video')
      await expect(video?.readyState).toBeGreaterThanOrEqual(2)
      await expect(canvas.querySelector('[data-cut-area]')).toBeNull()
    },
    { timeout: 10_000 },
  )
  await userEvent.click(
    within(canvas).getByRole('button', { name: 'Detalhes' }),
  )
  return within(canvas).findByRole('dialog', { name: 'Detalhes' })
}

export const Closed: Story = {
  play: async ({ canvasElement }) => {
    const panel = await open(canvasElement)
    const about = within(panel)
    const at = (text: string | RegExp) =>
      about.getByText(text).getBoundingClientRect().top
    const order = [
      at(/^Na cidade pequena/),
      at(/IMDb 7,9/),
      at(/^Elenco/),
      at('Em reprodução'),
      at('Dados técnicos'),
    ]
    await expect(order).toEqual([...order].sort((a, b) => a - b))
    const card = about.getByRole('region', { name: 'Em reprodução' })
    await expect(card).toHaveTextContent('4K')
    await expect(card).toHaveTextContent('88,6 GB')
    await expect(card).toHaveTextContent('+22')
    // The short card says nothing technical, and hears as words.
    await expect(card).not.toHaveTextContent(/HEVC|Torrentio|Fonte 2/)
    await expect(
      within(card).getByText(/^4K, Dolby Vision, .* e mais 22, dublado, 7\.1$/),
    ).toBeInTheDocument()
    await expect(about.getByText(FILE)).not.toBeVisible()
    await expect(
      about.queryByRole('button', { name: 'Ver mais detalhes' }),
    ).toBeNull()
  },
}

/** The keyboard opens it, and the player hears none of those keys. */
export const Technical: Story = {
  play: async ({ canvasElement }) => {
    const panel = await open(canvasElement)
    const about = within(panel)
    const line = about.getByText('Dados técnicos').closest('summary')!
    line.focus()
    await userEvent.keyboard(' ')
    await expect(about.getByText(FILE)).toBeVisible()
    await expect(about.getByText('Torrentio + MediaFusion')).toBeVisible()
    await expect(about.getByText('HEVC · DV · HDR10')).toBeVisible()
    await expect(
      about.getByText(/^Português, português de Portugal, .* finlandês$/),
    ).toBeVisible()
    // Twenty-five languages and a long file name wrap inside the panel.
    await expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth)
    await expect(line).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect(about.getByText(FILE)).not.toBeVisible()
  },
}

/** Her own link: nobody described it, and it has no number. */
export const OwnLink: Story = {
  args: {
    source: {
      url: clip,
      next: 0,
      sources: [1, 2],
      supplied: true,
      manual: true,
    },
  },
  play: async ({ canvasElement }) => {
    const about = within(await open(canvasElement))
    const card = about.getByRole('region', { name: 'Em reprodução' })
    await expect(card).toHaveTextContent('Seu link')
    await expect(card).not.toHaveTextContent('Fonte')
    await expect(about.getByText(/^Na cidade pequena/)).toBeVisible()
  },
}
