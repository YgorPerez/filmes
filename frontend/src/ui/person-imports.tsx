import { AppLink } from '#/ui/app-link'
import { useId, useState, type ReactNode, type Ref } from 'react'
import type { FilmSource, PersonImports, SourceFilms } from '@filmes/engine'
import {
  refusedForm,
  type ChangedRating,
  type ImportForm as FormName,
  type ImportNotice,
  type ImportRefusal,
} from '#/content/import-action'
import type { CsvPreviewer } from '#/content/csv-map'
import type { ImportSource } from '#/content/imports-search'
import { exportPath, personPath, QUEUE_PATH } from '#/content/paths'
import { TRAKT_PATH } from '#/content/trakt-form'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { FilePicker } from './kit/file-picker'
import { KitIcon as Icon } from './kit/icon'
import { FoldRow } from './kit/fold-row'
import { PostAnswers, ValidatedForm } from './kit/mutation-form'
import { usePostedFeedback } from './kit/posted-feedback'
import { useBack } from './came-from'
import { CsvMapper } from './csv-mapper'
import { ServiceGuides } from './service-guides'
import { PERSON_IMPORTS, rssUser, type Resolved } from './imports.copy'
import { Notice } from './ds/notice'
import { Breakable } from './kit/breakable'
import { Panel } from './ds/panel'
import { Screen } from './ds/screen'
import { RowArrow } from './kit/row-arrow'
import { Alert, Item, Items, Meta, Section, Submit } from './person-parts'
import { Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { TraktReadNow, TraktSync, type TraktLinkView } from './trakt-sync'
import { BusyLabel } from './kit/busy-label'
import type { ExportList } from './import-export'

const COPY = PERSON_IMPORTS

/** A Pessoa's imports, whether she is the Dono looking at them and, on
 * the app, what the page knows of her Trakt (#269). */
export type PersonImportsView = PersonImports & {
  own: boolean
  traktLink?: Omit<TraktLinkView, 'user'>
  /** Her Listas, on her own page: each one's Letterboxd CSV, on Levar
   * daqui (#1301, #1421). */
  lists?: readonly ExportList[]
}

/** The public username her last Trakt read used, `@nome`, if any. */
const traktUser = (page: PersonImports) =>
  page.imports
    .filter((record) => record.kind === 'trakt-api')
    .map((record) => record.original)
    .findLast((original) => original.startsWith('@')) ?? null

/** What the last action did: the notice and its counts. */
export type ImportDoneView = {
  notice: ImportNotice
  /** Fatos in (or out, for a removal). */
  facts: number
  /** What her Notas list sees (#274): films with a first Nota, seen for
   * the first time, whose Nota changed (the first few by name), that kept
   * theirs, and that came into her watchlist. */
  ratings: number
  seen: number
  changed?: number
  changes?: readonly ChangedRating[]
  repeated?: number
  watchlist?: number
  outside?: number
}

/** A Pessoa's imports (`importsPath`). The page asks where her Notas come
 * from, one row per source, each opening its own steps, one at a time
 * (#1421): the guided Letterboxd flow (#270: the data page, the ZIP once,
 * the profile after), Trakt, and the other sites with any CSV (IMDb,
 * Simkl, Netflix and the TV Time backup, told apart by what the file
 * holds). Once something came in, what came in goes first (#274): the
 * counts in her words, the films that wait for her in the queue, the
 * files, then the sources; right after an import, the sources fold under
 * "Importar mais" (#1421). Levar daqui is linked once, at the foot. A
 * refusal shows under the
 * form that was sent (`refusedIn`), with its field marked. Every form is
 * a plain POST (the upload multipart) that comes back here; with the
 * JavaScript, by `fetch`, without a reload (#240). `page` is `'unknown'`
 * when no Pessoa has the slug, null when the engine cannot run on this
 * server. */
export function PersonImportsScreen({
  slug,
  page,
  done,
  refusal,
  refusedIn,
  opened,
  previewCsv,
  sagas,
}: {
  slug: string
  page: PersonImportsView | 'unknown' | null
  done?: ImportDoneView
  refusal?: ImportRefusal
  refusedIn?: FormName
  /** The source row a card of the Guia de início opens (#1512). */
  opened?: ImportSource
  /** "Outro CSV"'s preview (#645); without it, the page has no mapper. */
  previewCsv?: CsvPreviewer
  sagas?: ReactNode
}) {
  const own = typeof page === 'object' && page?.own === true
  const name = typeof page === 'object' && page !== null ? page.name : slug
  const { feedback, onAnswer } = usePostedFeedback()
  // From the Hoje guide, back to Hoje (#1039).
  const back = useBack({
    href: personPath(slug, own),
    label: COPY.back(name, own),
  })
  return (
    <PostAnswers onAnswer={onAnswer}>
      <Screen
        title={COPY.title(name, own)}
        lead={
          typeof page === 'object' && page !== null
            ? COPY.lead(name, own)
            : undefined
        }
        back={back}
      >
        {page === null || page === 'unknown' ? (
          <Alert>{page === null ? COPY.unavailable : COPY.unknown}</Alert>
        ) : (
          <ImportsPage
            slug={slug}
            page={page}
            done={done}
            refusal={refusal}
            refusedIn={refusedIn}
            opened={opened}
            feedback={feedback}
            previewCsv={previewCsv}
            sagas={sagas}
          />
        )}
      </Screen>
    </PostAnswers>
  )
}

/** The page of a Pessoa there is: the head, the feedback of the last post
 * and, once something came in, the results before the forms. */
function ImportsPage({
  slug,
  page,
  done,
  refusal,
  refusedIn,
  opened,
  feedback,
  previewCsv,
  sagas,
}: {
  slug: string
  page: PersonImportsView
  done?: ImportDoneView
  refusal?: ImportRefusal
  refusedIn?: FormName
  opened?: ImportSource
  feedback: Ref<HTMLDivElement>
  previewCsv?: CsvPreviewer
  sagas?: ReactNode
}) {
  const inForm = refusal ? refusedForm(refusal, refusedIn) : undefined
  /** The refusal of `form`, when it is the one refused. */
  const refusedOf = (form: FormName) => (inForm === form ? refusal : undefined)
  const sources = (
    <Sources
      slug={slug}
      page={page}
      refusedOf={refusedOf}
      opened={opened}
      feedback={inForm ? feedback : undefined}
      previewCsv={previewCsv}
    />
  )
  return (
    <>
      <PageFeedback
        refusal={inForm ? undefined : refusal}
        done={done}
        feedback={feedback}
        notes={`${personPath(slug, page.own)}#notas`}
      />
      {page.imports.length > 0 && <Results slug={slug} page={page} />}
      {/* Right after an import, the result and its queue are the page;
          the sources wait folded (#1421). */}
      {done ? (
        <FoldRow summary={COPY.sources.more}>{sources}</FoldRow>
      ) : (
        sources
      )}
      {sagas}
      {page.imports.length > 0 && <Files slug={slug} page={page} />}
      <AppLink
        href={exportPath(slug, page.own)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {COPY.sources.toExport}
        <RowArrow />
      </AppLink>
    </>
  )
}

/** The refusal no form owns and the notice of what the last post did.
 * When the import replaced a Nota, the way to her Notas, to change it
 * back (#274). */
function PageFeedback({
  refusal,
  done,
  feedback,
  notes,
}: {
  refusal?: ImportRefusal
  done?: ImportDoneView
  feedback: Ref<HTMLDivElement>
  notes: string
}) {
  if (!refusal && !done) return null
  return (
    <div ref={feedback}>
      {refusal && <Alert>{COPY.refusals[refusal]}</Alert>}
      {done && (
        <Notice tone="ok">
          {COPY.notices[done.notice](done)}
          {(done.changed ?? 0) > 0 && (
            <>
              {' '}
              <AppLink
                href={notes}
                className="text-ink underline underline-offset-3"
              >
                {COPY.changedLink}
              </AppLink>
            </>
          )}
        </Notice>
      )}
    </div>
  )
}

type Refused = (form: FormName) => ImportRefusal | undefined

/** Which source row a refused form opens. */
type Row = 'letterboxd' | 'trakt' | 'outro'

const SOURCE_OF: Readonly<Record<FormName, Row>> = {
  letterboxd: 'letterboxd',
  perfil: 'letterboxd',
  trakt: 'trakt',
  'trakt-zip': 'trakt',
  outro: 'outro',
  csv: 'outro',
}

/** Which source row a card of the Guia de início opens (#1512), and the
 * site whose "Como baixar" opens in it. */
const ROW_OF: Readonly<Record<ImportSource, { row: Row; service?: string }>> = {
  letterboxd: { row: 'letterboxd' },
  trakt: { row: 'trakt' },
  imdb: { row: 'outro', service: 'IMDb' },
  netflix: { row: 'outro', service: 'Netflix' },
  tvtime: { row: 'outro', service: 'TV Time' },
  simkl: { row: 'outro', service: 'Simkl' },
  csv: { row: 'outro' },
}

type SourcesProps = {
  slug: string
  page: PersonImportsView
  refusedOf: Refused
  opened?: ImportSource
  feedback?: Ref<HTMLDivElement>
  previewCsv?: CsvPreviewer
}

/** "De onde vêm as suas notas?" (#1421): one row per source, each opening
 * its own steps, one at a time; the one whose form came back refused
 * opens. */
function Sources({
  slug,
  page,
  refusedOf,
  opened,
  feedback,
  previewCsv,
}: SourcesProps) {
  const { sources } = COPY
  const refused = (Object.keys(SOURCE_OF) as FormName[]).find(
    (form) => refusedOf(form) !== undefined,
  )
  // A refused form opens its row; else the source a guide card named.
  const asked = opened === undefined ? undefined : ROW_OF[opened]
  const open = refused === undefined ? asked?.row : SOURCE_OF[refused]
  const csvRefused = refusedOf('csv')
  const traktRefused = refusedOf('trakt')
  return (
    <section
      aria-labelledby="de-onde"
      className="flex flex-col gap-xs rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id="de-onde" className="font-display text-title">
        {sources.title(page.name, page.own)}
      </h2>
      <div ref={feedback} className="flex flex-col">
        <FoldRow
          name="fonte"
          summary={sources.letterboxd}
          rule={false}
          open={open === 'letterboxd'}
        >
          <LetterboxdGuide slug={slug} page={page} refusedOf={refusedOf} />
        </FoldRow>
        <FoldRow name="fonte" summary={sources.trakt} open={open === 'trakt'}>
          {/* One Trakt slip (#274): the account or the profile, the ZIP
              folded under them. */}
          <TraktSync
            slug={slug}
            name={page.name}
            own={page.own}
            link={{
              ...(page.traktLink ?? { available: false, connected: false }),
              user: traktUser(page),
            }}
            refusal={traktRefused && COPY.refusals[traktRefused]}
            zip={<TraktZip slug={slug} refused={refusedOf('trakt-zip')} />}
            zipOpen={refusedOf('trakt-zip') !== undefined}
            inFold
          />
        </FoldRow>
        <FoldRow name="fonte" summary={sources.other} open={open === 'outro'}>
          <OtherSites
            slug={slug}
            refused={refusedOf('outro')}
            guide={refused === undefined ? asked?.service : undefined}
          />
          {previewCsv && (
            <CsvMapper
              slug={slug}
              preview={previewCsv}
              refused={csvRefused && COPY.refusals[csvRefused]}
              plain
            />
          )}
        </FoldRow>
      </div>
    </section>
  )
}

const actionOf = (slug: string, form?: FormName) =>
  `/importar/${encodeURIComponent(slug)}/acao${form ? `?de=${form}` : ''}`

/** A form of this page: a POST, multipart when it sends a file, by `fetch`
 * once the JavaScript is in (#240). `form` names it in the action, so a
 * refusal comes back to it. `children` see whether its post is running. */
function ImportForm({
  slug,
  action,
  form,
  label,
  upload = false,
  children,
}: {
  slug: string
  action: string
  form?: FormName
  label?: string
  upload?: boolean
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm
      values={{ acao: action }}
      action={actionOf(slug, form)}
      upload={upload}
      label={label}
      className="flex flex-col gap-xl"
    >
      {(busy) => <>{children(busy)}</>}
    </ValidatedForm>
  )
}

type Part = { slug: string; page: PersonImports }

/** "Tirar" opens, under the file, what goes with it and the confirm. */
function RemoveImport({
  slug,
  file,
  original,
  gone,
}: {
  slug: string
  file: string
  original: string
  gone: SourceFilms | null
}) {
  const { files } = COPY
  return (
    <details className="group shrink-0">
      <summary
        aria-label={files.removeLabel(original)}
        className={buttonClass({
          variant: 'secondary',
          className:
            'list-none group-open:border-2 group-open:border-ink group-open:bg-surface-2 [&::-webkit-details-marker]:hidden',
        })}
      >
        {files.remove}
      </summary>
      <div className="mt-sm flex max-w-[300px] flex-col gap-sm rounded-field bg-surface-2 p-lg">
        <p className="text-meta">{files.removeWarning(gone)}</p>
        <ImportForm slug={slug} action="remover">
          {(busy) => (
            <>
              <input type="hidden" name="arquivo" value={file} />
              <Button
                type="submit"
                variant="secondary"
                disabled={busy}
                className="self-start"
              >
                <BusyLabel
                  busy={busy}
                  label={files.removeConfirm}
                  pending={files.removeBusy}
                />
              </Button>
            </>
          )}
        </ImportForm>
      </div>
    </details>
  )
}

/** The site whose films a kind of import gives, counted in `films`. */
const SITE_OF: Readonly<Record<string, FilmSource>> = {
  trakt: 'trakt',
  'trakt-api': 'trakt',
  imdb: 'imdb',
  simkl: 'simkl',
  tvtime: 'tvtime',
  netflix: 'netflix',
}

/** What removing the import takes from her films (#348): her films of its
 * site, when it is her one file of the site; null when another file may
 * have the same films, or its site is Letterboxd's, which go by the
 * resolution. */
const goneWith = (page: PersonImports, kind: string) => {
  const site = SITE_OF[kind]
  if (site === undefined) return null
  const files = page.imports.filter((record) => SITE_OF[record.kind] === site)
  return files.length === 1 ? page.films[site] : null
}

function Files({ slug, page }: Part) {
  const { files } = COPY
  return (
    <Panel
      id="arquivos"
      title={files.title}
      aside={String(page.imports.length)}
      lead={files.lead}
    >
      <Items empty="">
        {page.imports.map((record) => (
          <Item
            key={record.file}
            actions={
              <RemoveImport
                slug={slug}
                file={record.file}
                original={record.original}
                gone={goneWith(page, record.kind)}
              />
            }
          >
            <span className="font-display text-row-title">
              <Breakable
                text={
                  record.kind === 'letterboxd-rss'
                    ? (rssUser(record.original) ?? record.original)
                    : record.original
                }
              />
            </span>
            <Meta
              parts={[
                files.kind(record.kind, record.original),
                files.on(record.date),
              ]}
            />
          </Item>
        ))}
      </Items>
    </Panel>
  )
}

const total = (counts: Readonly<Record<string, number>>) =>
  Object.values(counts).reduce((a, b) => a + b, 0)

/** The films of her export that wait in the queue, on the card stock,
 * with the way to them: the one next step (#1363). From another Pessoa's
 * page, the queue knows whose (`?de=`) and its back pill comes back here
 * (#274). */
function Waiting({
  report,
  queue,
}: {
  report: PersonImports['letterboxd']
  queue: string
}) {
  const { results } = COPY
  return (
    <div className="flex flex-col gap-md rounded-field bg-surface-2 p-lg text-ink">
      <p className="text-meta">{results.queuedLead}</p>
      <ul className="flex flex-col gap-2xs text-meta">
        {report.queue.map((item) => (
          <li key={item.id}>
            {item.year === null ? item.name : `${item.name} (${item.year})`}
          </li>
        ))}
      </ul>
      <AppLink
        href={queue}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start border-transparent',
        })}
      >
        {results.toQueue}
        <RowArrow />
      </AppLink>
    </div>
  )
}

/** Whose films the resolution holds: the TV Time backup's go through the
 * same one as Letterboxd's (#300). */
function resolvedFrom(page: PersonImports): Resolved {
  const kinds = new Set(page.imports.map(({ kind }) => kind))
  const letterboxd = kinds.has('letterboxd') || kinds.has('letterboxd-rss')
  // Only another CSV's titles went through it (#645), or only Netflix's
  // (#644).
  if (kinds.has('csv') && !letterboxd && !kinds.has('tvtime')) return 'csv'
  if (kinds.has('netflix') && !letterboxd && !kinds.has('tvtime'))
    return 'netflix'
  if (!kinds.has('tvtime')) return 'letterboxd'
  return kinds.has('letterboxd') || kinds.has('letterboxd-rss')
    ? 'both'
    : 'tvtime'
}

/** Her Letterboxd (and TV Time) films: what came in, what was left out
 * (which, and why) and what waits, in one unit with the way to the queue. */
function LetterboxdResult({
  report,
  from,
  queue,
}: {
  report: PersonImports['letterboxd']
  from: Resolved
  queue: string
}) {
  const { results } = COPY
  const outside = report.discardedItems.map((item) => ({
    key: item.id,
    name: item.name,
    year: item.year,
    reason: item.reason,
  }))
  return (
    <div className="flex flex-col gap-lg">
      <h3 className="font-display text-step-title-small">
        {results.letterboxd(report.films, from)}
      </h3>
      {/* One sentence, only the counts there are: a "0 achados" read
          as nothing found (#1363). */}
      <p className="text-ink">
        {results.summary({
          found: total(report.resolved),
          outside: total(report.discarded),
          queued: report.queued,
        })}
      </p>
      {report.queued > 0 && <Waiting report={report} queue={queue} />}
      <LeftOut films={outside} />
    </div>
  )
}

/** A film an import left out: its name (or the id it named), its year
 * and why. */
type LeftOutView = {
  key: string
  name: string
  year: number | null
  reason: string | null
}

/** "Ver os N deixados de fora", folded, each film with why (#348: every
 * site, not only Letterboxd). Nothing when none was left out. */
function LeftOut({ films }: { films: readonly LeftOutView[] }) {
  if (films.length === 0) return null
  return (
    <FoldRow summary={COPY.results.seeOutside(films.length)}>
      <ul className="flex flex-col gap-2xs text-meta">
        {films.map((film) => (
          <li key={film.key}>
            <span className="font-semibold">
              {film.year === null ? film.name : `${film.name} (${film.year})`}
            </span>
            {film.reason && (
              <span className="text-ink-2"> · {film.reason}</span>
            )}
          </li>
        ))}
      </ul>
    </FoldRow>
  )
}

/** The latest import of a kind, if any. */
const latest = (page: PersonImports, kind: string) =>
  page.imports.findLast((record) => record.kind === kind)

/** A source kept in sync (#274): what it reads, when, and the way to read
 * it now. The Trakt one is read at each new Session; the Letterboxd
 * profile when she asks. */
function SyncStatus({
  who,
  how,
  date,
  children,
}: {
  who: string
  how: string
  date: string
  children?: ReactNode
}) {
  const { sync } = COPY.results
  return (
    <div className="flex flex-wrap items-center justify-between gap-sm">
      <Meta parts={[who, how, sync.last(date)]} />
      {children}
    </div>
  )
}

const SITES = [
  ['trakt', 'Trakt'],
  ['imdb', 'IMDb'],
  ['simkl', 'Simkl'],
  ['tvtime', 'TV Time'],
  ['csv', 'Outro CSV'],
  ['netflix', 'Netflix'],
] as const

/** One line per other site that gave a film or left one out, counted by
 * film as its notice counts them (#274), with the films it left out
 * (#348). */
function resultLines(page: PersonImportsView) {
  return SITES.filter(([site]) => {
    const { rated, seen, watchlist } = page.films[site]
    return rated + seen + watchlist + page.leftOut[site].length > 0
  }).map(([site, name]) => ({
    line: COPY.results.site(name, page.films[site]),
    leftOut: page.leftOut[site].map((film) => ({
      key: `${film.id ?? ''}:${film.name ?? ''}`,
      name: film.name ?? film.id ?? '',
      year: film.year,
      reason: COPY.results.notInCatalog,
    })),
  }))
}

/** Her own Trakt, not connected while the site reads Trakt (#274): the
 * recommended way, said here too once the forms fold away. */
function TraktOff() {
  const { results } = COPY
  return (
    <div className="flex flex-wrap items-center justify-between gap-sm">
      <Meta parts={[results.traktOff]} />
      <AppLink
        href={TRAKT_PATH}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {results.traktConnect}
        <RowArrow />
      </AppLink>
    </div>
  )
}

/** The yes a Pessoa gave when her profile was first read, kept for the
 * reads of the same profile after it (#274): the server took the first
 * one only with it. */
function KeptConsent({ own }: { own: boolean }) {
  return own ? null : <input type="hidden" name="consentimento" value="sim" />
}

/** The Letterboxd profile kept in sync: when it was read and "Ler agora",
 * the same verb as Trakt's row (#274). */
function RssSync({
  slug,
  own,
  rss,
}: {
  slug: string
  own: boolean
  rss: NonNullable<ReturnType<typeof latest>>
}) {
  const { sync } = COPY.results
  const user = rssUser(rss.original)
  return (
    <SyncStatus who={user ?? rss.original} how={sync.rss} date={rss.date}>
      {user !== null && (
        <ImportForm
          slug={slug}
          action="rss"
          form="perfil"
          label={sync.rssLabel(user)}
        >
          {(busy) => (
            <>
              <input type="hidden" name="usuario" value={user} />
              <KeptConsent own={own} />
              <Submit disabled={busy}>
                <BusyLabel
                  busy={busy}
                  label={sync.now}
                  pending={COPY.rss.busy}
                />
              </Submit>
            </>
          )}
        </ImportForm>
      )}
    </SyncStatus>
  )
}

/** What the imports gave, first on the page once there is any: Letterboxd
 * with its queue, then one line per other site that gave something; the
 * sources kept in sync say when they were read (#274). */
function Results({ slug, page }: { slug: string; page: PersonImportsView }) {
  const { results } = COPY
  const lines = resultLines(page)
  const letterboxd = page.letterboxd.films > 0 || page.letterboxd.queued > 0
  if (!letterboxd && lines.length === 0) return null
  const rss = latest(page, 'letterboxd-rss')
  const traktApi = latest(page, 'trakt-api')
  const traktOff =
    page.own && page.traktLink?.available === true && !page.traktLink.connected
  return (
    <Panel id="resultado" title={results.title}>
      {letterboxd && (
        <LetterboxdResult
          report={page.letterboxd}
          from={resolvedFrom(page)}
          queue={
            page.own
              ? QUEUE_PATH
              : `${QUEUE_PATH}?de=${encodeURIComponent(slug)}`
          }
        />
      )}
      {rss && <RssSync slug={slug} own={page.own} rss={rss} />}
      {lines.length > 0 && (
        <div
          className={`flex flex-col gap-xs ${letterboxd ? 'border-t border-rule pt-lg' : ''}`}
        >
          <p className="text-meta text-ink-2">{results.siteLead}</p>
          <ul className="flex flex-col gap-xs">
            {lines.map(({ line, leftOut }) => (
              <li key={line} className="flex flex-col gap-xs">
                <span className="font-display text-step-title-small">
                  {line}
                </span>
                <LeftOut films={leftOut} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {traktApi && (
        <SyncStatus
          who={traktApi.original}
          how={results.sync.trakt}
          date={traktApi.date}
        >
          {page.traktLink?.available && (
            <TraktReadNow
              slug={slug}
              label={results.sync.now}
              name={results.sync.traktLabel}
            />
          )}
        </SyncStatus>
      )}
      {traktOff && <TraktOff />}
    </Panel>
  )
}

/** A step of the guided flow: its number in a ring, as the home's guide
 * marks a step to do, its title and what it holds. */
function Step({
  n,
  title,
  children,
}: {
  n: number
  title: string
  children: ReactNode
}) {
  return (
    <li className="flex gap-md py-lg first:pt-0 last:pb-0 [&+li]:border-t [&+li]:border-rule">
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-round border-(length:--border-width-stroke) border-ink font-display text-price-compact text-ink"
      >
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-sm">
        <h3 className="flex min-h-7 items-center font-display text-step-title-small">
          {title}
        </h3>
        {children}
      </div>
    </li>
  )
}

/** The guided Letterboxd flow (#270): Letterboxd lets no other site into
 * the account, so the page walks her through its data page, takes the ZIP
 * for the whole history, and keeps it current from the public profile.
 * Its upload is the screen's one orange button. */
function LetterboxdGuide({
  slug,
  page,
  refusedOf,
}: {
  slug: string
  page: PersonImportsView
  refusedOf: Refused
}) {
  const { letterboxd: guide } = COPY
  return (
    <Section
      id="letterboxd"
      title={guide.title}
      lead={guide.lead}
      plain
      titleHidden
    >
      <ol className="flex flex-col">
        <Step n={1} title={guide.open.title}>
          <p className="text-evidence text-ink-2">{guide.open.text}</p>
          <AppLink
            href={guide.open.href}
            target="_blank"
            rel="noreferrer"
            className={buttonClass({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            {guide.open.link}
            <RowArrow />
          </AppLink>
        </Step>
        <Step n={2} title={guide.export.title}>
          <p className="text-evidence text-ink-2">{guide.export.text}</p>
        </Step>
        <Step n={3} title={guide.send.title}>
          <LetterboxdUpload slug={slug} refused={refusedOf('letterboxd')} />
        </Step>
        <Step n={4} title={guide.profile.title}>
          <p className="text-evidence text-ink-2">
            {guide.profile.text(lastProfile(page) !== null)}
          </p>
          <Rss slug={slug} page={page} refused={refusedOf('perfil')} />
        </Step>
      </ol>
    </Section>
  )
}

/** The ZIP of her Letterboxd export. Its button is the guide's one velvet
 * once a ZIP is picked, quiet before (#1282). */
function LetterboxdUpload({
  slug,
  refused,
}: {
  slug: string
  refused?: ImportRefusal
}) {
  const { letterboxd: guide, picker } = COPY
  const [picked, setPicked] = useState(false)
  return (
    <ImportForm
      slug={slug}
      action="arquivo"
      form="letterboxd"
      label={guide.send.title}
      upload
    >
      {(busy) => (
        <>
          <FilePicker
            name="arquivo"
            label={guide.send.file}
            accept=".zip,application/zip"
            extensions={['.zip']}
            wrongType={guide.send.wrongType}
            copy={picker}
            error={refused && COPY.refusals[refused]}
            onPick={(file) => setPicked(file !== null)}
          />
          <Button
            type="submit"
            variant={picked ? 'primary' : 'secondary'}
            className="self-start"
            disabled={busy}
          >
            <BusyLabel
              busy={busy}
              label={guide.send.submit}
              pending={guide.send.busy}
            />
          </Button>
        </>
      )}
    </ImportForm>
  )
}

/** The Trakt ZIP: its steps and its upload, inside the Trakt slip. It
 * posts like the other sites' upload: the server tells Trakt by what the
 * ZIP holds. */
function TraktZip({
  slug,
  refused,
}: {
  slug: string
  refused?: ImportRefusal
}) {
  const { trakt, picker } = COPY
  return (
    <div className="flex flex-col gap-lg">
      <ol className="flex list-decimal flex-col gap-2xs pl-3xl text-evidence">
        {trakt.steps.map((step, index) => (
          <li key={step}>
            {index === 0 ? (
              <AppLink
                href={trakt.href}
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
      <ImportForm
        slug={slug}
        action="arquivo"
        form="trakt-zip"
        label={trakt.file}
        upload
      >
        {(busy) => (
          <>
            <FilePicker
              name="arquivo"
              label={trakt.file}
              accept=".zip,application/zip"
              extensions={['.zip']}
              wrongType={trakt.wrongType}
              copy={picker}
              error={refused && COPY.refusals[refused]}
            />
            <Submit disabled={busy}>
              <BusyLabel
                busy={busy}
                label={trakt.submit}
                pending={trakt.busy}
              />
            </Submit>
          </>
        )}
      </ImportForm>
    </div>
  )
}

/** The IMDb and Simkl files and the TV Time backup: how to get each one,
 * folded, and one upload; the server tells the site by what the file
 * holds (a Trakt ZIP sent here goes in too). */
function OtherSites({
  slug,
  refused,
  guide,
}: {
  slug: string
  refused?: ImportRefusal
  /** The site whose "Como baixar" opens (#1512). */
  guide?: string
}) {
  const { other, picker } = COPY
  return (
    <Section id="outros" title={other.title} lead={other.lead} plain>
      <ServiceGuides open={guide} />
      <ImportForm
        slug={slug}
        action="arquivo"
        form="outro"
        label={other.title}
        upload
      >
        {(busy) => (
          <>
            <FilePicker
              name="arquivo"
              label={other.file}
              accept=".zip,application/zip,.csv,text/csv,.json,application/json"
              extensions={['.zip', '.csv', '.json']}
              wrongType={other.wrongType}
              copy={picker}
              error={refused && COPY.refusals[refused]}
            />
            <Submit disabled={busy}>
              <BusyLabel
                busy={busy}
                label={other.submit}
                pending={other.busy}
              />
            </Submit>
          </>
        )}
      </ImportForm>
    </Section>
  )
}

/** The latest Letterboxd profile she read, `@nome`, if any. */
const lastProfile = (page: PersonImports) =>
  page.imports
    .filter((record) => record.kind === 'letterboxd-rss')
    .map((record) => rssUser(record.original))
    .findLast((user) => user !== null) ?? null

/** The Letterboxd profile's public diary, the way to keep the ZIP's
 * history current. Once a profile was read, one tap reads it again ("Ler
 * agora", with the yes given then); the field for another one, which
 * asks for the yes again, folds under it. The server reads the user out of
 * a name, an @name or the profile's address. Another Pessoa's diary needs
 * her yes; on the Dono's own page there is nothing to ask. */
function Rss({
  slug,
  page,
  refused,
}: {
  slug: string
  page: PersonImportsView
  refused?: ImportRefusal
}) {
  const { rss } = COPY
  const last = lastProfile(page)
  const consent = !page.own && <Consent name={page.name} />
  const field = (
    <ImportForm slug={slug} action="rss" form="perfil" label={rss.title}>
      {(busy) => (
        <>
          <UserField refused={refused} />
          {consent}
          <Submit disabled={busy}>
            <BusyLabel busy={busy} label={rss.submit} pending={rss.busy} />
          </Submit>
        </>
      )}
    </ImportForm>
  )
  if (last === null) return field
  return (
    <div className="flex flex-col gap-md">
      <ImportForm
        slug={slug}
        action="rss"
        form="perfil"
        label={rss.update(last)}
      >
        {(busy) => (
          <>
            <input type="hidden" name="usuario" value={last} />
            <KeptConsent own={page.own} />
            <Submit disabled={busy}>
              <BusyLabel
                busy={busy}
                label={rss.update(last)}
                pending={rss.busy}
              />
            </Submit>
          </>
        )}
      </ImportForm>
      <FoldRow summary={rss.other} open={refused !== undefined}>
        {field}
      </FoldRow>
    </div>
  )
}

/** Another Pessoa's yes to reading her diary. */
function Consent({ name }: { name: string }) {
  return (
    <label className="flex min-h-touch cursor-pointer items-start gap-md rounded-field bg-surface-2 p-lg">
      <input
        type="checkbox"
        name="consentimento"
        value="sim"
        required
        className="mt-0.5 size-5 shrink-0 accent-ink"
      />
      <span>{COPY.rss.consent(name)}</span>
    </label>
  )
}

/** The profile's name, marked with the server's refusal of the last post
 * when it was the profile's. */
function UserField({ refused }: { refused?: ImportRefusal }) {
  const { rss } = COPY
  const id = useId()
  return (
    <div className="flex flex-col gap-xs">
      <FieldLabel label={rss.user} hint={rss.userHint}>
        <input
          type="text"
          name="usuario"
          required
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={refused ? true : undefined}
          aria-describedby={refused ? id : undefined}
          className={FIELD}
        />
      </FieldLabel>
      {refused && (
        <p
          id={id}
          role="alert"
          className="flex items-start gap-2xs text-meta text-ink"
        >
          <Icon name="alert" className="mt-px size-4 shrink-0" />
          {COPY.refusals[refused]}
        </p>
      )}
    </div>
  )
}
