import {
  practiceSteps,
  voteLabel,
  sharedAnswer,
  sharedQuestion,
  type SharedStage,
  sharedResponse,
  type SharedVote,
  firstPractice,
  tryPractice,
  voteLines,
  sharedVoting,
  votingTransition,
  type SharedAction,
  type SharedTurn,
  type SharedPlan,
  type SessionMember,
} from '@filmes/finder/session-view'
import { buttonVariants } from './session-actions'
import { REWATCH } from './billboard-lines'
import { ActionHint, PressedPill } from './ds/segmented'
import { formButtonClass, FIELD, CHOSEN_PRESSED } from './ds/button-class'
import { NEVER_AGAIN } from './account-labels'
import type {
  VoteDeck,
  DealAsk,
  PhoneDeal,
  PhoneFilm,
} from '#/platform/session-votes'
import {
  useEffect,
  useState,
  useEffectEvent,
  useRef,
  type FormEventHandler,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  type Vote,
  type LinkVote,
  linkYes,
  cueOf,
  placed,
  resting,
  useSwipe,
  sharedChoice,
  useThrow,
  type Cue,
  VOTE_ASK,
  VOTES,
  SIDE,
  refillDeck,
  draftKey,
  writeDraft,
  useDraft,
  type LiveVotes,
  useLiveVotes,
  saveVoting,
  answer,
  asked,
  asking,
  begin,
  dealt,
  skip,
  startTurns,
  together,
  undo,
  undoneNo,
  unfinished,
  loading,
  pass,
  waitingAfter,
  type TurnPost,
  type Turns,
  type KeptPhone,
  type SavedTurns,
} from './vote-sides'
import { SwipeTint, SwipeStamp } from './session-frame'
import {
  votePath,
  type VoteNotice,
  type VoteRefusal,
  sessionPath,
} from '#/content/paths'
import { Option } from './ds/option'
import { AppLink, BusyLabel } from './ds/button'
import {
  votesSubmit,
  markSwipeTutorial,
  readVoteBatch,
  readVoteDeck,
  saveVoteNo,
} from '#/content/session-link'
import { MutationForm, useHydrated } from './post-form'
import { useMutationSubmit } from './mutation-submit'
import { InlineIcon } from './ds/icons'
import { Avatar } from './ds/avatar'
import { Alert, PostFailed } from './ds/notice'
import { linkContentNotes, linkPredictionBreakdown } from '#/content/film-page'
import { ContentNotesLoader, PredictionBreakdownLoader } from './film-declared'
import { SessionFilmSheet } from './film-view'
import { takeSheet } from './came-from'
import { SheetWantedToggle } from './guest-link'
import { LinkFilmList, VotedOptions } from './session-link'
import { VoteCard } from './vote-card'
import type { LinkPerson } from '#/platform/session-link'
import { PosterCover, TapeCase } from './ds/film-cover'
import { openStorage } from './billboard-marks'
import { WatchProvidersBlock } from './explore-tabs'

// Já vi, mas reveria in the swipe's film sheet (#401): a pill that stays pressed. It is no answer of the deck: it
// goes with her Voto on the film, the film stays on the list, and her Já visto of it weighs nothing against it. A Vi
// e gostei / Vi e não gostei on the film wins over it.

function RewatchToggle({
  on,
  onChange,
}: {
  on: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <ActionHint hint={on ? REWATCH.sheetOn : null}>
      <PressedPill pressed={on} onChange={onChange}>
        {REWATCH.sheet}
      </PressedPill>
    </ActionHint>
  )
}

// Nunca mais (#400): a film Veto in one tap, each person for herself. The film leaves the list as a Trocado of hers,
// and the Veto is recorded on her at once. Buttons, never a swipe gesture.
//
// - On the Cartaz, the first item of a card's ⋯ (#1409,
//   `billboard-card-marks.tsx`): pressed, it turns the Trocar on
//   (`withSwap`), and the text says `nunca mais`.
// - In a film's sheet on the Link da Sessão (#377), a Presente's answer
//   for that film, sent with her Votos.

/** The film sheet's button, with what it does under it, on the sheet's
 * dark foot. */
function NeverAgainButton({ onPress }: { onPress: () => void }) {
  return (
    <ActionHint hint={NEVER_AGAIN.hint}>
      <button
        type="button"
        onClick={onPress}
        className={formButtonClass({ variant: 'option' })}
      >
        {NEVER_AGAIN.label}
      </button>
    </ActionHint>
  )
}

// Nada agradou? on the swipe (#1586): her deck and then her batch of 5 ended with no sim, so the vote asks what she
// wants tonight instead of a third batch, as the Cartaz does after two lists with nothing kept (#549): the Clima
// chips and the request box. It sits in the deck's form, above the recap: "Pedir outra lista" sends her answers with
// what she asked for (`pedir-clima`, `pedido`), and the Session is redone with it.

function VoteAsk({
  moods,
  sending = false,
}: {
  /** The Climas offered (`moodChoices`). */
  moods: readonly string[]
  sending?: boolean
}) {
  return (
    <section
      aria-labelledby="pedir-votos"
      className="flex flex-col gap-md rounded-md border border-line bg-raised p-xl"
    >
      <h2
        id="pedir-votos"
        className="text-title-m font-stretch-condensed text-balance"
      >
        {VOTE_ASK.title}
      </h2>
      <p className="text-caption text-pretty text-fg-2">{VOTE_ASK.lead}</p>
      {moods.length > 0 && (
        <fieldset className="flex flex-col gap-xs">
          <legend className="mb-xs text-control-s">
            {VOTE_ASK.moods}{' '}
            <span className="font-normal text-fg-2">{VOTE_ASK.moodsHint}</span>
          </legend>
          <div className="flex flex-wrap gap-sm">
            {moods.map((mood) => (
              <Option key={mood} name="pedir-clima" value={mood}>
                {mood}
              </Option>
            ))}
          </div>
        </fieldset>
      )}
      <label className="flex flex-col gap-xs">
        <span className="text-control-s">
          {VOTE_ASK.request}{' '}
          <span className="font-normal text-fg-2">{VOTE_ASK.requestHint}</span>
        </span>
        <textarea name="pedido" rows={2} className={FIELD} />
      </label>
      <button
        type="submit"
        disabled={sending}
        className={buttonVariants({
          variant: 'option',
          className: 'self-start',
        })}
      >
        {VOTE_ASK.send}
      </button>
    </section>
  )
}

// Link ballots use the shared card stages but both positives mean a
// private yes. Keep the whole answer in the draft until Enviar votos,
// except a plain no which still swaps the film immediately (#1586).

/** The form field each answer posts in. */
const SESSION_VOTES_FIELD = {
  yes: 'sim',
  no: 'nao',
  like: 'gostei',
  dislike: 'naogostei',
  never: 'nuncamais',
} as const satisfies Record<Exclude<Vote, 'want'>, string>

const LINK_FIELDS = {
  ...SESSION_VOTES_FIELD,
  want: 'sim',
  ratedLike: 'nota7',
  ratedDislike: 'nota4',
  love: 'gosteimuito',
  hate: 'odiei',
  again: 'gosteimuito',
}

const isSeen = (vote: LinkVote | undefined) =>
  vote === 'like' ||
  vote === 'dislike' ||
  vote === 'ratedLike' ||
  vote === 'ratedDislike' ||
  vote === 'love' ||
  vote === 'hate'

/** A não, or her Nunca mais, which is one (#400). */
const isNo = (vote: LinkVote | undefined) => vote === 'no' || vote === 'never'

/** How many yes films, nãos and "vi" in `votes`. */
const tally = (votes: readonly LinkVote[]) => {
  const yes = votes.filter(linkYes).length
  const no = votes.filter(isNo).length
  return [yes, no, votes.length - yes - no] as const
}

/** Where the deck is: a card up, or the recap. */
type Step = 'cards' | 'recap'

type Film = VoteDeck['films'][number]

/** The Votos cast so far, a film each in order, and what the live region
 * says. After each Voto, the next card's title takes the focus; after the
 * last, the recap's title, and the live region says the count. */
function useVotes(
  films: readonly Film[],
  kept: readonly LinkVote[],
  draft: string | null,
  rewatch: ReturnType<typeof useRewatch>,
) {
  const [votes, setVotes] = useState<LinkVote[]>([...kept])
  useDraft(
    draft,
    films.map((f) => f.id),
    votes,
    rewatch.films,
    (kept) => {
      if (kept.votes.length > 0) setVotes(kept.votes)
      rewatch.restore(kept.rewatch)
    },
  )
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

  const cast = (vote: LinkVote) => {
    moved.current = true
    const next = films[votes.length + 1]
    setSaid(
      next ? VOTES.now(votes.length + 2, films.length, next.title) : VOTES.end,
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
  const restart = () => {
    moved.current = true
    const first = films[0]
    if (first) setSaid(VOTES.now(1, films.length, first.title))
    setVotes([])
  }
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

/** The films she saw and would rewatch (#401), from their sheets. */
function useRewatch() {
  const [films, setFilms] = useState<ReadonlySet<string>>(new Set())
  return {
    films,
    /** Back from the draft, after a reload (#1211). */
    restore: (ids: readonly string[]) => setFilms(new Set(ids)),
    set: (id: string, on: boolean) =>
      setFilms((before) => {
        const next = new Set(before)
        if (on) next.add(id)
        else next.delete(id)
        return next
      }),
  }
}

/** The arrow key of each answer. */
const KEYS: Readonly<Record<string, Vote>> = {
  ArrowLeft: 'no',
  ArrowRight: 'yes',
  ArrowUp: 'like',
  ArrowDown: 'dislike',
}

/** The key that opens the film's sheet, as the card's "i" button does:
 * ↑ is Vi e gostei, on the keys and on the buttons alike (#939). */
const INFO_KEY = 'i'

/** The arrow keys answer while a card is up, outside the fields; "i"
 * opens the sheet. */
function useArrowKeys(
  active: boolean,
  cast: (vote: Vote) => void,
  open: () => void,
) {
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select')) return
      if (event.key === INFO_KEY && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        open()
        return
      }
      const vote = KEYS[event.key]
      if (!vote) return
      if (event.repeat) {
        event.preventDefault()
        return
      }
      event.preventDefault()
      cast(vote)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
}

/** What the form posts: the version, the films of her round (`deck`,
 * for whether her turn is done, #1529), and her answers. */
function deckValues({
  version,
  films,
  votes,
  rewatch,
  saved,
}: {
  version: number
  films: readonly Film[]
  votes: readonly LinkVote[]
  rewatch: ReadonlySet<string>
  /** Her nãos the server already has (#1586): not sent again. */
  saved: ReadonlySet<string>
}) {
  const values: [string, string][] = [['versao', String(version)]]
  for (const film of films) values.push(['deck', film.id])
  votes.forEach((vote, i) => {
    const id = films[i]?.id
    if (!id || (vote === 'no' && saved.has(id))) return
    if (vote === 'again') values.push(['sim', id], ['reveria', id])
    values.push([LINK_FIELDS[vote], id])
  })
  films.forEach((film, i) => {
    if (rewatch.has(film.id) && !isSeen(votes[i]) && votes[i] !== 'again')
      values.push(['reveria', film.id])
  })
  return values
}

/** The deck's films and her Votos on them: on Mudar votos, every film,
 * hers first and already chosen, so she opens on the recap, or on the
 * films still without a Voto (#340); else her round (#1530). */
function deckParts(deck: VoteDeck, revote: boolean) {
  if (!revote) return { films: deck.round, kept: [] }
  const voted = deck.films.filter((f) => f.mine)
  const unvoted = deck.films.filter((f) => !f.mine)
  return {
    films: [...voted, ...unvoted],
    kept: voted.flatMap((f) => (f.mine ? [f.mine] : [])),
  }
}

type CardStepProps = {
  stage?: SharedStage
  cancel?: () => void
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
  /** Leaves in place instead of going to `exit` (the same-phone swipe
   * over the Cartaz, #1482). */
  close?: () => void
  /** How many answers are on the screen, which leaving loses. */
  voted: number
  /** Who votes, named on top: the phone goes around the sofa. */
  voter: Voter | null
  /** What a screen reader hears, said inside the deck: the modal dialog
   * makes the page under it inert, its live region too (round 3). */
  said: string
  /** What the screen keeps for Back from a name in the sheet (#1534):
   * the same-phone swipe's turns. The Link's Votos are kept by its draft. */
  keep?: () => unknown
  /** She saw it and would rewatch it (#401). */
  rewatch: boolean
  onRewatch: (on: boolean) => void
  /** What the last post did, said on the deck, which covers the page's
   * header (#1038). */
  status?: ReactNode
  /** The first-time tutorial (#1341). */
  tutorial: TutorialProp
}

/** The deck's own state: the sheet open, Sair asking, and the
 * first-time tutorial (#1341), open by itself while `due` and again on
 * "?". */
function useDeckState(tutorial: TutorialProp) {
  const [sheet, setSheet] = useState(false)
  const [quitting, setQuitting] = useState(false)
  const live = useHydrated()
  const [training, train] = useState(tutorial.due)
  return {
    sheet,
    setSheet,
    quitting,
    setQuitting,
    // Before the JavaScript, nothing moves: no tutorial (#1038).
    guide:
      live && training
        ? () => {
            train(false)
            tutorial.done()
          }
        : null,
    showGuide: () => train(true),
  }
}

/** The tutorial a deck gets: whether it is still due for her, and what
 * keeps that she finished or skipped it. */
type TutorialProp = { due: boolean; done: () => void }

const NO_TUTORIAL: TutorialProp = { due: false, done: () => {} }

/** The deck's bar and Sair's question. */
function deckTop(
  { place, total, voter, back, exit, close, voted, heading }: CardStepProps,
  { quitting, setQuitting, showGuide }: ReturnType<typeof useDeckState>,
  busy: boolean,
) {
  return {
    bar: {
      place,
      total,
      voter,
      back: back && { undo: back, busy },
      exit: exit
        ? {
            href: exit,
            voted: voted > 0,
            ask: () => setQuitting(true),
            ...(close && { close }),
          }
        : null,
      help: showGuide,
    },
    leave:
      quitting && exit
        ? {
            href: exit,
            voted,
            ...(close && { close }),
            stay: () => {
              setQuitting(false)
              heading.current?.focus()
            },
          }
        : null,
  }
}

/** The top card's motion: the drag, the throw, and the arrow keys. A
 * tap opens the sheet (`open`). Nothing votes while a card flies or
 * while Sair asks: a Voto would change what it asks about (round 4 of
 * #420); the keys wait while the sheet is open too. */
function useDeckMotion({
  film,
  cast,
  open,
  sheet,
  quitting,
  stage,
}: {
  stage?: SharedStage
  film: string
  cast: (vote: Vote) => void
  open: () => void
  sheet: boolean
  quitting: boolean
}) {
  const toss = useThrow(cast)
  const answer = (vote: Vote, from?: Parameters<typeof toss.fling>[1]) =>
    stage ? cast(vote) : toss.fling(vote, from)
  const swipe = useSwipe({
    card: film,
    answer,
    tap: open,
    enabled: !toss.leaving && !quitting,
  })
  useArrowKeys(!sheet && !quitting && !toss.leaving, answer, open)
  return { toss, swipe, answer }
}

/** The deck's state and the top card's motion. Nothing votes while the
 * tutorial shows (#1341): it covers the card. */
function useCardStep(
  film: Film,
  cast: (vote: Vote) => void,
  tutorial: TutorialProp,
  heading: RefObject<HTMLHeadingElement | null>,
  stage?: SharedStage,
) {
  const state = useDeckState({
    due: tutorial.due,
    // The card is back under it: its title takes the focus.
    done: () => {
      if (tutorial.due) tutorial.done()
      window.setTimeout(() => heading.current?.focus(), 0)
    },
  })
  const { sheet, setSheet, quitting, guide } = state
  // Back from a name in the sheet (#1534) opens it again on this card.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (takeSheet(film.id)) setSheet(true)
    })
    return () => cancelAnimationFrame(frame)
  }, [film.id, setSheet])
  const motion = useDeckMotion({
    film: film.id,
    cast,
    stage,
    open: () => setSheet(true),
    sheet,
    quitting: quitting || guide !== null,
  })
  return { state, ...motion }
}

/** A card up, the next one behind it, and its full sheet when she opens
 * it, in a modal dialog over the page, dark in both themes (#420). The
 * first time, the tutorial covers it (#1341); after, "?" opens it again.
 * The arrow keys vote while the sheet is closed and no card flies; so
 * does Desfazer wait, or it would undo the card before the one flying. */

function CardStep(props: CardStepProps) {
  const {
    film,
    cast,
    tutorial,
    heading,
    said,
    people,
    stage,
    rewatch,
    onRewatch,
    keep,
  } = props
  const motion = useCardStep(film, cast, tutorial, heading, stage)
  const { sheet, setSheet, guide } = motion.state
  return (
    <>
      <DeckDialog heading={heading} said={guide ? VOTES.tutorial.card : said}>
        {guide ? (
          <SwipeTutorial shared={!!film.namedVotes} close={guide} />
        ) : (
          <VotingCard step={props} motion={motion} />
        )}
      </DeckDialog>
      {sheet && (
        <CardSheet
          stage={stage}
          film={film}
          people={people}
          heading={heading}
          close={() => setSheet(false)}
          fling={motion.answer}
          rewatch={rewatch}
          onRewatch={onRewatch}
          keep={keep}
        />
      )}
    </>
  )
}

function VotingCard({
  step,
  motion,
}: {
  step: CardStepProps
  motion: ReturnType<typeof useCardStep>
}) {
  const { stage, film, next, people, heading, cancel, status } = step
  const { state, swipe, toss, answer } = motion
  const { quitting, setSheet } = state
  const cue = cueOf(swipe, toss)
  return (
    <>
      <SwipeTint cue={cue} held={swipe.held} />
      <DeckTop
        cancel={toss.leaving ? undefined : cancel}
        {...deckTop(step, state, toss.leaving || quitting)}
      />
      {voteLines(film.namedVotes).map((line) => (
        <p
          key={line}
          className="mx-auto w-full max-w-[30rem] px-4 text-center text-body-m wrap-anywhere"
        >
          {line}
        </p>
      ))}
      {status && <DeckStatus status={status} />}
      {/* While Sair asks, the deck waits, and looks it (round 5). */}
      <DeckStage
        stage={stage}
        film={film}
        next={next}
        viewer={people.find((p) => p.owner)?.slug ?? null}
        heading={heading}
        swipe={swipe}
        toss={toss}
        cue={cue}
        dim={quitting}
        open={() => !quitting && setSheet(true)}
      />
      <DeckButtons
        stage={stage}
        shared={!!stage}
        cast={answer}
        cue={cue}
        held={swipe.held}
        busy={toss.leaving}
        quitting={quitting}
      />
    </>
  )
}

/** What the last post did, on the deck. */
function DeckStatus({ status }: { status: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[30rem] flex-col gap-xs px-4 pb-xs">
      {status}
    </div>
  )
}

/** The card's sheet: closing it gives the focus back to the deck's
 * heading, and a Voto in it closes it and flings the card. */
function CardSheet({
  stage,
  film,
  people,
  heading,
  close,
  fling,
  rewatch,
  onRewatch,
  keep,
}: {
  film: Film
  people: VoteDeck['people']
  heading: RefObject<HTMLHeadingElement | null>
  close: () => void
  stage?: SharedStage
  fling: (vote: Vote) => void
  rewatch: boolean
  onRewatch: (on: boolean) => void
  keep?: () => unknown
}) {
  return (
    <DeckSheet
      stage={stage}
      keep={keep}
      film={film}
      people={people}
      onClose={() => {
        close()
        heading.current?.focus()
      }}
      rewatch={rewatch}
      onRewatch={onRewatch}
      cast={(vote) => {
        close()
        fling(vote)
      }}
    />
  )
}

/** The round buttons under the stage. */
function DeckButtons({
  stage,
  shared,
  cast,
  cue,
  held,
  busy,
  quitting,
}: {
  cast: (vote: Vote) => void
  cue: Cue | null
  held: boolean
  busy: boolean
  quitting: boolean
  stage?: SharedStage
  shared: boolean
}) {
  return (
    <div className="mx-auto w-full max-w-page px-4 pt-sm pb-tab-safe">
      <VoteButtons
        stage={stage}
        shared={shared}
        labelled
        cast={cast}
        cue={cue}
        held={held}
        busy={busy || quitting}
        dim={quitting}
      />
    </div>
  )
}

/** Where the cards stand, between the bar and the buttons, which the
 * card measures (`[container-type:size]`): the top card, dragged or
 * thrown, and the next one growing behind it. */
function DeckStage({
  stage,
  film,
  next,
  viewer,
  heading,
  swipe,
  toss,
  cue,
  dim,
  open,
}: {
  film: Film
  next: Film | undefined
  stage?: SharedStage
  viewer: string | null
  heading: RefObject<HTMLHeadingElement | null>
  swipe: ReturnType<typeof useSwipe>
  toss: ReturnType<typeof useThrow>
  /** The answer the card shows: its stamp (#1340). */
  cue: Cue | null
  dim: boolean
  open: () => void
}) {
  return (
    <div
      className={`grid min-h-64 flex-1 place-items-center px-sm py-xs [container-type:size] ${dim ? 'opacity-50' : ''}`}
    >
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
          open,
          stage,
          stamp: cue?.vote ?? null,
          near: cue?.near ?? 0,
          handlers: swipe.handlers,
          style: toss.style ?? {
            transform: placed(swipe.drag),
            transition: resting(swipe.held),
          },
        }}
        onTransitionEnd={toss.finish}
      />
    </div>
  )
}

/** The deck's modal dialog, open from the start, with the title focused
 * and its own live region: the dialog makes the page under it inert, its
 * live region too (round 3 of #420). */
function DeckDialog({
  heading,
  said,
  children,
}: {
  heading: RefObject<HTMLHeadingElement | null>
  said: string
  children: ReactNode
}) {
  return (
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
      // Before the JavaScript opens it, it still covers the page (#1038).
      className="fixed inset-0 z-40 m-0 flex h-dvh max-h-none w-full max-w-none flex-col overflow-x-hidden overflow-y-auto border-0 bg-canvas p-0 font-ui text-fg"
    >
      <p role="status" className="sr-only">
        {said}
      </p>
      {children}
    </dialog>
  )
}

/** The card's full sheet over the deck, dark like it: the film's whole
 * page (#1534), with the night's actions at its top, her Já vi, mas
 * reveria (#401), the four buttons labelled and her Nunca mais (#400),
 * and "Fatos de cada um" after "Por que". The deck is not the logged-in
 * account's own screen: only the Link's part of it shows. A Voto closes
 * it. */
function DeckSheet({
  stage,
  film,
  people,
  onClose,
  rewatch,
  onRewatch,
  cast,
  keep,
}: {
  film: Film
  stage?: SharedStage
  people: VoteDeck['people']
  onClose: () => void
  rewatch: boolean
  onRewatch: (on: boolean) => void
  cast: (vote: Vote) => void
  keep?: () => unknown
}) {
  return (
    <SessionFilmSheet
      id={film.id}
      onClose={onClose}
      presentes={{
        people,
        sheet: film.sheet,
        // A guest sees only her own lines: nothing known of her is said
        // plainly, not as "sem fato" (#1100).
        ...(people.length === 1 && { unknownTaste: VOTES.unknownTaste }),
      }}
      own={false}
      dark
      keep={keep}
      vote
      actions={
        <>
          <RewatchToggle on={rewatch} onChange={onRewatch} />
          <SheetWantedToggle film={film.id} />
          <VoteButtons stage={stage} shared={!!stage} labelled cast={cast} />
          <NeverAgainButton onPress={() => cast('never')} />
        </>
      }
    />
  )
}

/** The deck's top: the bar, and under it Sair's question while it asks.
 * No text explains the gestures: the tutorial does (#1341). */
function DeckTop({
  cancel,
  bar,
  leave,
}: {
  cancel?: () => void
  bar: Parameters<typeof DeckBar>[0]
  leave: Parameters<typeof DeckLeave>[0] | null
}) {
  return (
    <>
      <DeckBar {...bar} cancel={cancel} />
      {leave && <DeckLeave {...leave} />}
    </>
  )
}

/** On top of the deck: the way out to the link's list, where she is, "?"
 * for the tutorial again (#1341), and Desfazer, which takes back the last
 * card's answer. */
function DeckBar({
  cancel,
  place,
  total,
  voter,
  back,
  exit,
  help,
}: {
  place: number
  total: number
  cancel?: () => void
  voter: Voter | null
  back: { undo: () => void; busy: boolean } | null
  /** With answers on the screen, leaving asks first (`ask`). */
  exit: {
    href: string
    voted: boolean
    ask: () => void
    close?: () => void
  } | null
  help: () => void
}) {
  // Before the JavaScript (#1038), Sair cannot ask first, so it is a plain
  // link, and the browser's back takes an answer back.
  const live = useHydrated()
  return (
    <div className="mx-auto w-full max-w-[30rem] px-4 pt-top-safe">
      <div className="flex items-center gap-sm">
        {cancel ? (
          <button
            type="button"
            aria-label="Voltar à votação"
            className="-ml-sm grid size-touch shrink-0 place-items-center"
            onClick={cancel}
          >
            <InlineIcon name="arrow" className="size-6 rotate-180" />
          </button>
        ) : (
          exit && <DeckExit {...exit} voted={exit.voted && live} />
        )}
        {voter && (
          <span aria-hidden="true">
            <Avatar person={voter} named />
          </span>
        )}
        <strong className="flex-1 truncate text-title-s">
          {voter ? `Vez de ${voter.name}` : VOTES.title}
        </strong>
        {live && <HelpButton show={help} />}
      </div>
      <DeckProgress place={place} total={total} back={back} live={live} />
    </div>
  )
}

function DeckProgress({
  place,
  total,
  back,
  live,
}: Pick<Parameters<typeof DeckBar>[0], 'place' | 'total' | 'back'> & {
  live: boolean
}) {
  return (
    <div className="flex min-h-touch items-center gap-md">
      <span className="whitespace-nowrap text-caption text-fg-2 tabular-nums">
        {VOTES.of(place, total)}
      </span>
      <div
        aria-hidden="true"
        className="h-1 flex-1 overflow-hidden rounded-full bg-sunken"
      >
        <div
          className="h-full rounded-full bg-brand"
          style={{ width: (place / total) * 100 + '%' }}
        />
      </div>
      {live && (
        <button
          type="button"
          onClick={back?.undo}
          disabled={!back || back.busy}
          className={buttonVariants({
            variant: 'link',
            className: '-mr-sm min-h-touch min-w-touch gap-xs px-sm text-fg',
          })}
        >
          <InlineIcon name="undo" className="size-5" />
          {VOTES.back}
        </button>
      )}
    </div>
  )
}

/** The way out to the link's list: a link while nothing is lost, else
 * a button that asks first (round 2 of #420). */
function DeckExit({
  href,
  voted,
  ask,
  close,
}: {
  href: string
  voted: boolean
  ask: () => void
  close?: () => void
}) {
  const look =
    '-ml-sm grid size-touch shrink-0 cursor-pointer place-items-center rounded-full text-fg'
  return voted ? (
    <button
      type="button"
      onClick={ask}
      aria-label={VOTES.leaveUnsent}
      className={look}
    >
      <InlineIcon name="arrow" className="size-6 rotate-180" />
    </button>
  ) : (
    <AppLink
      href={href}
      onClick={inPlace(close)}
      aria-label={close ? 'Voltar ao Cartaz' : VOTES.leave}
      className={look}
    >
      <InlineIcon name="arrow" className="size-6 rotate-180" />
    </AppLink>
  )
}

/** A way out that leaves in place, when the deck has `close`. */
const inPlace = (close: (() => void) | undefined) =>
  close &&
  ((event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    close()
  })

/** "?", which opens the tutorial again (#1341). */
function HelpButton({
  show,
  expanded,
}: {
  show: () => void
  expanded?: boolean
}) {
  return (
    <button
      type="button"
      onClick={show}
      aria-expanded={expanded}
      aria-description={expanded === undefined ? 'Treinar' : undefined}
      aria-label={VOTES.help}
      className="grid size-touch cursor-pointer place-items-center rounded-full text-control-m text-fg"
    >
      <span
        aria-hidden="true"
        className="grid size-7 place-items-center rounded-full border border-line-strong"
      >
        ?
      </span>
    </button>
  )
}

/** Who votes on the deck: her name, initial and colour. */
/** `dono`: she is a Dona, who decides herself whether her answers
 * become taste (#1214). */
type Voter = {
  name: string
  initial: string
  color: number
  dono?: boolean
}

/** Sair with answers on the screen: they are not sent yet, so it asks
 * first, where the rule shows (round 2 of #420). */
function DeckLeave({
  href,
  voted,
  stay,
  close,
}: {
  href: string
  voted: number
  stay: () => void
  close?: () => void
}) {
  return (
    <div className="mx-auto w-full max-w-[492px] px-4 pb-xs">
      <div
        role="group"
        aria-label={VOTES.leaveAsk(voted)}
        className="flex flex-col gap-sm rounded-md border border-line bg-raised p-lg text-fg"
      >
        <p
          ref={(question) => question?.focus()}
          tabIndex={-1}
          className="font-bold outline-none"
        >
          {VOTES.leaveAsk(voted)}
        </p>
        <div className="flex flex-wrap items-center gap-md">
          <button
            type="button"
            onClick={stay}
            className={buttonVariants({ variant: 'option' })}
          >
            {VOTES.leaveNo}
          </button>
          <AppLink
            href={href}
            onClick={inPlace(close)}
            className={buttonVariants({ variant: 'link' })}
          >
            {VOTES.leaveYes}
          </AppLink>
        </div>
      </div>
    </div>
  )
}

type VoteCardsProps = {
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
  /** Who votes, named on the deck's bar. */
  voter?: Voter | null
  /** Where her swipe in progress is kept across a reload (#967), until
   * she sends; null keeps nothing. */
  draft?: string | null
  /** What the last post did, said over the cards (`CardStep`). */
  status?: ReactNode
  answered?: ReadonlyMap<string, Vote>
  /** The first-time tutorial (#1341): whether the deck opens on it, and
   * what keeps that she finished or skipped it. */
  tutorial?: TutorialProp
  /** The link the deck reads again after each card (#1511), to follow
   * the screen; null follows nothing. */
  follow?: LinkSearch | null
  /** Saves each não at once and deals her batch (#1586); null sends the
   * nãos with the rest. */
  live?: LiveVotes<Film> | null
}

type LinkSearch = { sessao?: string; chave?: string; presente?: string }

/** After each card, the deck reads the screen again (#1511): the cards
 * she has not reached follow it (`refillDeck`), and once tonight's film is
 * confirmed, by a match or a Dono, the deck goes back to the link's list
 * (`exit`). Only the latest answer counts. */
function useDeckFollow({
  follow,
  reached,
  setFilms,
  exit,
}: {
  follow: LinkSearch | null
  reached: number
  setFilms: (update: (films: readonly Film[]) => readonly Film[]) => void
  exit: string | null
}) {
  const asked = useRef(0)
  const take = useEffectEvent((fresh: VoteDeck | null) => {
    if (!fresh) return
    if (fresh.closed) {
      if (exit) window.location.assign(exit)
      return
    }
    setFilms((films) => refillDeck(films, reached, fresh.films))
  })
  const ask = useEffectEvent(() => {
    if (!follow) return
    const mine = ++asked.current
    readVoteDeck({ data: follow }).then(
      (fresh) => {
        if (mine === asked.current) take(fresh)
      },
      // A read that failed changes nothing: the next card asks again.
      () => {},
    )
  })
  useEffect(() => {
    if (reached > 0) ask()
  }, [reached])
}

/** Her yes on a film every other Presente said yes to is the match
 * (#1511): the deck sends at once, and the voting ends. */
function useMatchSend(
  form: RefObject<HTMLFormElement | null>,
  films: readonly Film[],
  votes: readonly LinkVote[],
) {
  const cast = useRef(votes.length)
  const check = useEffectEvent((count: number) => {
    const grew = count > cast.current
    cast.current = count
    const last = count - 1
    if (grew && linkYes(votes[last]) && films[last]?.match)
      form.current?.requestSubmit()
  })
  const count = votes.length
  useEffect(() => {
    check(count)
  }, [count])
}

/** Her answers the deck's address came with (#1038), from the first card
 * on, up to the first card without one. */
function answeredSoFar(
  films: readonly Film[],
  answered: ReadonlyMap<string, Vote>,
): Vote[] {
  const votes: Vote[] = []
  for (const film of films) {
    const vote = answered.get(film.id)
    if (!vote) break
    votes.push(vote)
  }
  return votes
}

/** The deck's state: her votes, her reveria and the step she is on. */
function useDeck(
  deck: VoteDeck,
  revote: boolean,
  draft: string | null,
  answered: ReadonlyMap<string, Vote>,
) {
  const parts = deckParts(deck, revote)
  // The cards follow the screen (#1511): `setFilms`.
  const [films, setFilms] = useState<readonly Film[]>(parts.films)
  const rewatch = useRewatch()
  const voting = useVotes(
    films,
    answered.size > 0 ? answeredSoFar(films, answered) : parts.kept,
    draft,
    rewatch,
  )
  const step: Step = voting.film ? 'cards' : 'recap'
  return { films, setFilms, voting, step, rewatch }
}

const NONE_ANSWERED: ReadonlyMap<string, Vote> = new Map()

function VoteCards({
  deck,
  revote = false,
  action,
  onSubmit,
  sending = false,
  header,
  exit = null,
  voter = null,
  draft = null,
  status,
  answered = NONE_ANSWERED,
  tutorial = NO_TUTORIAL,
  follow = null,
  live = null,
}: VoteCardsProps) {
  const { films, setFilms, voting, step, rewatch } = useDeck(
    deck,
    revote,
    draft,
    answered,
  )
  const { votes, film } = voting
  const form = useRef<HTMLFormElement>(null)
  useDeckFollow({
    follow: revote ? null : follow,
    reached: votes.length,
    setFilms,
    exit,
  })
  useMatchSend(form, films, votes)
  const now = useLiveVotes(revote ? null : live, { films, setFilms, votes })
  return (
    <>
      {header?.(step)}
      <MutationForm
        submit={votesSubmit}
        values={deckValues({
          version: deck.version,
          films,
          votes,
          rewatch: rewatch.films,
          saved: now.saved,
        })}
        ref={form}

        action={action}
        onSubmit={(event) => {
          // Sent: the swipe is no longer in progress.
          if (draft) writeDraft(draft, [], [])
          onSubmit?.(event)
        }}
        aria-busy={sending}
        className="flex flex-col gap-lg"
      >
        {film ? (
          <DeckCard
            film={film}
            films={films}
            people={deck.people}
            voting={voting}
            exit={exit}
            voter={voter}
            rewatch={rewatch}
            status={status}
            tutorial={tutorial}
          />
        ) : now.dealing ? (
          <p role="status" className="text-caption">
            {VOTE_ASK.dealing}
          </p>
        ) : (
          <>
            {now.asking && (
              <VoteAsk moods={deck.moods ?? []} sending={sending} />
            )}
            <AfterCards
              films={films}
              voting={voting}
              sending={sending}
              revote={revote}
              rewatch={rewatch.films}
            />
          </>
        )}
      </MutationForm>
    </>
  )
}

/** The card she is on, with what comes next under it. */
function DeckCard({
  film,
  films,
  people,
  voting,
  exit,
  voter,
  rewatch,
  status,
  tutorial,
}: {
  film: Film
  films: readonly Film[]
  people: VoteDeck['people']
  voting: ReturnType<typeof useVotes>
  exit: string | null
  voter: Voter | null
  rewatch: ReturnType<typeof useRewatch>
  status: ReactNode
  tutorial: TutorialProp
}) {
  const { votes, heading, cast, back, said } = voting
  const controls = useGestureControls(film.id, film.keepRating, (vote) =>
    cast(linkAnswer(vote)),
  )
  return (
    <CardStep
      film={film}
      next={films[votes.length + 1]}
      place={votes.length + 1}
      total={films.length}
      people={people}
      heading={heading}
      {...controls}
      back={!controls.cancel && votes.length > 0 ? back : null}
      exit={exit}
      voted={votes.length}
      voter={voter}
      said={said}
      rewatch={rewatch.films.has(film.id)}
      onRewatch={(on) => rewatch.set(film.id, on)}
      status={controls.status ?? status}
      tutorial={tutorial}
    />
  )
}

/** Once the cards are done: the recap of her votes. */
function AfterCards({
  films,
  voting,
  sending,
  revote,
  rewatch,
}: {
  films: readonly Film[]
  voting: ReturnType<typeof useVotes>
  sending: boolean
  revote: boolean
  rewatch: ReadonlySet<string>
}) {
  return (
    <>
      {/* While a card is up, the deck says it (`CardStep`). */}
      <p role="status" className="sr-only">
        {sending ? VOTES.sending : voting.said}
      </p>
      <VoteRecap
        films={films}
        votes={voting.votes}
        sending={sending}
        heading={voting.recap}
        change={voting.change}
        restart={voting.restart}
        revote={revote}
        rewatch={rewatch}
      />
    </>
  )
}

/** The round buttons under the card, in the gestures' order: ✕ não,
 * 👎 vi e não gostei, 👁 vi e gostei (an eye with a check, #1100), ♥ sim;
 * Tinder's row, dark on the case (#420). All four the same size, 64px,
 * each with its word under it (#1340); sim's glyph in the velvet, the
 * others in the case's ink. The one of the side a card goes to grows and
 * lights up in that side's colour (`SIDE`). */
const BUTTONS = [
  { vote: 'no', label: VOTES.no, icon: 'close', ink: 'text-fg' },
  {
    vote: 'dislike',
    label: VOTES.dislike,
    icon: 'thumbsDown',
    ink: 'text-fg',
  },
  { vote: 'like', label: VOTES.like, icon: 'eyeCheck', ink: 'text-fg' },
  { vote: 'yes', label: VOTES.yes, icon: 'heart', ink: 'text-brand-ink' },
] as const

/** How much the button of the side grows at the line. */
const BUTTON_GROW = 0.18

const SHARED_BUTTONS = [
  { vote: 'no', icon: 'close', ink: 'text-fg', arrow: '←' },
  { vote: 'dislike', icon: 'eyeCheck', ink: 'text-fg', arrow: '↓' },
  { vote: 'like', icon: 'heart', ink: 'text-brand-ink', arrow: '↑' },
  { vote: 'yes', icon: 'check', ink: 'text-fg', arrow: '→' },
] as const

function buttonsFor(shared: boolean, stage: SharedStage) {
  if (!shared) return BUTTONS
  return SHARED_BUTTONS.map((button) => ({
    ...button,
    icon:
      stage === 'rewatch' && button.vote === 'dislike'
        ? ('undo' as const)
        : stage !== 'vote' && button.vote === 'dislike'
          ? ('thumbsDown' as const)
          : button.icon,
    label: voteLabel(sharedChoice(button.vote, stage), stage),
  }))
}

function VoteButtons({
  stage = 'vote',
  shared = false,
  cast,
  cue = null,
  held = false,
  busy = false,
  dim = false,
  labelled = false,
}: {
  cast: (vote: Vote) => void
  stage?: SharedStage
  shared?: boolean
  /** The answer a card on the deck goes toward: its button lights up. */
  cue?: Cue | null
  /** Under the finger, the button follows at once. */
  held?: boolean
  busy?: boolean
  /** Waiting for longer than a card's flight: they look off too. */
  dim?: boolean
  labelled?: boolean
}) {
  const live = useHydrated()
  return (
    <div className="mx-auto flex w-full max-w-88 items-start justify-between gap-xs">
      {buttonsFor(shared, stage).map((button) => (
        <button
          key={button.vote}
          type="button"
          disabled={!live || busy}
          onClick={() => cast(button.vote)}
          aria-label={labelled ? undefined : button.label}
          className="flex w-16 cursor-pointer flex-col items-center gap-xs text-caption leading-tight text-fg disabled:cursor-default"
        >
          <ButtonFace
            icon={button.icon}
            ink={button.ink}
            side={SIDE[button.vote]}
            lit={sideOf(cue) === button.vote ? (cue?.near ?? 0) : 0}
            held={held}
            off={!live || dim}
          />
          {labelled && (
            <span className="text-center">
              {'arrow' in button && (
                <span aria-hidden="true" className="block">
                  {button.arrow}
                </span>
              )}
              {button.label}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

/** The button a cue lights: Nunca mais is the não's. */
const sideOf = (cue: Cue | null) => (cue?.vote === 'never' ? 'no' : cue?.vote)

/** A button's round face: 64px, its glyph, and over it the side's colour,
 * as strong as the card is near the line (`lit`, 0 to 1), growing with it;
 * lit whole, the glyph takes the colour's own ink. */
function ButtonFace({
  icon,
  ink,
  side,
  lit,
  held,
  off,
}: {
  icon: 'undo' | 'thumbsDown' | (typeof SHARED_BUTTONS)[number]['icon']
  ink: string
  side: { fill: string; on: string }
  lit: number
  held: boolean
  off: boolean
}) {
  return (
    <span
      style={{ scale: String(1 + BUTTON_GROW * lit) }}
      className={`relative grid aspect-square w-full max-w-16 place-items-center rounded-full border border-fg/15 bg-fg/8 motion-reduce:scale-none! ${held ? '' : 'transition-[scale] duration-(--duration-sheet) ease-house'} ${off ? 'opacity-60' : ''}`}
    >
      <span
        aria-hidden="true"
        style={{ opacity: lit }}
        className={`absolute inset-0 rounded-full ${side.fill}`}
      />
      <InlineIcon
        name={icon}
        className={`relative size-8 ${lit >= 0.5 ? side.on : ink}`}
      />
    </span>
  )
}

type VoteRecapProps = {
  films: readonly Film[]
  votes: readonly LinkVote[]
  sending: boolean
  heading: RefObject<HTMLHeadingElement | null>
  change: (i: number, to: Vote) => void
  restart: () => void
  /** Mudar votos: her earlier Votos are the ones chosen. */
  revote: boolean
  /** The films she would rewatch, marked on their rows (#1100). */
  rewatch: ReadonlySet<string>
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
  rewatch,
}: VoteRecapProps) {
  const [asking, setAsking] = useState(false)
  // Manter gives the focus back to Recomeçar, which the question replaced.
  const kept = useRef(false)
  const leaving = films
    .filter((_, i) => isNo(votes[i]) || isSeen(votes[i]))
    .map((f) => f.title)
  return (
    <>
      <div className="flex flex-col gap-xs">
        <h2 ref={heading} tabIndex={-1} className="text-title-m outline-none">
          {VOTES.summary(...tally(votes))}
        </h2>
        {/* The page's title already says "Revise": the line says only
            how (#939). */}
        <p className="text-caption text-fg-2">
          {revote ? VOTES.kept : VOTES.recap}
        </p>
      </div>
      <ul className="flex flex-col">
        {films.map((f, i) => (
          <RecapRow
            key={f.id}
            title={f.title}
            vote={votes[i] ?? 'yes'}
            rewatch={
              votes[i] === 'again' || (rewatch.has(f.id) && !isSeen(votes[i]))
            }
            sending={sending}
            onChange={(to) => change(i, to)}
          />
        ))}
      </ul>
      {leaving.length > 0 && (
        <p className="font-bold">{VOTES.leaving(leaving)}</p>
      )}
      {asking ? (
        <RestartAsk
          answers={votes.length}
          keep={() => {
            kept.current = true
            setAsking(false)
          }}
          erase={() => {
            setAsking(false)
            restart()
          }}
        />
      ) : (
        <RecapActions
          sending={sending}
          ask={() => setAsking(true)}
          restartRef={(button) => {
            if (!button || !kept.current) return
            kept.current = false
            button.focus()
          }}
        />
      )}
    </>
  )
}

/** The recap's foot: Enviar votos, and Recomeçar, which takes the focus
 * back after Manter (`restartRef`). */
function RecapActions({
  sending,
  ask,
  restartRef,
}: {
  sending: boolean
  ask: () => void
  restartRef: (button: HTMLButtonElement | null) => void
}) {
  return (
    // Sticks to the screen's foot: on a phone, five rows push Enviar votos
    // out of sight (#939).
    <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-lg bg-canvas px-4 pt-sm pb-tab-safe">
      <button type="submit" className={buttonVariants()} disabled={sending}>
        <BusyLabel busy={sending} label={VOTES.send} pending={VOTES.sending} />
      </button>
      <button
        ref={restartRef}
        type="button"
        onClick={ask}
        disabled={sending}
        className={buttonVariants({ variant: 'link' })}
      >
        {VOTES.restart}
      </button>
    </div>
  )
}

/** Recomeçar's question, which takes the focus: the safe answer first
 * and as the button, as Sair's question has it (round 4 of #420). */
function RestartAsk({
  answers,
  keep,
  erase,
}: {
  answers: number
  keep: () => void
  erase: () => void
}) {
  return (
    <div
      role="group"
      aria-label={VOTES.restartAsk(answers)}
      className="flex flex-col gap-sm rounded-md border border-line bg-raised p-lg"
    >
      <p
        ref={(question) => question?.focus()}
        tabIndex={-1}
        className="font-bold outline-none"
      >
        {VOTES.restartAsk(answers)}
      </p>
      <div className="flex flex-wrap items-center gap-md">
        <button
          type="button"
          onClick={keep}
          className={buttonVariants({ variant: 'option' })}
        >
          {VOTES.restartNo}
        </button>
        <button
          type="button"
          onClick={erase}
          className={buttonVariants({ variant: 'link' })}
        >
          {VOTES.restartYes}
        </button>
      </div>
    </div>
  )
}

/** The options of a recap row, in the buttons' order and with their
 * glyphs. The chosen one has the one chosen look (`ds/chosen.ts`, #1283):
 * it is her answer, not an action, so the foot stays the one velvet
 * button. */
const CHOICES = [
  {
    vote: 'no',
    label: VOTES.no,
    icon: 'close',
  },
  {
    vote: 'dislike',
    label: VOTES.recapDisliked,
    icon: 'thumbsDown',
  },
  {
    vote: 'like',
    label: VOTES.recapLiked,
    icon: 'eyeCheck',
  },
  {
    vote: 'yes',
    label: VOTES.yes,
    icon: 'heart',
  },
] as const

const recapVote = {
  yes: 'yes',
  want: 'yes',
  again: 'yes',
  no: 'no',
  never: 'no',
  like: 'like',
  ratedLike: 'like',
  love: 'like',
  dislike: 'dislike',
  ratedDislike: 'dislike',
  hate: 'dislike',
} as const satisfies Record<LinkVote, Vote>

const SWITCH_OPEN =
  'grid grid-cols-4 gap-2xs rounded-md border border-line bg-raised p-1'

/** A recap row's switch, open or closed, and where the focus goes once
 * she opened or closed it: open, the chosen side; closed, "mudar". */
function useRecapSwitch() {
  const [open, setOpen] = useState(false)
  const group = useRef<HTMLDivElement>(null)
  const moved = useRef(false)
  useEffect(() => {
    if (!moved.current) return
    const target = open ? '[aria-pressed="true"]' : 'button'
    group.current?.querySelector<HTMLElement>(target)?.focus()
  }, [open])
  const turn = (to: boolean) => {
    moved.current = true
    setOpen(to)
  }
  return { open, group, turn }
}

/** A film of the recap with only her answer beside its title, in the
 * chosen look, and "mudar", which opens the four-way switch under the
 * title (#1457): a full switch on every row made the review a wall of
 * buttons. A tap on a side changes it and closes the switch; the focus
 * goes to the chosen side as it opens and back to "mudar" as it closes. */
function RecapRow({
  title,
  vote,
  rewatch,
  sending,
  onChange,
}: {
  title: string
  vote: LinkVote
  /** Her reveria goes with the Voto, as the form posts it: not with a
   * "vi", which wins over it (#401). */
  rewatch: boolean
  sending: boolean
  onChange: (to: Vote) => void
}) {
  const { open, group, turn } = useRecapSwitch()
  const selected = recapVote[vote]
  const chosen = (choice: (typeof CHOICES)[number]) => choice.vote === selected
  return (
    <li className="flex flex-col gap-xs border-b border-line py-md last:border-b-0">
      <RecapTitle title={title} never={vote === 'never'} rewatch={rewatch} />
      <div
        ref={group}
        role="group"
        aria-label={VOTES.voteOn(title)}
        className={open ? SWITCH_OPEN : 'flex flex-wrap items-center gap-sm'}
      >
        {open ? (
          CHOICES.map((choice) => (
            <RecapChoice
              key={choice.vote}
              choice={choice}
              chosen={chosen(choice)}
              sending={sending}
              onChange={(to) => {
                turn(false)
                onChange(to)
              }}
            />
          ))
        ) : (
          <RecapAnswer
            answer={CHOICES.find(chosen) ?? CHOICES[3]}
            title={title}
            sending={sending}
            change={() => turn(true)}
          />
        )}
      </div>
    </li>
  )
}

/** A recap row's title, and under it her Nunca mais or her reveria. */
function RecapTitle({
  title,
  never,
  rewatch,
}: {
  title: string
  never: boolean
  rewatch: boolean
}) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="text-pretty">{title}</span>
      {never && (
        <span className="text-caption text-fg-2">{NEVER_AGAIN.label}</span>
      )}
      {rewatch && (
        <span className="text-caption text-fg-2">{REWATCH.label}</span>
      )}
    </span>
  )
}

/** A closed recap row: her answer, its glyph beside its word in the
 * chosen look, and "mudar". */
function RecapAnswer({
  answer,
  title,
  sending,
  change,
}: {
  answer: (typeof CHOICES)[number]
  title: string
  sending: boolean
  change: () => void
}) {
  return (
    <>
      <span className="inline-flex min-h-touch items-center gap-2xs rounded-md border-2 border-brand bg-brand-tint px-sm font-bold text-fg">
        <InlineIcon name={answer.icon} className="size-[18px]" />
        {answer.label}
      </span>
      <button
        type="button"
        aria-label={VOTES.changeOn(title)}
        disabled={sending}
        onClick={change}
        className={buttonVariants({
          variant: 'link',
          className: 'min-h-touch',
        })}
      >
        {VOTES.change}
      </button>
    </>
  )
}

/** One way of the recap's switch, its glyph over its word, in the chosen
 * look when chosen. */
function RecapChoice({
  choice,
  chosen,
  sending,
  onChange,
}: {
  choice: (typeof CHOICES)[number]
  chosen: boolean
  sending: boolean
  onChange: (to: Vote) => void
}) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      disabled={sending}
      onClick={() => onChange(choice.vote)}
      className={`flex min-h-touch cursor-pointer flex-col items-center justify-center gap-2xs rounded-md border-2 border-transparent px-2xs py-xs text-center text-caption leading-tight text-fg-2 hover:text-fg disabled:cursor-default disabled:opacity-60 aria-pressed:hover:text-fg ${CHOSEN_PRESSED}`}
    >
      <InlineIcon name={choice.icon} className="size-[18px]" />
      {choice.label}
    </button>
  )
}

/** After the Votos went, or with every film voted: the night's list as it
 * is now with her Voto on each, what her não took out, and the next step. */
function VoteResults({
  deck,
  sent,
  links,
  owner,
  dona,
}: {
  deck: VoteDeck
  sent: boolean
  links: VoteLinks
  /** Who opened the Session, who sees the Perguntas' answers. */
  owner: string | null
  /** She is a Dona: no one else decides on her answers. */
  dona: boolean
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (sent) heading.current?.focus()
  }, [sent])
  const unvoted = deck.films.filter((f) => !f.mine).length
  return (
    <div className="flex flex-col gap-lg">
      <h2 ref={heading} tabIndex={-1} className="text-title-m outline-none">
        {VOTES.lineup}
      </h2>
      <LinkFilmList
        films={deck.films}
        left={deck.left}
        // Tonight's film is set: nothing on the list is "novo" (#1587).
        arrived={unvoted < deck.films.length && !deck.closed}
      />
      {sent && deck.stale && deck.stale.length > 0 && (
        <p className="text-caption text-fg-2">{VOTES.stale(deck.stale)}</p>
      )}
      {deck.films.length > 0 && (
        <VotedOptions
          owner={owner}
          dona={dona}
          // Her next round, when one is left (#1530): one row of the
          // "Se quiser" (#1355).
          unvoted={deck.round.length}
          links={links}
        />
      )}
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
} & Partial<
  Record<
    (typeof SESSION_VOTES_FIELD)[keyof typeof SESSION_VOTES_FIELD],
    string[] | undefined
  >
>

/** The post of the Votos: `retry` once a write failed that a new try may
 * fix; `lost`, the post that did not reach the server. A failed redo still needs a fresh deck: the server already counted
 * the votes in that case. */
function useVotePost() {
  const [failed, setFailed] = useState(false)
  const {
    onSubmit,
    busy,
    failed: lost,
  } = useMutationSubmit((to) => {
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
  const { erro, mudar = false } = search
  if (!failed && (erro === 'falha' || erro === 'regerar')) return 'stuck'
  if (!deck) return 'none'
  // Her next round, also right after she sent one (#1530): nobody waits.
  if (mudar || deck.round.length > 0) return 'vote'
  return 'results'
}

/** The screen's title: a failure she cannot fix says what became of her
 * Votos, as the alert under it does. */
function screenTitle(
  screen: ReturnType<typeof screenOf>,
  deck: VoteDeck | null,
  erro: VoteRefusal | undefined,
) {
  if (screen === 'stuck' && (erro === 'falha' || erro === 'regerar'))
    return VOTES.stuck[erro]
  if (screen === 'vote' || !deck) return VOTES.title
  // One heading once her Votos are in, just sent or not (#1355).
  return VOTES.sent
}

/** The way back to the link's film list, when there is a link. */
function BackToList({ home, plain }: { home: string | null; plain: boolean }) {
  if (!home) return null
  return (
    <AppLink
      href={home}
      className={buttonVariants(
        plain
          ? { className: 'self-start' }
          : { variant: 'option', className: 'self-start' },
      )}
    >
      {VOTES.list}
    </AppLink>
  )
}

/** The deck she opened, held while she votes: another Presente's Votos
 * redo the Session, and a reload of the page's data (a post from the
 * film's sheet reads it again) would swap her cards and her place under
 * her. Her cards stay put until she sends; a sim on a film that left
 * meanwhile comes back as `stale` (#939). Her own send changes her Votos,
 * and the next round comes in (#1530). */
function useHeldDeck(deck: VoteDeck | null, voting: boolean, mudar: boolean) {
  const mine = votedOf(deck)
  const [held, setHeld] = useState({ deck, voting, mudar, mine })
  if (held.voting !== voting || held.mudar !== mudar || held.mine !== mine) {
    setHeld({ deck, voting, mudar, mine })
    return deck
  }
  return voting ? held.deck : deck
}

/** Her Votos on the deck, as one key: only her own send changes it. */
const votedOf = (deck: VoteDeck | null) =>
  (deck?.films ?? [])
    .flatMap((f) => (f.mine ? [`${f.id}:${String(f.mine)}`] : []))
    .join(',')

/** Her answers so far in the deck's query, by film (#1038). */
function answeredOf(search: VoteSearch): ReadonlyMap<string, Vote> {
  return new Map(
    (
      Object.keys(SESSION_VOTES_FIELD) as (keyof typeof SESSION_VOTES_FIELD)[]
    ).flatMap((vote) =>
      (search[SESSION_VOTES_FIELD[vote]] ?? []).map(
        (film) => [film, vote] as const,
      ),
    ),
  )
}

type VoteScreenProps = {
  deck: VoteDeck | null
  search: VoteSearch
  /** The link's film list, or null without a link. */
  home: string | null
  /** Who opened the Session, named in what to do after a failure. */
  owner?: string | null
  /** The Perguntas par a par's address, when some are left for her. */
  questions?: string | null
  /** Who votes, named on the deck. */
  voter?: Voter | null
}

/** What the last post did, if anything: sent (`done`), refused, or
 * lost on the way. */
function statusOf(
  done: VoteScreenProps['search']['feito'],
  refusal: VoteRefusal | undefined,
  lost: boolean,
  owner: string | null,
): ReactNode {
  if (!done && !refusal && !lost) return null
  return (
    <>
      {/* Sent, the screen's status is its heading and the one line
          under it, as on her return to the link (#1457): no box over
          them. A screen reader still hears what the post did. */}
      {done && (
        <p role="status" className="sr-only">
          {VOTES.notices[done]}
        </p>
      )}
      {refusal && <Alert>{VOTES.refusals[refusal](owner)}</Alert>}
      <PostFailed failed={lost} />
    </>
  )
}

/** The review's own title; the cards take the screen's. */
const stepTitle = (step: Step) => (step === 'recap' ? VOTES.review : null)

/** Where the deck keeps her answers in this browser, once the link names
 * the Session and the Presente. */
const draftOf = (
  link: { sessao?: string; presente?: string },
  revote: boolean,
) =>
  link.sessao && link.presente
    ? draftKey(link.sessao, link.presente, revote)
    : null

/** Keeps, once, that the link's Presente finished or skipped the
 * tutorial (#1341): no device nor Session shows it to her again. A failed
 * write only shows it again next time. */
function useTutorialDone(link: {
  sessao?: string
  chave?: string
  presente?: string
}) {
  const [kept, setKept] = useState(false)
  return {
    kept,
    done: () => {
      if (kept) return
      setKept(true)
      markSwipeTutorial({ data: link }).catch(() => setKept(false))
    },
  }
}

/** Each não saved at once on the Link, and her batch from the list they
 * rebuilt (#1586). */
function linkLive(link: LinkSearch): LiveVotes<Film> {
  return {
    no: (film) =>
      saveVoteNo({ data: { ...link, film } }).then(
        (answer) => answer.ok,
        () => false,
      ),
    undo: (film) =>
      saveVoteNo({ data: { ...link, film, undo: true } }).then(
        (answer) => (answer.ok ? answer.replacements : null),
        () => null,
      ),
    round: () =>
      readVoteBatch({ data: link }).then((fresh) =>
        fresh && !fresh.closed ? fresh.round : [],
      ),
  }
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
  voter = null,
}: VoteScreenProps) {
  const { feito, erro, mudar = false } = search
  const { retry: failed, onSubmit, busy, lost } = useVotePost()
  const refusal = failed ? 'indisponivel' : erro
  const link = {
    sessao: search.sessao,
    chave: search.chave,
    presente: search.presente,
  }
  const screen = screenOf(deck, search, failed)
  const tutorial = useTutorialDone(link)
  const sent = Boolean(feito) && !failed
  const status = statusOf(sent ? feito : undefined, refusal, lost, owner)
  const voting = screen === 'vote' && deck !== null
  const header = (step: Step) => (
    <>
      <div className="flex flex-col gap-xs">
        <h1
          id="votar"
          className="text-display font-stretch-condensed text-balance"
        >
          {stepTitle(step) ?? screenTitle(screen, deck, erro)}
        </h1>
        {/* Under "Votos enviados", the same one line the link's list
            opens with on her return (#1355, #1457). */}
        {/* Tonight's film closed the Votos: the list no longer moves
            (#1587). */}
        {screen === 'results' && !deck?.closed && (
          <p className="max-w-[60ch] text-pretty text-fg-2">{VOTES.after}</p>
        )}
        {/* Her next round, right after the one she sent (#1530). */}
        {screen === 'vote' && sent && !mudar && step === 'cards' && (
          <p className="max-w-[60ch] text-pretty text-fg-2">
            {feito === 'mais' ? VOTES.moreFilms : VOTES.nextRound}
          </p>
        )}
      </div>
      {/* On the deck, its card says it (DeckStatus): not twice. */}
      {!(voting && step === 'cards') && status}
    </>
  )
  const cards = useHeldDeck(deck, voting, mudar)
  return (
    <ContentNotesLoader value={linkContentNotes(link)}>
      <PredictionBreakdownLoader value={linkPredictionBreakdown(link)}>
        <section aria-labelledby="votar" className="flex flex-col gap-lg">
          {!voting && header('cards')}
          {screen === 'stuck' && <BackToList home={home} plain />}
          {screen === 'none' && <BackToList home={home} plain={false} />}
          {screen === 'vote' && cards && (
            <VoteCards
              key={`${cards.version}:${cards.round.map((f) => f.id).join(',')}:${mudar}:${feito ?? ''}`}
              deck={cards}
              revote={mudar}
              action={votePath('votos', link)}
              onSubmit={onSubmit}
              sending={busy !== null}
              header={header}
              exit={home}
              voter={voter}
              draft={draftOf(link, mudar)}
              status={status}
              answered={answeredOf(search)}
              tutorial={{
                due: cards.tutorial === true && !tutorial.kept,
                done: tutorial.done,
              }}
              follow={link}
              live={linkLive(link)}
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
              dona={voter?.dono === true}
            />
          )}
        </section>
      </PredictionBreakdownLoader>
    </ContentNotesLoader>
  )
}

// The same-phone swipe's words (#1482, #1530). The hand-off says whose turn it is, how many films she votes on and
// that she gives at least one sim, and nothing of what the others voted.

/** "Bruno, Iara e Teo". */
const and = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

const PHONE_SWIPE = {
  /** The dialogs' name for a screen reader. */
  title: 'Escolher no celular',
  handoff: {
    title: (name: string) => `Passe o celular para ${name}`,
    /** Her turn (#1529): the list's size, and at least one sim. */
    task: (films: number) =>
      films === 1
        ? 'Vote em 1 filme e dê um sim.'
        : `Vote em ${films} filmes e dê pelo menos um sim.`,
    lead: 'Os votos de quem já passou ficam escondidos.',
    start: (name: string) => `Sou ${name}, começar`,
    away: (name: string) => `${name} não está aqui`,
    awayNote: (name: string) =>
      `${name} fica fora do match de hoje e pode votar depois pelo link da Sessão, no Cartaz.`,
  },
  match: {
    title: 'Deu match!',
    alone: 'Hoje é este!',
    who: (names: readonly string[]) => `${and(names)} toparam.`,
    /** The films ran out with no match (#1529): the most sins win. */
    most: 'O mais votado',
    mostLead: 'Nenhum filme teve o sim de todos. Fica o que teve mais sins.',
    /** The match ends the voting (#1511). */
    closed:
      'É o filme de hoje: os Votos fecharam. No Cartaz, um Dono desfaz pelo ⋯.',
  },
  /** Her turn had no sim (#1529): more films, in the same turn. */
  again: (films: number) =>
    `Nenhum sim ainda: mais ${films === 1 ? '1 filme' : `${films} filmes`}. Dê pelo menos um sim.`,
  /** Nobody here has a film left, and nobody said sim to any. */
  out: {
    title: 'Nenhum filme teve sim',
    lead: 'No Cartaz, mude o pedido para trazer outros filmes.',
  },
  /** Tonight's film is no longer open on this phone: the Votos closed. */
  closed: {
    title: 'A votação acabou',
    lead: 'O filme de hoje já foi escolhido. Veja no Cartaz.',
  },
  /** Nada agradou? while someone still waits for her turn (#1643): the
   * turn goes on, and the last one here asks for another list. */
  pass: {
    title: 'Nada agradou?',
    lead: (name: string) =>
      `Nenhum sim nos filmes que vieram. ${name} ainda vai votar: quem votar por último pode pedir outra lista.`,
    button: (name: string) => `Passar a vez para ${name}`,
  },
  cartaz: 'Ver o Cartaz',
  failed: 'Não deu para guardar os votos. Tente de novo pelo Cartaz.',
  /** What a screen reader hears on a card: her name and where she is. */
  card: (name: string, title: string, n: number, total: number) =>
    `${name}: ${title}, filme ${n} de ${total}`,
} as const

// The same-phone swipe (#1482, #1530): the Session's Votar opens it over
// the Cartaz, and the Dono's phone goes around the sofa, one Presente at a
// time (`phone-turns.ts`), turn after turn until a match (#1529). Each
// turn is the engine's deck for her: the others' sins first, the list's
// size, and at least one sim. Each card is the Link da Sessão's
// (`CardStep`: the drag, the four buttons, the sheet and the first-time
// tutorial), named for whoever holds the phone. Between turns, a hand-off
// says how many films and hides the votes; the first film everyone here
// said sim to is the match, a full screen with the poster, the names,
// where to watch it, a short rise (none under `prefers-reduced-motion`)
// and a vibration. The match is tonight's film at once (Hoje é este), and
// the voting ends; a Dono undoes it from the Cartaz's ⋯. Alone, the light
// version: "Hoje é este!" with no names. With no film left and no match,
// the film with the most sins here wins. Leaving keeps the turns in this
// browser: "Voltar à votação" reopens them where they stopped. A name in
// a film's sheet leads to `/nome/<QID>`, and Back comes to the same card
// with its sheet open (#1534).

/** What the phone posts: a turn's answers, a não the moment she taps it
 * (#1586), its Desfazer (`undo`), or her Nada agradou? (`moods`,
 * `request`). */
export type PhonePost = TurnPost & {
  love?: string[]
  hate?: string[]
  shared?: SharedAction
  rewatch: string[]
  undo?: string
  moods?: string[]
  request?: string
}

/** A post with nothing but `extra`, for `person`. */
const bare = (person: string, extra: Partial<PhonePost>): PhonePost => ({
  person,
  deck: [],
  yes: [],
  no: [],
  like: [],
  dislike: [],
  never: [],
  rewatch: [],
  ...extra,
})

type PhoneSwipeProps = {
  sharedPlan?: SharedPlan
  shared?: SharedTurn
  members?: SessionMember[]
  starter?: string
  session: string
  /** The turns kept when the flow was left: it opens on them. */
  resume: SavedTurns | null
  /** The next turn, after whose turn came before. */
  deal: (ask: DealAsk) => Promise<PhoneDeal | null>
  /** Sends one Presente's answers; false when they were not kept. */
  send: (post: PhonePost) => Promise<boolean>
  /** Makes the match tonight's film, when the turns' Votos did not (one
   * Presente away holds the engine's match back), or the film with the
   * most sins once the films ran out. */
  confirm: (film: string) => Promise<unknown>
  /** Back to the Cartaz under it. */
  close: () => void
}

/** The tutorial shows once on this device (#1341 asks the engine per
 * Presente; a phone that goes around asks the device). */
const TUTORIAL_KEY = 'filmes-swipe-tutorial'

function useDeviceTutorial(): TutorialProp {
  const [due, setDue] = useState(
    () => openStorage()?.getItem(TUTORIAL_KEY) === null,
  )
  return {
    due,
    done: () => {
      setDue(false)
      // A private window keeps nothing: the tutorial shows again.
      openStorage()?.setItem(TUTORIAL_KEY, 'visto')
    },
  }
}

/** The posts, one after another, and whether one failed. `settled` waits
 * for every post sent so far. */
function usePosts(send: PhoneSwipeProps['send']) {
  const chain = useRef<Promise<unknown> | null>(null)
  const [failed, setFailed] = useState(false)
  return {
    failed,
    post: (post: Parameters<PhoneSwipeProps['send']>[0]) => {
      chain.current = (chain.current ?? Promise.resolve()).then(async () => {
        if (!(await send(post))) setFailed(true)
      })
    },
    settled: () => chain.current ?? Promise.resolve(),
  }
}

/** Asks for the next turn whenever the turns wait for one, once the posts
 * before it are kept: the deck is the list after their redo. */
function useDeal(
  turns: Turns<PhoneFilm>,
  settled: () => Promise<unknown>,
  deal: PhoneSwipeProps['deal'],
  take: (deal: PhoneDeal | null) => void,
) {
  // The turn asked for: a new one asks again; null while none is asked.
  // The hand-off shows meanwhile: nobody waits for it (#1584).
  const key = asking(turns)
    ? `${turns.ask.after}:${turns.ask.again}:${turns.away.join(',')}`
    : null
  const ask = useEffectEvent((on: () => boolean) => {
    void settled()
      .then(() =>
        deal({
          starter: turns.starter,
          after: turns.ask.after,
          again: turns.ask.again,
          away: turns.away,
          ...(turns.ask.batch && { batch: true }),
        }),
      )
      .catch(() => null)
      .then((next) => {
        if (on()) take(next)
      })
  })
  useEffect(() => {
    if (key === null) return
    let on = true
    ask(() => on)
    return () => {
      on = false
    }
  }, [key])
}

/** Keeps the turns in this browser while the voting goes on, and forgets
 * them once it ended (#1530). */
function useKeepTurns(
  session: string,
  turns: Turns<PhoneFilm>,
  rewatch: ReadonlySet<string>,
  meta: Pick<SavedTurns, 'people' | 'voters'>,
) {
  useEffect(() => {
    saveVoting(
      session,
      unfinished(turns)
        ? ({ turns, rewatch: [...rewatch], ...meta } satisfies SavedTurns)
        : null,
    )
  }, [session, turns, rewatch, meta])
}

/** The turns, the films they name and her reveria (#401) per turn. */
function usePhoneTurns({
  session,
  resume,
  deal,
  send,
  starter,
}: PhoneSwipeProps) {
  const [turns, setTurns] = useState<Turns<PhoneFilm>>(
    () => resume?.turns ?? { ...startTurns<PhoneFilm>([]), starter },
  )
  const [meta, setMeta] = useState(() => ({
    people: resume?.people ?? [],
    voters: resume?.voters ?? [],
  }))
  const [rewatch, setRewatch] = useState<ReadonlySet<string>>(
    () => new Set(resume?.rewatch),
  )
  const [moods, setMoods] = useState<readonly string[]>([])
  const posts = usePosts(send)
  const apply = (step: ReturnType<typeof answer<PhoneFilm>>) => {
    setTurns(step.turns)
    // Her não, saved at once (#1586), before the turn's post.
    if (step.no && step.turns.person)
      posts.post(bare(step.turns.person, { no: [step.no] }))
    if (step.post) {
      const { person, yes } = step.post
      posts.post({
        ...step.post,
        rewatch: yes.filter((f) => rewatch.has(`${person} ${f}`)),
      })
    }
  }
  useDeal(turns, posts.settled, deal, (next) => {
    if (next) setMeta({ people: next.people, voters: next.turns })
    if (next?.moods) setMoods(next.moods)
    setTurns((t) =>
      dealt(
        t.people.length === 0 && next
          ? { ...t, people: next.turns.map((p) => p.person) }
          : t,
        next,
      ),
    )
  })
  useKeepTurns(session, turns, rewatch, meta)
  return { turns, setTurns, meta, rewatch, setRewatch, posts, apply, moods }
}

type PhoneState = ReturnType<typeof usePhoneTurns>

function StarterHeader({
  session,
  close,
  help,
  toggleHelp,
}: Pick<PhoneSwipeProps, 'session' | 'close'> & {
  help: boolean
  toggleHelp: (value: boolean) => void
}) {
  return (
    <div className="flex w-full shrink-0 items-center justify-between">
      <DeckExit
        href={'/sessoes/' + session}
        voted={false}
        ask={close}
        close={close}
      />
      <h2
        tabIndex={-1}
        className="text-title-l font-stretch-condensed outline-none"
      >
        {sharedVoting.title}
      </h2>
      <HelpButton expanded={help} show={() => toggleHelp(!help)} />
    </div>
  )
}

function StarterGrid({
  help,
  members,
  start,
}: {
  help: boolean
  members: SessionMember[]
  start: (person: string) => void
}) {
  return (
    <div
      key={help ? 'help' : 'members'}
      className="grid min-h-20 w-full grid-cols-2 gap-sm overflow-y-auto overscroll-contain p-1"
    >
      {help && (
        <p className="col-span-2 text-body-m text-fg-2">{sharedVoting.help}</p>
      )}
      {members.map((member) => (
        <button
          type="button"
          key={member.person}
          aria-label={sharedVoting.start(member.name)}
          onClick={() => start(member.person)}
          className="flex min-w-0 cursor-pointer flex-col items-center justify-center gap-sm rounded-md bg-sunken px-sm py-md text-title-s hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg active:bg-lifted"
        >
          <Avatar person={member} large />
          {member.name}
        </button>
      ))}
    </div>
  )
}

export function PhoneSwipe(props: PhoneSwipeProps) {
  const [help, toggleHelp] = useState(false)
  const [starter, choose] = useState<string | null>()
  const state = useSharedDeal({ ...props, starter: starter ?? undefined })
  if (state.current || props.shared)
    return <SharedPhone {...props} state={state} />
  if (!props.resume && props.members && starter !== null)
    return (
      <PhoneDialog compact>
        <StarterHeader
          session={props.session}
          close={props.close}
          help={help}
          toggleHelp={toggleHelp}
        />
        {props.sharedPlan && (
          <p className="text-body-m text-fg-2">
            {sharedVoting.plan(props.sharedPlan)}
          </p>
        )}
        <StarterGrid
          help={help}
          members={props.members}
          start={(person) => {
            if (state.busy) return
            choose(person)
            void state.refresh(bare(person, { shared: 'start' }))
          }}
        />
        <button
          type="button"
          className={buttonVariants({
            variant: 'option',
            className: 'shrink-0',
          })}
          onClick={() => {
            if (!state.busy) choose(null)
          }}
        >
          {sharedVoting.individual}
        </button>
        {state.recovery}
      </PhoneDialog>
    )
  return <PhoneVoting {...props} starter={starter ?? undefined} />
}

function sharedRequest(
  { starter, shared, deal, send }: PhoneSwipeProps,
  post?: PhonePost,
) {
  const read = () =>
    deal({
      starter: starter ?? shared?.person ?? post?.person,
      after: null,
      again: false,
      away: [],
    })
  const write = post
    ? async () => {
        if (!(await send(post))) throw new Error('Vote not acknowledged')
      }
    : undefined
  return { read, write }
}

function useSharedDeal(props: PhoneSwipeProps) {
  const { session, shared: resumed, close } = props
  const [current, setCurrent] = useState<PhoneDeal | null>(null)
  const [transition] = useState(votingTransition)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [rewatch, setRewatch] = useState(false)
  const accept = (next: PhoneDeal | null) => {
    if (!next) return close()
    const active = next.shared ?? next.tonight
    if (!active && resumed) close()
    setCurrent(active ? next : null)
    saveVoting(session, next.shared ? { shared: true } : null)
    setRewatch(false)
    setFailed(false)
  }
  const refresh = async (post?: PhonePost) => {
    if (busy || (post && failed)) return
    setBusy(true)
    try {
      const { read, write } = sharedRequest(props, post)
      const next = await transition.run(read, write)
      if (next !== undefined) accept(next)
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }
  useResumeVoting(resumed, refresh)
  const heading = useRef<HTMLHeadingElement>(null)
  const tutorial = useDeviceTutorial()
  return {
    current,
    busy,
    recovery: failed && (
      <VotingRecovery close={close} retry={() => void refresh()} />
    ),
    refresh,
    rewatch,
    setRewatch,
    heading,
    tutorial,
  }
}

function useResumeVoting(
  resumed: SharedTurn | undefined,
  refresh: () => Promise<void>,
) {
  const load = useEffectEvent(() => {
    if (resumed) void refresh()
  })
  useEffect(() => {
    const frame = requestAnimationFrame(() => load())
    return () => cancelAnimationFrame(frame)
  }, [])
}

function VotingRecovery({
  retry,
  close,
}: {
  retry: () => void
  close: () => void
}) {
  return (
    <dialog
      ref={showRecovery}
      aria-label="Falha na votação"
      onCancel={(event) => event.preventDefault()}
      data-theme="dark"
      className="fixed inset-0 m-auto w-[min(90vw,24rem)] rounded-md border border-line bg-raised p-lg text-center text-fg backdrop:bg-black/50"
    >
      <p role="alert" className="mb-md text-body">
        Não deu para atualizar a votação. Confira onde parou antes de votar de
        novo.
      </p>
      <div className="flex flex-col gap-sm">
        <button
          type="button"
          className={buttonVariants({ variant: 'option' })}
          onClick={retry}
        >
          Atualizar votação
        </button>
        <ToCartaz close={close} />
      </div>
    </dialog>
  )
}

function showRecovery(dialog: HTMLDialogElement | null) {
  if (dialog && !dialog.open) dialog.showModal()
}

function SharedPhone({
  state,
  ...props
}: PhoneSwipeProps & { state: ReturnType<typeof useSharedDeal> }) {
  return (
    <>
      <SharedScreen {...props} state={state} />
      {state.recovery}
    </>
  )
}

function SharedScreen({
  state,
  ...props
}: PhoneSwipeProps & { state: ReturnType<typeof useSharedDeal> }) {
  const { current } = state
  const { close } = props
  if (!current) return null
  if (current.tonight)
    return (
      <Match
        film={current.tonight}
        most={false}
        names={current.turns.map((p) => p.name)}
        settled={() => SETTLED}
        confirm={null}
        close={close}
        status={null}
      />
    )
  if (current.shared?.choosing)
    return (
      <SharedMatches
        films={current.films}
        close={close}
        choose={async (film) => {
          await props.confirm(film)
          await state.refresh()
        }}
      />
    )
  return <SharedTurnCard state={state} session={props.session} close={close} />
}

function SharedTurnCard({
  state,
  session,
  close,
}: Pick<PhoneSwipeProps, 'session' | 'close'> & {
  state: ReturnType<typeof useSharedDeal>
}) {
  const { current } = state
  const card = current && sharedCardOf(current)
  if (!card)
    return (
      <Between
        title="Não foi possível atualizar a votação"
        lead="Abra a votação de novo para continuar."
      >
        <ToCartaz close={close} />
      </Between>
    )
  const { film, turn, voter } = card
  if (!film)
    return (
      <SharedPause
        turn={turn}
        current={card.current}
        close={close}
        refresh={state.refresh}
      />
    )
  return (
    <SharedCard
      session={session}
      close={close}
      state={state}
      current={card.current}
      film={film}
      voter={voter}
      turn={turn}
    />
  )
}

function SharedPause({
  turn,
  current,
  close,
  refresh,
}: {
  turn: SharedTurn
  current: PhoneDeal
  close: () => void
  refresh: ReturnType<typeof useSharedDeal>['refresh']
}) {
  const { lead, starters } = sharedVoting.pause(turn, current.turns)
  return (
    <Between title={sharedVoting.lost} lead={lead}>
      <div className="flex w-full max-w-[28rem] flex-col gap-sm">
        {starters.map((member) => (
          <button
            type="button"
            key={member.person}
            className={buttonVariants({ variant: 'option' })}
            onClick={() =>
              void refresh(bare(member.person, { shared: 'retry' }))
            }
          >
            {sharedVoting.retry(member.name)}
          </button>
        ))}
      </div>
      <ToCartaz close={close} />
    </Between>
  )
}

function MatchPoster({ film }: { film: PhoneFilm }) {
  return (
    <div className="w-20 shrink-0">
      <TapeCase
        cover={
          <PosterCover
            src={film.card?.poster ?? null}
            title={film.title}
            alt=""
            sizes="80px"
          />
        }
      />
    </div>
  )
}

function SharedMatches({
  films,
  choose,
  close,
}: {
  films: PhoneFilm[]
  choose: (film: string) => Promise<void>
  close: () => void
}) {
  const [saving, save] = useState(false)
  const [failed, fail] = useState(false)
  const select = async (id: string) => {
    if (saving) return
    save(true)
    try {
      await choose(id)
    } catch {
      fail(true)
    }
    save(false)
  }
  return (
    <Between title={sharedVoting.results} lead={sharedVoting.discuss}>
      {failed && <p role="alert">Não deu para confirmar. Tente de novo.</p>}
      <div className="flex w-full flex-col divide-y divide-line text-left">
        {films.map((film) => (
          <MatchChoice
            key={film.id}
            film={film}
            saving={saving}
            select={select}
          />
        ))}
      </div>
      <ToCartaz close={close} />
    </Between>
  )
}

function MatchChoice({
  film,
  saving,
  select,
}: {
  film: PhoneFilm
  saving: boolean
  select: (id: string) => Promise<void>
}) {
  return (
    <div className="flex items-center gap-md py-md">
      <MatchPoster film={film} />
      <div className="flex flex-col items-start gap-xs">
        <h3 className="text-title-m">{film.title}</h3>
        {voteLines(film.namedVotes).map((line) => (
          <p className="text-body-m text-fg-2" key={line}>
            {line}
          </p>
        ))}
        <button
          disabled={saving}
          type="button"
          className={buttonVariants({
            variant: 'commit',
            className: 'mt-xs',
          })}
          aria-label={sharedVoting.choose + ' · ' + film.title}
          onClick={() => void select(film.id)}
        >
          {sharedVoting.choose}
        </button>
      </div>
    </div>
  )
}

function sharedCardOf(current: PhoneDeal) {
  const turn = current.shared
  if (!turn) return null
  const voter = current.turns.find((p) => p.person === turn.person)
  return voter ? { current, voter, turn, film: current.films[turn.at] } : null
}

function sharedAction(
  { refresh, rewatch }: ReturnType<typeof useSharedDeal>,
  person: string,
  id: string,
) {
  return (shared: SharedAction, vote?: SharedVote) => {
    const response = sharedResponse(vote)
    const again = vote !== response
    void refresh(
      bare(person, {
        shared,
        deck: [id],
        ...(response === 'want' || response === 'willing'
          ? { yes: [id], [response]: [id], ...(again && { love: [id] }) }
          : response && { [response]: [id] }),
        rewatch:
          (again || rewatch) && (response === 'want' || response === 'willing')
            ? [id]
            : [],
      }),
    )
  }
}

function ReactionPrompt({ stage }: { stage: Exclude<SharedStage, 'vote'> }) {
  return (
    <strong role="status" className="text-center text-title-s">
      <span>{sharedQuestion[stage === 'proposal' ? 'reaction' : stage]}</span>
      {stage === 'reaction' && (
        <span className="block text-caption text-fg-2">
          Sua nota será mantida
        </span>
      )}
    </strong>
  )
}

type PendingReaction = { id: string; stage: 'reaction' | 'rewatch' }

function currentStage(
  pending: PendingReaction | undefined,
  id: string,
  keepRating?: boolean,
): SharedStage {
  if (pending?.id !== id) return 'vote'
  return pending.stage === 'reaction' && !keepRating
    ? 'proposal'
    : pending.stage
}

function linkAnswer(vote: SharedVote): LinkVote {
  if (vote === 'want' || vote === 'willing') return 'yes'
  if (vote === 'love-want' || vote === 'love-willing') return 'again'
  if (vote === 'like') return 'ratedLike'
  if (vote === 'dislike') return 'ratedDislike'
  return vote
}

function useGestureControls(
  id: string,
  keepRating: boolean | undefined,
  answer: (vote: SharedVote) => void,
) {
  const [pending, setPending] = useState<PendingReaction>()
  const stage = currentStage(pending, id, keepRating)
  const seen = stage !== 'vote'
  const cancel = () => setPending(undefined)
  const cast = (side: Vote) => {
    const vote = sharedAnswer(
      stage,
      side === 'never' ? side : sharedChoice(side, stage),
    )
    if (vote === 'reaction' || vote === 'rewatch')
      return setPending({ id, stage: vote })
    cancel()
    answer(vote)
  }
  return {
    stage,
    cast,
    cancel: seen ? cancel : undefined,
    status: seen ? <ReactionPrompt stage={stage} /> : null,
  }
}

function useSharedControls(
  id: string,
  turn: SharedTurn,
  act: ReturnType<typeof sharedAction>,
) {
  const controls = useGestureControls(id, turn.keepRating, (vote) =>
    act('answer', vote),
  )
  return {
    ...controls,
    back: !controls.cancel && turn.at ? () => act('undo') : null,
    status:
      controls.status ??
      (turn.goal !== undefined ? (
        <SharedProgress turn={turn} pass={() => act('pass')} />
      ) : null),
  }
}

function SharedCard({
  session,
  close,
  state,
  current,
  film,
  voter,
  turn,
}: Pick<PhoneSwipeProps, 'session' | 'close'> & {
  state: ReturnType<typeof useSharedDeal>
  current: PhoneDeal
  film: PhoneFilm
  voter: LinkPerson
  turn: SharedTurn
}) {
  const { rewatch, setRewatch } = state
  const { at } = turn
  const { heading, tutorial } = state
  const act = sharedAction(state, voter.person, film.id)
  const controls = useSharedControls(film.id, turn, act)
  if (turn.handoff)
    return (
      <HandOff
        name={voter.name}
        films={turn.films.length}
        voter={voter}
        start={() => act('begin')}
        away={null}
        shared
        out={<ToCartaz close={close} />}
      />
    )
  return (
    <CardStep
      film={film}
      next={current.films[at + 1]}
      place={at + 1}
      total={turn.films.length}
      people={current.people}
      heading={heading}
      {...controls}
      exit={sessionPath(session)}
      close={close}
      voted={0}
      voter={voter}
      said={PHONE_SWIPE.card(voter.name, film.title, at + 1, turn.films.length)}
      rewatch={rewatch}
      onRewatch={setRewatch}
      tutorial={tutorial}
      keep={(): KeptPhone => ({ phone: session })}
    />
  )
}

function SharedProgress({
  turn,
  pass,
}: {
  turn: SharedTurn
  pass: () => void
}) {
  return (
    <>
      <p role="status" className="text-caption text-center">
        {sharedVoting.progress(turn)}
      </p>
      {turn.canPass && (
        <button
          type="button"
          onClick={pass}
          className={buttonVariants({ variant: 'option' })}
        >
          {sharedVoting.pass}
        </button>
      )}
    </>
  )
}

function PhoneVoting(props: PhoneSwipeProps) {
  const state = usePhoneTurns(props)
  return <PhoneScreen {...props} state={state} />
}

/** The screen the turns are on. */
function PhoneScreen({
  session,
  state,
  close,
  confirm,
}: PhoneSwipeProps & { state: PhoneState }) {
  const { turns, setTurns, posts, meta } = state
  const status = posts.failed ? <Alert>{PHONE_SWIPE.failed}</Alert> : null
  switch (turns.screen) {
    case 'cards':
      return (
        <TurnCards
          session={session}
          state={state}
          close={close}
          status={status}
        />
      )
    case 'handoff':
      return <TurnHandOff state={state} close={close} />
    case 'match':
    case 'most':
      return (
        <Match
          film={resultFilm(turns, meta.voters)}
          most={turns.screen === 'most'}
          names={together(turns) ? hereNames(meta.voters, turns) : null}
          settled={posts.settled}
          confirm={turns.confirmed ? null : confirm}
          close={close}
          status={status}
        />
      )
    case 'ask':
      return (
        <Ask
          moods={state.moods}
          next={nameOf(meta.voters, waitingAfter(turns))}
          pass={() => setTurns(pass)}
          send={(request) => {
            if (turns.person) posts.post(bare(turns.person, request))
            setTurns(asked)
          }}
          close={close}
        />
      )
    case 'deal':
      return null
    case 'out':
    case 'closed':
      return <Ended screen={turns.screen} close={close} />
  }
}

function pendingMatch(turns: Turns<PhoneFilm>) {
  return (
    turns.screen === 'match' &&
    !turns.confirmed &&
    !turns.away.length &&
    turns.answers.length > 0
  )
}

function resultFilm(turns: Turns<PhoneFilm>, voters: readonly LinkPerson[]) {
  const { film, person } = turns
  if (!film?.namedVotes || !pendingMatch(turns)) return film
  const name = nameOf(voters, person)
  const key = turns.answers.at(-1) === 'want' ? 'want' : 'willing'
  return name
    ? {
        ...film,
        namedVotes: {
          ...film.namedVotes,
          [key]: [...film.namedVotes[key], name],
        },
      }
    : film
}

/** The name of `person` among the voters; null for nobody. */
const nameOf = (voters: readonly LinkPerson[], person: string | null) =>
  person === null
    ? null
    : (voters.find((p) => p.person === person)?.name ?? person)

/** Whose turn it is: the Presente the phone is with. */
const voterOf = ({ meta, turns }: PhoneState) =>
  meta.voters.find((p) => p.person === turns.person)

/** Her cards, or the wait for them: "Começar" before her deck came
 * (#1584). */
function TurnCards({
  session,
  state,
  close,
  status,
}: {
  session: string
  state: PhoneState
  close: () => void
  status: ReactNode
}) {
  const person = voterOf(state)
  if (loading(state.turns)) return <TurnHandOff state={state} close={close} />
  if (!person) return null
  return (
    <PhoneCards
      session={session}
      state={state}
      voter={person}
      cartaz={sessionPath(session)}
      close={close}
      status={status ?? <Again turns={state.turns} />}
    />
  )
}

/** The phone handed to the next Presente. */
function TurnHandOff({
  state,
  close,
}: {
  state: PhoneState
  close: () => void
}) {
  const { turns, setTurns } = state
  const person = voterOf(state)
  if (!person) return null
  return (
    <HandOff
      name={person.name}
      films={turns.waiting === true ? null : turns.deck.length}
      voter={person}
      start={() => setTurns(begin)}
      away={together(turns) ? () => setTurns(skip) : null}
      out={<ToCartaz close={close} />}
    />
  )
}

/** Nada agradou? (#1586): her deck and her batch had no sim. While
 * someone here waits for her turn (`next`), she passes it on (#1643);
 * the last one asks for another list. */
function Ask({
  moods,
  next,
  pass,
  send,
  close,
}: {
  moods: readonly string[]
  next: string | null
  pass: () => void
  send: (request: { moods: string[]; request: string }) => void
  close: () => void
}) {
  if (next !== null) return <PassTurn name={next} pass={pass} close={close} />
  return (
    <PhoneDialog>
      <form
        className="flex w-full flex-col gap-lg text-left"
        action={(form) => {
          const words = form.get('pedido')
          send({
            moods: form
              .getAll('pedir-clima')
              .filter((v): v is string => typeof v === 'string'),
            request: typeof words === 'string' ? words : '',
          })
        }}
      >
        <VoteAsk moods={moods} />
      </form>
      <ToCartaz close={close} />
    </PhoneDialog>
  )
}

/** Nada agradou? with someone still to vote: the turn goes on to her. */
function PassTurn({
  name,
  pass,
  close,
}: {
  name: string
  pass: () => void
  close: () => void
}) {
  const copy = PHONE_SWIPE.pass
  return (
    <PhoneDialog>
      <h2 tabIndex={-1} className={HEADING}>
        {copy.title}
      </h2>
      <p className="text-body-l text-balance text-fg-2">{copy.lead(name)}</p>
      <button
        type="button"
        onClick={pass}
        className={buttonVariants({ variant: 'big' })}
      >
        {copy.button(name)}
      </button>
      <ToCartaz close={close} />
    </PhoneDialog>
  )
}

/** The line of a deck dealt again, on more films (`again`). */
function Again({ turns }: { turns: Turns<PhoneFilm> }) {
  if (!turns.again) return null
  return (
    <p role="status" className="text-caption">
      {PHONE_SWIPE.again(turns.deck.length)}
    </p>
  )
}

/** The voting is over, or closed under her: back to the Cartaz. */
function Ended({
  screen,
  close,
}: {
  screen: 'out' | 'closed'
  close: () => void
}) {
  return (
    <Between title={PHONE_SWIPE[screen].title} lead={PHONE_SWIPE[screen].lead}>
      <button
        type="button"
        onClick={close}
        className={buttonVariants({ variant: 'big' })}
      >
        {PHONE_SWIPE.cartaz}
      </button>
    </Between>
  )
}

/** The names of who takes turns tonight. */
const hereNames = (voters: readonly LinkPerson[], turns: Turns<PhoneFilm>) => {
  const people = new Set(turns.people)
  const away = new Set(turns.away)
  return voters
    .filter((p) => people.has(p.person) && !away.has(p.person))
    .map((p) => p.name)
}

type PhoneCardsProps = {
  session: string
  state: PhoneState
  voter: Voter & { person: string }
  cartaz: string
  close: () => void
  status: ReactNode
}

/** Her deck: the Link's card, named for her. */
function PhoneCards({
  session,
  state,
  voter,
  cartaz,
  close,
  status,
}: PhoneCardsProps) {
  const { turns, meta, rewatch, setRewatch, apply, setTurns } = state
  const heading = useRef<HTMLHeadingElement>(null)
  const tutorial = useDeviceTutorial()
  const at = turns.answers.length
  const film = turns.deck[at]
  useFocusOnCard(heading, at)
  if (!film) return null
  const key = `${voter.person} ${film.id}`
  return (
    <CardStep
      film={film}
      next={turns.deck[at + 1]}
      place={at + 1}
      total={turns.deck.length}
      people={meta.people}
      heading={heading}
      cast={(vote: Vote) => apply(answer(turns, vote))}
      back={
        at > 0
          ? () => {
              // Desfazer on a saved não takes it back (#1586).
              const film = undoneNo(turns)
              setTurns(undo)
              if (film) state.posts.post(bare(voter.person, { undo: film }))
            }
          : null
      }
      exit={cartaz}
      close={close}
      // The phone keeps her answers until the match ("Voltar à votação"),
      // so Sair never asks whether to lose them.
      voted={0}
      voter={voter}
      said={PHONE_SWIPE.card(voter.name, film.title, at + 1, turns.deck.length)}
      rewatch={rewatch.has(key)}
      onRewatch={(on) =>
        setRewatch((films) => {
          const next = new Set(films)
          if (on) next.add(key)
          else next.delete(key)
          return next
        })
      }
      status={status}
      tutorial={tutorial}
      keep={(): KeptPhone => ({ phone: session })}
    />
  )
}

/** After each answer, the next card's title takes the focus. */
function useFocusOnCard(
  heading: RefObject<HTMLHeadingElement | null>,
  at: number,
) {
  const shown = useRef(at)
  useEffect(() => {
    if (shown.current === at) return
    shown.current = at
    heading.current?.focus()
  }, [at, heading])
}

/** A full screen over the Cartaz, dark in both themes like the deck, open
 * from the start, with its heading focused. */
function PhoneDialog({
  children,
  compact,
}: {
  children: ReactNode
  compact?: boolean
}) {
  return (
    <dialog
      ref={(dialog) => {
        if (!dialog || dialog.open) return
        if (typeof dialog.showModal === 'function') dialog.showModal()
        else dialog.open = true
        dialog.querySelector<HTMLElement>('h2')?.focus()
      }}
      aria-label={PHONE_SWIPE.title}
      // Esc never drops the turns: the way out is the Cartaz's link.
      onCancel={(event) => event.preventDefault()}
      data-theme="dark"
      className="fixed inset-0 z-40 m-0 flex h-dvh max-h-none w-full max-w-none flex-col overflow-y-auto border-0 bg-canvas p-0 font-ui text-fg"
    >
      <div
        className={`mx-auto flex w-full max-w-[30rem] flex-1 flex-col items-center justify-center px-4 pt-top-safe pb-tab-safe text-center wrap-anywhere ${compact ? 'min-h-0 gap-sm' : 'gap-md'}`}
      >
        {children}
      </div>
    </dialog>
  )
}

const HEADING = 'text-display font-stretch-condensed text-balance outline-none'

type HandOffProps = {
  shared?: boolean
  name: string
  /** How many films her turn has; null while her deck is on the way. */
  films: number | null
  voter: Voter
  start: () => void
  /** "Iara não está aqui", while someone else is here. */
  away: (() => void) | null
  /** The way back to the Cartaz. */
  out: ReactNode
}

/** Between turns: whose turn it is, and nothing of the votes so far. */
function HandOff(props: HandOffProps) {
  const [training, train] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  if (training)
    return (
      <DeckDialog heading={heading} said={VOTES.tutorial.card}>
        <SwipeTutorial shared={!!props.shared} close={() => train(false)} />
      </DeckDialog>
    )
  return <HandOffActions {...props} practice={() => train(true)} />
}

function HandOffActions({
  practice,
  shared,
  name,
  films,
  voter,
  start,
  away,
  out,
}: HandOffProps & { practice: () => void }) {
  const { handoff } = PHONE_SWIPE
  return (
    <PhoneDialog>
      <span aria-hidden="true" className="grid size-16 place-items-center">
        <span className="scale-[2.5]">
          <Avatar person={voter} />
        </span>
      </span>
      <h2 tabIndex={-1} className={HEADING}>
        {handoff.title(name)}
      </h2>
      {films !== null && (
        <p className="text-body-l text-balance">
          {shared ? sharedVoting.count(films) : handoff.task(films)}
        </p>
      )}
      {!shared && <p className="text-body-l text-fg-2">{handoff.lead}</p>}
      <div className="flex w-full flex-col gap-sm">
        <button
          type="button"
          onClick={start}
          className={buttonVariants({ variant: 'big' })}
        >
          {handoff.start(name)}
        </button>
        <button
          type="button"
          onClick={practice}
          className={buttonVariants({ variant: 'option' })}
        >
          Treinar
        </button>
        {away && (
          <>
            <button
              type="button"
              onClick={away}
              className={buttonVariants({ variant: 'option' })}
            >
              {handoff.away(name)}
            </button>
            <p className="text-caption text-fg-2">{handoff.awayNote(name)}</p>
          </>
        )}
      </div>
      {out}
    </PhoneDialog>
  )
}

/** The poster rises once into place; under `prefers-reduced-motion` it
 * stands. It is visible from the first frame either way. */
function rise(element: HTMLElement | null) {
  if (!element || typeof element.animate !== 'function') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  element.animate(
    [
      { transform: 'translateY(24px) scale(0.92) rotate(-3deg)' },
      { transform: 'none' },
    ],
    {
      duration: 520,
      easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
    },
  )
}

/** The phone says it too, where it can. */
function buzz() {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator)
    navigator.vibrate([40, 60, 120])
}

/** A promise already settled: nothing waits yet. */
const SETTLED: Promise<unknown> = Promise.resolve()

/** The match is tonight's film (#1511): once every turn's Votos are
 * kept, the phone confirms it too, for the night one Presente was away and
 * the engine's match waited for her, and the film with the most sins once
 * the films ran out (#1529). A failure leaves the Votos as they are; the
 * Cartaz still has Hoje é este. Gives the way back to the Cartaz, which
 * waits for both. `confirm` null: the engine made it tonight's film. */
function useConfirmMatch(
  film: string | undefined,
  settled: () => Promise<unknown>,
  confirm: ((film: string) => Promise<unknown>) | null,
  close: () => void,
) {
  const done = useRef<Promise<unknown>>(SETTLED)
  const send = useEffectEvent((id: string) => {
    done.current = settled()
      .then(() => confirm?.(id))
      .catch(() => undefined)
  })
  useEffect(() => {
    if (film) send(film)
  }, [film])
  // The Cartaz is read again on the way back: only after the Votos and
  // the confirmation are kept, or it would show the list before the match.
  return () => void done.current.then(close)
}

type MatchProps = {
  film: PhoneFilm | null
  most: boolean
  /** Who said sim; null alone, the light version. */
  names: readonly string[] | null
  settled: () => Promise<unknown>
  confirm: ((film: string) => Promise<unknown>) | null
  close: () => void
  status: ReactNode
}

/** The match: "Deu match!", the poster, who said sim (none alone), where
 * to watch it and the way to the Cartaz. `most`: no film had every sim,
 * and the one with the most is tonight's. */
function Match({
  film,
  most,
  names,
  settled,
  confirm,
  close,
  status,
}: MatchProps) {
  const { match } = PHONE_SWIPE
  useEffect(buzz, [film?.id])
  const leave = useConfirmMatch(film?.id, settled, confirm, close)
  if (!film) return null
  return (
    <PhoneDialog>
      <h2 tabIndex={-1} className={HEADING}>
        {most ? match.most : names ? match.title : match.alone}
      </h2>
      {most && <p className="text-body-l text-fg-2">{match.mostLead}</p>}
      <div ref={rise} className="w-[min(56vw,32dvh,240px)]">
        <TapeCase
          cover={
            <PosterCover
              src={film.card?.poster ?? null}
              title={film.title}
              alt=""
              sizes="240px"
              load="priority"
            />
          }
        />
      </div>
      <p className="text-title-l text-balance">{film.title}</p>
      {film.namedVotes && (
        <div className="flex flex-col gap-xs text-body-m">
          {voteLines(film.namedVotes).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      {names && !most && (
        <p className="text-body-l text-fg-2">{match.who(names)}</p>
      )}
      <div className="w-full text-left">
        <WatchProvidersBlock providers={film.sheet?.watchProviders} />
      </div>
      {status}
      <p className="text-caption text-fg-2">{match.closed}</p>
      <button
        type="button"
        onClick={leave}
        className={buttonVariants({ variant: 'big' })}
      >
        {PHONE_SWIPE.cartaz}
      </button>
    </PhoneDialog>
  )
}

/** The quiet way back to the Cartaz under the swipe. */
function ToCartaz({ close }: { close: () => void }) {
  return (
    <button
      type="button"
      onClick={close}
      className={buttonVariants({
        variant: 'link',
        className: 'justify-center',
      })}
    >
      {PHONE_SWIPE.cartaz}
    </button>
  )
}

/** Between rounds, or at the end of the list. */
function Between({
  title,
  lead,
  busy = false,
  children,
}: {
  title: string
  lead: string
  busy?: boolean
  children?: ReactNode
}) {
  return (
    <PhoneDialog>
      <h2 tabIndex={-1} className={HEADING}>
        {title}
      </h2>
      <p role="status" aria-busy={busy} className="text-body-l text-fg-2">
        {lead}
      </p>
      {children}
    </PhoneDialog>
  )
}

/** Where she is in the tutorial: a dot per step, the current one filled,
 * read as "Dica 1 de 5", so it never reads as the deck's film count
 * (#1415). */
function StepDots({ place, total }: { place: number; total: number }) {
  return (
    <p className="flex flex-1 items-center gap-xs">
      <span className="sr-only">{VOTES.tutorial.of(place, total)}</span>
      {Array.from({ length: total }, (_, at) => (
        <span
          key={at}
          aria-hidden="true"
          className={`size-2 rounded-full border border-fg ${at + 1 === place ? 'bg-fg' : ''}`}
        />
      ))}
    </p>
  )
}

function useDemonstration(demo: boolean, expected: Exclude<Vote, 'never'>) {
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (
      !demo ||
      expected === 'want' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const move = {
      yes: 'translateX(35%)',
      no: 'translateX(-35%)',
      like: 'translateY(-23%)',
      dislike: 'translateY(23%)',
    }[expected]
    const animation = card.current?.animate(
      [{ transform: 'none' }, { transform: move }, { transform: 'none' }],
      { duration: 1100, easing: 'ease-in-out' },
    )
    return () => animation?.cancel()
  }, [demo, expected])
  return card
}

function usePractice(shared: boolean, close: () => void) {
  const [state, setState] = useState(firstPractice)
  const steps = practiceSteps(shared)
  const step = steps[state.at]!
  const stage: SharedStage =
    shared && step.vote === 'like' ? 'reaction' : 'vote'
  const expected = (
    { '→': 'yes', '←': 'no', '↑': 'like', '↓': 'dislike' } as const
  )[step.arrow]
  const attempt = (action: Vote | 'short') => {
    const next = tryPractice(
      state,
      steps,
      shared && action !== 'short' && action !== 'never'
        ? sharedChoice(action, stage)
        : action,
    )
    if (next) setState(next)
    else close()
  }
  const toss = useThrow(attempt)
  const answer = (vote: Vote, from?: Parameters<typeof toss.fling>[1]) => {
    if (vote === expected) toss.fling(vote, from)
    else attempt(vote)
  }
  const swipe = useSwipe({
    card: expected,
    answer,
    enabled: !toss.leaving,
    tap: () => {},
    short: () => attempt('short'),
  })
  useArrowKeys(!toss.leaving, answer, () => {})
  const demo = state.errors >= 2 && !swipe.held && !toss.leaving
  const card = useDemonstration(demo, expected)
  const cue: Cue | null =
    cueOf(swipe, toss) ?? (demo ? { vote: expected, near: 1 } : null)
  return {
    swipe,
    toss,
    card,
    expected,
    answer,
    cue,
    state,
    step,
    stage,
    total: steps.length,
  }
}

function ExampleCard({
  shared,
  practice: { card, expected, swipe, toss, cue, stage },
}: {
  shared: boolean
  practice: ReturnType<typeof usePractice>
}) {
  return (
    <div className="grid min-h-64 flex-1 place-items-center overflow-hidden px-sm py-xs [container-type:size]">
      <article
        key={expected}
        ref={card}
        {...swipe.handlers}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget) toss.finish()
        }}
        style={{
          width: 'min(100cqw, 460px, calc(100cqh * 2 / 3))',
          ...(toss.style ?? {
            transform: placed(swipe.drag),
            transition: resting(swipe.held),
          }),
        }}
        className="relative grid aspect-[2/3] touch-none cursor-grab place-items-center overflow-hidden rounded-md border border-line-strong bg-sunken text-fg-2 select-none"
      >
        <InlineIcon name="film" className="size-16" />
        <span className="absolute inset-x-0 bottom-0 px-lg pb-lg text-title-m text-fg">
          {VOTES.tutorial.card}
        </span>
        {cue && (
          <SwipeStamp
            stage={shared ? stage : undefined}
            shared={shared}
            {...cue}
          />
        )}
      </article>
    </div>
  )
}

function SwipeTutorial({
  shared,
  close,
}: {
  shared: boolean
  close: () => void
}) {
  const practice = usePractice(shared, close)
  const { expected, answer, cue, state, step, total, swipe, toss } = practice
  return (
    <>
      <SwipeTint cue={cue} held={swipe.held} />
      <div className="mx-auto flex w-full max-w-[30rem] items-center gap-sm px-4 pt-top-safe">
        <span className="text-title-s">Treino</span>
        <StepDots place={state.at + 1} total={total} />
        <button
          type="button"
          onClick={close}
          className={buttonVariants({
            variant: 'link',
            className: 'min-h-touch px-sm text-fg',
          })}
        >
          {VOTES.tutorial.skip}
        </button>
      </div>
      <ExampleCard shared={shared} practice={practice} />
      <div className="mx-auto flex w-full max-w-[30rem] flex-col gap-xs px-4 py-sm">
        <h2
          key={expected}
          ref={focusPractice}
          tabIndex={-1}
          className="text-title-l font-stretch-condensed outline-none"
        >
          {step.title}
        </h2>
        <p role="status" className="text-body text-fg-2">
          {state.hint ||
            (step.direction
              ? 'Arraste ' +
                step.direction +
                ' ' +
                step.arrow +
                ' ou use o botão.'
              : 'Toque em Quero para mostrar entusiasmo.')}
        </p>
      </div>
      <DeckButtons
        stage={practice.stage}
        shared={shared}
        cast={answer}
        cue={cue}
        held={swipe.held}
        busy={toss.leaving}
        quitting={false}
      />
    </>
  )
}

function focusPractice(title: HTMLHeadingElement | null) {
  title?.focus()
}
