// "Outro CSV" (#645): the mapper before a file, and with a file mapped and
// its preview, the server stood in by a fixed answer.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import type { CsvPreview } from '@filmes/engine'
import type { CsvPreviewer } from '#/content/csv-map'
import { CSV_MAPPER } from './csv-mapper.copy'
import { CsvMapper } from './csv-mapper'

const PREVIEW: CsvPreview = {
  total: 3,
  counts: { resolved: 2, queued: 1, outside: 0 },
  rows: [
    {
      line: 2,
      imdb: null,
      title: 'O Farol de Areia',
      year: 2012,
      rating: 8,
      date: '2025-03-05',
      film: {
        id: 'tt9000101',
        title: 'O Farol de Areia',
        originalTitle: 'The Sand Lighthouse',
        year: 2012,
      },
      status: 'resolved',
    },
    {
      line: 3,
      imdb: null,
      title: 'Maré Baixa',
      year: 2016,
      rating: 10,
      date: '2025-03-06',
      film: {
        id: 'tt9000102',
        title: 'Maré Baixa',
        originalTitle: null,
        year: 2015,
      },
      status: 'resolved',
    },
    {
      line: 4,
      imdb: null,
      title: 'Um Filme Que Ninguém Fez',
      year: 1999,
      rating: 7,
      date: '2025-03-07',
      film: null,
      status: 'queued',
    },
  ],
}

const CSV = [
  'Título;Ano;Nota;Data',
  'O Farol de Areia;2012;8;05/03/2025',
  'Maré Baixa;2016;10;2025-03-06',
  'Um Filme Que Ninguém Fez;1999;7;2025-03-07',
].join('\n')

const previewed: CsvPreviewer = async () => ({ ok: true, preview: PREVIEW })

const refused: CsvPreviewer = async () => ({
  ok: false,
  message: 'notas.csv, linha 2: nota fora da escala de 1 a 10',
})

const meta = {
  component: CsvMapper,
  args: { slug: 'quim', preview: previewed },
} satisfies Meta<typeof CsvMapper>

export default meta

type Story = StoryObj<typeof meta>

/** Before a file: only the picker. */
export const Empty: Story = {}

/** A spreadsheet's CSV mapped, and the preview of its rows. */
export const Previewed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.upload(
      canvas.getByLabelText(CSV_MAPPER.file),
      new File([CSV], 'notas.csv', { type: 'text/csv' }),
    )
    await userEvent.click(
      await canvas.findByRole('button', { name: CSV_MAPPER.preview }),
    )
    await expect(
      await canvas.findByRole('button', { name: CSV_MAPPER.submit }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('list', { name: CSV_MAPPER.counts(3) }),
    ).toHaveTextContent(CSV_MAPPER.counters.resolved(2))
  },
}

/** The server refused the mapping: its words under the fields. */
export const Refused: Story = {
  args: { preview: refused },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.upload(
      canvas.getByLabelText(CSV_MAPPER.file),
      new File([CSV], 'notas.csv', { type: 'text/csv' }),
    )
    await userEvent.click(
      await canvas.findByRole('button', { name: CSV_MAPPER.preview }),
    )
    await expect(await canvas.findByRole('alert')).toBeVisible()
  },
}
