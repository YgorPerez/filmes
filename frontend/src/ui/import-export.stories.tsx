// Levar daqui (#1301, #1421): what each app takes away, with the step in
// the other app.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import {
  ImdbExport,
  LetterboxdExport,
  PersonExportScreen,
  TraktSend,
} from './import-export'
import { IMPORT_EXPORT } from './import-export.copy'

const meta = {
  component: LetterboxdExport,
  args: {
    slug: 'bruno',
    lists: [
      { id: 'abc0123456', title: 'Faróis do litoral', films: 12 },
      { id: 'def0123456', title: 'Para ver com chuva', films: 1 },
    ],
  },
} satisfies Meta<typeof LetterboxdExport>

export default meta

type Story = StoryObj<typeof meta>

/** The diary, the watchlist and each Lista, each with its download. */
export const Letterboxd: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', {
        name: IMPORT_EXPORT.letterboxd.diary.download,
      }),
    ).toHaveAttribute('href', '/exportar/letterboxd.csv?pessoa=bruno')
    await expect(
      canvas.getByRole('link', {
        name: IMPORT_EXPORT.letterboxd.watchlist.download,
      }),
    ).toHaveAttribute('href', '/exportar/letterboxd-watchlist.csv?pessoa=bruno')
    await expect(
      canvas.getByRole('link', {
        name: IMPORT_EXPORT.letterboxd.list.download('Faróis do litoral'),
      }),
    ).toHaveAttribute('href', '/exportar/letterboxd-lista.csv?lista=abc0123456')
  },
}

/** Another Pessoa's page: no Listas. */
export const LetterboxdWithoutLists: Story = {
  args: { lists: [] },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByText(/Lista “/),
    ).not.toBeInTheDocument()
  },
}

/** Her Trakt connected: one button sends what it lacks. */
export const TraktConnected: Story = {
  render: () => <TraktSend slug="bruno" connected />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: IMPORT_EXPORT.trakt.submit,
      }),
    ).toBeVisible()
  },
}

/** Not connected: the line that says to connect first, and the way to
 * connect next to it (#1363). */
export const TraktNotConnected: Story = {
  render: () => <TraktSend slug="bruno" connected={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(IMPORT_EXPORT.trakt.connect)).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: IMPORT_EXPORT.trakt.connectLabel }),
    ).toHaveAttribute('href', '/trakt')
  },
}

/** The IMDb CSV, for Simkl and MovieLens. */
export const Imdb: Story = {
  render: () => <ImdbExport slug="bruno" />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', {
        name: IMPORT_EXPORT.imdb.download,
      }),
    ).toHaveAttribute('href', '/exportar/imdb.csv?pessoa=bruno')
  },
}

/** The whole page, her own: the three apps and, back from a send, what it
 * did. */
export const Screen: Story = {
  render: () => (
    <PersonExportScreen
      slug="bruno"
      page={{
        name: 'Bruno',
        own: true,
        lists: [{ id: 'abc0123456', title: 'Faróis do litoral', films: 12 }],
        traktLink: { connected: true },
      }}
      done={{ notice: 'enviado', facts: 0, ratings: 2, seen: 3 }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', {
        level: 1,
        name: IMPORT_EXPORT.screen.title('Bruno', true),
      }),
    ).toBeVisible()
    await expect(
      canvas.getByText('Enviado ao Trakt: 3 filmes no histórico e 2 Notas.'),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: IMPORT_EXPORT.screen.back }),
    ).toHaveAttribute('href', '/meu-gosto/importar')
  },
}
