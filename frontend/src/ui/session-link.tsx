import type { ReactNode } from 'react'
import type { LinkPerson, SessionLinkView } from '#/platform/session-link'
import { sessionDay, weekdayDate } from './dates'
import { buttonVariants } from './session-actions'
import { AgeRating } from './age-rating'
import { fichaRating } from './ficha-rating'
import { Chip } from './kit/chip'
import { KitIcon as Icon } from './kit/icon'
import { Avatar } from './kit/person'
import { ShelfLabel } from './session-marks'
import { joinDurations } from './billboard-request'
import { FilmCover } from './session-marks'
import { AppPickSeal } from './session-marks'
import { APP_PICK } from './session-marks.copy'
import { NOMINATE } from './nominate.copy'
import { PARTICIPATION } from './session-link.copy'
import { sessionPath } from '#/content/session-paths'
import { SessionAllYes } from './session-all-yes'
import { SessionTonight } from './session-tonight'
import { TONIGHT } from './session-tonight.copy'
import { VOTES } from './session-votes.copy'

// The Presente's side of the Link da Sessão (#180, #275): the first screen
// anyone outside the house sees. It lives in the same Locadora as the
// Dono's Cartaz: each film on its tape, the night's request on the shelf
// label, each Presente in her colour with her initial. No Evidence, Fato or
// Nota prevista reaches it.

type Film = SessionLinkView['films'][number]

/** "2021 · 1h44 · Drama": the chips of a film's card. */
function FilmFacts({ film }: { film: Film }) {
  const { card } = film
  if (!card) return null
  const rating = fichaRating(card.details)
  const chips = [
    ...(card.year ? [String(card.year)] : []),
    ...(card.duration ? [card.duration] : []),
    ...card.genres.slice(0, 2),
  ]
  return (
    <p className="flex flex-wrap items-center gap-xs">
      {chips.map((chip) => (
        <Chip key={chip}>{chip}</Chip>
      ))}
      {card.imdbRating && (
        <Chip>{PARTICIPATION.imdb(card.imdbRating, card.votesText)}</Chip>
      )}
      {/* The ClassInd badge, else another country's converted (#1222):
          a parent on the link sees the age without opening the film. */}
      {rating && <AgeRating rating={rating} />}
    </p>
  )
}

/** The link that leads nowhere: a broken or foreign link, or a Session
 * that already closed (with the film the night ended with), each with
 * what to do next. */
export function LinkUnavailable({
  closed,
}: {
  /** Null for a broken link; for a closed Session, the chosen film's
   * title, or null when the Feedback named none. */
  closed: { chosen: string | null } | 'deleted' | null
}) {
  const { unavailable } = PARTICIPATION
  return (
    <div className="flex flex-col gap-sm">
      <h1 className="text-display font-stretch-condensed text-balance">
        {closed === 'deleted'
          ? unavailable.deleted
          : closed
            ? unavailable.closed
            : unavailable.broken}
      </h1>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {closed === 'deleted'
          ? unavailable.deletedLead
          : closed
            ? unavailable.closedLead(closed.chosen)
            : unavailable.brokenLead}
      </p>
    </div>
  )
}

/** The link's first screen: who sent it and for when, the Presentes in
 * their colours, and "Quem é você?" with each guest's name. The Dono who
 * opened the Session votes on her own Cartaz, so her name is left out
 * (a guest could take it by mistake, with no login); only a Session with
 * no one else lists her, marked. */
export function LinkPicker({
  view,
  hrefFor,
  unknown = false,
}: {
  view: SessionLinkView
  /** Where a name leads: the page the link asked for, as that Presente. */
  hrefFor: (person: string) => string
  /** The link named a Presente who is not in the Session. */
  unknown?: boolean
}) {
  const guests = view.attendees.filter((person) => !person.owner)
  const names = guests.length > 0 ? guests : view.attendees
  return (
    <div className="flex flex-col gap-xl">
      <p className="text-fg-2">
        {PARTICIPATION.invited(view.owner, sessionDay(view.date))}
      </p>
      <h1 className="text-display font-stretch-condensed text-balance">
        {PARTICIPATION.pick}
      </h1>
      {unknown && (
        <p className="text-fg" role="status">
          {PARTICIPATION.unknownPerson}
        </p>
      )}
      <ul className="flex flex-col gap-sm">
        {names.map((person) => (
          <li key={person.person}>
            <a
              href={hrefFor(person.person)}
              data-route
              className={buttonVariants({
                variant: 'option',
                className: 'min-h-[56px] w-full justify-start gap-md',
              })}
            >
              <span aria-hidden="true">
                <Avatar person={person} named />
              </span>
              {person.name}
              {person.owner && (
                <span className="text-caption text-fg-2">
                  {` · ${PARTICIPATION.opened}`}
                </span>
              )}
            </a>
          </li>
        ))}
      </ul>
      <p className="max-w-[60ch] text-caption text-fg-2">
        {PARTICIPATION.noLogin}
      </p>
    </div>
  )
}

/** Above every page once a Presente is chosen: her colour and name, at
 * body weight so the page's title leads, and the way back to the names;
 * for the opener, who came by her login and is no name there, the way
 * back to her Cartaz (#376). */
export function LinkHeader({
  person,
  notYou,
  cartaz,
}: {
  person: LinkPerson
  notYou: string
  cartaz: string
}) {
  return (
    <header className="flex flex-wrap items-center gap-sm border-b border-line pb-md">
      <span aria-hidden="true">
        <Avatar person={person} named />
      </span>
      <p>
        {`${PARTICIPATION.as} `}
        <strong className="">{person.name}</strong>
      </p>
      <a
        href={person.owner ? cartaz : notYou}
        className={buttonVariants({
          variant: 'link',
          className: 'ml-auto min-h-touch',
        })}
      >
        {person.owner ? PARTICIPATION.toCartaz : PARTICIPATION.notYou}
      </a>
    </header>
  )
}

/** The legend, one line (#1100): Sim, Não, ou Já vi (gostei / não
 * gostei), each word in bold after a filled dot of its button's colour and
 * glyph: the heart only for Sim, the eye with a check for Vi e gostei, so
 * no one reads it as a like. The dot is a shape the buttons never take: an
 * outlined pill here read as a button to tap (pass 4 F2). Where there is
 * room (`consequence`), what a não does follows on its own line. */
export function VoteRule({ consequence = false }: { consequence?: boolean }) {
  const { rule } = VOTES
  return (
    <>
      <p className="max-w-[60ch] text-pretty">
        <RuleTerm icon="heart" look={RULE_LOOK.yes} word={rule.yes} />,{' '}
        <RuleTerm icon="close" look={RULE_LOOK.no} word={rule.no} />, {rule.or}{' '}
        <span className="font-bold whitespace-nowrap">{rule.seen}</span>{' '}
        <span className="whitespace-nowrap">
          (
          <RuleTerm icon="eyeCheck" look={RULE_LOOK.seen} word={rule.like} />
        </span>{' '}
        /{' '}
        <span className="whitespace-nowrap">
          <RuleTerm
            icon="thumbsDown"
            look={RULE_LOOK.seen}
            word={rule.dislike}
          />
          )
        </span>
      </p>
      {consequence && <p className="text-fg-2">{rule.noDoes}</p>}
    </>
  )
}

/** The dots' fills: não in the brand's ink with a rim (on the light page
 * the tint alone was a pink dot on pink, #1037), sim the brand itself (the
 * sunken dot left the heart pale on pale, #1100), and the "vi" as the JÁ
 * VI stamp: yellow is only NOVO (DESIGN.md). */
const RULE_LOOK = {
  no: 'border border-brand bg-brand-tint text-brand-ink',
  yes: 'bg-brand text-on-brand',
  seen: 'border border-fg bg-raised text-fg',
} as const

function RuleTerm({
  icon,
  look,
  word,
}: {
  icon: 'heart' | 'close' | 'eyeCheck' | 'thumbsDown'
  look: string
  word: string
}) {
  return (
    <span className="inline-flex items-baseline gap-1 font-bold whitespace-nowrap">
      <span
        aria-hidden="true"
        className={`inline-flex size-[18px] shrink-0 items-center justify-center self-center rounded-full ${look}`}
      >
        <Icon name={icon} className="size-[12px]" />
      </span>
      {word}
    </span>
  )
}

/** One row of the night's list. `arrived` marks a film she has not voted
 * on while she voted the rest: it came in after her Votos. */
/** The Sessão's films, one row each, and the Presentes who left (`left`).
 * `arrived`: some film already has her vote. */
export function LinkFilmList({
  films,
  left,
  arrived,
  labelledBy,
}: Pick<SessionLinkView, 'films' | 'left'> & {
  arrived: boolean
  labelledBy?: string
}) {
  return (
    <>
      <ol
        aria-labelledby={labelledBy}
        className="rounded-md border border-line bg-raised px-md"
      >
        {films.map((film, i) => (
          <LinkFilmRow
            key={film.id}
            film={film}
            first={i === 0}
            arrived={arrived}
          />
        ))}
      </ol>
      {left.no.length > 0 && (
        <p className="text-caption text-fg-2">
          {PARTICIPATION.leftNo(left.no)}
        </p>
      )}
      {left.seen.length > 0 && (
        <p className="text-caption text-fg-2">
          {PARTICIPATION.leftSeen(left.seen)}
        </p>
      )}
    </>
  )
}

function LinkFilmRow({
  film,
  first,
  arrived = false,
}: {
  film: Film
  first: boolean
  arrived?: boolean
}) {
  return (
    <li className="grid grid-cols-[64px_1fr] items-start gap-md border-b border-line py-md last:border-b-0">
      <div className="relative">
        <FilmCover
          poster={film.card?.poster ?? null}
          title={film.title}
          sizes="64px"
          load={first ? 'priority' : 'lazy'}
          className="w-full"
        />
      </div>
      <div className="flex min-w-0 flex-col gap-xs">
        {film.appPick && <AppPickSeal className="self-start" />}
        <p className="text-title-s text-balance">
          <span className="text-fg-2 tabular-nums">{`${film.position}. `}</span>
          {film.title}
        </p>
        <FilmFacts film={film} />
        {film.appPick && (
          <p className="text-caption text-fg-2">{APP_PICK.hint}</p>
        )}
        {film.nomination && (
          <p className="text-caption text-fg">
            {NOMINATE.by(film.nomination.by)}
          </p>
        )}
        {film.mine ? (
          <p className="text-caption text-fg-2">
            {PARTICIPATION.mine(film.mine)}
          </p>
        ) : (
          // Her own Indicação came in after her Votos too, but she knows
          // it (#935).
          arrived &&
          !film.nomination?.yours && (
            <p className="text-caption font-bold text-fg">
              {PARTICIPATION.arrived}
            </p>
          )
        )}
      </div>
    </li>
  )
}

/** Confirmar on the link: for the Dono who opened the Session, logged
 * in. */
const linkConfirm = (view: SessionLinkView) =>
  view.selected?.owner ? { action: `${sessionPath(view.session)}/hoje` } : null

/** What the link says in Confirmar's place: a Dona who did not open the
 * Session confirms on the Cartaz; anyone else reads the opener's name
 * (#1238). */
function Instead({ view }: { view: SessionLinkView }) {
  if (view.selected?.dono)
    return (
      <a
        href={sessionPath(view.session)}
        className={buttonVariants({ variant: 'option' })}
      >
        {TONIGHT.confirmOnCartaz}
      </a>
    )
  return <p className="text-fg-2">{TONIGHT.ownerConfirms(view.owner)}</p>
}

/** Todos toparam (#647) and Hoje é este on the link: one card when they
 * name the same film (#1036). */
function LinkTonight({ view }: { view: SessionLinkView }) {
  const film = view.films.find((f) => f.id === view.allYes?.[0])
  const tonight = view.tonight
  const allYes = film !== undefined && !tonight?.confirmed
  const same = allYes && tonight?.film === film.id
  return (
    <>
      {allYes && !same && (
        <SessionAllYes
          film={film.id}
          title={film.title}
          confirm={linkConfirm(view)}
          instead={<Instead view={view} />}
        />
      )}
      {tonight && (
        <SessionTonight
          tonight={tonight}
          shown
          allYes={same}
          first={view.films[0]?.id === tonight.film}
          confirm={same ? linkConfirm(view) : null}
          instead={<Instead view={view} />}
        />
      )}
    </>
  )
}

/** The chosen Presente's home on the link: the night's shelf label, the
 * films in order with their tapes, Votar as the one orange button (or the
 * way back to her Votos), and the questions in a quiet block after. */
export function LinkFilms({
  view,
  vote,
  questions,
  seenCheck,
}: {
  view: SessionLinkView
  /** The deck's address; `revote` is the deck over every film. */
  vote: { deck: string; revote: string }
  /** The Perguntas par a par's address. */
  questions: string
  /** Quem já viu?, folded above the films (#543, #967): what she marks
   * there leaves the list before she votes. */
  seenCheck?: ReactNode
}) {
  const { films } = view
  const unvoted = awaitingVote(films)
  // Her Votos are in once any film has one (#939).
  const done = films.some((f) => f.mine !== null)
  return (
    <section
      aria-labelledby="filmes-da-sessao"
      className="group/link flex flex-col gap-lg"
    >
      <LinkFilmsHead view={view} />
      <LinkTonight view={view} />
      {seenCheck}
      {films.length === 0 ? (
        <p>{PARTICIPATION.empty}</p>
      ) : (
        <>
          <LinkFilmList
            films={films}
            left={view.left}
            arrived={done}
            labelledBy="filmes-da-sessao"
          />
          {/* Hoje é este closed the Votos (#398). */}
          {!view.tonight?.confirmed && (
            <VoteCall
              view={view}
              vote={vote}
              questions={questions}
              unvoted={done ? unvoted : null}
            />
          )}
        </>
      )}
      {!done && view.questions > 0 && (
        <QuestionsInvite
          owner={view.owner}
          dona={view.selected?.dono === true}
          href={questions}
        />
      )}
    </section>
  )
}

/** The link's date and shelf over its title, and the lead once it has
 * films. */
function LinkFilmsHead({ view }: { view: SessionLinkView }) {
  return (
    <>
      {/* The Cartaz's words for the request (#939). */}
      <ShelfLabel
        items={[weekdayDate(view.date), ...joinDurations(view.shelf)]}
      />
      <div className="flex flex-col gap-xs">
        <h1
          id="filmes-da-sessao"
          className="text-display font-stretch-condensed text-balance"
        >
          {PARTICIPATION.films}
        </h1>
        {view.films.length > 0 && (
          <p className="max-w-[60ch] text-pretty text-fg-2">
            {view.selected?.child
              ? PARTICIPATION.childLead(view.films.length)
              : PARTICIPATION.lead(view.films.length, view.nominated)}
          </p>
        )}
      </div>
    </>
  )
}

/** How many films still wait for her Voto: her own Indicação does not,
 * it counts as her sim (#967). */
const awaitingVote = (films: readonly Pick<Film, 'mine' | 'nomination'>[]) =>
  films.filter((f) => f.mine === null && !f.nomination?.yours).length

/** Under the films: the call to vote until her first Votos; after them
 * she is done, and films that came in later are an optional extra, not a
 * new to-do (#939). */
function VoteCall({
  view,
  vote,
  questions,
  unvoted,
}: {
  view: SessionLinkView
  vote: { deck: string; revote: string }
  questions: string
  /** Films still waiting for her Voto, or null before her first. */
  unvoted: number | null
}) {
  if (unvoted === null) return <VoteInvite deck={vote.deck} />
  return (
    <div className="flex flex-col gap-sm">
      <p className="font-bold">{PARTICIPATION.voted}</p>
      {unvoted > 0 && <ArrivedLater unvoted={unvoted} deck={vote.deck} />}
      <VotedActions
        owner={view.owner}
        dona={view.selected?.dono === true}
        questions={view.questions > 0 ? questions : null}
        revote={vote.revote}
      />
    </div>
  )
}

/** Films that came in after her Votos: a quiet line and a link, which
 * she may skip. */
export function ArrivedLater({
  unvoted,
  deck,
}: {
  unvoted: number
  deck: string
}) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-md text-fg-2">
      {PARTICIPATION.arrivedLead(unvoted)}
      <a
        href={deck}
        className={buttonVariants({
          variant: 'link',
          className: 'min-h-touch',
        })}
      >
        {PARTICIPATION.voteNew(unvoted)}
      </a>
    </p>
  )
}

/** The call to vote before her first Votos. */
function VoteInvite({ deck }: { deck: string }) {
  // The button sticks to the screen's foot while the list scrolls by: on
  // a phone, five films push it out of sight (round 3 of #420). It is the
  // section's own child, so it sticks over the whole list. While her Quem
  // já viu? is open, its own "Pronto" bar holds the foot (#1226).
  return (
    <>
      <VoteRule consequence />
      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-md bg-canvas px-4 pt-sm pb-tab-safe group-has-[details[open]_[data-seen-bar]]/link:static">
        <a href={deck} className={buttonVariants()}>
          {PARTICIPATION.vote}
        </a>
      </div>
    </>
  )
}

/** With every film voted, on the film list and on the deck's page alike
 * (pass 5 F2): Mudar votos, then the Perguntas par a par as a quiet link,
 * when some are left, with who sees the answers. She is done, so no velvet
 * calls her to more (The One Velvet Rule, #1214). */
export function VotedActions({
  owner,
  dona = false,
  questions,
  revote,
}: {
  owner: string | null
  /** She is a Dona: she decides herself whether her answers become taste. */
  dona?: boolean
  /** The Perguntas par a par's address, when some are left for her. */
  questions: string | null
  /** The deck over every film. */
  revote: string
}) {
  return (
    <div className="flex flex-col gap-sm">
      <div className="flex flex-wrap items-center gap-md">
        <a href={revote} className={buttonVariants({ variant: 'option' })}>
          {VOTES.revote}
        </a>
        {questions && (
          <a
            href={questions}
            className={buttonVariants({
              variant: 'link',
              className: 'min-h-touch',
            })}
          >
            {VOTES.questions}
          </a>
        )}
      </div>
      {questions && (
        <p className="max-w-[60ch] text-caption text-pretty text-fg-2">
          {PARTICIPATION.questionsLead(owner, dona)}
        </p>
      )}
    </div>
  )
}

/** The quiet way to the Perguntas par a par, after the films. */
function QuestionsInvite({
  owner,
  dona,
  href,
}: {
  owner: string | null
  dona: boolean
  href: string
}) {
  return (
    <aside className="flex flex-col gap-xs rounded-md border border-line bg-raised p-lg">
      <h2 className="text-title-s">{PARTICIPATION.questionsTitle}</h2>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {PARTICIPATION.questionsLead(owner, dona)}
      </p>
      <a href={href} className={buttonVariants({ variant: 'link' })}>
        {VOTES.questions}
      </a>
    </aside>
  )
}
