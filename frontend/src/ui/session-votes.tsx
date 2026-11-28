import {
  useEffect,
  useRef,
  useState,
  type FormEventHandler,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  votePath,
  type VoteNotice,
  type VoteRefusal,
} from '#/content/session-votes-address'
import type { VoteDeck } from '#/platform/session-votes'
import { buttonVariants } from './kit/button-variants'
import { useFetchForm, useHydrated } from './kit/fetch-form'
import { Icon } from './kit/icon'
import { Alert, Notice, PostFailed } from './kit/status'
import { FilmSheet } from './film-sheet'
import { LinkFilmList, VotedActions, VoteRule } from './session-link'
import { PARTICIPATION } from './session-link.copy'
import { VOTES } from './session-votes.copy'
import { useOrder } from './vote-order'
import { VoteRanking } from './vote-ranking'
import { VoteCard } from './vote-card'
import { placed, resting, useSwipe, useThrow, type Vote } from './vote-swipe'

// The group swipe's deck (#182, #275, #377, #420): one film at a time
// over the whole screen, Tinder-like: a card with the whole poster in its
// tape, and under it the title, the facts and her own Nota prevista;
// nothing is written over the poster but the stickers. The next film waits
// behind it. Four gestures, by the round buttons, the arrow keys or by
// dragging the card (`vote-swipe.ts`: it follows the finger along one
// axis, gets its sticker near the line, flies off when it answers): left
// ✕ não, right ♥ sim, up ★ vi e gostei, down 👎 vi e não gostei (#378). A
// "vi" takes the film out like a não, and tells what she thought of it. A
// film that came in after her last Voto has the NOVO sticker (#380). A tap
// on the card opens its full sheet (`film-sheet.tsx`), where she can
// answer too. What each gesture does shows over the first card, and after
// her first Voto behind "?" in the bar on top.
// After the last film, the recap, where a tap changes an answer, and
// Enviar votos, the screen's one orange button, which posts every answer
// at once; with two or more yes films, Pôr em ordem leads first to her Ordem
// (#379, `vote-ranking.tsx`), whose Enviar votos posts it too. A screen
// reader hears each new card. Her standing
// Votos on the screen go again with the new ones: her latest submission is
// the one that counts.

/** The form field each answer posts in. */
const FIELD: Readonly<Record<Vote, string>> = {
  yes: 'sim',
  no: 'nao',
  like: 'gostei',
  dislike: 'naogostei',
}

const isSeen = (vote: Vote | undefined) => vote === 'like' || vote === 'dislike'

/** How many yes films, nãos and "vi" in `votes`. */
const tally = (votes: readonly Vote[]) => {
  const yes = votes.filter((v) => v === 'yes').length
  const no = votes.filter((v) => v === 'no').length
  return [yes, no, votes.length - yes - no] as const
}

/** Where the deck is: a card up, the recap, or her Ordem. */
type Step = 'cards' | 'recap' | 'ranking'

type Film = VoteDeck['films'][number]

/** The Votos cast so far, a film each in order, and what the live region
 * says. After each Voto, the next card's title takes the focus; after the
 * last, the recap's title, and the live region says the count. */
function useVotes(films: readonly Film[], kept: readonly Vote[] = []) {
  const [votes, setVotes] = useState<Vote[]>([...kept])
  const [said, setSaid] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const recap = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)
  const film = films[votes.length]

  useEffect(() => {
    if (!moved.current) return
    if (film) heading.current?.focus()
    else recap.current?.focus()
  }, [film])

  const cast = (vote: Vote) => {
    moved.current = true
    const next = films[votes.length + 1]
    setSaid(
      next
        ? VOTES.now(votes.length + 2, films.length, next.title)
        : VOTES.end(...tally([...votes, vote])),
    )
    setVotes((v) => [...v, vote].slice(0, films.length))
  }
  const back = () => {
    moved.current = true
    const previous = films[votes.length - 1]
    if (previous) setSaid(VOTES.wentBack(previous.title))
    setVotes((v) => v.slice(0, -1))
  }
  const change = (i: number, to: Vote) =>
    setVotes((v) => v.map((vote, j) => (j === i ? to : vote)))
  const restart = () => setVotes([])
  return {
    votes,
    said,
    say: setSaid,
    film,
    heading,
    recap,
    cast,
    back,
    change,
    restart,
  }
}

/** The arrow key of each answer. */
const KEYS: Readonly<Record<string, Vote>> = {
  ArrowLeft: 'no',
  ArrowRight: 'yes',
  ArrowUp: 'like',
  ArrowDown: 'dislike',
}

/** The arrow keys answer while a card is up, outside the fields. */
function useArrowKeys(active: boolean, cast: (vote: Vote) => void) {
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select')) return
      const vote = KEYS[event.key]
      if (!vote) return
      event.preventDefault()
      cast(vote)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
}

/** What the form posts: the version, her standing Votos (a standing sim
 * she took out from her Ordem goes as não), the deck's Votos and, from her
 * Ordem, the yes films in order (#379). */
function DeckFields({
  version,
  standing,
  undone,
  films,
  votes,
  ranking,
}: {
  version: number
  standing: readonly Film[]
  undone: ReadonlySet<string>
  films: readonly Film[]
  votes: readonly Vote[]
  ranking: readonly Film[]
}) {
  return (
    <>
      <input type="hidden" name="versao" value={version} />
      {standing.map((f) => (
        <input
          key={f.id}
          type="hidden"
          name={f.mine && !undone.has(f.id) ? FIELD[f.mine] : FIELD.no}
          value={f.id}
        />
      ))}
      {votes.map((vote, i) => (
        <input
          key={films[i]?.id}
          type="hidden"
          name={FIELD[vote]}
          value={films[i]?.id}
        />
      ))}
      {ranking.map((f) => (
        <input key={f.id} type="hidden" name="ordem" value={f.id} />
      ))}
    </>
  )
}

/** The deck's films and her Votos on them: on Mudar votos, every film,
 * hers first and already chosen, so she opens on the recap, or on the
 * films still without a Voto (#340); else only the ones without, and her
 * standing Votos go again as they are. */
function deckParts(deck: VoteDeck, revote: boolean) {
  const voted = deck.films.filter((f) => f.mine)
  const unvoted = deck.films.filter((f) => !f.mine)
  return revote
    ? {
        films: [...voted, ...unvoted],
        standing: [],
        kept: voted.flatMap((f) => (f.mine ? [f.mine] : [])),
      }
    : { films: unvoted, standing: voted, kept: [] }
}

/** A card up, the next one behind it, and its full sheet when she opens
 * it, in a modal dialog over the page, dark in both themes (#420). What
 * each gesture does shows until her first Voto, then behind "?". The
 * arrow keys vote while the sheet is closed and no card flies; so does
 * Desfazer wait, or it would undo the card before the one flying. */
function CardStep({
  film,
  next,
  place,
  total,
  people,
  heading,
  cast,
  back,
  exit,
  voted,
}: {
  film: Film
  /** The film behind it, if any. */
  next: Film | undefined
  place: number
  total: number
  people: VoteDeck['people']
  heading: RefObject<HTMLHeadingElement | null>
  cast: (vote: Vote) => void
  back: (() => void) | null
  /** The link's film list, the way out of the deck. */
  exit: string | null
  /** Some answer is on the screen, and leaving loses it. */
  voted: boolean
}) {
  const [sheet, setSheet] = useState(false)
  const [told, setTold] = useState(false)
  const [help, setHelp] = useState(false)
  const toss = useThrow((vote) => {
    setTold(true)
    setHelp(false)
    cast(vote)
  })
  const swipe = useSwipe({
    card: film.id,
    answer: toss.fling,
    tap: () => setSheet(true),
    enabled: !toss.leaving,
  })
  useArrowKeys(!sheet && !toss.leaving, toss.fling)
  const viewer = people.find((p) => p.owner)?.slug ?? null
  const close = () => {
    setSheet(false)
    heading.current?.focus()
  }
  return (
    <>
      <dialog
        ref={(dialog) => {
          if (!dialog || dialog.open) return
          if (typeof dialog.showModal === 'function') dialog.showModal()
          else dialog.open = true
          heading.current?.focus()
        }}
        aria-label={VOTES.title}
        // Esc closes the sheet over it, never the deck.
        onCancel={(event) => event.preventDefault()}
        data-theme="dark"
        className="m-0 flex h-dvh max-h-none w-full max-w-none flex-col overflow-hidden border-0 bg-case p-0 text-case-ink"
      >
        <DeckBar
          place={place}
          total={total}
          back={back && { undo: back, busy: toss.leaving }}
          exit={exit ? { href: exit, voted } : null}
          help={told ? { open: help, toggle: () => setHelp(!help) } : null}
        />
        {(!told || help) && <DeckHelp />}
        <div className="grid min-h-0 flex-1 place-items-center px-sm py-xs [container-type:size]">
          {next && (
            <VoteCard
              key={next.id}
              film={next}
              viewer={viewer}
              behind={{ progress: toss.leaving ? 1 : swipe.progress }}
            />
          )}
          <VoteCard
            key={film.id}
            film={film}
            viewer={viewer}
            top={{
              heading,
              open: () => setSheet(true),
              stamp: swipe.stamp,
              handlers: swipe.handlers,
              style: toss.style ?? {
                transform: placed(swipe.drag),
                transition: resting(swipe.held),
              },
            }}
            onTransitionEnd={toss.finish}
          />
        </div>
        <div className="mx-auto w-full max-w-[640px] px-2xl pt-sm pb-tab-safe">
          <VoteButtons cast={toss.fling} busy={toss.leaving} />
        </div>
      </dialog>
      {sheet && (
        <FilmSheet
          film={{
            title: film.title,
            originalTitle: film.card?.originalTitle ?? null,
            poster: film.card?.poster ?? null,
          }}
          sheet={film.sheet}
          people={people}
          onClose={close}
          dark
        >
          <div className="sticky bottom-0 rounded-panel bg-case py-md">
            <VoteButtons
              labelled
              cast={(vote) => {
                setSheet(false)
                toss.fling(vote)
              }}
            />
          </div>
        </FilmSheet>
      )}
    </>
  )
}

/** On top of the deck: the way out to the link's list, where she is, "?"
 * for what each gesture does once it no longer shows by itself, and
 * Desfazer, which takes back the last card's answer. */
function DeckBar({
  place,
  total,
  back,
  exit,
  help,
}: {
  place: number
  total: number
  back: { undo: () => void; busy: boolean } | null
  exit: { href: string; voted: boolean } | null
  help: { open: boolean; toggle: () => void } | null
}) {
  return (
    <div className="mx-auto flex w-full max-w-[640px] items-center gap-xs px-2xl pt-top-safe">
      {exit && (
        <a
          href={exit.href}
          aria-label={exit.voted ? VOTES.leaveUnsent : VOTES.leave}
          className="-ml-sm grid size-touch shrink-0 place-items-center rounded-round text-case-ink"
        >
          <Icon name="home" className="size-6" />
        </a>
      )}
      <p className="flex-1 text-meta text-case-ink-2 tabular-nums">
        {VOTES.of(place, total)}
      </p>
      {help && (
        <button
          type="button"
          onClick={help.toggle}
          aria-expanded={help.open}
          aria-controls={HELP}
          aria-label={VOTES.help}
          className="grid size-touch cursor-pointer place-items-center rounded-round font-display text-control text-case-ink"
        >
          <span
            aria-hidden="true"
            className="grid size-7 place-items-center rounded-round border-(length:--border-width-stroke) border-case-ink"
          >
            ?
          </span>
        </button>
      )}
      {back && (
        <button
          type="button"
          onClick={back.undo}
          disabled={back.busy}
          className={buttonVariants({
            variant: 'link',
            className:
              '-mr-sm min-h-touch min-w-touch gap-xs px-sm text-case-ink',
          })}
        >
          <Icon name="undo" className="size-5" />
          {VOTES.back}
        </button>
      )}
    </div>
  )
}

const HELP = 'como-votar'

/** What each gesture does and how to make it, as wide as the card. */
function DeckHelp() {
  return (
    <div
      id={HELP}
      className="mx-auto flex w-full max-w-[492px] flex-col gap-2xs px-2xl pb-xs text-meta"
    >
      <VoteRule />
      <p className="text-case-ink-2">
        <span className="pointer-fine:hidden">{VOTES.hint.touch}</span>
        <span className="hidden pointer-fine:inline">{VOTES.hint.keys}</span>
      </p>
    </div>
  )
}

export function VoteCards({
  deck,
  revote = false,
  action,
  onSubmit,
  sending = false,
  header,
  exit = null,
}: {
  deck: VoteDeck
  /** Every film of the screen again, not only the ones she has not voted
   * on. */
  revote?: boolean
  action: string
  onSubmit?: FormEventHandler<HTMLFormElement>
  sending?: boolean
  /** What goes above the cards, told the step she is on, so the page's
   * title can say so. */
  header?: (step: Step) => ReactNode
  /** The link's film list, the deck's way out. */
  exit?: string | null
}) {
  const { films, standing, kept } = deckParts(deck, revote)
  const {
    votes,
    said,
    say,
    film,
    heading,
    recap,
    cast,
    back,
    change,
    restart,
  } = useVotes(films, kept)
  const order = useOrder({
    deck,
    films,
    votes,
    standing,
    recap,
    say,
    drop: (i) => change(i, 'no'),
  })
  const step: Step = film ? 'cards' : order.on ? 'ranking' : 'recap'
  return (
    <>
      {header?.(step)}
      <form
        method="post"
        action={action}
        onSubmit={onSubmit}
        aria-busy={sending}
        className="flex flex-col gap-lg"
      >
        <DeckFields
          version={deck.version}
          standing={standing}
          undone={order.undone}
          films={films}
          votes={votes}
          ranking={step === 'ranking' ? order.films : []}
        />
        <p role="status" className="sr-only">
          {sending ? VOTES.sending : said}
        </p>
        {film ? (
          <CardStep
            film={film}
            next={films[votes.length + 1]}
            place={votes.length + 1}
            total={films.length}
            people={deck.people}
            heading={heading}
            cast={cast}
            back={votes.length > 0 ? back : null}
            exit={exit}
            voted={votes.length > 0}
          />
        ) : step === 'ranking' ? (
          <VoteRanking
            films={order.films}
            people={deck.people}
            sending={sending}
            move={order.move}
            drop={order.drop}
            back={order.leave}
          />
        ) : (
          <VoteRecap
            films={films}
            votes={votes}
            sending={sending}
            heading={recap}
            change={change}
            restart={() => {
              order.reset()
              restart()
            }}
            revote={revote}
            rank={order.start}
          />
        )}
      </form>
    </>
  )
}

/** The round buttons under the card, in the gestures' order: ✕ não,
 * 👎 vi e não gostei, ★ vi e gostei, ♥ sim; Tinder's row, dark on the
 * case (#420). Não and sim are bigger, in the colours of their stickers;
 * the two "vi" in the case's ink, like the JÁ VI stamp they get (yellow
 * is only NOVO, DESIGN.md). */
const BUTTONS = [
  {
    vote: 'no',
    label: VOTES.no,
    icon: 'close',
    look: 'size-15 text-sticker-pink',
  },
  {
    vote: 'dislike',
    label: VOTES.dislike,
    icon: 'thumbsDown',
    look: 'size-12 text-case-ink',
  },
  {
    vote: 'like',
    label: VOTES.like,
    icon: 'star',
    look: 'size-12 text-case-ink',
  },
  {
    vote: 'yes',
    label: VOTES.yes,
    icon: 'heart',
    look: 'size-15 text-sticker-green',
  },
] as const

/** The four round buttons, named by what they answer; in the sheet, where
 * no rule shows, with their word under them (`labelled`). Before the page
 * hydrates they do nothing, so they wait disabled: a tap then would be
 * lost; so do they while a card flies (`busy`). */
function VoteButtons({
  cast,
  busy = false,
  labelled = false,
}: {
  cast: (vote: Vote) => void
  busy?: boolean
  labelled?: boolean
}) {
  const live = useHydrated()
  return (
    <div className="flex items-start justify-center gap-xl">
      {BUTTONS.map((button) => (
        <button
          key={button.vote}
          type="button"
          disabled={!live || busy}
          onClick={() => cast(button.vote)}
          aria-label={labelled ? undefined : button.label}
          className="flex w-15 cursor-pointer flex-col items-center gap-xs font-display text-label text-case-ink disabled:cursor-default"
        >
          <span
            className={`grid place-items-center rounded-round border border-case-ink/15 bg-case-ink/8 ${button.look} ${live ? '' : 'opacity-60'}`}
          >
            <Icon
              name={button.icon}
              className={
                button.look.startsWith('size-15') ? 'size-8' : 'size-6'
              }
            />
          </span>
          {labelled && <span className="text-center">{button.label}</span>}
        </button>
      ))}
    </div>
  )
}

/** After the last film: the recap, where each film's switch shows her
 * answer and changes it, and Enviar votos. Recomeçar asks first: it
 * erases every answer. */
function VoteRecap({
  films,
  votes,
  sending,
  heading,
  change,
  restart,
  revote,
  rank,
}: {
  films: readonly Film[]
  votes: readonly Vote[]
  sending: boolean
  heading: RefObject<HTMLHeadingElement | null>
  change: (i: number, to: Vote) => void
  restart: () => void
  /** Mudar votos: her earlier Votos are the ones chosen. */
  revote: boolean
  /** Leads to her Ordem, with two or more yes films; else the recap sends. */
  rank: (() => void) | null
}) {
  const [asking, setAsking] = useState(false)
  const leaving = films
    .filter((_, i) => votes[i] === 'no' || isSeen(votes[i]))
    .map((f) => f.title)
  return (
    <>
      <div className="flex flex-col gap-xs">
        <h2
          ref={heading}
          tabIndex={-1}
          className="font-display text-step-title outline-none"
        >
          {VOTES.summary(...tally(votes))}
        </h2>
        <p className="text-meta text-ink-2">
          {revote ? VOTES.kept : VOTES.recap}
        </p>
      </div>
      <ul className="flex flex-col">
        {films.map((f, i) => (
          <RecapRow
            key={f.id}
            title={f.title}
            vote={votes[i] ?? 'yes'}
            sending={sending}
            onChange={(to) => change(i, to)}
          />
        ))}
      </ul>
      {leaving.length > 0 && (
        <p className="font-display font-bold">{VOTES.leaving(leaving)}</p>
      )}
      {asking ? (
        <div
          role="group"
          aria-label={VOTES.restartAsk(votes.length)}
          className="flex flex-col gap-sm rounded-card border border-rule bg-surface p-lg"
        >
          <p className="font-display font-bold">
            {VOTES.restartAsk(votes.length)}
          </p>
          <div className="flex flex-wrap items-center gap-md">
            <button
              type="button"
              onClick={() => {
                setAsking(false)
                restart()
              }}
              className={buttonVariants({ variant: 'option' })}
            >
              {VOTES.restartYes}
            </button>
            <button
              type="button"
              onClick={() => setAsking(false)}
              className={buttonVariants({ variant: 'link' })}
            >
              {VOTES.restartNo}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-lg">
          {rank ? (
            <button
              type="button"
              onClick={rank}
              className={buttonVariants()}
              disabled={sending}
            >
              {VOTES.rankStart}
            </button>
          ) : (
            <button
              type="submit"
              className={buttonVariants()}
              disabled={sending}
            >
              {sending ? VOTES.sending : VOTES.send}
            </button>
          )}
          <button
            type="button"
            onClick={() => setAsking(true)}
            disabled={sending}
            className={buttonVariants({ variant: 'link' })}
          >
            {VOTES.restart}
          </button>
        </div>
      )}
    </>
  )
}

/** The options of a recap row, in the buttons' order and with their
 * glyphs. Chosen, the two "vi" look like the JÁ VI stamp. */
const CHOICES = [
  {
    vote: 'no',
    label: VOTES.no,
    icon: 'close',
    on: 'border-sticker-pink bg-sticker-pink text-on-sticker',
  },
  {
    vote: 'dislike',
    label: VOTES.recapDisliked,
    icon: 'thumbsDown',
    on: 'border-ink bg-surface text-ink',
  },
  {
    vote: 'like',
    label: VOTES.recapLiked,
    icon: 'star',
    on: 'border-ink bg-surface text-ink',
  },
  {
    vote: 'yes',
    label: VOTES.yes,
    icon: 'heart',
    on: 'border-sticker-green bg-sticker-green text-on-sticker',
  },
] as const

/** A film of the recap with her answer as a four-way switch under its
 * title, across the row: the chosen one is filled in its colour, and a
 * tap on another changes it. Each option is the glyph over its word, so
 * the four fit a 360px phone (#420). */
function RecapRow({
  title,
  vote,
  sending,
  onChange,
}: {
  title: string
  vote: Vote
  sending: boolean
  onChange: (to: Vote) => void
}) {
  return (
    <li className="flex flex-col gap-xs border-b border-rule py-md last:border-b-0">
      <span className="min-w-0 font-display">{title}</span>
      <div
        role="group"
        aria-label={VOTES.voteOn(title)}
        className="grid grid-cols-4 gap-2xs rounded-card border-(length:--border-width-stroke) border-rule bg-surface p-1"
      >
        {CHOICES.map((choice) => {
          const chosen = choice.vote === vote
          return (
            <button
              key={choice.vote}
              type="button"
              aria-pressed={chosen}
              disabled={sending}
              onClick={() => onChange(choice.vote)}
              className={`flex min-h-touch cursor-pointer flex-col items-center justify-center gap-2xs rounded-field border-2 px-2xs py-xs text-center font-display text-label leading-tight disabled:cursor-default disabled:opacity-60 ${chosen ? `${choice.on} font-bold` : 'border-transparent text-ink-2 hover:text-ink'}`}
            >
              <Icon name={choice.icon} className="size-[18px]" />
              {choice.label}
            </button>
          )
        })}
      </div>
    </li>
  )
}

/** After the Votos went, or with every film voted: the night's list as it
 * is now with her Voto on each, what her não took out, and the next step. */
function VoteResults({
  deck,
  sent,
  links,
  owner,
}: {
  deck: VoteDeck
  sent: boolean
  links: VoteLinks
  /** Who opened the Session, who sees the Perguntas' answers. */
  owner: string | null
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (sent) heading.current?.focus()
  }, [sent])
  const unvoted = deck.films.filter((f) => !f.mine).length
  return (
    <div className="flex flex-col gap-lg">
      <h2
        ref={heading}
        tabIndex={-1}
        className="font-display text-step-title outline-none"
      >
        {VOTES.lineup}
      </h2>
      <LinkFilmList
        films={deck.films}
        left={deck.left}
        arrived={unvoted < deck.films.length}
      />
      {sent && deck.stale && deck.stale.length > 0 && (
        <p className="text-meta text-ink-2">{VOTES.stale(deck.stale)}</p>
      )}
      {unvoted > 0 ? (
        <div className="flex flex-wrap items-center gap-md">
          <a href={links.deck} className={buttonVariants()}>
            {PARTICIPATION.voteNew(unvoted)}
          </a>
          <a
            href={links.revote}
            className={buttonVariants({ variant: 'option' })}
          >
            {VOTES.revote}
          </a>
          {links.questions && (
            <a
              href={links.questions}
              className={buttonVariants({ variant: 'link' })}
            >
              {VOTES.questions}
            </a>
          )}
        </div>
      ) : deck.films.length > 0 ? (
        <VotedActions
          owner={owner}
          questions={links.questions}
          revote={links.revote}
        />
      ) : null}
    </div>
  )
}

/** Where the swipe's page leads. */
type VoteLinks = {
  /** The deck over the films she has not voted on. */
  deck: string
  /** The deck over every film. */
  revote: string
  /** The Perguntas par a par, when some are left for her. */
  questions: string | null
}

type VoteSearch = {
  sessao?: string | undefined
  chave?: string | undefined
  presente?: string | undefined
  feito?: VoteNotice | undefined
  erro?: VoteRefusal | undefined
  mudar?: boolean | undefined
  fora?: string | undefined
}

/** The post of the Votos: `retry` once a write failed that a new try may
 * fix; `lost`, the post that did not reach the server. A failed redo still needs a fresh deck: the server already counted
 * the votes in that case. */
function useVotePost() {
  const [failed, setFailed] = useState(false)
  const {
    onSubmit,
    busy,
    failed: lost,
  } = useFetchForm((to) => {
    const url = new URL(to, window.location.origin)
    const retry =
      url.pathname === '/participar/votar' &&
      url.searchParams.get('erro') === 'indisponivel'
    setFailed(retry)
    return retry
  })
  return { retry: failed, onSubmit, busy, lost }
}

/** What the screen shows: the way back alone after a failure the guest
 * cannot fix, the deck, the night's list, or the way back without a
 * deck. */
function screenOf(
  deck: VoteDeck | null,
  search: VoteSearch,
  failed: boolean,
): 'stuck' | 'vote' | 'results' | 'none' {
  const { feito, erro, mudar = false } = search
  if (!failed && (erro === 'falha' || erro === 'regerar')) return 'stuck'
  if (!deck) return 'none'
  if (mudar || (!feito && deck.films.some((f) => !f.mine))) return 'vote'
  return 'results'
}

/** The screen's title: a failure she cannot fix says what became of her
 * Votos, as the alert under it does. */
function screenTitle(
  screen: ReturnType<typeof screenOf>,
  deck: VoteDeck | null,
  sent: boolean,
  erro: VoteRefusal | undefined,
) {
  if (screen === 'stuck' && (erro === 'falha' || erro === 'regerar'))
    return VOTES.stuck[erro]
  if (screen === 'vote' || !deck) return VOTES.title
  return sent ? VOTES.sent : VOTES.voted
}

/** The way back to the link's film list, when there is a link. */
function BackToList({ home, plain }: { home: string | null; plain: boolean }) {
  if (!home) return null
  return (
    <a
      href={home}
      className={buttonVariants(
        plain
          ? { className: 'self-start' }
          : { variant: 'option', className: 'self-start' },
      )}
    >
      {VOTES.list}
    </a>
  )
}

/** The swipe's page under the chosen Presente's name: what the last post
 * did, and the deck, or the night's list once she voted on every film or
 * just sent her Votos. */
export function VoteScreen({
  deck,
  search,
  home,
  owner = null,
  questions = null,
}: {
  deck: VoteDeck | null
  search: VoteSearch
  /** The link's film list, or null without a link. */
  home: string | null
  /** Who opened the Session, named in what to do after a failure. */
  owner?: string | null
  /** The Perguntas par a par's address, when some are left for her. */
  questions?: string | null
}) {
  const { feito, erro, mudar = false } = search
  const { retry: failed, onSubmit, busy, lost } = useVotePost()
  const refusal = failed ? 'indisponivel' : erro
  const link = {
    sessao: search.sessao,
    chave: search.chave,
    presente: search.presente,
  }
  const screen = screenOf(deck, search, failed)
  const sent = Boolean(feito) && !failed
  const header = (step: Step) => (
    <>
      <h1 id="votar" className="font-display text-page-title text-balance">
        {step === 'recap'
          ? VOTES.review
          : step === 'ranking'
            ? VOTES.rankPage
            : screenTitle(screen, deck, sent, erro)}
      </h1>
      {sent && feito && <Notice>{VOTES.notices[feito]}</Notice>}
      {refusal && <Alert>{VOTES.refusals[refusal](owner)}</Alert>}
      <PostFailed failed={lost} />
    </>
  )
  const voting = screen === 'vote' && deck !== null
  return (
    <section aria-labelledby="votar" className="flex flex-col gap-lg">
      {!voting && header('cards')}
      {screen === 'stuck' && <BackToList home={home} plain />}
      {screen === 'none' && <BackToList home={home} plain={false} />}
      {screen === 'vote' && deck && (
        <VoteCards
          key={`${deck.version}:${deck.films.map((f) => f.id).join(',')}:${mudar}`}
          deck={deck}
          revote={mudar}
          action={votePath('votos', link)}
          onSubmit={onSubmit}
          sending={busy !== null}
          header={header}
          exit={home}
        />
      )}
      {screen === 'results' && deck && (
        <VoteResults
          deck={deck}
          sent={sent}
          links={{
            deck: votePath('votar', link),
            revote: votePath('votar', link, { mudar: true }),
            questions,
          }}
          owner={owner}
        />
      )}
    </section>
  )
}
