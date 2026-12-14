import {
  type CsvKindField,
  type CsvColumn,
  type ImportRefusal,
  CSV_COLUMNS,
  CSV_KINDS,
  csvColumnsOf,
  csvTextOf,
  guessColumn,
  type CsvPreviewAnswer,
  type CsvPreviewer,
  TRAKT_PATH,
} from '#/content/import-action'
import type { PreviewRow } from '@filmes/engine'
import {
  guestImportSubmit,
  importActionSubmit,
} from '#/content/imports-mutations'
import { useId, useState, type ReactNode } from 'react'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { FilePicker } from './ds/file-picker'
import { FilmTitle } from './ds/film-title'
import { Option } from './ds/option'
import { ValidatedForm } from './post-form'
import { StatTile } from './ds/stat-tile'
import { Alert, Section, Submit } from './person-parts'
import { Button, AppLink } from './ds/button'
import { BusyLabel } from './ds/busy-label'
import {
  imdbCsvPath,
  importsPath,
  letterboxdCsvPath,
  letterboxdListCsvPath,
  letterboxdWatchlistCsvPath,
} from '#/content/paths'
import { buttonClass, formButtonClass } from './ds/button-class'
import { Notice } from './ds/notice'
import { Screen } from './ds/screen'
import type { ImportDoneView, PersonImportsView } from './person-imports'
import { RowArrow } from './ds/row-arrow'
import { InlineIcon } from './ds/icons'
import { FoldRow } from './ds/fold-row'
import { PERSON_IMPORTS } from './import-status'

const csvDate = (date: string) => {
  const [year, month, day] = date.split('-')
  return `${day}/${month}/${year}`
}

const CSV_MAPPER = {
  title: 'Outro CSV',
  lead: 'Uma planilha, um site que o filmes não conhece ou um caderno passado a limpo. Diga qual coluna é o quê, veja a prévia e importe.',
  file: 'Arquivo CSV',
  wrongType: 'Esse arquivo não é um CSV.',
  picker: {
    pick: 'Escolher o CSV',
    none: 'Nenhum arquivo escolhido',
    change: 'Trocar o arquivo',
  },
  kind: 'O que o arquivo tem',
  kinds: {
    notas: 'Notas',
    vistos: 'Já vistos',
    lista: 'Watchlist',
  } satisfies Record<CsvKindField, string>,
  columns: {
    imdb: 'ID do IMDb (tt…)',
    title: 'Título',
    year: 'Ano',
    date: 'Data',
    rating: 'Nota',
  } satisfies Record<CsvColumn, string>,
  none: 'Nenhuma',
  filmColumns: 'Coluna do filme: o ID do IMDb (tt…) ou o título com o ano',
  dateHint: 'sem ela, vale o dia de hoje',
  scale: 'Escala da nota',
  scales: [
    { value: '10', label: '1 a 10' },
    { value: '5', label: '1 a 5' },
    { value: '100', label: '0 a 100' },
  ],
  needsFilm: 'Escolha a coluna do ID do IMDb ou a do título.',
  preview: 'Ver a prévia',
  previewing: 'Lendo…',
  previewTitle: (shown: number, total: number) =>
    shown === total
      ? `Prévia: ${total === 1 ? 'a linha' : `as ${total} linhas`}`
      : `Prévia: as primeiras ${shown} de ${total} linhas`,
  /** The counters' list: they count every row, not only the preview's. */
  counts: (total: number) =>
    total === 1 ? 'Na linha do arquivo' : `Nas ${total} linhas do arquivo`,
  /** What each counter counts, by its number. */
  counters: {
    resolved: (n: number) =>
      n === 1 ? 'filme achado no Catálogo' : 'filmes achados no Catálogo',
    queued: (n: number) =>
      n === 1
        ? 'vai para a fila, para você confirmar qual é'
        : 'vão para a fila, para você confirmar qual é',
    outside: (n: number) =>
      n === 1
        ? 'fica de fora: o Catálogo do filmes não tem'
        : 'ficam de fora: o Catálogo do filmes não tem',
  },
  head: {
    line: 'Linha',
    inFile: 'No arquivo',
    rating: 'Nota',
    date: 'Data',
    film: 'No Catálogo',
  },
  status: {
    queued: 'vai para a fila',
    outside: 'fora do Catálogo',
  },
  date: csvDate,
  submit: 'Importar',
  busy: 'Importando…',
  changed: 'O mapeamento mudou. Veja a prévia de novo antes de importar.',
}

// Levar daqui (#1421; the export side of each app's card before, #1301):
// what each app takes away, and where to put it in the other app.

const films = (n: number) => (n === 1 ? '1 filme' : `${n} filmes`)

const IMPORT_EXPORT = {
  screen: {
    title: (name: string, own: boolean) =>
      own ? 'Levar daqui' : `Levar daqui: ${name}`,
    lead: (name: string, own: boolean) =>
      own
        ? 'Leve as suas Notas e o que você já viu para outro app.'
        : `Leve as Notas e os filmes vistos de ${name} para outro app.`,
    back: 'Importar',
  },
  /** The heading of each card's export part. */
  title: (app: string) => `Levar para o ${app}`,
  letterboxd: {
    lead: 'Um arquivo para cada coisa que o Letterboxd importa. Só o site do Letterboxd importa; o app não. Baixe aqui e envie em letterboxd.com, pelo navegador, com a sua conta.',
    diary: {
      name: 'Notas e Já vistos',
      what: 'vão para o diário, com a data em que viu e a Nota.',
      download: 'Baixar o CSV do diário',
      step: 'Em letterboxd.com/import, escolha o arquivo, confira os filmes e importe.',
      href: 'https://letterboxd.com/import/',
    },
    watchlist: {
      name: 'Watchlist',
      what: 'os filmes da sua lista que você ainda não viu.',
      download: 'Baixar o CSV da watchlist',
      step: 'No Letterboxd, abra a sua Watchlist, toque em “Import” e escolha o arquivo.',
    },
    list: {
      name: (title: string) => `Lista “${title}”`,
      what: (n: number) => `${films(n)}, na ordem e com as notas de cada um.`,
      download: (title: string) => `Baixar o CSV da Lista ${title}`,
      downloadShort: 'Baixar o CSV',
      step: 'Em letterboxd.com/list/new, toque em “Import”, escolha o CSV da Lista e salve.',
      href: 'https://letterboxd.com/list/new/',
    },
  },
  trakt: {
    lead: 'Manda ao seu Trakt as Notas e os Já vistos que ele ainda não tem, com a data em que viu quando o filmes sabe. Enviar de novo não repete nada.',
    submit: 'Enviar tudo ao Trakt',
    busy: 'Enviando ao Trakt',
    /** Not connected: only her own account takes a send. */
    connect: 'Para enviar ao Trakt, conecte a sua conta primeiro.',
    /** The way to connect, next to that line (#1363); its name tells it
     * from the import's own "Conectar o Trakt" higher in the card. */
    connectLink: 'Conectar o Trakt',
    connectLabel: 'Conectar o Trakt para enviar',
  },
  imdb: {
    app: 'Simkl e o MovieLens',
    lead: 'O Simkl e o MovieLens leem as Notas no formato do IMDb. O IMDb não importa arquivo.',
    download: 'Baixar o CSV das Notas (formato do IMDb)',
    steps: [
      'No Simkl, pelo navegador, abra “Apps”, depois “Import”, escolha o IMDb e envie o CSV.',
      'No MovieLens, abra “Import or Export Data” e envie o CSV como avaliações do IMDb.',
    ],
  },
} as const

// The Trakt section of a Pessoa's import page (#269).

const TRAKT_SYNC = {
  title: 'Do Trakt',
  /** Her own page, her account connected. */
  connected:
    'Sua conta do Trakt está conectada. O filmes lê o histórico, as notas e a watchlist a cada Sessão nova.',
  /** Her own page, not connected yet (#274): what connecting does, with
   * no ranking against the Letterboxd guide above it (#348). */
  connect:
    'Conecte a sua conta do Trakt e o filmes lê sozinho o histórico e as notas, mesmo de perfil privado, a cada Sessão nova.',
  /** Her own page, a public profile read, no account connected. */
  linkedOwn:
    'O filmes lê o seu perfil público do Trakt a cada Sessão nova. Conectar a conta lê também um perfil privado e envia o filme escolhido.',
  /** A server with no Trakt client id: the ZIP is the way. */
  zipOnly:
    'Baixe o ZIP dos dados no Trakt, pelo navegador do celular ou do computador, e envie aqui como veio.',
  /** The ZIP, folded under the recommended way. */
  zip: 'Ou envie o ZIP do Trakt',
  connectLink: 'Conectar o Trakt',
  manage: 'Gerenciar a conexão',
  /** Another Pessoa's page: only she can connect hers, so no way to it
   * here (#274). */
  other: (name: string) =>
    `Pelo nome do perfil público de ${name} no Trakt, o filmes lê o histórico e as notas a cada Sessão nova. Perfil privado? Peça a ${name} para torná-lo público, ou envie o ZIP do Trakt de ${name}.`,
  ownUser: 'Ou pelo nome do perfil, se ele é público',
  user: 'Nome do perfil no Trakt',
  userHint: 'como em trakt.tv/users/nome',
  consent: (name: string) =>
    `${name} concordou que o filmes leia o perfil público do Trakt e guarde as notas`,
  read: 'Ler o perfil',
  /** The profile form's accessible name (#274). */
  readLabel: 'Perfil do Trakt',
  otherUser: 'Ler outro perfil',
  /** The one tap once a profile or the account was read: the same verb
   * as the results' rows (#274). */
  sync: 'Ler agora',
  syncUser: (user: string) => `Ler agora (${user})`,
  busy: 'Lendo o Trakt…',
} as const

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
    <Section
      id="outro-csv"
      title={CSV_MAPPER.title}
      lead={CSV_MAPPER.lead}
      plain={plain}
    >
      <ValidatedForm
        submit={action ? guestImportSubmit : importActionSubmit}
        values={{ acao: 'csv' }}
        action={target}
        upload
        label={CSV_MAPPER.title}
        className="flex flex-col gap-xl"
      >
        {(busy) => (
          <>
            <FilePicker
              name="arquivo"
              label={CSV_MAPPER.file}
              accept=".csv,text/csv,.txt,text/plain"
              extensions={['.csv', '.txt']}
              wrongType={CSV_MAPPER.wrongType}
              copy={CSV_MAPPER.picker}
              error={refused}
              onPick={(file) => void state.pick(file)}
            />
            {picked && <Mapping state={state} columns={picked.columns} />}
            {picked && !film && <Alert>{CSV_MAPPER.needsFilm}</Alert>}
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
                  label={CSV_MAPPER.preview}
                  pending={CSV_MAPPER.previewing}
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
                    label={CSV_MAPPER.submit}
                    pending={CSV_MAPPER.busy}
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
          {CSV_MAPPER.kind}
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
              {CSV_MAPPER.kinds[kind]}
            </Option>
          ))}
        </div>
      </fieldset>
      <p className="text-evidence text-ink-2">{CSV_MAPPER.filmColumns}</p>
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
          <FieldLabel label={CSV_MAPPER.scale}>
            <select
              name="escala"
              value={state.scale}
              onChange={(e) => state.setScale(e.target.value)}
              className={FIELD}
            >
              {CSV_MAPPER.scales.map(({ value, label }) => (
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
  date: CSV_MAPPER.dateHint,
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
    <FieldLabel label={CSV_MAPPER.columns[of]} hint={HINTS[of]}>
      <select
        name={CSV_COLUMNS[of]}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={FIELD}
      >
        <option value="">{CSV_MAPPER.none}</option>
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
    CSV_MAPPER.status[row.status === 'outside' ? 'outside' : 'queued']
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
      aria-label={CSV_MAPPER.counts(total)}
      className="grid grid-cols-[repeat(auto-fill,minmax(10rem,15rem))] gap-sm"
    >
      {shown.map((key) => (
        <li key={key}>
          <StatTile
            value={counts[key]}
            label={CSV_MAPPER.counters[key](counts[key])}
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
        {CSV_MAPPER.previewTitle(rows.length, total)}
      </h3>
      <Counters total={total} counts={counts} />
      <div className="scrollbar-pointer overflow-x-auto">
        <table aria-labelledby={id} className="w-full text-left text-meta">
          <thead>
            <tr className="text-ink-2">
              {Object.entries(CSV_MAPPER.head).map(([key, head]) => (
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
                  {CSV_MAPPER.date(row.date)}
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

/** One of her Listas, as the export part names it. */
export type ExportList = { id: string; title: string; films: number }

/** One app's part of Levar daqui (#1421): a card with its heading, what
 * it takes and how. */
function ExportPart({
  id,
  app,
  lead,
  children,
}: {
  id: string
  app: string
  lead: string
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-xl rounded-card border border-rule bg-surface p-xl"
    >
      <div className="flex flex-col gap-xs">
        <h2 id={id} className="font-display text-title">
          {IMPORT_EXPORT.title(app)}
        </h2>
        <p className="text-meta text-ink-2">{lead}</p>
      </div>
      {children}
    </section>
  )
}

const LINK = 'underline underline-offset-3'

/** One file to take away: what it holds, its download and where it goes in
 * the other app. */
function FileRow({
  name,
  what,
  href,
  download,
  label,
  step,
  stepHref,
}: {
  name: string
  what: string
  href: string
  download: string
  label?: string
  step: string
  stepHref?: string
}) {
  return (
    <li className="flex flex-col gap-sm py-lg first:pt-0 last:pb-0 [&+li]:border-t [&+li]:border-rule">
      <p className="text-evidence">
        <span className="font-display text-step-title-small">{name}</span>
        {': '}
        <span className="text-ink-2">{what}</span>
      </p>
      <AppLink
        href={href}
        aria-label={label}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {download}
      </AppLink>
      <p className="text-meta text-ink-2">
        {stepHref === undefined ? (
          step
        ) : (
          <AppLink
            href={stepHref}
            target="_blank"
            rel="noreferrer"
            className={LINK}
          >
            {step}
          </AppLink>
        )}
      </p>
    </li>
  )
}

/** Letterboxd's files (#1301): the diary (Notas and Já vistos), the
 * watchlist and, on her own page, each of her Listas, each with the step on
 * letterboxd.com. */
function LetterboxdExport({
  slug,
  lists,
}: {
  slug: string
  lists: readonly ExportList[]
}) {
  const { letterboxd } = IMPORT_EXPORT
  return (
    <ExportPart
      id="exportar-letterboxd"
      app="Letterboxd"
      lead={letterboxd.lead}
    >
      <ul className="flex flex-col">
        <FileRow
          name={letterboxd.diary.name}
          what={letterboxd.diary.what}
          href={letterboxdCsvPath(slug)}
          download={letterboxd.diary.download}
          step={letterboxd.diary.step}
          stepHref={letterboxd.diary.href}
        />
        <FileRow
          name={letterboxd.watchlist.name}
          what={letterboxd.watchlist.what}
          href={letterboxdWatchlistCsvPath(slug)}
          download={letterboxd.watchlist.download}
          step={letterboxd.watchlist.step}
        />
        {lists.map((list) => (
          <FileRow
            key={list.id}
            name={letterboxd.list.name(list.title)}
            what={letterboxd.list.what(list.films)}
            href={letterboxdListCsvPath(list.id)}
            download={letterboxd.list.downloadShort}
            label={letterboxd.list.download(list.title)}
            step={letterboxd.list.step}
            stepHref={letterboxd.list.href}
          />
        ))}
      </ul>
    </ExportPart>
  )
}

/** "Enviar tudo ao Trakt" (#1301): on her own page, with her account
 * connected, one post that sends what her Trakt lacks; not connected, the
 * line that says to connect first (the slip above has the way). */
function TraktSend({ slug, connected }: { slug: string; connected: boolean }) {
  const { trakt } = IMPORT_EXPORT
  return (
    <ExportPart id="exportar-trakt" app="Trakt" lead={trakt.lead}>
      {connected ? (
        <ValidatedForm
          submit={importActionSubmit}
          values={{ acao: 'trakt-enviar' }}
          action={`/importar/${encodeURIComponent(slug)}/acao?de=trakt`}
          label={trakt.submit}
          className="flex flex-col gap-md"
        >
          {(busy) => (
            <>
              <Submit disabled={busy}>
                <BusyLabel
                  busy={busy}
                  label={trakt.submit}
                  pending={trakt.busy}
                />
              </Submit>
            </>
          )}
        </ValidatedForm>
      ) : (
        // The line and, next to it, the way to do what it asks (#1363).
        <div className="flex flex-col gap-md">
          <p className="text-evidence text-ink-2">{trakt.connect}</p>
          <AppLink
            href={TRAKT_PATH}
            aria-label={trakt.connectLabel}
            className={buttonClass({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            {trakt.connectLink}
            <RowArrow />
          </AppLink>
        </div>
      )}
    </ExportPart>
  )
}

/** The Notas as the IMDb CSV, which Simkl and MovieLens read (#1301). */
function ImdbExport({ slug }: { slug: string }) {
  const { imdb } = IMPORT_EXPORT
  return (
    <ExportPart id="exportar-imdb" app={imdb.app} lead={imdb.lead}>
      <AppLink
        href={imdbCsvPath(slug)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {imdb.download}
      </AppLink>
      <ol className="flex list-decimal flex-col gap-2xs pl-3xl text-evidence">
        {imdb.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </ExportPart>
  )
}

/** What Levar daqui reads of her import page: her name, whether she is the
 * Dono looking, her Listas and whether her Trakt is connected. */
type ExportView = Pick<PersonImportsView, 'name' | 'own' | 'lists'> & {
  traktLink?: { connected: boolean }
}

/** Levar daqui (#1421): her Notas and Já vistos for other apps, apart
 * from the import, which links here once at its foot. The Letterboxd
 * files, the send to her Trakt (her own page only) and the IMDb CSV for
 * Simkl and MovieLens. The send comes back here, with what it did. */
export function PersonExportScreen({
  slug,
  page,
  done,
  refusal,
}: {
  slug: string
  page: ExportView | 'unknown' | null
  done?: ImportDoneView
  refusal?: ImportRefusal
}) {
  const known = typeof page === 'object' && page !== null
  const own = known && page.own
  const name = known ? page.name : slug
  return (
    <Screen
      title={IMPORT_EXPORT.screen.title(name, own)}
      lead={known ? IMPORT_EXPORT.screen.lead(name, own) : undefined}
      back={{ href: importsPath(slug, own), label: IMPORT_EXPORT.screen.back }}
    >
      {known ? (
        <div className="flex flex-col gap-3xl">
          {refusal && <Alert>{PERSON_IMPORTS.refusals[refusal]}</Alert>}
          {done && (
            <Notice tone="ok">
              {PERSON_IMPORTS.notices[done.notice](done)}
            </Notice>
          )}
          <LetterboxdExport slug={slug} lists={own ? (page.lists ?? []) : []} />
          {own && (
            <TraktSend
              slug={slug}
              connected={page.traktLink?.connected === true}
            />
          )}
          <ImdbExport slug={slug} />
        </div>
      ) : (
        <Alert>
          {page === null ? PERSON_IMPORTS.unavailable : PERSON_IMPORTS.unknown}
        </Alert>
      )}
    </Screen>
  )
}

/** The frame of the Imports screens: the letreiro and the way back. */
export function ImportsFrame({
  back,
  backTo,
  children,
}: {
  back: string
  backTo: string
  children: ReactNode
}) {
  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-3xl px-2xl py-3xl">
      <header className="flex flex-wrap items-center justify-between gap-xl">
        {/* A way back, not a chip: the arrow and a link (#923). */}
        <AppLink
          href={backTo}
          className={formButtonClass({ variant: 'link', className: 'gap-xs' })}
        >
          <InlineIcon name="arrow" className="size-[18px] rotate-180" />
          {back}
        </AppLink>
      </header>
      {children}
    </main>
  )
}

/** What the import page knows of a Pessoa's Trakt (#269). */
export type TraktLinkView = {
  /** The server reads Trakt (it has a client id). */
  available: boolean
  /** She connected her own account at `/trakt`. */
  connected: boolean
  /** The public username her last read used, `@nome`, if any. */
  user: string | null
}

type TraktSyncProps = {
  slug: string
  name: string
  own: boolean
  link: TraktLinkView
  /** Why the last read of hers did not go, said here, under its forms. */
  refusal?: string
  /** The ZIP's steps and upload. */
  zip?: ReactNode
  /** The ZIP's fold opens (its upload came back refused). */
  zipOpen?: boolean
  /** Inside the import page's Trakt fold (#1421): no card, and the
   * heading only for the screen reader, since the fold shows the name. */
  inFold?: boolean
}

/** The one Trakt slip of a Pessoa's import page (#269, #274), with one
 * way recommended. On her own page: connect her account (`/trakt`), read
 * then at each new Session; once connected or linked to a public profile,
 * "Ler agora". The profile by its name is folded under it, and so
 * is the ZIP (`zip`). On another Pessoa's page, only she can connect hers:
 * her public profile with her yes, and no way to `/trakt`. On a server
 * with no Trakt client id, the ZIP is the way, unfolded. */
export function TraktSync({
  slug,
  name,
  own,
  link,
  refusal,
  zip,
  zipOpen = false,
  inFold = false,
}: TraktSyncProps) {
  if (!link.available)
    return (
      <Section
        id="trakt"
        title={TRAKT_SYNC.title}
        lead={TRAKT_SYNC.zipOnly}
        plain={inFold}
        titleHidden={inFold}
      >
        {zip}
      </Section>
    )
  // `de=trakt`: a refusal comes back to this section (#270).
  const action = `/importar/${encodeURIComponent(slug)}/acao?de=trakt`
  // Her own account, connected: read by the API, no username to type.
  const mine = own && link.connected
  const linked = mine || link.user !== null
  return (
    <Section
      id="trakt"
      title={TRAKT_SYNC.title}
      lead={leadOf(own, mine, linked, name)}
      plain={inFold}
      titleHidden={inFold}
    >
      {refusal && <Alert>{refusal}</Alert>}
      {linked && (
        <SyncForm
          action={action}
          label={mine ? TRAKT_SYNC.sync : TRAKT_SYNC.syncUser(link.user ?? '')}
        />
      )}
      {own && (
        <AppLink
          href={TRAKT_PATH}
          className={buttonClass({
            // The Letterboxd upload is the page's one orange button.
            variant: 'secondary',
            className: 'self-start',
          })}
        >
          {mine ? TRAKT_SYNC.manage : TRAKT_SYNC.connectLink}
          <RowArrow />
        </AppLink>
      )}
      {!mine && (
        <ProfileWay action={action} name={name} own={own} user={link.user} />
      )}
      {zip && (
        <FoldRow summary={TRAKT_SYNC.zip} open={zipOpen}>
          {zip}
        </FoldRow>
      )}
    </Section>
  )
}

/** What the slip says first: how her Trakt comes in. */
const leadOf = (own: boolean, mine: boolean, linked: boolean, name: string) =>
  !own
    ? TRAKT_SYNC.other(name)
    : mine
      ? TRAKT_SYNC.connected
      : linked
        ? TRAKT_SYNC.linkedOwn
        : TRAKT_SYNC.connect

/** The public profile by its name: the way on another Pessoa's page with
 * none yet, folded otherwise. */
function ProfileWay({
  action,
  name,
  own,
  user,
}: {
  action: string
  name: string
  own: boolean
  user: string | null
}) {
  const form = <UserForm action={action} name={name} own={own} />
  if (!own && user === null) return form
  // A way that is not the recommended one: a + row, as every fold of the
  // import page (#274).
  return (
    <FoldRow
      summary={user === null ? TRAKT_SYNC.ownUser : TRAKT_SYNC.otherUser}
    >
      {form}
    </FoldRow>
  )
}

/** "Ler agora", where the import page says when her Trakt was read
 * (#274). */
export function TraktReadNow({
  slug,
  label,
  name = label,
}: {
  slug: string
  label: string
  /** The form's accessible name. */
  name?: string
}) {
  return (
    <SyncForm
      action={`/importar/${encodeURIComponent(slug)}/acao?de=trakt`}
      label={label}
      name={name}
    />
  )
}

/** "Ler agora": reads her Trakt again, now. */
function SyncForm({
  action,
  label,
  name = TRAKT_SYNC.sync,
}: {
  action: string
  label: string
  /** The form's accessible name. */
  name?: string
}) {
  return (
    <ValidatedForm
      submit={importActionSubmit}
      values={{ acao: 'trakt' }}
      action={action}
      label={name}
    >
      {(busy) => (
        <>
          <Submit disabled={busy}>
            <BusyLabel busy={busy} label={label} pending={TRAKT_SYNC.busy} />
          </Submit>
        </>
      )}
    </ValidatedForm>
  )
}

/** A public profile by its username: her yes on another Pessoa's page. */
function UserForm({
  action,
  name,
  own,
}: {
  action: string
  name: string
  own: boolean
}) {
  return (
    <ValidatedForm
      submit={importActionSubmit}
      values={{ acao: 'trakt' }}
      action={action}
      label={TRAKT_SYNC.readLabel}
      className="flex flex-col gap-xl"
    >
      {(busy) => (
        <>
          <FieldLabel label={TRAKT_SYNC.user} hint={TRAKT_SYNC.userHint}>
            <input
              type="text"
              name="usuario"
              required
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className={FIELD}
            />
          </FieldLabel>
          {!own && (
            <label className="flex min-h-touch cursor-pointer items-start gap-md rounded-field bg-surface-2 p-lg">
              <input
                type="checkbox"
                name="consentimento"
                value="sim"
                required
                className="mt-0.5 size-5 shrink-0 accent-ink"
              />
              <span>{TRAKT_SYNC.consent(name)}</span>
            </label>
          )}
          <Submit disabled={busy}>
            <BusyLabel
              busy={busy}
              label={TRAKT_SYNC.read}
              pending={TRAKT_SYNC.busy}
            />
          </Submit>
        </>
      )}
    </ValidatedForm>
  )
}

// How to get the file of each site the Importar reads (IMDb, Simkl,
// Netflix, TV Time): on a Pessoa's import page and on the guest's "Traga
// o seu gosto" of the Link da Sessão (#1490).

/** How to get each site's file, one folded list per site; its first step
 * links to the site's data page (TV Time, closed, has none). `open`: the
 * site a card of the Guia de início named, open from the start (#1512). */
export function ServiceGuides({ open }: { open?: string } = {}) {
  const { other } = PERSON_IMPORTS
  return (
    <ul className="flex flex-col">
      {other.services.map(({ service, href, steps }, index) => (
        <li key={service}>
          <FoldRow
            summary={other.how(service)}
            rule={index > 0}
            open={service === open}
          >
            <ol className="flex list-decimal flex-col gap-2xs pl-3xl text-evidence">
              {steps.map((step, index) => (
                <li key={step}>
                  {index === 0 && href !== null ? (
                    <AppLink
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-3"
                    >
                      {step}
                    </AppLink>
                  ) : (
                    step
                  )}
                </li>
              ))}
            </ol>
          </FoldRow>
        </li>
      ))}
    </ul>
  )
}
