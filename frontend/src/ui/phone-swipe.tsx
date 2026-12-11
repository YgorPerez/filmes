import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { PhoneDeck } from '#/platform/phone-swipe'
import type { DeckFilm } from '#/platform/session-votes'
import { sessionPath } from '#/content/session-paths'
import { buttonVariants } from './session-actions'
import { Avatar } from './kit/person'
import { PosterCover, TapeCase } from './kit/tape-case'
import { Alert } from './kit/status'
import { CardStep, type TutorialProp, type Voter } from './session-votes'
import { PHONE_SWIPE } from './phone-swipe.copy'
import { openStorage } from './billboard-marks'
import {
  answer,
  begin,
  nextTurn,
  skip,
  startTurns,
  together,
  undo,
  type TurnPost,
  type Turns,
} from './phone-turns'
import { WatchProvidersBlock } from './watch-providers'
import { peekSheet } from './film-sheet-back'
import type { Vote } from './vote-swipe'

// The same-phone swipe (#1482): Recomendar opens it over the new Cartaz,
// and the Dono's phone goes around the sofa, one Presente at a time
// (`phone-turns.ts`), each on the same N films (#1511). Each card is the
// Link da Sessão's (`CardStep`: the drag, the four buttons, the sheet and
// the first-time tutorial), named for whoever holds the phone. Between
// turns, a hand-off hides the votes; the first film everyone here said
// sim to is the match, a full screen with the poster, the names, where to
// watch it, a short rise (none under `prefers-reduced-motion`) and a
// vibration. The match is tonight's film at once (Hoje é este), and the
// voting ends; a Dono undoes it from the Cartaz's ⋯. Alone, the light
// version: "Hoje é este!" with no names. With no match, the Ordem of the
// link is the fallback. A name in a film's sheet leads to `/nome/<QID>`,
// and Back comes to the same card with its sheet open (#1534).

type PhoneSwipeProps = {
  deck: PhoneDeck
  session: string
  /** Sends one Presente's answers; false when they were not kept. */
  send: (post: TurnPost & { rewatch: string[] }) => Promise<boolean>
  /** The Session's films again, for the next turn. */
  more: () => Promise<PhoneDeck | null>
  /** Makes the match tonight's film, when the turns' Votos did not (one
   * Presente away holds the engine's match back). */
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

/** What the swipe keeps for Back from a name in a film's sheet (#1534):
 * the turns as they were, on the card she was on, and the reveria. */
type KeptPhone = { phone: string; turns: Turns; rewatch: string[] }

/** The turns kept for Back to `session`'s swipe, if any. */
export function keptPhone(session: string): KeptPhone | null {
  const kept = peekSheet()?.state as Partial<KeptPhone> | undefined
  return kept?.phone === session && kept.turns && Array.isArray(kept.rewatch)
    ? (kept as KeptPhone)
    : null
}

/** The turns, the films they name and her reveria (#401) per turn. */
function usePhoneTurns({ deck, send, more, session }: PhoneSwipeProps) {
  const [kept] = useState(() => keptPhone(session))
  const [turns, setTurns] = useState(
    () =>
      kept?.turns ??
      startTurns(
        deck.turns.map((p) => p.person),
        deck.films.map((f) => f.id),
      ),
  )
  const [films, setFilms] = useState(
    () => new Map(deck.films.map((f) => [f.id, f])),
  )
  const [rewatch, setRewatch] = useState<ReadonlySet<string>>(
    () => new Set(kept?.rewatch),
  )
  const posts = usePosts(send)
  const apply = (step: { turns: Turns; post: TurnPost | null }) => {
    setTurns(step.turns)
    if (step.post) {
      const { person, yes } = step.post
      posts.post({
        ...step.post,
        rewatch: yes.filter((f) => rewatch.has(`${person} ${f}`)),
      })
    }
  }
  const batch = (next: PhoneDeck | null) => {
    const fresh = next?.films ?? []
    setFilms(
      (known) => new Map([...known, ...fresh.map((f) => [f.id, f] as const)]),
    )
    setTurns((t) =>
      nextTurn(
        t,
        fresh.map((f) => f.id),
      ),
    )
  }
  const asking = turns.screen === 'more'
  // The last turn's redo goes first: the next deck is the list after it.
  const ask = useEffectEvent((on: () => boolean) => {
    void posts
      .settled()
      .then(more)
      .then((next) => {
        if (on()) batch(next)
      })
  })
  useEffect(() => {
    if (!asking) return
    let on = true
    ask(() => on)
    return () => {
      on = false
    }
  }, [asking])
  return { turns, setTurns, films, rewatch, setRewatch, posts, apply }
}

type PhoneState = ReturnType<typeof usePhoneTurns>

export function PhoneSwipe(props: PhoneSwipeProps) {
  const state = usePhoneTurns(props)
  return <PhoneScreen {...props} state={state} />
}

/** The screen the turns are on. */
function PhoneScreen({
  deck,
  session,
  state,
  close,
  confirm,
}: PhoneSwipeProps & { state: PhoneState }) {
  const { turns, setTurns, posts } = state
  const person = deck.turns.find((p) => p.person === turns.people[turns.turn])
  const cartaz = sessionPath(session)
  const toCartaz = <ToCartaz close={close} />
  const status = posts.failed ? <Alert>{PHONE_SWIPE.failed}</Alert> : null
  switch (turns.screen) {
    case 'cards':
      return person ? (
        <PhoneCards
          session={session}
          state={state}
          deck={deck}
          voter={person}
          cartaz={cartaz}
          close={close}
          status={status}
        />
      ) : null
    case 'handoff':
      return person ? (
        <HandOff
          name={person.name}
          voter={person}
          start={() => setTurns(begin)}
          away={together(turns) ? () => setTurns(skip) : null}
          out={toCartaz}
        />
      ) : null
    case 'match':
      return (
        <Match
          film={state.films.get(turns.match ?? '') ?? null}
          names={together(turns) ? hereNames(deck, turns) : null}
          settled={posts.settled}
          confirm={confirm}
          close={close}
          status={status}
        />
      )
    case 'more':
      return (
        <Between
          title={PHONE_SWIPE.more.title}
          lead={PHONE_SWIPE.more.lead}
          busy
        >
          {toCartaz}
        </Between>
      )
    case 'empty':
      return (
        <Between title={PHONE_SWIPE.empty.title} lead={PHONE_SWIPE.empty.lead}>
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
}

/** The names of who takes turns tonight. */
const hereNames = (deck: PhoneDeck, turns: Turns) => {
  const people = new Set(turns.people)
  const away = new Set(turns.away)
  return deck.turns
    .filter((p) => people.has(p.person) && !away.has(p.person))
    .map((p) => p.name)
}

type PhoneCardsProps = {
  session: string
  state: PhoneState
  deck: PhoneDeck
  voter: Voter & { person: string }
  cartaz: string
  close: () => void
  status: ReactNode
}

/** Her deck: the Link's card, named for her. */
function PhoneCards({
  session,
  state,
  deck,
  voter,
  cartaz,
  close,
  status,
}: PhoneCardsProps) {
  const { turns, films, rewatch, setRewatch, apply, setTurns } = state
  const heading = useRef<HTMLHeadingElement>(null)
  const tutorial = useDeviceTutorial()
  const at = turns.answers.length
  const film = films.get(turns.deck[at] ?? '')
  useFocusOnCard(heading, at)
  if (!film) return null
  const key = `${voter.person} ${film.id}`
  return (
    <CardStep
      film={film}
      next={films.get(turns.deck[at + 1] ?? '')}
      place={at + 1}
      total={turns.deck.length}
      people={deck.people}
      heading={heading}
      cast={(vote: Vote) => apply(answer(turns, vote))}
      back={at > 0 ? () => setTurns(undo) : null}
      exit={cartaz}
      close={close}
      voted={at}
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
      again={null}
      tutorial={tutorial}
      keep={(): KeptPhone => ({
        phone: session,
        turns,
        rewatch: [...rewatch],
      })}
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
function PhoneDialog({ children }: { children: ReactNode }) {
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
      className="fixed inset-0 z-40 m-0 flex h-dvh max-h-none w-full max-w-none flex-col overflow-y-auto border-0 bg-raised p-0 text-fg"
    >
      <div className="mx-auto flex w-full max-w-page flex-1 flex-col items-center justify-center gap-xl px-4 pt-top-safe pb-tab-safe text-center">
        {children}
      </div>
    </dialog>
  )
}

const HEADING = 'text-display text-balance outline-none'

type HandOffProps = {
  name: string
  voter: Voter
  start: () => void
  /** "Iara não está aqui", while someone else is here. */
  away: (() => void) | null
  /** The way back to the Cartaz. */
  out: ReactNode
}

/** Between turns: whose turn it is, and nothing of the votes so far. */
function HandOff({ name, voter, start, away, out }: HandOffProps) {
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
      <p className="text-body-l text-fg-2">{handoff.lead}</p>
      <div className="flex w-full flex-col gap-sm">
        <button
          type="button"
          onClick={start}
          className={buttonVariants({ variant: 'big' })}
        >
          {handoff.start(name)}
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
    { duration: 520, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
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
 * the engine's match waited for her. A failure leaves the Votos as they
 * are; the Cartaz still has Hoje é este. Gives the way back to the
 * Cartaz, which waits for both. */
function useConfirmMatch(
  film: string | undefined,
  settled: () => Promise<unknown>,
  confirm: (film: string) => Promise<unknown>,
  close: () => void,
) {
  const done = useRef<Promise<unknown>>(SETTLED)
  const send = useEffectEvent((id: string) => {
    done.current = settled()
      .then(() => confirm(id))
      .catch(() => undefined)
  })
  useEffect(() => {
    if (film) send(film)
  }, [film])
  // The Cartaz is read again on the way back: only after the Votos and
  // the confirmation are kept, or it would show the list before the match.
  return () => void done.current.then(close)
}

/** The match: "Deu match!", the poster, who said sim (none alone), where
 * to watch it and the way to the Cartaz. */
function Match({
  film,
  names,
  settled,
  confirm,
  close,
  status,
}: {
  film: DeckFilm | null
  /** Who said sim; null alone, the light version. */
  names: readonly string[] | null
  settled: () => Promise<unknown>
  confirm: (film: string) => Promise<unknown>
  close: () => void
  status: ReactNode
}) {
  const { match } = PHONE_SWIPE
  useEffect(buzz, [film?.id])
  const leave = useConfirmMatch(film?.id, settled, confirm, close)
  if (!film) return null
  return (
    <PhoneDialog>
      <h2 tabIndex={-1} className={HEADING}>
        {names ? match.title : match.alone}
      </h2>
      <div ref={rise} className="w-[min(56vw,240px)]">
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
      {names && <p className="text-body-l text-fg-2">{match.who(names)}</p>}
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

/** While the swipe reads the Session's films, before its first card. */
export function PhoneLoading({ close }: { close: () => void }) {
  return (
    <Between
      title={PHONE_SWIPE.loading.title}
      lead={PHONE_SWIPE.loading.lead}
      busy
    >
      <ToCartaz close={close} />
    </Between>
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
