import { guestImportSubmit } from '#/content/imports-mutations'
import { importActionSubmit } from '#/content/imports-mutations'
import { useId, useState } from 'react'
import type { PreviewRow } from '@filmes/engine'
import {
  CSV_COLUMNS,
  CSV_KINDS,
  csvColumnsOf,
  csvTextOf,
  guessColumn,
  type CsvColumn,
  type CsvKindField,
  type CsvPreviewAnswer,
  type CsvPreviewer,
} from '#/content/csv-map'
import { CSV_MAPPER as COPY } from './csv-mapper.copy'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { FilePicker } from './ds/file-picker'
import { FilmTitle } from './ds/film-title'
import { Option } from './ds/option'
import { ValidatedForm } from './post-form'
import { StatTile } from './ds/stat-tile'
import { Alert, Section, Submit } from './person-parts'
import { Button } from './ds/button'
import { BusyLabel } from './ds/busy-label'

// "Outro CSV" (#645): any CSV, with the columns she maps. The browser reads
// the header, so each field offers the file's columns (the likely one
// picked first); "Ver a prévia" asks the server for the first 20 rows
// resolved, nothing written, and only then "Importar" posts the file and
// the mapping like the page's other forms. Changing the mapping takes the
// preview away until she asks again.

/** The file read in the browser: its name, text and columns. */
type Picked = { original: string; text: string; columns: string[] }

type Columns = Record<CsvColumn, string>

const NO_COLUMNS: Columns = {
  imdb: '',
  title: '',
  year: '',
  date: '',
  rating: '',
}

const guessAll = (columns: readonly string[]): Columns => ({
  imdb: guessColumn(columns, 'imdb'),
  title: guessColumn(columns, 'title'),
  year: guessColumn(columns, 'year'),
  date: guessColumn(columns, 'date'),
  rating: guessColumn(columns, 'rating'),
})

const optional = (value: string) => (value === '' ? undefined : value)

/** The mapper's state and what changes it. */
function useMapping(slug: string, preview: CsvPreviewer) {
  const [picked, setPicked] = useState<Picked | null>(null)
  const [kind, setKind] = useState<CsvKindField>('notas')
  const [columns, setColumns] = useState<Columns>(NO_COLUMNS)
  const [scale, setScale] = useState('10')
  const [answer, setAnswer] = useState<CsvPreviewAnswer | null>(null)
  const [asking, setAsking] = useState(false)
  const changed =
    <A,>(set: (value: A) => void) =>
    (value: A) => {
      set(value)
      setAnswer(null)
    }
  const pick = async (file: File | null) => {
    setAnswer(null)
    if (file === null) return setPicked(null)
    const text = csvTextOf(new Uint8Array(await file.arrayBuffer()))
    const found = csvColumnsOf(text)
    setPicked({ original: file.name, text, columns: found })
    setColumns(guessAll(found))
  }
  const rated = kind !== 'lista' && columns.rating !== ''
  const ask = async () => {
    if (picked === null) return
    setAsking(true)
    setAnswer(
      await preview({
        person: slug,
        original: picked.original,
        text: picked.text,
        mapping: {
          kind: CSV_KINDS[kind],
          imdb: optional(columns.imdb),
          title: optional(columns.title),
          year: optional(columns.year),
          date: optional(columns.date),
          rating: rated ? columns.rating : undefined,
          scale: rated ? (Number(scale) as 5 | 10 | 100) : undefined,
        },
      }),
    )
    setAsking(false)
  }
  return {
    picked,
    kind,
    columns,
    scale,
    rated,
    answer,
    asking,
    pick,
    ask,
    setKind: changed(setKind),
    setScale: changed(setScale),
    setColumn: (of: CsvColumn) =>
      changed((value: string) =>
        setColumns((all) => ({ ...all, [of]: value })),
      ),
  }
}

type CsvMapperProps = {
  slug: string
  preview: CsvPreviewer
  /** The server's refusal of the last post of this form. */
  refused?: string
  /** Inside a fold of the import page (#1421): no card. */
  plain?: boolean
  /** Where the import posts; a Pessoa's import page by default, the
   * guest's on the Link da Sessão (#1490). */
  action?: string
}

/** "Outro CSV": the file, the mapping, the preview and the import. */
export function CsvMapper({
  slug,
  preview,
  refused,
  plain = false,
  action,
}: CsvMapperProps) {
  const target = action ?? `/importar/${encodeURIComponent(slug)}/acao?de=csv`
  const state = useMapping(slug, preview)
  const { picked, answer } = state
  const film = state.columns.imdb !== '' || state.columns.title !== ''
  return (
    <Section id="outro-csv" title={COPY.title} lead={COPY.lead} plain={plain}>
      <ValidatedForm
        submit={action ? guestImportSubmit : importActionSubmit}
        values={{ acao: 'csv' }}
        action={target}
        upload
        label={COPY.title}
        className="flex flex-col gap-xl"
      >
        {(busy) => (
          <>
            <FilePicker
              name="arquivo"
              label={COPY.file}
              accept=".csv,text/csv,.txt,text/plain"
              extensions={['.csv', '.txt']}
              wrongType={COPY.wrongType}
              copy={COPY.picker}
              error={refused}
              onPick={(file) => void state.pick(file)}
            />
            {picked && <Mapping state={state} columns={picked.columns} />}
            {picked && !film && <Alert>{COPY.needsFilm}</Alert>}
            {picked && film && (
              <Button
                type="button"
                variant="secondary"
                className="self-start"
                disabled={state.asking}
                onClick={() => void state.ask()}
              >
                <BusyLabel
                  busy={state.asking}
                  label={COPY.preview}
                  pending={COPY.previewing}
                />
              </Button>
            )}
            {answer && !answer.ok && <Alert>{answer.message}</Alert>}
            {answer?.ok && (
              <>
                <Preview {...answer.preview} />
                <Submit disabled={busy}>
                  <BusyLabel
                    busy={busy}
                    label={COPY.submit}
                    pending={COPY.busy}
                  />
                </Submit>
              </>
            )}
          </>
        )}
      </ValidatedForm>
    </Section>
  )
}

type State = ReturnType<typeof useMapping>

/** The kind, each column and the scale. */
function Mapping({ state, columns }: { state: State; columns: string[] }) {
  return (
    <div className="flex flex-col gap-lg">
      <fieldset className="flex flex-col gap-xs">
        <legend className="mb-xs font-display text-field-label">
          {COPY.kind}
        </legend>
        <div className="flex flex-wrap gap-xs">
          {(Object.keys(CSV_KINDS) as CsvKindField[]).map((kind) => (
            <Option
              key={kind}
              type="radio"
              name="tipo"
              value={kind}
              checked={state.kind === kind}
              onChange={(on) => on && state.setKind(kind)}
            >
              {COPY.kinds[kind]}
            </Option>
          ))}
        </div>
      </fieldset>
      <p className="text-evidence text-ink-2">{COPY.filmColumns}</p>
      <div className="grid gap-lg min-[480px]:grid-cols-2">
        {(Object.keys(CSV_COLUMNS) as CsvColumn[])
          .filter((of) => of !== 'rating' || state.kind !== 'lista')
          .map((of) => (
            <ColumnSelect
              key={of}
              of={of}
              columns={columns}
              value={state.columns[of]}
              onChange={state.setColumn(of)}
            />
          ))}
        {state.rated && (
          <FieldLabel label={COPY.scale}>
            <select
              name="escala"
              value={state.scale}
              onChange={(e) => state.setScale(e.target.value)}
              className={FIELD}
            >
              {COPY.scales.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </FieldLabel>
        )}
      </div>
    </div>
  )
}

const HINTS: Partial<Record<CsvColumn, string>> = {
  date: COPY.dateHint,
}

/** One field's column: the file's columns, or none. */
function ColumnSelect({
  of,
  columns,
  value,
  onChange,
}: {
  of: CsvColumn
  columns: string[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <FieldLabel label={COPY.columns[of]} hint={HINTS[of]}>
      <select
        name={CSV_COLUMNS[of]}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={FIELD}
      >
        <option value="">{COPY.none}</option>
        {columns.map((column) => (
          <option key={column} value={column}>
            {column}
          </option>
        ))}
      </select>
    </FieldLabel>
  )
}

/** "O Farol de Areia (2012)", or the id the row named. */
const inFile = (row: PreviewRow) => {
  const name = row.title ?? row.imdb ?? ''
  return row.year === null ? name : `${name} (${row.year})`
}

/** The Catálogo's film by its Brazilian title, the original under it. */
const filmCell = (row: PreviewRow) =>
  row.film ? (
    <FilmTitle
      title={row.film.title}
      original={row.film.originalTitle}
      year={row.film.year}
      originalClassName="text-ink-2"
    />
  ) : (
    COPY.status[row.status === 'outside' ? 'outside' : 'queued']
  )

type Counts = { resolved: number; queued: number; outside: number }

/** Each count as a number and what it counts; the fila and the left out
 * only when there are some. */
function Counters({ total, counts }: { total: number; counts: Counts }) {
  const shown = (['resolved', 'queued', 'outside'] as const).filter(
    (key) => key === 'resolved' || counts[key] > 0,
  )
  return (
    <ul
      aria-label={COPY.counts(total)}
      className="grid grid-cols-[repeat(auto-fill,minmax(10rem,15rem))] gap-sm"
    >
      {shown.map((key) => (
        <li key={key}>
          <StatTile
            value={counts[key]}
            label={COPY.counters[key](counts[key])}
          />
        </li>
      ))}
    </ul>
  )
}

/** On a phone the preview keeps three columns, what the file says, its
 * Nota and the film it found: the line and the date wait for a wider
 * screen (#1363: five were cramped at 390). */
const ON_PHONE_HIDDEN: ReadonlySet<string> = new Set(['line', 'date'])
const HIDDEN_ON_PHONE = 'hidden sm:table-cell'

/** The first rows as the import will read them. */
function Preview({
  rows,
  total,
  counts,
}: {
  rows: readonly PreviewRow[]
  total: number
  counts: Counts
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-md">
      <h3 id={id} className="font-display text-row-title">
        {COPY.previewTitle(rows.length, total)}
      </h3>
      <Counters total={total} counts={counts} />
      <div className="scrollbar-pointer overflow-x-auto">
        <table aria-labelledby={id} className="w-full text-left text-meta">
          <thead>
            <tr className="text-ink-2">
              {Object.entries(COPY.head).map(([key, head]) => (
                <th
                  key={key}
                  scope="col"
                  className={`py-2xs pr-md font-normal ${ON_PHONE_HIDDEN.has(key) ? HIDDEN_ON_PHONE : ''}`}
                >
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.line} className="border-t border-rule">
                <td className={`py-2xs pr-md tabular-nums ${HIDDEN_ON_PHONE}`}>
                  {row.line}
                </td>
                <td className="py-2xs pr-md">{inFile(row)}</td>
                <td className="py-2xs pr-md tabular-nums">
                  {row.rating ?? ''}
                </td>
                <td className={`py-2xs pr-md tabular-nums ${HIDDEN_ON_PHONE}`}>
                  {COPY.date(row.date)}
                </td>
                <td className="py-2xs pr-md">{filmCell(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
