// @vitest-environment jsdom
// "Outro CSV" (#645): the header read in the browser, the mapping, the
// preview the server answers, and the post the import sends.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import type { CsvPreview } from '@filmes/engine'
import type { CsvPreviewer } from '#/content/csv-map'
import { parseImport } from '#/content/import-action'
import { CSV_MAPPER as COPY } from './csv-mapper.copy'
import { CsvMapper } from './csv-mapper'

afterEach(cleanup)

/** jsdom's File may lack `arrayBuffer`: give it one. */
const readable = (file: File): File =>
  typeof file.arrayBuffer === 'function'
    ? file
    : Object.assign(file, {
        arrayBuffer: () =>
          new Promise<ArrayBuffer>((resolve) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result as ArrayBuffer)
            reader.readAsArrayBuffer(file)
          }),
      })

const CSV = 'Título;Ano;Nota;Data\nO Farol de Areia;2012;8;2025-03-05\n'
const file = (text = CSV, name = 'notas.csv') =>
  readable(new File([text], name, { type: 'text/csv' }))

const PREVIEW: CsvPreview = {
  total: 2,
  counts: { resolved: 1, queued: 1, outside: 0 },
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
      title: 'Ninguém',
      year: null,
      rating: null,
      date: '2025-03-06',
      film: null,
      status: 'queued',
    },
  ],
}

const ok: CsvPreviewer = async () => ({ ok: true, preview: PREVIEW })

async function pick(previewer: CsvPreviewer = ok, text = CSV) {
  const preview = vi.fn<CsvPreviewer>(previewer)
  render(<CsvMapper slug="quim" preview={preview} />)
  await userEvent.upload(screen.getByLabelText(COPY.file), file(text))
  await screen.findByLabelText(COPY.columns.title)
  return preview
}

/** A field by its label's start: some labels carry a hint after it. */
const select = (label: string) =>
  screen.getByLabelText((text) => text.startsWith(label), {
    selector: 'select',
  }) as HTMLSelectElement

// CsvMapper:
it('offers the file’s columns, the likely ones picked', async () => {
  await pick()
  expect(select(COPY.columns.title).value).toBe('Título')
  expect(select(COPY.columns.year).value).toBe('Ano')
  expect(select(COPY.columns.rating).value).toBe('Nota')
  expect(select(COPY.columns.date).value).toBe('Data')
  expect(select(COPY.columns.imdb).value).toBe('')
  expect(
    [...select(COPY.columns.imdb).options].map((o) => o.textContent),
  ).toEqual([COPY.none, 'Título', 'Ano', 'Nota', 'Data'])
  expect(screen.queryByRole('button', { name: COPY.submit })).toBeNull()
})

it('shows the preview, then posts the file and the mapping', async () => {
  const preview = await pick()
  await userEvent.click(screen.getByRole('button', { name: COPY.preview }))
  expect(preview).toHaveBeenCalledWith({
    person: 'quim',
    original: 'notas.csv',
    text: CSV,
    mapping: {
      kind: 'ratings',
      title: 'Título',
      year: 'Ano',
      date: 'Data',
      rating: 'Nota',
      scale: 10,
    },
  })
  const table = await screen.findByRole('table', {
    name: COPY.previewTitle(2, 2),
  })
  expect(table.textContent).toContain('O Farol de Areia (2012)')
  expect(table.textContent).toContain(COPY.status.queued)
  expect(table.textContent).toContain('The Sand Lighthouse')
  const counters = screen.getByRole('list', { name: COPY.counts(2) })
  expect(counters.textContent).toContain(COPY.counters.resolved(1))
  expect(counters.textContent).toContain(COPY.counters.queued(1))
  expect(counters.textContent).not.toContain(COPY.counters.outside(0))

  const form = screen.getByRole('form', { name: COPY.title })
  const data = new FormData(form as HTMLFormElement)
  data.set('arquivo', file())
  expect(new URL((form as HTMLFormElement).action).pathname).toBe(
    '/importar/quim/acao',
  )
  expect(await parseImport(data)).toMatchObject({
    kind: 'csv',
    original: 'notas.csv',
    mapping: {
      kind: 'ratings',
      title: 'Título',
      year: 'Ano',
      rating: 'Nota',
      date: 'Data',
      scale: 10,
    },
  })
  expect(screen.getByRole('button', { name: COPY.submit })).toBeTruthy()
})

it('takes the preview away when the mapping changes', async () => {
  await pick()
  await userEvent.click(screen.getByRole('button', { name: COPY.preview }))
  await screen.findByRole('table')
  await userEvent.selectOptions(select(COPY.scale), '5')
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.queryByRole('button', { name: COPY.submit })).toBeNull()
})

it('a Watchlist has no Nota; without a film column, no preview', async () => {
  await pick(ok, 'Quando;Onde\n2025-01-01;casa\n')
  await userEvent.click(screen.getByRole('radio', { name: COPY.kinds.lista }))
  expect(screen.queryByLabelText(COPY.columns.rating)).toBeNull()
  expect(screen.getByRole('alert').textContent).toBe(COPY.needsFilm)
  expect(screen.queryByRole('button', { name: COPY.preview })).toBeNull()
})

it('says why the server could not read it', async () => {
  await pick(async () => ({ ok: false, message: 'o CSV não tem a coluna X' }))
  await userEvent.click(screen.getByRole('button', { name: COPY.preview }))
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toBe(
      'o CSV não tem a coluna X',
    ),
  )
})

it('says once which columns name the film, and the IMDb id field is only its name (#1089)', async () => {
  await pick()
  expect(
    screen.getByText(
      'Coluna do filme: o ID do IMDb (tt…) ou o título com o ano',
    ),
  ).toBeTruthy()
  expect(
    screen.getByLabelText(COPY.columns.imdb, { selector: 'select' }),
  ).toBeTruthy()
})
