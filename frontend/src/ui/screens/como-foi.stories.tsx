import type { Meta, StoryObj } from '@storybook/react-vite'
import { SiteFooter } from '../feed'
import { QuickReaction } from '../operations'
import { onScreen } from './screen.fixture'

// `/como-foi/$sessao/$pessoa`, Como foi (#581): Iara's Nota in one tap, from
// the link the Lembrete brought, in the page's own column and footer.

const SESSION = '2026-11-20-iara'
const HOME = `/como-foi/${SESSION}/iara`

export default {
  title: 'Screens/ComoFoi',
  component: QuickReaction,
  ...onScreen(`${HOME}?chave=story`, 'none'),
  args: {
    view: {
      state: 'film',
      name: 'Iara',
      film: { id: 'tt0140888', title: 'Central do Brasil', poster: null },
      rating: null,
      session: SESSION,
      taste: `${HOME}/gosto?chave=story`,
    },
    action: `${HOME}/enviar`,
    chave: 'story',
    change: `${HOME}?chave=story&mudar=1`,
  },
  render: (args) => (
    <div className="flex min-h-dvh flex-col bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-8 pb-10">
        <QuickReaction {...args} />
      </main>
      <SiteFooter />
    </div>
  ),
} satisfies Meta<typeof QuickReaction>

export const Web: StoryObj<typeof QuickReaction> = {}
