import type { Meta, StoryObj } from '@storybook/react-vite'
import { SiteFooter } from '../feed'
import { GuestImport } from '../guest-link'
import { onScreen } from './screen.fixture'

// `/como-foi/$sessao/$pessoa/gosto`, Como foi's Trazer gosto (#1356): the
// guest who gave her Nota brings her Letterboxd or Trakt, after the night.

const HOME = '/como-foi/2026-11-20-iara/iara'

export default {
  title: 'Screens/ComoFoiGosto',
  component: GuestImport,
  ...onScreen(`${HOME}/gosto?chave=story`, 'none'),
  args: {
    guest: true,
    action: `${HOME}/gosto/enviar?chave=story`,
    back: `${HOME}?chave=story`,
    afterNight: true,
  },
  render: (args) => (
    <div className="flex min-h-dvh flex-col bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-8 pb-10">
        <GuestImport {...args} />
      </main>
      <SiteFooter />
    </div>
  ),
} satisfies Meta<typeof GuestImport>

export const Web: StoryObj<typeof GuestImport> = {}

/** Trakt and the ZIP unfolded, on a file that was refused: each heading
 * labels its field. */
export const File: StoryObj<typeof GuestImport> = {
  args: { refusal: 'origem' },
}
