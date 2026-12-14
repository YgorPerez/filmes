import { importActionSubmit } from '#/content/imports-mutations'
import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import type { ImportRefusal } from '#/content/import-action'
import {
  imdbCsvPath,
  importsPath,
  letterboxdCsvPath,
  letterboxdListCsvPath,
  letterboxdWatchlistCsvPath,
} from '#/content/paths'
import { TRAKT_PATH } from '#/content/trakt-form'
import { buttonClass } from './ds/button-class'
import { Notice } from './ds/notice'
import { Screen } from './ds/screen'
import { PERSON_IMPORTS } from './imports.copy'
import type { ImportDoneView, PersonImportsView } from './person-imports'
import { IMPORT_EXPORT as COPY } from './import-export.copy'
import { BusyLabel } from './ds/busy-label'
import { ValidatedForm } from './post-form'
import { RowArrow } from './ds/row-arrow'
import { Alert, Submit } from './person-parts'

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
          {COPY.title(app)}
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
  const { letterboxd } = COPY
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
  const { trakt } = COPY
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
  const { imdb } = COPY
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
      title={COPY.screen.title(name, own)}
      lead={known ? COPY.screen.lead(name, own) : undefined}
      back={{ href: importsPath(slug, own), label: COPY.screen.back }}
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
