import { Textarea } from './shadcn/textarea'
import { buzz } from './buzz'
import { SessionButton } from './session-button'
import {
  practiceSteps,
  practiceCue,
  voteLabel,
  sharedAnswer,
  sharedQuestion,
  reactionOptions,
  type SharedStage,
  type SharedChoice,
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
import { ActionHint, PressedPill } from './ds/segmented-links'
import { CHOSEN_PRESSED } from './ds/button-class'
import { NEVER_AGAIN } from './account-labels'
import type {
  VoteDeck,
  DealAsk,
  PhoneDeal,
  PhoneFilm,
} from '#/platform/session-votes'
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useState,
  useEffectEvent,
  useRef,
  type FormEventHandler,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
  type RefObject,
} from 'react'
import {
  type Vote,
  type LinkVote,
  linkYes,
  placed,
  useDemonstration,
  resting,
  useSwipe,
  answerSide,
  sharedChoice,
  type Cue,
  VOTE_ASK,
  VOTES,
  SIDE,
  refillDeck,
  draftKey,
  clearDraft,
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
import { SwipeTint } from './session-frame'
import {
  votePath,
  type VoteNotice,
  type VoteRefusal,
  sessionPath,
} from '#/content/paths'
import { cx } from './ds/cx'
import { Option } from './ds/option'
import { FormButton, AppLink, BusyLabel } from './ds/button'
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
import { ScreenBackLink } from './ds/screen-back-link'
import { PAGE_TITLE } from './ds/page-title'
import { Alert, PostFailed } from './ds/notice'
import { linkContentNotes, linkPredictionBreakdown } from '#/content/film-page'
import { ContentNotesLoader, PredictionBreakdownLoader } from './film-loaders'
import { SessionFilmSheet } from './session-film-sheet'
import { takeSheet } from './kept-sheet'
import { SheetWantedToggle } from './guest-link'
import { LinkFilmList, VotedOptions } from './session-link'
import { AheadPoster, VoteCard } from './vote-card'
import type { LinkPerson } from '#/platform/session-link'
import { PosterCover, BlankCover } from './ds/film-cover'
import { openStorage } from './billboard-marks'
import { WatchProvidersBlock } from './watch-providers'

const LINK_BUTTON = buttonVariants({ variant: 'link' })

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
        {REWATCH.label}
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
      <FormButton type="button" onClick={onPress} variant="option">
        {NEVER_AGAIN.label}
      </FormButton>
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
      className="flex flex-col gap-2.5 rounded-md border border-line bg-raised p-4"
    >
      <h2
        id="pedir-votos"
        className="text-title-m font-stretch-condensed text-balance"
      >
        {VOTE_ASK.title}
      </h2>
      <p className="text-body-m text-pretty text-fg-2">{VOTE_ASK.lead}</p>
      {moods.length > 0 && (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-control-s">
            {VOTE_ASK.moods}{' '}
            <span className="font-normal text-fg-2">{VOTE_ASK.moodsHint}</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {moods.map((mood) => (
              <Option key={mood} name="pedir-clima" value={mood}>
                {mood}
              </Option>
            ))}
          </div>
        </fieldset>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-control-s">
          {VOTE_ASK.request}{' '}
          <span className="font-normal text-fg-2">{VOTE_ASK.requestHint}</span>
        </span>
        <Textarea name="pedido" rows={2} />
      </label>
      <SessionButton
        type="submit"
        disabled={sending}
        variant="option"
        className="self-start"
      >
        {VOTE_ASK.send}
      </SessionButton>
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

/** Her Votos on the deck, with those a draft kept: they come back on their own films, the answered ones first (#4995). */
function useKeptVotes(
  films: readonly Film[],
  setFilms: (films: readonly Film[]) => void,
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
      if (kept.votes.length > 0) {
        const byId = new Map(films.map((film) => [film.id, film]))
        setFilms(kept.films.flatMap((id) => byId.get(id) ?? []))
        setVotes(kept.votes)
      }
      rewatch.restore(kept.rewatch)
    },
  )
  return [votes, setVotes] as const
}

/** The Votos cast so far, a film each in order, and what the live region
 * says. After each Voto, the next card's title takes the focus; after the
 * last, the recap's title, and the live region says the count. */
function useVotes(
  films: readonly Film[],
  setFilms: (films: readonly Film[]) => void,
  kept: readonly LinkVote[],
  draft: string | null,
  rewatch: ReturnType<typeof useRewatch>,
) {
  const [votes, setVotes] = useKeptVotes(films, setFilms, kept, draft, rewatch)
  const [said, setSaid] = useState('')
  const recap = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)
  const film = films[votes.length]
  useEffect(() => {
    if (moved.current && !film) recap.current?.focus()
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
    if (draft) clearDraft(draft)
    setVotes([])
  }
  return {
    votes,
    said,
    say: setSaid,
    film,
    recap,
    cast,
    back,
    change,
    restart,
  }
}

/** The films she saw and would rewatch (#401), from their sheets. */
function useRewatch(initial?: readonly string[]) {
  const [films, setFilms] = useState<ReadonlySet<string>>(
    () => new Set(initial),
  )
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
  ArrowLeft: answerSide.left,
  ArrowRight: answerSide.right,
  ArrowUp: answerSide.up,
  ArrowDown: answerSide.down,
}

/** The key that opens the film's sheet, as the card's "i" button does:
 * ↑ is Vi e gostei, on the keys and on the buttons alike (#939). */
const INFO_KEY = 'i'

/** The arrow keys answer while a card is up, outside the fields; "i"
 * opens the sheet. A layout effect: they listen from the frame that shows the
 * card, where a slow computer lost a key pressed on it (#3279). */
function useArrowKeys(
  active: boolean,
  cast: (vote: Vote) => void,
  open: () => void,
) {
  useLayoutEffect(() => {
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
  skipDoubleTapZoom?: boolean
  busy?: boolean
  pass?: ReactNode
  stage: SharedStage
  cancel?: () => void
  film: Film
  /** The film behind it, if any. */
  next: Film | undefined
  ahead: Film | undefined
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
function useDeckState({ tutorial, film }: CardStepProps) {
  const [sheet, setSheet] = useState(false)
  const [quitting, setQuitting] = useState(false)
  const live = useHydrated()
  const [training, train] = useState(tutorial.due)
  // Back from a name in the sheet (#1534) opens it again on this card.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (takeSheet(film.id)) setSheet(true)
    })
    return () => cancelAnimationFrame(frame)
  }, [film.id, setSheet])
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
            if (tutorial.due) tutorial.done()
          }
        : null,
    showGuide: () => train(true),
  }
}

/** The tutorial a deck gets: whether it is still due for her, and what
 * keeps that she finished or skipped it. */
type TutorialProp = { due: boolean; done: () => void }

function useCardStep(step: CardStepProps) {
  const { film, cast: answer, stage } = step
  const state = useDeckState(step)
  const { sheet, setSheet, quitting, guide } = state
  const enabled = !step.busy && !quitting && guide === null
  const open = () => enabled && setSheet(true)
  const swipe = useSwipe({ card: film.id, answer, tap: open, enabled })
  useArrowKeys(!sheet && enabled, answer, stage === 'vote' ? open : () => {})
  return { state, open, swipe, answer, cue: swipe.cue }
}

/** A card up, the next one behind it, and its full sheet when she opens
 * it, in a modal dialog over the page, dark in both themes (#420). The
 * first time, the tutorial covers it (#1341); after, "?" opens it again.
 */
function CardStep(input: Omit<CardStepProps, 'heading'>) {
  const heading = useRef<HTMLHeadingElement>(null)
  const props = { ...input, heading }
  const { said } = input
  const motion = useCardStep(props)
  const { sheet, guide } = motion.state
  return (
    <>
      <VotingDialog
        busy={input.busy}
        heading={heading}
        said={guide ? VOTES.tutorial.card : said}
      >
        {guide ? (
          <SwipeTutorial close={guide} film={input.film} />
        ) : (
          <VotingCard step={props} motion={motion} />
        )}
      </VotingDialog>
      {sheet && <DeckSheet step={props} motion={motion} />}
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
  const { film, status } = step
  const { state, swipe, cue } = motion
  const { quitting } = state
  const bar = <DeckBar step={step} state={state} />
  if (step.stage !== 'vote')
    return (
      <>
        {bar}
        <ReactionPrompt stage={step.stage} film={film} cast={step.cast} />
      </>
    )
  return (
    <>
      <SwipeTint cue={cue} held={swipe.held} />
      {bar}
      {voteLines(film.namedVotes).map((line) => (
        <p
          key={line}
          className="mx-auto w-full max-w-120 px-4 text-center text-body-m wrap-anywhere"
        >
          {line}
        </p>
      ))}
      {status && (
        <div className="mx-auto flex w-full max-w-120 flex-col gap-1.5 px-4 pb-1.5">
          {status}
        </div>
      )}
      {/* While Sair asks, the deck waits, and looks it (round 5). */}
      <DeckStage
        film={film}
        next={step.next}
        ahead={step.ahead}
        heading={step.heading}
        viewer={step.people.find((p) => p.owner)?.slug ?? null}
        motion={motion}
      />
      <DeckButtons
        motion={motion}
        quitting={quitting}
        skipDoubleTapZoom={step.skipDoubleTapZoom ?? false}
      />
    </>
  )
}

type CardMotion = Omit<ReturnType<typeof useCardStep>, 'state' | 'open'>

/** The round buttons under the stage. */
function DeckButtons({
  motion: { answer, cue, swipe },
  quitting = false,
  skipDoubleTapZoom = false,
}: {
  skipDoubleTapZoom?: boolean
  motion: CardMotion
  quitting?: boolean
}) {
  return (
    // Under the card, in the middle of the stage: no `mx-auto`, which starts
    // a wide window's column at its left edge (base.css).
    <div className="w-full max-w-page self-center px-4 pt-2 pb-sheet-foot">
      <VoteButtons
        cast={answer}
        cue={cue}
        held={swipe.held}
        busy={quitting}
        skipDoubleTapZoom={skipDoubleTapZoom}
      />
    </div>
  )
}

function DeckStage({
  motion,
  film,
  next,
  ahead,
  heading,
  viewer = null,
}: {
  motion: CardMotion & {
    state?: ReturnType<typeof useDeckState>
    card?: RefObject<HTMLElement | null>
    open?: () => void
  }
  film: Film
  next?: Film
  ahead?: Film
  heading?: CardStepProps['heading']
  viewer?: string | null
}) {
  const { swipe, cue, state } = motion
  const stage = useRef<HTMLDivElement>(null)
  const poster = ahead?.card?.poster
  const quitting = state?.quitting
  return (
    <div
      ref={stage}
      className={`grid min-h-64 flex-1 place-items-center px-2 py-1.5 [container-type:size] ${quitting ? 'opacity-50' : ''}`}
    >
      {next && (
        <VoteCard
          key={next.id}
          film={next}
          viewer={viewer}
          behind={{ progress: swipe.progress }}
        />
      )}
      <VoteCard
        key={film.id}
        film={film}
        viewer={viewer}
        top={{
          heading,
          example: motion.card,
          open: motion.open,
          cue,
          handlers: swipe.handlers,
          style: {
            transform: placed(swipe.drag),
            transition: resting(swipe.held),
          },
        }}
      />
      {poster && (
        <AheadPoster key={`ahead-${film.id}`} stage={stage} src={poster} />
      )}
    </div>
  )
}

function blockVote(event: SyntheticEvent) {
  event.preventDefault()
  event.stopPropagation()
}

/** The deck's modal dialog, open from the start, with the title focused
 * and its own live region: the dialog makes the page under it inert, its
 * live region too (round 3 of #420). */
function VotingDialog({
  busy,
  heading,
  said,
  children,
}: {
  busy?: boolean
  heading?: RefObject<HTMLHeadingElement | null>
  said?: string
  children: ReactNode
}) {
  return (
    <dialog
      ref={(dialog) => {
        if (!dialog || dialog.open) return
        if (typeof dialog.showModal === 'function') dialog.showModal()
        else dialog.open = true
        if (heading) heading.current?.focus()
        else dialog.querySelector<HTMLElement>('h2')?.focus()
      }}
      aria-busy={busy}
      onClickCapture={busy ? blockVote : undefined}
      onKeyDown={
        busy
          ? (event) => {
              if (event.key !== 'Tab') blockVote(event)
            }
          : undefined
      }
      aria-label={heading ? VOTES.title : PHONE_SWIPE.title}
      // Esc closes the sheet over it, never the deck.
      onCancel={(event) => event.preventDefault()}
      data-theme="dark"
      // Before the JavaScript opens it, it still covers the page (#1038).
      className={`fixed inset-0 z-40 m-0 flex h-dvh max-h-none w-full max-w-none flex-col overflow-y-auto border-0 bg-canvas p-0 font-ui text-fg ${heading ? 'overflow-x-hidden' : ''}`}
    >
      {heading && (
        <p
          role="status"
          className={
            busy
              ? 'absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-md bg-raised px-3 py-2.5 text-body-m border border-line'
              : 'sr-only'
          }
        >
          {busy ? 'Salvando voto…' : said}
        </p>
      )}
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
  step,
  motion,
}: {
  step: CardStepProps
  motion: ReturnType<typeof useCardStep>
}) {
  const close = () => motion.state.setSheet(false)
  const { film, people, heading, rewatch, onRewatch, keep } = step
  const cast = (vote: Vote) => {
    close()
    motion.answer(vote)
  }
  return (
    <SessionFilmSheet
      id={film.id}
      onClose={() => {
        close()
        heading.current?.focus()
      }}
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
          <VoteButtons cast={cast} />
          <NeverAgainButton onPress={() => cast('never')} />
        </>
      }
    />
  )
}

const BACK_ARROW = <InlineIcon name="arrow" className="size-6 rotate-180" />

/** On top of the deck: the way out to the link's list, where she is, "?"
 * for the tutorial again (#1341), and Desfazer, which takes back the last
 * card's answer. */
function DeckBar({
  step,
  state,
}: {
  step: CardStepProps
  state: ReturnType<typeof useDeckState>
}) {
  const { voter, exit, close, voted, heading } = step
  const { quitting, setQuitting, showGuide } = state
  // Before the JavaScript (#1038), Sair cannot ask first, so it is a plain
  // link, and the browser's back takes an answer back.
  const live = useHydrated()
  return (
    <>
      <div className="mx-auto w-full max-w-120 px-4 pt-top-safe">
        <div className="flex items-center gap-2">
          {deckNavigation(step, live, () => setQuitting(true))}
          {voter && (
            <span aria-hidden="true">
              <Avatar person={voter} named />
            </span>
          )}
          <strong className="flex-1 truncate text-title-s">
            {voter ? `Vez de ${voter.name}` : VOTES.title}
          </strong>
          {live && <HelpButton show={showGuide} />}
        </div>
        <DeckProgress step={step} live={live} busy={quitting} />
      </div>
      {quitting && exit && (
        <DeckLeave
          href={exit}
          voted={voted}
          close={close}
          stay={() => {
            setQuitting(false)
            heading.current?.focus()
          }}
        />
      )}
    </>
  )
}

function deckNavigation(
  { cancel, stage, exit, close, voted }: CardStepProps,
  live: boolean,
  ask: () => void,
) {
  if (!cancel)
    return (
      exit && (
        <DeckExit
          href={exit}
          close={close}
          voted={voted > 0 && live}
          ask={ask}
        />
      )
    )
  return (
    <button
      type="button"
      aria-label={stage === 'rewatch' ? 'Voltar' : 'Voltar à votação'}
      className="-ml-3.5 grid size-control shrink-0 place-items-center"
      onClick={cancel}
    >
      {BACK_ARROW}
    </button>
  )
}

function DeckProgress({
  step: { place, total, back, pass },
  live,
  busy,
}: {
  step: CardStepProps
  live: boolean
  busy: boolean
}) {
  return (
    <div className="flex min-h-control flex-wrap items-center gap-x-2">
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
      {pass}
      {live && (
        <SessionButton
          type="button"
          onClick={back ?? undefined}
          disabled={!back || busy}
          variant="tool"
          className="-mr-2 min-w-control"
        >
          <InlineIcon name="undo" className="size-5" />
          {VOTES.back}
        </SessionButton>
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
    '-ml-3.5 grid size-control shrink-0 cursor-pointer place-items-center rounded-full text-fg'
  return voted ? (
    <button
      type="button"
      onClick={ask}
      aria-label={VOTES.leaveUnsent}
      className={look}
    >
      {BACK_ARROW}
    </button>
  ) : (
    <AppLink
      href={href}
      onClick={inPlace(close)}
      aria-label={close ? 'Voltar ao Cartaz' : VOTES.leave}
      className={look}
    >
      {BACK_ARROW}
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
      className="-mr-2 grid size-control cursor-pointer place-items-center rounded-full text-control-m text-fg"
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
    <div className="mx-auto w-full max-w-[492px] px-4 pb-1.5">
      <DiscardVotes
        question={VOTES.leaveAsk(voted)}
        keep={stay}
        label={VOTES.leaveNo}
      >
        <AppLink href={href} onClick={inPlace(close)} className={LINK_BUTTON}>
          {VOTES.leaveYes}
        </AppLink>
      </DiscardVotes>
    </div>
  )
}

/** Focus the question and put the safe action first, both on exit and on restart. */
function DiscardVotes({
  question,
  keep,
  label,
  children,
}: {
  question: string
  keep: () => void
  label: string
  children: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label={question}
      className="flex flex-col gap-2 rounded-md border border-line bg-raised p-3 text-fg"
    >
      <p
        ref={(element) => element?.focus()}
        tabIndex={-1}
        className="font-bold outline-none"
      >
        {question}
      </p>
      <div className="flex flex-wrap items-center gap-2.5">
        <SessionButton type="button" onClick={keep} variant="option">
          {label}
        </SessionButton>
        {children}
      </div>
    </div>
  )
}

type VoteCardsProps = {
  deck: VoteDeck
  /** Every film of the screen again, not only the ones she has not voted
   * on. */
  revote: boolean
  action: string
  onSubmit: FormEventHandler<HTMLFormElement>
  sending: boolean
  /** What goes above the cards, told the step she is on, so the page's
   * title can say so. */
  header: (step: Step) => ReactNode
  /** The link's film list, the deck's way out. */
  exit: string | null
  /** Who votes, named on the deck's bar. */
  voter: Voter | null
  /** Where her swipe in progress is kept across a reload (#967), until
   * she sends; null keeps nothing. */
  draft: string | null
  /** What the last post did, said over the cards (`CardStep`). */
  status: ReactNode
  /** The first-time tutorial (#1341): whether the deck opens on it, and
   * what keeps that she finished or skipped it. */
  tutorial: TutorialProp
  /** The link the deck reads again after each card (#1511), to follow
   * the screen; null follows nothing. */
  follow: LinkSearch | null
  /** Saves each não at once and deals her batch (#1586); null sends the
   * nãos with the rest. */
  live: LiveVotes<Film> | null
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

/** The deck's state: her votes, her reveria and the step she is on. */
function useDeck(deck: VoteDeck, revote: boolean, draft: string | null) {
  const parts = deckParts(deck, revote)
  // The cards follow the screen (#1511): `setFilms`.
  const [films, setFilms] = useState<readonly Film[]>(parts.films)
  const rewatch = useRewatch()
  const voting = useVotes(films, setFilms, parts.kept, draft, rewatch)
  const step: Step = voting.film ? 'cards' : 'recap'
  return { films, setFilms, voting, step, rewatch }
}

function VoteCards(props: VoteCardsProps) {
  const {
    deck,
    revote,
    action,
    onSubmit,
    sending,
    header,
    exit,
    draft,
    follow,
    live,
  } = props
  const state = useDeck(deck, revote, draft)
  const { films, setFilms, voting, step, rewatch } = state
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
      {header(step)}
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
          if (draft) clearDraft(draft)
          onSubmit(event)
        }}
        aria-busy={sending}
        className="flex flex-col gap-3"
      >
        {film ? (
          <DeckCard film={film} state={state} options={props} />
        ) : now.dealing ? (
          <p role="status" className="text-caption">
            {VOTE_ASK.dealing}
          </p>
        ) : (
          <>
            {now.asking && (
              <VoteAsk moods={deck.moods ?? []} sending={sending} />
            )}
            <VoteRecap state={state} sending={sending} revote={revote} />
          </>
        )}
      </MutationForm>
    </>
  )
}

type DeckState = ReturnType<typeof useDeck>

/** The card she is on, with what comes next under it. */
function DeckCard({
  film,
  state: { films, voting, rewatch },
  options: { deck, exit, voter, status, tutorial, revote },
}: {
  film: Film
  state: DeckState
  options: VoteCardsProps
}) {
  const { votes, cast, back, said } = voting
  const controls = useGestureControls(film.id, film.keepRating, (vote) =>
    cast(linkAnswer(vote)),
  )
  return (
    <CardStep
      skipDoubleTapZoom={!revote}
      film={film}
      next={films[votes.length + 1]}
      ahead={films[votes.length + 2]}
      place={votes.length + 1}
      total={films.length}
      people={deck.people}
      {...controls}
      back={!controls.cancel && votes.length > 0 ? back : null}
      exit={exit}
      voted={votes.length}
      voter={voter}
      said={said}
      rewatch={rewatch.films.has(film.id)}
      onRewatch={(on) => rewatch.set(film.id, on)}
      status={status}
      tutorial={tutorial}
    />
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
  { vote: 'no', icon: 'close', ink: 'text-fg' },
  { vote: 'dislike', icon: 'eyeCheck', ink: 'text-fg' },
  { vote: 'like', icon: 'heart', ink: 'text-brand-ink' },
  { vote: 'yes', icon: 'check', ink: 'text-fg' },
] as const

const deckButtons = SHARED_BUTTONS.map((button) => ({
  ...button,
  label: voteLabel(sharedChoice(button.vote, 'vote'), 'vote'),
}))

function VoteButtons({
  cast,
  cue = null,
  held = false,
  busy = false,
  skipDoubleTapZoom = false,
}: {
  skipDoubleTapZoom?: boolean
  cast: (vote: Vote) => void
  /** The answer a card on the deck goes toward: its button lights up. */
  cue?: Cue | null
  /** Under the finger, the button follows at once. */
  held?: boolean
  busy?: boolean
}) {
  const live = useHydrated()
  return (
    <div className="mx-auto flex w-full max-w-88 items-start justify-between gap-1.5">
      {deckButtons.map((button) => (
        <button
          key={button.vote}
          type="button"
          disabled={!live || busy}
          onClick={() => cast(button.vote)}
          className={cx(
            'flex w-16 cursor-pointer flex-col items-center gap-1.5 text-caption leading-tight text-fg disabled:cursor-default',
            skipDoubleTapZoom &&
              (button.vote === 'yes' || button.vote === 'like') &&
              'touch-manipulation',
          )}
        >
          <ButtonFace
            icon={button.icon}
            ink={button.ink}
            side={SIDE[button.vote]}
            lit={sideOf(cue) === button.vote ? (cue?.near ?? 0) : 0}
            held={held}
            off={!live || busy}
          />
          <span className="text-center">{button.label}</span>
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
      className={`relative grid aspect-square w-full place-items-center rounded-full border border-fg/15 bg-fg/8 motion-reduce:scale-none! ${held ? '' : 'transition-transform duration-(--duration-sheet) ease-(--ease-house)'} ${off ? 'opacity-60' : ''}`}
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

/** After the last film: the recap, where each film's switch shows her
 * answer and changes it, and Enviar votos. Recomeçar asks first: it
 * erases every answer. */
function VoteRecap({
  state: { films, voting, rewatch },
  sending,
  revote,
}: {
  state: DeckState
  sending: boolean
  revote: boolean
}) {
  const { votes, recap, change, restart, said } = voting
  const [asking, setAsking] = useState(false)
  // Manter gives the focus back to Recomeçar, which the question replaced.
  const kept = useRef(false)
  const leaving = films
    .filter((_, i) => isNo(votes[i]) || isSeen(votes[i]))
    .map((f) => f.title)
  return (
    <>
      {/* While a card is up, the deck says it (CardStep). */}
      <p role="status" className="sr-only">
        {sending ? VOTES.sending : said}
      </p>
      <div className="flex flex-col gap-1.5">
        <h2 ref={recap} tabIndex={-1} className="text-title-m outline-none">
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
              votes[i] === 'again' ||
              (rewatch.films.has(f.id) && !isSeen(votes[i]))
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
        <DiscardVotes
          question={VOTES.restartAsk(votes.length)}
          label={VOTES.restartNo}
          keep={() => {
            kept.current = true
            setAsking(false)
          }}
        >
          <SessionButton
            type="button"
            variant="link"
            onClick={() => {
              setAsking(false)
              restart()
            }}
          >
            {VOTES.restartYes}
          </SessionButton>
        </DiscardVotes>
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
    <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 bg-canvas px-4 pt-2 pb-sheet-foot">
      <SessionButton type="submit" disabled={sending}>
        <BusyLabel busy={sending} label={VOTES.send} pending={VOTES.sending} />
      </SessionButton>
      <SessionButton
        ref={restartRef}
        type="button"
        onClick={ask}
        disabled={sending}
        variant="link"
      >
        {VOTES.restart}
      </SessionButton>
    </div>
  )
}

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
  'grid grid-cols-4 gap-1 rounded-md border border-line bg-raised p-1'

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
  const chosen = (choice: (typeof BUTTONS)[number]) => choice.vote === selected
  return (
    <li className="flex flex-col gap-1.5 border-b border-line py-2.5 last:border-b-0">
      <RecapTitle title={title} never={vote === 'never'} rewatch={rewatch} />
      <div
        ref={group}
        role="group"
        aria-label={VOTES.voteOn(title)}
        className={open ? SWITCH_OPEN : 'flex flex-wrap items-center gap-2'}
      >
        {open ? (
          BUTTONS.map((choice) => (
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
            answer={BUTTONS.find(chosen) ?? BUTTONS[3]}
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
  answer: (typeof BUTTONS)[number]
  title: string
  sending: boolean
  change: () => void
}) {
  return (
    <>
      <span className="inline-flex min-h-control items-center gap-1 rounded-md border-2 border-brand bg-brand-tint px-2 font-bold text-fg">
        <InlineIcon name={answer.icon} className="size-[18px]" />
        {answer.label}
      </span>
      <SessionButton
        type="button"
        aria-label={VOTES.changeOn(title)}
        disabled={sending}
        onClick={change}
        variant="link"
        className="min-h-control"
      >
        {VOTES.change}
      </SessionButton>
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
  choice: (typeof BUTTONS)[number]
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
      className={`flex min-h-control cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-transparent px-1 py-1.5 text-center text-caption leading-tight text-fg-2 hover:text-fg disabled:cursor-default disabled:opacity-60 ${CHOSEN_PRESSED}`}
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
    <div className="flex flex-col gap-3">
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

type VoteScreenProps = {
  deck: VoteDeck | null
  search: VoteSearch
  /** The link's film list, or null without a link. */
  home: string | null
  /** Who opened the Session, named in what to do after a failure. */
  owner: string | null
  /** The Perguntas par a par's address, when some are left for her. */
  questions: string | null
  /** Who votes, named on the deck. */
  voter: Voter | null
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
  owner,
  questions,
  voter,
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
      <div className="flex flex-col gap-1">
        {/* With no deck and no list, the one way on is back (#2832). */}
        {home && (screen === 'stuck' || screen === 'none') && (
          <ScreenBackLink back={{ href: home, label: VOTES.list }} />
        )}
        <h1 id="votar" className={PAGE_TITLE}>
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
        <section aria-labelledby="votar" className="flex flex-col gap-3">
          {!voting && header('cards')}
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
    title: (name: string) => sharedVoting.handOff(name),
    /** Her turn (#1529): the list's size, and at least one sim. */
    task: (films: number) =>
      films === 1
        ? 'Vote em 1 título e dê um sim.'
        : `Vote em ${films} títulos e dê pelo menos um sim.`,
    lead: 'Os votos de quem já passou ficam escondidos.',
    start: sharedVoting.begin,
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
    mostLead: 'Nenhum título teve o sim de todos. Fica o que teve mais sins.',
    /** The match ends the voting (#1511). */
    closed: 'Hoje é este: os Votos fecharam. No Cartaz, um Dono desfaz pelo ⋯.',
  },
  /** Her turn had no sim (#1529): more films, in the same turn. */
  again: (films: number) =>
    `Nenhum sim ainda: mais ${films === 1 ? '1 título' : `${films} títulos`}. Dê pelo menos um sim.`,
  /** Nobody here has a film left, and nobody said sim to any. */
  out: {
    title: 'Nenhum título teve sim',
    lead: 'No Cartaz, mude o pedido para trazer outros títulos.',
  },
  /** Tonight's film is no longer open on this phone: the Votos closed. */
  closed: {
    title: 'A votação acabou',
    lead: 'A escolha de hoje já foi feita. Veja no Cartaz.',
  },
  /** Nada agradou? while someone still waits for her turn (#1643): the
   * turn goes on, and the last one here asks for another list. */
  pass: {
    title: 'Nada agradou?',
    lead: (name: string) =>
      `Nenhum sim nos títulos que vieram. ${name} ainda vai votar: quem votar por último pode pedir outra lista.`,
    button: (name: string) => `Passar a vez para ${name}`,
  },
  cartaz: 'Ver o Cartaz',
  failed: 'Não deu para guardar os votos. Tente de novo pelo Cartaz.',
  /** What a screen reader hears on a card: her name and where she is. */
  card: (name: string, title: string, n: number, total: number) =>
    `${name}: ${title}, título ${n} de ${total}`,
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
// browser: "Retomar votação" reopens them where they stopped. A name in
// a film's sheet leads to `/nome/<QID>`, and Back comes to the same card
// with its sheet open (#1534).

/** What the phone posts: a turn's answers, a não the moment she taps it
 * (#1586), its Desfazer (`undo`), or her Nada agradou? (`moods`,
 * `request`). */
export type PhonePost = TurnPost & {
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
const TUTORIAL_KEY = 'filmes-swipe-tutorial-four-gestures'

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
  const rewatch = useRewatch(resume?.rewatch)
  const [moods, setMoods] = useState<readonly string[]>([])
  const posts = usePosts(send)
  const apply = (step: ReturnType<typeof answer<PhoneFilm>>) => {
    setTurns(step.turns)
    // Her não, saved at once (#1586), before the turn's post.
    if (step.no && step.turns.person)
      posts.post(bare(step.turns.person, { no: [step.no] }))
    if (step.post) {
      const { person, yes } = step.post
      const again = new Set(step.post.rewatch)
      posts.post({
        ...step.post,
        rewatch: yes.filter(
          (f) => again.has(f) || rewatch.films.has(`${person} ${f}`),
        ),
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
  useKeepTurns(session, turns, rewatch.films, meta)
  return { turns, setTurns, meta, rewatch, posts, apply, moods }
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
      className="grid min-h-20 w-full grid-cols-2 gap-2 overflow-y-auto overscroll-contain p-1"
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
          className="flex min-w-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-md bg-sunken px-2 py-2.5 text-title-s hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg active:bg-lifted"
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
    return (
      <>
        <SharedScreen {...props} state={state} />
        {state.recovery}
      </>
    )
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
        <SessionButton
          type="button"
          variant="option"
          className="shrink-0"
          onClick={() => {
            if (!state.busy) choose(null)
          }}
        >
          {sharedVoting.individual}
        </SessionButton>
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
  useResumeVoting(resumed !== undefined && !current, refresh)
  const tutorial = useDeviceTutorial()
  return {
    current,
    busy,
    recovery: failed && (
      <Suspense fallback={null}>
        <VotingPrompt act={() => void refresh()} close={close} />
      </Suspense>
    ),
    refresh,
    rewatch,
    setRewatch,
    tutorial,
  }
}

/** Reads the turn of a vote that goes on. Back from a page of the film sheet
 * draws the Session it had kept, which may be from before the vote began: the
 * turn comes with the next read (#3808). */
function useResumeVoting(waiting: boolean, refresh: () => Promise<void>) {
  const load = useEffectEvent(() => void refresh())
  useEffect(() => {
    if (!waiting) return
    const frame = requestAnimationFrame(() => load())
    return () => cancelAnimationFrame(frame)
  }, [waiting])
}

const VotingPrompt = lazy(() => import('./voting-prompt'))

function SharedScreen({
  state,
  session,
  close,
  confirm,
}: PhoneSwipeProps & { state: ReturnType<typeof useSharedDeal> }) {
  const { current, refresh } = state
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
          await confirm(film)
          await refresh()
        }}
      />
    )
  const card = sharedCardOf(current)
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
        current={current}
        close={close}
        refresh={refresh}
      />
    )
  return (
    <SharedCard
      session={session}
      close={close}
      state={state}
      current={current}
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
      <div className="flex w-full flex-col gap-2">
        {starters.map((member) => (
          <SessionButton
            type="button"
            key={member.person}
            variant="option"
            onClick={() =>
              void refresh(bare(member.person, { shared: 'retry' }))
            }
          >
            {sharedVoting.retry(member.name)}
          </SessionButton>
        ))}
      </div>
      <ToCartaz close={close} />
    </Between>
  )
}

function MatchPoster({
  film,
  featured = false,
}: {
  film: Film
  featured?: boolean
}) {
  return (
    <div
      ref={featured ? rise : undefined}
      className={featured ? 'w-[min(56vw,32dvh,240px)]' : 'w-20 shrink-0'}
    >
      <BlankCover
        cover={
          <PosterCover
            src={film.card?.poster ?? null}
            title={film.title}
            alt=""
            sizes={featured ? '240px' : '80px'}
            load={featured ? 'priority' : undefined}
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
          <div key={film.id} className="flex items-center gap-2.5 py-2.5">
            <MatchPoster film={film} />
            <div className="flex flex-col items-start gap-1.5">
              <h3 className="text-title-m">{film.title}</h3>
              {voteLines(film.namedVotes).map((line) => (
                <p className="text-body-m text-fg-2" key={line}>
                  {line}
                </p>
              ))}
              <SessionButton
                disabled={saving}
                type="button"
                variant="commit"
                className="mt-1.5"
                aria-label={sharedVoting.choose + ' · ' + film.title}
                onClick={() => void select(film.id)}
              >
                {sharedVoting.choose}
              </SessionButton>
            </div>
          </div>
        ))}
      </div>
      <ToCartaz close={close} />
    </Between>
  )
}

function sharedCardOf(current: PhoneDeal) {
  const turn = current.shared
  if (!turn) return null
  const voter = current.turns.find((p) => p.person === turn.person)
  return voter ? { voter, turn, film: current.films[turn.at] } : null
}

function sharedAction(
  { refresh, rewatch }: ReturnType<typeof useSharedDeal>,
  person: string,
  id: string,
) {
  return (shared: SharedAction, vote?: SharedVote) => {
    const { response, rewatch: again } = vote ? sharedResponse(vote) : {}
    void refresh(
      bare(person, {
        shared,
        deck: [id],
        rated: id,
        ...(response === 'want' || response === 'willing'
          ? {
              yes: [id],
              [response]: [id],
              ...(again && { love: [id] }),
              rewatch: again || rewatch ? [id] : [],
            }
          : response && { [response]: [id] }),
      }),
    )
  }
}

type ReactionPromptProps = {
  stage: Exclude<SharedStage, 'vote'>
  practice?: { title: string; hint: string; highlight?: SharedChoice }
  film: Film
  cast: CardStepProps['cast']
}

function ReactionPrompt({ stage, film, cast, practice }: ReactionPromptProps) {
  const question = sharedQuestion(stage)
  return (
    <div className="m-auto flex w-full max-w-120 flex-col gap-3.5 px-4 py-3.5">
      <div className="flex items-center gap-3">
        <MatchPoster film={film} />
        <div className="min-w-0">
          <p className="text-body-m text-fg-2 wrap-anywhere">{film.title}</p>
          <h2
            key={stage}
            ref={focusHeading}
            tabIndex={-1}
            className="mt-1.5 text-title-l text-balance outline-none"
          >
            {question}
          </h2>
          {practice && (
            <p role="status" className="mt-1.5 text-body-m text-fg">
              {practice.hint
                ? 'Tente de novo. ' + practice.hint
                : 'Toque em ' + practice.title + '.'}
            </p>
          )}
          {stage === 'reaction' && (
            <p className="mt-1.5 text-caption text-fg-2">
              Sua nota será mantida
            </p>
          )}
        </div>
      </div>
      <div
        role="group"
        aria-label={question}
        className={
          stage === 'rewatch'
            ? 'grid grid-cols-3 gap-2'
            : 'grid grid-cols-2 gap-2'
        }
      >
        {reactionOptions(stage).map(({ direction, label, choice }) => (
          <button
            key={direction}
            type="button"
            className={`min-h-16 rounded-md border border-line bg-raised px-1.5 py-2.5 text-title-s hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg active:bg-sunken ${practice?.highlight === choice ? 'outline-2 outline-fg' : ''}`}
            onClick={() => cast(answerSide[direction])}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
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
  const { response, rewatch } = sharedResponse(vote)
  if (response === 'want' || response === 'willing')
    return rewatch ? 'again' : 'yes'
  if (vote === 'like') return 'ratedLike'
  if (vote === 'dislike') return 'ratedDislike'
  return response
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
    cancel:
      stage === 'rewatch' ? () => cast('dislike') : seen ? cancel : undefined,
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
    pass: !controls.cancel && turn.canPass && (
      <PassButton turn={turn} pass={() => act('pass')} />
    ),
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
  const { rewatch, setRewatch, tutorial } = state
  const { at } = turn
  const act = sharedAction(state, voter.person, film.id)
  const controls = useSharedControls(film.id, turn, act)
  if (turn.handoff)
    return (
      <HandOff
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
      busy={state.busy}
      next={current.films[at + 1]}
      ahead={current.films[at + 2]}
      place={at + 1}
      total={turn.films.length}
      people={current.people}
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

function PassButton({ turn, pass }: { turn: SharedTurn; pass: () => void }) {
  const [open, setOpen] = useState(false)
  const question = sharedVoting.passQuestion(turn)
  return (
    <>
      <SessionButton
        type="button"
        variant="link"
        onClick={() => (question ? setOpen(true) : pass())}
      >
        {sharedVoting.pass}
      </SessionButton>
      {open && question && (
        <Suspense fallback={null}>
          <VotingPrompt
            question={question}
            close={() => setOpen(false)}
            act={pass}
          />
        </Suspense>
      )}
    </>
  )
}

/** The screen the turns are on. */
function PhoneVoting(props: PhoneSwipeProps) {
  const state = usePhoneTurns(props)
  const { session, close, confirm } = props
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
        className="flex w-full flex-col gap-3 text-left"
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
      <SessionButton type="button" onClick={pass} variant="big">
        {copy.button(name)}
      </SessionButton>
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
      <SessionButton type="button" onClick={close} variant="big">
        {PHONE_SWIPE.cartaz}
      </SessionButton>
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
  close: () => void
  status: ReactNode
}

/** Her deck: the Link's card, named for her. */
function PhoneCards({ session, state, voter, close, status }: PhoneCardsProps) {
  const { turns, meta, rewatch, apply, setTurns } = state
  const tutorial = useDeviceTutorial()
  const at = turns.answers.length
  const film = turns.deck[at]
  const controls = useGestureControls(
    film?.id ?? '',
    film?.keepRating,
    (vote) => apply(answer(turns, linkAnswer(vote))),
  )
  if (!film) return null
  const key = `${voter.person} ${film.id}`
  return (
    <CardStep
      film={film}
      next={turns.deck[at + 1]}
      ahead={turns.deck[at + 2]}
      place={at + 1}
      total={turns.deck.length}
      people={meta.people}
      {...controls}
      back={
        !controls.cancel && at > 0
          ? () => {
              // Desfazer on a saved não takes it back (#1586).
              const film = undoneNo(turns)
              setTurns(undo)
              if (film) state.posts.post(bare(voter.person, { undo: film }))
            }
          : null
      }
      exit={sessionPath(session)}
      close={close}
      // The phone keeps her answers until the match ("Retomar votação"),
      // so Sair never asks whether to lose them.
      voted={0}
      voter={voter}
      said={PHONE_SWIPE.card(voter.name, film.title, at + 1, turns.deck.length)}
      rewatch={rewatch.films.has(key)}
      onRewatch={(on) => rewatch.set(key, on)}
      status={status}
      tutorial={tutorial}
      keep={(): KeptPhone => ({ phone: session })}
    />
  )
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
    <VotingDialog>
      <div
        className={`mx-auto flex w-full max-w-120 flex-1 flex-col items-center justify-center px-4 pt-top-safe pb-sheet-foot text-center wrap-anywhere ${compact ? 'min-h-0 gap-2' : 'gap-2.5'}`}
      >
        {children}
      </div>
    </VotingDialog>
  )
}

const HEADING = `${PAGE_TITLE} outline-none`

type HandOffProps = {
  shared?: boolean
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
      <VotingDialog heading={heading} said={VOTES.tutorial.card}>
        <SwipeTutorial close={() => train(false)} />
      </VotingDialog>
    )
  return <HandOffActions {...props} practice={() => train(true)} />
}

function HandOffActions({
  practice,
  shared,
  films,
  voter,
  start,
  away,
  out,
}: HandOffProps & { practice: () => void }) {
  const { name } = voter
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
      <div className="flex w-full flex-col gap-2">
        <SessionButton type="button" onClick={start} variant="big">
          {handoff.start(name)}
        </SessionButton>
        <SessionButton type="button" onClick={practice} variant="option">
          Treinar
        </SessionButton>
        {away && (
          <>
            <SessionButton type="button" onClick={away} variant="option">
              {handoff.away(name)}
            </SessionButton>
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
const buzzMatch = () => buzz([40, 60, 120])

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
  useEffect(buzzMatch, [film?.id])
  const leave = useConfirmMatch(film?.id, settled, confirm, close)
  if (!film) return null
  return (
    <PhoneDialog>
      <h2 tabIndex={-1} className={HEADING}>
        {most ? match.most : names ? match.title : match.alone}
      </h2>
      {most && <p className="text-body-l text-fg-2">{match.mostLead}</p>}
      <MatchPoster film={film} featured />
      <p className="text-title-l text-balance">{film.title}</p>
      {film.namedVotes && (
        <div className="flex flex-col gap-1.5 text-body-m">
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
      <SessionButton type="button" onClick={leave} variant="big">
        {PHONE_SWIPE.cartaz}
      </SessionButton>
    </PhoneDialog>
  )
}

/** The quiet way back to the Cartaz under the swipe. */
function ToCartaz({ close }: { close: () => void }) {
  return (
    <SessionButton
      type="button"
      onClick={close}
      variant="link"
      className="justify-center"
    >
      {PHONE_SWIPE.cartaz}
    </SessionButton>
  )
}

/** Between rounds, or at the end of the list. */
function Between({
  title,
  lead,
  children,
}: {
  title: string
  lead: string
  children?: ReactNode
}) {
  return (
    <PhoneDialog>
      <h2 tabIndex={-1} className={HEADING}>
        {title}
      </h2>
      <p role="status" aria-busy={false} className="text-body-l text-fg-2">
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
    <p className="flex flex-1 items-center gap-1.5">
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

function usePractice(close: () => void) {
  const [state, setState] = useState(firstPractice)
  const step = practiceSteps[state.at]!
  const stage: SharedStage = 'stage' in step ? step.stage : 'vote'
  const expected = 'side' in step ? answerSide[step.side] : answerSide.right
  const attempt = (action: Vote | 'short') => {
    const next = tryPractice(
      state,
      action !== 'short' && action !== 'never'
        ? sharedChoice(action, stage)
        : action,
    )
    if (next) setState(next)
    else close()
  }
  const input = useSwipe({
    card: expected,
    answer: attempt,
    enabled: stage === 'vote',
    tap: () => {},
    short: () => attempt('short'),
  })
  useArrowKeys(true, attempt, () => {})
  const demo = practiceCue(state, input.held || stage !== 'vote')
  const { card, sample, reduced } = useDemonstration(demo, expected)
  const swipe = sample ? { ...input, ...sample } : input
  const cue =
    swipe.cue ?? (!input.held && reduced ? { vote: expected, near: 1 } : null)
  return {
    swipe,
    card,
    reduced,
    expected,
    answer: attempt,
    cue,
    lesson: state,
    step,
    stage,
  }
}

function PracticeHeader({
  place,
  close,
}: {
  place: number
  close: () => void
}) {
  return (
    <div className="mx-auto flex w-full max-w-120 items-center gap-2 px-4 pt-top-safe">
      <span className="text-title-s">Treino</span>
      <StepDots place={place} total={practiceSteps.length} />
      <SessionButton type="button" onClick={close} variant="tool">
        {VOTES.tutorial.skip}
      </SessionButton>
    </div>
  )
}

function SwipeTutorial({ close, film }: { close: () => void; film?: Film }) {
  const practice = usePractice(close)
  const { expected, cue, lesson, step, swipe } = practice
  const example = {
    id: expected,
    position: 1,
    title: VOTES.tutorial.card,
    new: false,
    mine: null,
    sheet: null,
    card: film?.card ?? null,
  }
  return (
    <>
      <PracticeHeader place={lesson.at + 1} close={close} />
      {practice.stage !== 'vote' ? (
        <ReactionPrompt
          stage={practice.stage}
          film={example}
          cast={practice.answer}
          practice={{
            title: step.title,
            hint: lesson.hint,
            highlight: lesson.errors >= 2 ? step.vote : undefined,
          }}
        />
      ) : (
        <>
          <SwipeTint cue={cue} held={swipe.held} />
          <DeckStage motion={practice} film={example} />
          <div className="mx-auto flex w-full max-w-120 flex-col gap-1.5 px-4 py-2">
            <h2
              key={expected}
              ref={focusHeading}
              tabIndex={-1}
              className="text-title-l font-stretch-condensed outline-none"
            >
              {step.title}
              {practice.reduced && 'arrow' in step && (
                <span aria-hidden="true"> {step.arrow}</span>
              )}
            </h2>
            <p role="status" className="text-body-m text-fg-2">
              {lesson.hint ||
                ('direction' in step &&
                  'Arraste ' + step.direction + ' ou use o botão.')}
            </p>
          </div>
          <DeckButtons motion={practice} />
        </>
      )}
    </>
  )
}

function focusHeading(title: HTMLHeadingElement | null) {
  title?.focus()
}
