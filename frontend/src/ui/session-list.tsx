import { ASK_FILM } from '@filmes/finder/ask-words'
import {
  SESSION_LIST,
  toTell,
  type SessionRow,
} from '@filmes/finder/session-list'
import {
  feedbackPath,
  groupStatsPath,
  PENDING_FEEDBACK_PATH,
  sessionPath,
  SESSIONS_PATH,
} from '#/content/paths'
import { Attendees } from './attendee-stars'
import { AppLink } from './ds/button'
import { Icon } from './ds/icons'
import { Alert, Notice } from './ds/notice'
import { PAGE_TITLE } from './ds/page-title'
import { Poster } from './ds/poster'
import { buttonVariants } from './session-actions'
import { NewSessionLink, SessionFrame } from './session-frame'

// `/sessoes` (#2981, map #2937 D30), the list the phone and the TV draw from the same rows
// (`packages/finder/session-list.ts`): each row leads with its posters, and one notice counts the ones to tell.

/** The site's own words of the list. */
const LIST = {
  create: ASK_FILM.title,
  /** Her Sessions' Estatísticas (#623). */
  stats: 'Estatísticas',
  /** After Excluir (#936). */
  deleted: 'Sessão excluída.',
  emptyLead:
    'Uma Sessão é uma noite de filme, série ou anime: você diz quem vai assistir, e a prateleira traz os títulos com o porquê de cada um.',
  allToldLead: 'Depois de assistir, conte aqui como foi.',
}

/** The posters a row leads with, one size whatever their number. */
function RowPosters({ films }: { films: SessionRow['films'] }) {
  return (
    <div className="flex shrink-0 gap-1">
      {films.map(({ id, title, poster, progress }) => (
        <Poster
          key={id}
          src={poster}
          title={title}
          fraction={progress}
          sizes="56px"
          className="w-14 rounded-xs"
        />
      ))}
      {/* They saw nothing: the slot, so the words line up. */}
      {films.length === 0 && (
        <div className="aspect-[2/3] w-14 rounded-xs bg-sunken" />
      )}
    </div>
  )
}

/** A Sessão, the whole card a link: to its page or, among the ones to
 * tell, straight to Contar como foi. */
function Row({ row, telling }: { row: SessionRow; telling: boolean }) {
  return (
    <li className="flex">
      <AppLink
        href={telling ? feedbackPath(row.id) : sessionPath(row.id)}
        className="flex w-full items-start gap-3 rounded-md border border-line bg-raised p-3 text-fg no-underline hover:border-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      >
        <RowPosters films={row.films} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="text-title-s text-pretty">
            {SESSION_LIST.headline(row)}
          </h2>
          <p className="text-caption text-fg-2">
            {SESSION_LIST.caption(row, telling)}
          </p>
          {SESSION_LIST.listsPeople(row) && <Attendees people={row.people} />}
          {/* The posters say them to the eye. */}
          {!row.chosen && row.films.length > 0 && (
            <p className="sr-only">
              {row.films.map((film) => film.title).join(', ')}
            </p>
          )}
          {row.more && (
            <p className="text-caption text-fg-2">
              {SESSION_LIST.more(row.more)}
            </p>
          )}
        </div>
      </AppLink>
    </li>
  )
}

/** How many Sessões wait to be told, and the way to them. */
function ToTellNotice({ count }: { count: number }) {
  const words = SESSION_LIST.notice(count)
  return (
    words && (
      <AppLink
        href={PENDING_FEEDBACK_PATH}
        className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-line bg-brand-tint px-4 text-control-s text-fg no-underline hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      >
        {words}
        <Icon name="chevronRight" size={20} className="shrink-0" />
      </AppLink>
    )
  )
}

/** No Session, or none to tell (#272): what a Session is and the way to
 * one, or what goes here once a film was seen. */
function EmptyList({ pendingOnly }: { pendingOnly: boolean }) {
  return (
    <section className="flex flex-col items-start gap-3">
      <h2 className="text-title-m">
        {pendingOnly ? SESSION_LIST.allTold : SESSION_LIST.empty}
      </h2>
      <p className="max-w-[60ch] text-fg-2">
        {pendingOnly ? LIST.allToldLead : LIST.emptyLead}
      </p>
      {!pendingOnly && <NewSessionLink>{LIST.create}</NewSessionLink>}
    </section>
  )
}

/** The title and the page's actions: one velvet button (#272), which the
 * empty list has below. */
function Head({ viewer }: { viewer?: string }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className={PAGE_TITLE}>{SESSION_LIST.title}</h1>
      {viewer !== undefined && (
        <div className="flex flex-wrap items-center gap-2">
          <AppLink
            href={groupStatsPath([viewer])}
            className={buttonVariants({ variant: 'option' })}
          >
            {LIST.stats}
          </AppLink>
          <NewSessionLink>{LIST.create}</NewSessionLink>
        </div>
      )}
    </header>
  )
}

/** Every Sessão or, from the notice, the ones still to tell. */
export function SessionList({
  sessions,
  pendingOnly = false,
  viewer,
  deleted = false,
}: {
  sessions: SessionRow[] | null
  pendingOnly?: boolean
  /** A Session was just deleted (#936). */
  deleted?: boolean
  /** The Dono looking: the list links to the Estatísticas of her Sessions (#623). */
  viewer: string
}) {
  const some = sessions !== null && sessions.length > 0
  return (
    // A tab's own page has no way back, as in the other tabs (#2832).
    <SessionFrame
      wide
      {...(pendingOnly && { back: SESSION_LIST.title, backTo: SESSIONS_PATH })}
    >
      {pendingOnly ? (
        <h1 className={PAGE_TITLE}>{SESSION_LIST.toTell}</h1>
      ) : (
        <Head viewer={some ? viewer : undefined} />
      )}
      {deleted && <Notice tone="ok">{LIST.deleted}</Notice>}
      {!pendingOnly && some && <ToTellNotice count={toTell(sessions).length} />}
      {sessions === null && <Alert>{SESSION_LIST.unavailable}</Alert>}
      {sessions?.length === 0 && <EmptyList pendingOnly={pendingOnly} />}
      {some && (
        <ul
          aria-label={pendingOnly ? SESSION_LIST.toTell : SESSION_LIST.title}
          className="grid gap-3 min-[900px]:grid-cols-2 min-[1360px]:grid-cols-3"
        >
          {sessions.map((row) => (
            <Row key={row.id} row={row} telling={pendingOnly} />
          ))}
        </ul>
      )}
    </SessionFrame>
  )
}
