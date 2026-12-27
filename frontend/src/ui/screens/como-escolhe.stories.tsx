import type { Meta, StoryObj } from '@storybook/react-vite'
import { ChoiceSettingsScreen } from '../my-taste-page'
import { onScreen } from './screen.fixture'

// `/meu-gosto/como-escolhe`, Como o app escolhe (#1000): Bruno's minimums,
// elos and bonuses, two of them off the default.

const DEFAULTS = {
  film: { min_rating: 6, min_votes: 1000 },
  show: { min_rating: 6, min_votes: 1000 },
  links: {
    cast: 0.5,
    series: 1,
  },
  bonuses: {
    imdb_rating: 1,
    awards: 1,
    critics: 1,
    era: 1,
  },
}

export default {
  title: 'Screens/ComoEscolhe',
  component: ChoiceSettingsScreen,
  ...onScreen('/meu-gosto/como-escolhe'),
  args: {
    settings: {
      person: 'bruno',
      name: 'Bruno',
      defaults: DEFAULTS,
      values: {
        ...DEFAULTS,
        film: { min_rating: 7, min_votes: 1000 },
        links: { ...DEFAULTS.links, cast: 0.75 },
      },
      settings: { film: { min_rating: 7 }, links: { cast: 0.75 } },
    },
    other: false,
    done: undefined,
    refusal: undefined,
  },
} satisfies Meta<typeof ChoiceSettingsScreen>

export const Web: StoryObj<typeof ChoiceSettingsScreen> = {}
