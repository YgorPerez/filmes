import type { Meta, StoryObj } from '@storybook/react-vite'
import { FilmPlayer } from './film-watch'
import { light } from './ds/theme-decorators'

const meta = {
  title: 'Finder/Film player',
  component: FilmPlayer,
  decorators: [light],
  args: {
    household: 'casa-do-bruno',
    person: 'bruno',
    film: 'tt9000102',
    position: 0,
    profile: {
      preferredAudioLanguage: 'pt-BR',
      fallbackAudioLanguage: 'en',
      subtitleLanguage: 'pt-BR',
      subtitleFallbacks: [],
      autoplay: true,
      autoSkip: false,
      maxResolution: 0,
      subtitlesOnlyWhenAudioDiffers: true,
      subtitleSize: 'medium',
      subtitleStyle: 'white',
      subtitleAutosync: true,
      subtitleEdge: 'outline',
      subtitleBackground: 0,
      subtitleFont: 'sans',
      subtitlePosition: 'bottom',
    },
  },
} satisfies Meta<typeof FilmPlayer>
export default meta
export const Start: StoryObj<typeof meta> = {}
export const Resume: StoryObj<typeof meta> = { args: { position: 15000 } }
