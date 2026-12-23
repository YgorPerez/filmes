import type { Meta, StoryObj } from '@storybook/react-vite'
import { AboutView } from '../about-page'
import { onScreen } from './screen.fixture'

// `/voce/sobre`, Sobre o Finder (#2945): up to date, and with an update
// waiting that another tab holds back.

const press = () => undefined

export default {
  title: 'Screens/Sobre',
  component: AboutView,
  ...onScreen('/voce/sobre'),
  args: {
    state: 'current',
    message: '',
    busy: false,
    check: press,
    update: press,
  },
} satisfies Meta<typeof AboutView>

export const Web: StoryObj<typeof AboutView> = {}

export const UpdateReady: StoryObj<typeof AboutView> = {
  args: {
    state: 'ready',
    message: 'Feche as outras abas do Finder e tente de novo.',
  },
}
