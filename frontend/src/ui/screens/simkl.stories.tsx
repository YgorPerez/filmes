import type { Meta, StoryObj } from '@storybook/react-vite'
import { SimklScreen } from '../service-page'
import { onScreen } from './screen.fixture'

// `/simkl` (#4197), as a Dono sees it in the app shell: connected, with what came in and what found no place.

const WAITING = [
  {
    key: 'simkl:702',
    kind: 'show',
    name: 'Cidade de Papel: Especiais',
    year: 2019,
    number: '702',
    page: 'https://simkl.com/anime/702/cidade-de-papel-especiais',
    reason: 'special',
    episodes: 0,
  },
  {
    key: 'simkl:501',
    kind: 'show',
    name: 'Vila Serena',
    year: 2019,
    number: '501',
    page: 'https://simkl.com/tv/501/vila-serena',
    reason: 'no_episode',
    episodes: 2,
  },
  {
    key: 'simkl:602',
    kind: 'film',
    name: null,
    year: 2001,
    number: '602',
    page: 'https://simkl.com/movies/602/',
    reason: 'not_in_catalog',
    episodes: 0,
  },
] as const

const CONNECTED = {
  status: 'connected',
  name: 'Bruno',
  titles: 1284,
  own: 3,
  waiting: WAITING,
  reading: false,
  readAt: Date.UTC(2026, 10, 20, 21, 30),
  failed: false,
  waitUntil: null,
  stopped: null,
} as const

export default {
  title: 'Screens/Simkl',
  component: SimklScreen,
  ...onScreen('/simkl'),
  args: { page: CONNECTED, error: undefined, inApp: true },
} satisfies Meta<typeof SimklScreen>

type Story = StoryObj<typeof SimklScreen>

export const Web: Story = {}

/** Before she connects: what is read, kept and sent, and the box to tick. */
export const Disconnected: Story = {
  args: {
    page: {
      status: 'disconnected',
      name: 'Bruno',
      titles: 0,
      own: 0,
      waiting: [],
    },
  },
}

/** The first read, which may take minutes. */
export const Reading: Story = {
  args: {
    page: {
      ...CONNECTED,
      titles: 0,
      own: 0,
      waiting: [],
      reading: true,
      readAt: null,
    },
  },
}

/** Her requests of the day at Simkl ran out. */
export const Waiting: Story = {
  args: {
    page: {
      ...CONNECTED,
      waiting: [],
      failed: true,
      waitUntil: Date.UTC(2026, 10, 21, 5),
    },
  },
}

/** Too much of her list there is gone at once. */
export const Stopped: Story = {
  args: {
    page: { ...CONNECTED, waiting: [], stopped: { titles: 312, of: 1284 } },
  },
}

/** Simkl took the access back: what came stays until she says. */
export const Refused: Story = {
  args: {
    page: {
      status: 'disconnected',
      name: 'Bruno',
      titles: 1284,
      own: 0,
      waiting: [],
    },
  },
}

export const Child: Story = { args: { page: { status: 'child' } } }
