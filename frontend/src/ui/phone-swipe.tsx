import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { BillboardPerson } from '@filmes/engine'
import type { DealAsk, PhoneDeal, PhoneFilm } from '#/platform/phone-swipe'
import type { LinkPerson } from '#/platform/session-link'
import { sessionPath } from '#/content/session-paths'
import { buttonVariants } from './session-actions'
import { Avatar } from './kit/person'
import { PosterCover, TapeCase } from './kit/tape-case'
import { Alert } from './kit/status'
import { CardStep, type TutorialProp, type Voter } from './session-votes'
import { PHONE_SWIPE } from './phone-swipe.copy'
import { openStorage } from './billboard-marks'
import { saveVoting } from './phone-ask'
import {
  answer,
  begin,
  dealt,
  skip,
  startTurns,
  together,
  undo,
  unfinished,
  type TurnPost,
  type Turns,
} from './phone-turns'
import { WatchProvidersBlock } from './watch-providers'
import { peekSheet } from './film-sheet-back'
import type { Vote } from './vote-swipe'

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

/** The turns as this browser keeps them while the flow is closed. */
export type SavedTurns = {
  turns: Turns<PhoneFilm>
  rewatch: string[]
  people: BillboardPerson[]
  voters: LinkPerson[]
}

const SCREENS = new Set(['deal', 'handoff', 'cards'])

/** `saved`, when it is turns this version of the app kept and the voting
 * was still going; else null. */
export function savedTurnsOf(saved: unknown): SavedTurns | null {
  if (typeof saved !== 'object' || saved === null) return null
  const s = saved as Partial<SavedTurns>
  const t = s.turns as Partial<Turns<PhoneFilm>> | undefined
  if (
    !t ||
    !Array.isArray(t.people) ||
    !Array.isArray(t.away) ||
    !Array.isArray(t.deck) ||
    !Array.isArray(t.answers) ||
    typeof t.ask !== 'object' ||
    !SCREENS.has(String(t.screen)) ||
    !Array.isArray(s.rewatch) ||
    !Array.isArray(s.people) ||
    !Array.isArray(s.voters)
  )
    return null
  return s as SavedTurns
}

type PhoneSwipeProps = {
  session: string
  /** The turns kept when the flow was left: it opens on them. */
  resume: SavedTurns | null
  /** The next turn, after whose turn came before. */
  deal: (ask: DealAsk) => Promise<PhoneDeal | null>
  /** Sends one Presente's answers; false when they were not kept. */
  send: (post: TurnPost & { rewatch: string[] }) => Promise<boolean>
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

/** What the swipe marks for Back from a name in a film's sheet (#1534):
 * the Session; the turns themselves are the ones this browser keeps. */
type KeptPhone = { phone: string }

/** Whether Back from a name comes to `session`'s swipe. */
export function keptPhone(session: string): KeptPhone | null {
  const kept = peekSheet()?.state as Partial<KeptPhone> | undefined
  return kept?.phone === session ? { phone: session } : null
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
  const asked =
    turns.screen === 'deal'
      ? `${turns.ask.after}:${turns.ask.again}:${turns.away.join(',')}`
      : null
  const ask = useEffectEvent((on: () => boolean) => {
    void settled()
      .then(() =>
        deal({
          after: turns.ask.after,
          again: turns.ask.again,
          away: turns.away,
        }),
      )
      .catch(() => null)
      .then((next) => {
        if (on()) take(next)
      })
  })
  useEffect(() => {
    if (asked === null) return
    let on = true
    ask(() => on)
    return () => {
      on = false
    }
  }, [asked])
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
function usePhoneTurns({ session, resume, deal, send }: PhoneSwipeProps) {
  const [turns, setTurns] = useState<Turns<PhoneFilm>>(
    () => resume?.turns ?? startTurns<PhoneFilm>([]),
  )
  const [meta, setMeta] = useState(() => ({
    people: resume?.people ?? [],
    voters: resume?.voters ?? [],
  }))
  const [rewatch, setRewatch] = useState<ReadonlySet<string>>(
    () => new Set(resume?.rewatch),
  )
  const posts = usePosts(send)
  const apply = (step: { turns: Turns<PhoneFilm>; post: TurnPost | null }) => {
    setTurns(step.turns)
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
  return { turns, setTurns, meta, rewatch, setRewatch, posts, apply }
}

type PhoneState = ReturnType<typeof usePhoneTurns>

export function PhoneSwipe(props: PhoneSwipeProps) {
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
  const person = meta.voters.find((p) => p.person === turns.person)
  const cartaz = sessionPath(session)
  const toCartaz = <ToCartaz close={close} />
  const status = posts.failed ? <Alert>{PHONE_SWIPE.failed}</Alert> : null
  switch (turns.screen) {
    case 'cards':
      return person ? (
        <PhoneCards
          session={session}
          state={state}
          voter={person}
          cartaz={cartaz}
          close={close}
          status={
            status ??
            (turns.again ? (
              <p role="status" className="text-caption">
                {PHONE_SWIPE.again(turns.deck.length)}
              </p>
            ) : null)
          }
        />
      ) : null
    case 'handoff':
      return person ? (
        <HandOff
          name={person.name}
          films={turns.deck.length}
          voter={person}
          start={() => setTurns(begin)}
          away={together(turns) ? () => setTurns(skip) : null}
          out={toCartaz}
        />
      ) : null
    case 'match':
    case 'most':
      return (
        <Match
          film={turns.film}
          most={turns.screen === 'most'}
          names={together(turns) ? hereNames(meta.voters, turns) : null}
          settled={posts.settled}
          confirm={turns.confirmed ? null : confirm}
          close={close}
          status={status}
        />
      )
    case 'deal':
      return turns.person === null ? (
        <PhoneLoading close={close} />
      ) : (
        <Between
          title={PHONE_SWIPE.more.title}
          lead={PHONE_SWIPE.more.lead}
          busy
        >
          {toCartaz}
        </Between>
      )
    case 'out':
    case 'closed':
      return (
        <Between
          title={PHONE_SWIPE[turns.screen].title}
          lead={PHONE_SWIPE[turns.screen].lead}
        >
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
      back={at > 0 ? () => setTurns(undo) : null}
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
      again={null}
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
  /** How many films her turn has. */
  films: number
  voter: Voter
  start: () => void
  /** "Iara não está aqui", while someone else is here. */
  away: (() => void) | null
  /** The way back to the Cartaz. */
  out: ReactNode
}

/** Between turns: whose turn it is, and nothing of the votes so far. */
function HandOff({ name, films, voter, start, away, out }: HandOffProps) {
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
      <p className="text-body-l text-balance">{handoff.task(films)}</p>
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
}: {
  film: PhoneFilm | null
  most: boolean
  /** Who said sim; null alone, the light version. */
  names: readonly string[] | null
  settled: () => Promise<unknown>
  confirm: ((film: string) => Promise<unknown>) | null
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
        {most ? match.most : names ? match.title : match.alone}
      </h2>
      {most && <p className="text-body-l text-fg-2">{match.mostLead}</p>}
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
