import type { BillboardPerson, FilmDetails as Details } from '@filmes/engine'
import { useId, type ReactNode } from 'react'
import type { FilmSheet as Sheet } from '#/platform/session-votes'
import { BILLBOARD } from './billboard.copy'
import { FilmDetails } from './film-details'
import {
  BillboardEvidence,
  LINK_CHIP,
  LINK_CHIP_FACE,
  Predicted,
} from './billboard-card'
import { IconButton } from './ds/button'
import { Chip } from './kit/chip'
import { FilmCover } from './kit/film-cover'
import { TrailerPlayer } from './kit/trailer-player'
import { SHEET } from './film-sheet.copy'
import { ContentNotesSection } from './content-notes'
import { useContentNotesLoader } from './content-notes-loader'
import { WatchProvidersBlock } from './watch-providers'
import { FilmTitle } from './kit/film-title'
import { TmdbImage } from './kit/tmdb-image'

// A film's full sheet (#377): what the Cartaz's card says of it, over the
// page. The synopsis, the chips, the IMDb with its votes (a link), the
// trailer played in place (#636), the awards and the critics, "Onde
// assistir" (#482), and "Por que" with
// the Nota prevista and the Evidence of whoever looks only: the server
// sends a Presente her own and the Dono everyone's. The swipe's card opens
// it, and so does the ranking step. The Notas de conteúdo (#639) fold in
// when the page gives a loader; what to do with the film (`children`)
// goes at the bottom. A modal dialog where the browser has one: Esc and
// Fechar close it. The link's card brings the Ficha técnica (#573): its
// backdrop heads the sheet, and the Ficha in full density follows the
// synopsis. Catalog facts only, so the link still shows no one's taste.

/** The film as the sheet names it: the link's card has the poster, the
 * titles and the Ficha técnica. */
type Named = {
  /** The Catálogo id, for the Notas de conteúdo (#639). */
  id: string
  title: string
  originalTitle: string | null
  poster: string | null
  details: Details | null
}

export function FilmSheet({
  film,
  sheet,
  people,
  onClose,
  children,
  dark = false,
  unknownTaste,
}: {
  film: Named
  sheet: Sheet | null
  /** Whom the lines name; "Você" is whoever looks. */
  people: readonly BillboardPerson[]
  onClose: () => void
  children?: ReactNode
  /** Dark in both themes, over the swipe's deck (#420). */
  dark?: boolean
  /** A guest's own line when nothing is known of her about the film, in
   * place of "Você: sem fato…", which is jargon to her (#1100). */
  unknownTaste?: string
}) {
  const heading = useId()
  const loadNotes = useContentNotesLoader()
  return (
    <dialog
      ref={(dialog) => {
        if (!dialog || dialog.open) return
        if (typeof dialog.showModal === 'function') dialog.showModal()
        else dialog.open = true
      }}
      aria-labelledby={heading}
      onClose={onClose}
      data-theme={dark ? 'dark' : undefined}
      className="ds-bridge m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain bg-canvas p-0 font-ui text-fg backdrop:bg-scrim"
    >
      <div className="mx-auto flex w-full max-w-[640px] flex-col gap-lg px-2xl pt-lg pb-3xl max-[480px]:px-lg">
        <IconButton
          icon="close"
          label={SHEET.close}
          onClick={onClose}
          className="self-end"
        />
        {film.details?.backdrop && (
          <TmdbImage
            src={film.details.backdrop}
            kind="backdrop"
            sizes="(min-width: 640px) 592px, 100vw"
            load="eager"
            alt=""
            className="aspect-video w-full rounded-panel bg-surface-2 object-cover"
          />
        )}
        <div className="grid grid-cols-[112px_1fr] gap-xl min-[560px]:grid-cols-[160px_1fr]">
          <FilmCover
            poster={film.poster}
            title={film.title}
            sizes="(min-width: 560px) 160px, 112px"
            load="priority"
            className="w-full self-start"
          />
          <div className="flex min-w-0 flex-col gap-sm">
            <FilmTitle
              as="h2"
              id={heading}
              title={film.title}
              original={film.originalTitle}
              titleClassName="font-display text-title text-balance"
            />
            {sheet && <SheetChips sheet={sheet} />}
          </div>
        </div>
        {sheet?.trailer && (
          <TrailerPlayer trailer={sheet.trailer} title={film.title} />
        )}
        {sheet?.synopsis && (
          <p className="max-w-[60ch] text-synopsis text-pretty">
            {sheet.synopsis}
          </p>
        )}
        {film.details && <FilmDetails details={film.details} />}
        {sheet && (sheet.awards || sheet.critics) && (
          <ul className="text-meta text-ink-2">
            {[...(sheet.awards ?? []), ...(sheet.critics ?? [])].map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {loadNotes && <ContentNotesSection film={film.id} load={loadNotes} />}
        <WatchProvidersBlock providers={sheet?.watchProviders} />
        {sheet && (
          <SheetWhy
            film={film.id}
            sheet={sheet}
            people={people}
            unknownTaste={unknownTaste}
          />
        )}
        {children}
      </div>
    </dialog>
  )
}

/** The chips, then the IMDb with its votes, as the Cartaz's card header
 * has them. */
function SheetChips({ sheet }: { sheet: Sheet }) {
  return (
    <div className="flex flex-wrap items-center gap-x-xs">
      {sheet.chips.map((chip) => (
        <Chip key={chip}>{chip}</Chip>
      ))}
      <a
        href={sheet.imdbUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={LINK_CHIP}
      >
        <span className={LINK_CHIP_FACE}>
          {BILLBOARD.card.imdb(sheet.imdbRatingText, sheet.votesText)}
        </span>
      </a>
    </div>
  )
}

/** "Por que": the Nota prevista, the lines and who has no Fato, for the
 * people the server sent. Nothing to say, no block. */
function SheetWhy({
  film,
  sheet,
  people,
  unknownTaste,
}: {
  film: string
  sheet: Sheet
  people: readonly BillboardPerson[]
  unknownTaste: string | undefined
}) {
  const known = new Map(people.map((p) => [p.slug, p]))
  const all = sheet.withoutFact.flatMap((slug) => known.get(slug) ?? [])
  const own = unknownTaste !== undefined && all.some((p) => p.owner)
  const without = own ? all.filter((p) => !p.owner) : all
  if (
    sheet.lines.length === 0 &&
    all.length === 0 &&
    sheet.predictedRatings.length === 0 &&
    !sheet.cautiousBetReason
  )
    return null
  return (
    <div className="flex flex-col gap-sm border-t border-dashed border-rule pt-lg">
      <p className="text-overline text-fg-2">
        {people.length === 1 ? SHEET.whyYou : BILLBOARD.card.why}
      </p>
      <Predicted ratings={sheet.predictedRatings} people={people} film={film} />
      <ul aria-label={SHEET.why} className="flex flex-col gap-2.25">
        {sheet.cautiousBetReason && (
          <li className="text-evidence text-ink-2">
            {sheet.cautiousBetReason}
          </li>
        )}
        {sheet.lines.map((line) => (
          <BillboardEvidence
            key={`${line.people.join(' ')}:${line.text}`}
            line={line}
            people={known}
          />
        ))}
        {own && <li className="text-evidence text-ink-2">{unknownTaste}</li>}
        {without.length > 0 && (
          <li className="text-evidence text-ink-2">
            {BILLBOARD.card.withoutFact(BILLBOARD.names(without))}
          </li>
        )}
      </ul>
    </div>
  )
}
