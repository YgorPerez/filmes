import type { ReactNode } from 'react'
import {
  imdbCsvPath,
  letterboxdCsvPath,
  letterboxdListCsvPath,
  letterboxdWatchlistCsvPath,
} from '#/content/paths'
import { TRAKT_PATH } from '#/content/trakt-form'
import { buttonClass } from './ds/button-class'
import { IMPORT_EXPORT as COPY } from './import-export.copy'
import { BusyLabel } from './kit/busy-label'
import { PostForm } from './kit/post-form'
import { RowArrow } from './kit/row-arrow'
import { Submit } from './person-parts'

/** One of her Listas, as the export part names it. */
export type ExportList = { id: string; title: string; films: number }

/** The export half of an app's card on Importar e exportar (#1301): under
 * the import, apart by a dashed rule, its own heading. */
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
      className="flex flex-col gap-lg border-t border-dashed border-rule pt-xl"
    >
      <div className="flex flex-col gap-xs">
        <h3 id={id} className="font-display text-step-title">
          {COPY.title(app)}
        </h3>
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
    <li className="flex flex-col gap-sm py-lg first:pt-0 last:pb-0 [&+li]:border-t [&+li]:border-dashed [&+li]:border-rule">
      <p className="text-evidence">
        <span className="font-display text-step-title-small">{name}</span>
        {': '}
        <span className="text-ink-2">{what}</span>
      </p>
      <a
        href={href}
        aria-label={label}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {download}
      </a>
      <p className="text-meta text-ink-2">
        {stepHref === undefined ? (
          step
        ) : (
          <a href={stepHref} target="_blank" rel="noreferrer" className={LINK}>
            {step}
          </a>
        )}
      </p>
    </li>
  )
}

/** Letterboxd's files (#1301): the diary (Notas and Já vistos), the
 * watchlist and, on her own page, each of her Listas, each with the step on
 * letterboxd.com. */
export function LetterboxdExport({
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
export function TraktSend({
  slug,
  connected,
}: {
  slug: string
  connected: boolean
}) {
  const { trakt } = COPY
  return (
    <ExportPart id="exportar-trakt" app="Trakt" lead={trakt.lead}>
      {connected ? (
        <PostForm
          action={`/importar/${encodeURIComponent(slug)}/acao?de=trakt`}
          label={trakt.submit}
          className="flex flex-col gap-md"
        >
          {(busy) => (
            <>
              <input type="hidden" name="acao" value="trakt-enviar" />
              <Submit disabled={busy}>
                <BusyLabel
                  busy={busy}
                  label={trakt.submit}
                  pending={trakt.busy}
                />
              </Submit>
            </>
          )}
        </PostForm>
      ) : (
        // The line and, next to it, the way to do what it asks (#1363).
        <div className="flex flex-col gap-md">
          <p className="text-evidence text-ink-2">{trakt.connect}</p>
          <a
            href={TRAKT_PATH}
            aria-label={trakt.connectLabel}
            className={buttonClass({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            {trakt.connectLink}
            <RowArrow />
          </a>
        </div>
      )}
    </ExportPart>
  )
}

/** The Notas as the IMDb CSV, which Simkl and MovieLens read (#1301). */
export function ImdbExport({ slug }: { slug: string }) {
  const { imdb } = COPY
  return (
    <ExportPart id="exportar-imdb" app={imdb.app} lead={imdb.lead}>
      <a
        href={imdbCsvPath(slug)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {imdb.download}
      </a>
      <ol className="flex list-decimal flex-col gap-2xs pl-3xl text-evidence">
        {imdb.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </ExportPart>
  )
}
