import type { Meta, StoryObj } from '@storybook/react-vite'
import FinderPlayer from './finder-player'
import {
  PauseScreen,
  PlayerPanel,
  type PanelGroup,
} from './finder-player-panel'
import { dark } from './ds/theme-decorators'
import type { usePlayer } from '@filmes/finder/web-player'

// The skin with no media behind it (the controls, the bar and the side panel's button, as before a source loads), then
// the side panel and the pause screen on their own.

const idle = () => undefined
const player = {
  source: undefined,
  pending: false,
  failure: undefined,
  play: () => Promise.resolve(),
  video: () => null,
  finished: false,
  loaded: idle,
  ended: false,
  end: idle,
  seeking: idle,
  started: idle,
  track: idle,
  save: idle,
  attach: () => undefined,
} satisfies ReturnType<typeof usePlayer>

const meta = {
  title: 'Finder/Web player',
  component: FinderPlayer,
  args: {
    player,
    source: { url: '/sem-video.mp4', next: 1, sources: [1, 2, 3] },
    profile: {
      preferredAudioLanguage: 'pt-BR',
      fallbackAudioLanguage: 'en',
      subtitleLanguage: 'pt-BR',
      autoplay: true,
      subtitlesOnlyWhenAudioDiffers: true,
      subtitleSize: 'medium',
      subtitleStyle: 'white',
    },
    details: {
      title: 'Vila Serena',
      synopsis: 'Na cidade pequena, a chegada de uma família muda o verão.',
      episodeTitle: 'A volta',
    },
    episode: { episodeId: 'tt9000602', season: 1, episode: 2, code: 'T1E2' },
  },
} satisfies Meta<typeof FinderPlayer>
export default meta

export const Episode: StoryObj<typeof meta> = {}

export const Film: StoryObj<typeof meta> = {
  args: { episode: undefined, details: { title: 'Sal e Ferrugem' } },
}

const choose = () => undefined

const groups: PanelGroup[] = [
  {
    label: 'Áudio',
    value: 'pt',
    choices: [
      { value: 'pt', label: 'Português' },
      { value: 'en', label: 'Inglês' },
    ],
    empty: '',
    choose,
  },
  {
    label: 'Legendas',
    value: 'ass0',
    choices: [
      { value: 'off', label: 'Sem legendas' },
      { value: 'en', label: 'Inglês' },
      { value: 'ass0', label: 'Português', note: 'com estilo' },
    ],
    empty: '',
    choose,
  },
  {
    label: 'Fonte',
    value: '1',
    choices: [
      { value: '1', label: 'Fonte 1', note: 'em reprodução' },
      { value: '2', label: 'Fonte 2' },
    ],
    empty: '',
    choose,
  },
]

/** The side panel over a frame, as the player shows it. */
const frame = [
  dark,
  (Story: () => React.ReactNode) => (
    <div className="relative aspect-video w-full overflow-hidden rounded-md bg-sunken">
      <Story />
    </div>
  ),
]

export const Panel: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => <PlayerPanel groups={groups} onClose={choose} />,
}

/** A browser that lists no audio track and a source with no subtitle. */
export const PanelEmpty: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel
      onClose={choose}
      groups={[
        {
          label: 'Áudio',
          value: '',
          choices: [],
          empty: 'O navegador não oferece outras faixas de áudio nesta fonte.',
          choose,
        },
        {
          label: 'Legendas',
          value: '',
          choices: [],
          empty: 'Nenhuma legenda disponível nesta fonte.',
          choose,
        },
      ]}
    />
  ),
}

export const Paused: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PauseScreen
      title="Vila Serena"
      episode="T1E2 · A volta"
      synopsis="Na cidade pequena, a chegada de uma família muda o verão de todos."
    />
  ),
}
