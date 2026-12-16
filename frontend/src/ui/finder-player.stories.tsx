import type { Meta, StoryObj } from '@storybook/react-vite'
import FinderPlayer from './finder-player'
import type { usePlayer } from '@filmes/finder/web-player'

// The skin with no media behind it: the controls, the bar and the side panel's button, as before a source loads.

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
