import type { BillboardReaction } from '@filmes/engine'
import { feedbackPath, sessionPath } from '#/content/paths'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Icon as DsIcon } from './ds/icons'
import { HOME } from './session-actions'
import { ReactionLine } from './reaction-line'
import { RowCover } from './row-cover'

/** The fields shown in the latest session card. */
type LatestSession = {
  id: string
  date: string
  request: string | null
  attendees: readonly { person: string; name: string }[]
  recommendation: readonly { id: string; title: string }[]
  open: boolean
  chosen: { id: string; title: string | null } | null
  constraints: readonly string[]
}

/** Nova Sessão filled as Sessão `id` was asked. */
const repeatPath = (id: string) =>
  `/sessoes/nova?${new URLSearchParams({ repetir: id })}`

/** One film of the Sessão: its cover, its number and title, leading to
 * its card in the Cartaz. */
function SessionFilm({
  film,
  n,
  session,
  cover,
}: {
  film: LatestSession['recommendation'][number]
  n: number
  session: string
  cover: string | null
}) {
  return (
    <li className="not-first:border-t not-first:border-line">
      <AppLink
        href={`${sessionPath(session)}#filme-${film.id}`}
        className="flex min-h-14 items-center gap-3 px-3 py-1.5 text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
      >
        <RowCover src={cover} />
        <span className="w-5 shrink-0 text-center text-control-s text-fg-2 tabular-nums">
          {n}
        </span>
        <span className="min-w-0 flex-1 truncate text-title-s font-stretch-semi-condensed">
          {film.title}
        </span>
        <DsIcon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
      </AppLink>
    </li>
  )
}

type LatestProps = {
  who: string[]
  session: LatestSession
  person: string
  today?: string | null
  covers?: Readonly<Record<string, string | null>>
  /** "Como foi?" already asks for its Feedback above (#546). */
  asked?: boolean
  /** The counted Sessão's chosen film, each Presente's Nota prevista
   * beside what she gave (#1459). */
  reactions?: readonly BillboardReaction[]
}

/** The latest Sessão: its day and who was there (a link to the Sessão),
 * the request, its films, each a link to its card. On the night it was
 * made, the Cartaz and the Feedback; from the next day, while the
 * Feedback is open, a box asking for it. Once counted, the card of
 * tonight's with what they saw and how it went (#1459). Last, the same
 * request again. */
export function Latest({
  session: s,
  person,
  today = null,
  covers = {},
  asked = false,
  reactions = [],
  who,
}: LatestProps) {
  if (!s.open)
    return (
      <section aria-labelledby="ultima-sessao" className="flex flex-col gap-3">
        <ToldSession
          who={who}
          session={s}
          person={person}
          today={today}
          cover={s.chosen ? (covers[s.chosen.id] ?? null) : null}
          reactions={reactions}
        />
        <LatestAgain session={s} who={who} />
      </section>
    )
  return (
    <OpenSession
      session={s}
      today={today}
      covers={covers}
      asked={asked}
      who={who}
    />
  )
}

function OpenSession({
  session: s,
  today = null,
  covers = {},
  asked,
  who,
}: Pick<LatestProps, 'session' | 'today' | 'covers' | 'asked' | 'who'>) {
  const { latest } = HOME
  const tonight = today !== null && s.date === today
  return (
    <section aria-labelledby="ultima-sessao" className="flex flex-col gap-3">
      <AppLink
        href={sessionPath(s.id)}
        className="flex min-h-11 flex-col justify-center rounded-sm text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      >
        <h2 id="ultima-sessao" className="text-title-m">
          {tonight ? latest.tonight : latest.title}
        </h2>
        <span className="text-caption text-fg-2">
          {latest.when(s.date, today, who)}
        </span>
      </AppLink>
      {s.request && (
        <p className="text-body-m text-pretty text-fg-2">{s.request}</p>
      )}
      {s.recommendation.length > 0 && (
        <ol
          aria-label={latest.films}
          className="overflow-hidden rounded-md border border-line bg-raised"
        >
          {s.recommendation.map((film, i) => (
            <SessionFilm
              key={film.id}
              film={film}
              n={i + 1}
              session={s.id}
              cover={covers[film.id] ?? null}
            />
          ))}
        </ol>
      )}
      {!asked && <LatestNext session={s} tonight={tonight} />}
      <LatestAgain session={s} who={who} />
    </section>
  )
}

/** A counted Sessão in the card of tonight's (#1417, #1459): the day and
 * who, the film they saw with its cover, each Presente's line ("Você:
 * previsto ★ 4 · deu ★ 3", as the Cartaz says it) and the way to the
 * Sessão, an outline: the screen's velvet is "Pedir filme". */
function ToldSession({
  who,
  session: s,
  person,
  today,
  cover,
  reactions,
}: {
  session: LatestSession
  person: string
  today: string | null
  who: string[]
  cover: string | null
  reactions: readonly BillboardReaction[]
}) {
  const { latest } = HOME
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4">
      <div className="flex flex-col">
        <h2 id="ultima-sessao" className="text-title-m">
          {latest.title}
        </h2>
        <span className="text-caption text-fg-2">
          {latest.when(s.date, today, who)}
        </span>
      </div>
      {s.chosen ? (
        <div className="flex items-start gap-3">
          <RowCover src={cover} large />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-title-s text-pretty font-stretch-semi-condensed">
              {latest.chosen(s.chosen.title)}
            </p>
            <ReactionLines session={s} person={person} reactions={reactions} />
          </div>
        </div>
      ) : (
        <p className="text-body-m text-fg-2">{latest.nothing}</p>
      )}
      <AppLink
        href={sessionPath(s.id)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {latest.see}
      </AppLink>
    </div>
  )
}

/** Each Presente's line on the chosen film, the viewer as "Você". */
function ReactionLines({
  session: s,
  person,
  reactions,
}: {
  session: LatestSession
  person: string
  reactions: readonly BillboardReaction[]
}) {
  if (reactions.length === 0) return null
  const names = new Map(s.attendees.map((a) => [a.person, a.name]))
  return (
    <ul
      aria-label={HOME.latest.reactions}
      className="flex flex-col gap-0.5 text-body-m text-pretty text-fg-2 tabular-nums"
    >
      {reactions.map((r) => (
        <li key={r.person}>
          <ReactionLine
            name={
              r.person === person
                ? HOME.latest.you
                : (names.get(r.person) ?? r.person)
            }
            reaction={r}
          />
        </li>
      ))}
    </ul>
  )
}

/** What comes next for the open latest Sessão: on its night, the way
 * back to it, with no Feedback yet ("para contar" starts the next day,
 * #936; #1365); from the next day, a box asking for the Feedback. */
function LatestNext({
  session: s,
  tonight,
}: {
  session: LatestSession
  tonight: boolean
}) {
  const { latest } = HOME
  if (tonight)
    return (
      <AppLink
        href={sessionPath(s.id)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {latest.back}
      </AppLink>
    )
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-line bg-raised p-4">
      <p className="text-title-s">{latest.open}</p>
      <p className="text-body-m text-pretty text-fg-2">{latest.openText}</p>
      <AppLink
        href={feedbackPath(s.id)}
        className={buttonClass({ variant: 'secondary', className: 'mt-1' })}
      >
        {latest.feedback}
      </AppLink>
    </div>
  )
}

/** The same request again. */
function LatestAgain({
  session: s,
  who,
}: {
  session: LatestSession
  who: string[]
}) {
  const { latest } = HOME
  return (
    <AppLink
      href={repeatPath(s.id)}
      className="flex min-h-11 items-center gap-2 rounded-sm text-body-m text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span className="min-w-0 flex-1">
        <span className="text-control-m text-brand-ink">{latest.again}</span>{' '}
        <span className="text-fg-2">
          {latest.againWhat(who, s.constraints)}
        </span>
      </span>
      <DsIcon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
    </AppLink>
  )
}
