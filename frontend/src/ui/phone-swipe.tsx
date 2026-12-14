import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { DealAsk, PhoneDeal, PhoneFilm } from '#/platform/phone-swipe'
import type { LinkPerson } from '#/platform/session-link'
import { sessionPath } from '#/content/session-paths'
import { buttonVariants } from './session-actions'
import { Avatar } from './ds/avatar'
import { PosterCover, TapeCase } from './ds/tape-case'
import { Alert } from './ds/status'
import {
  CardStep,
  type TutorialProp,
  type Voter,
  VoteAsk,
} from './session-votes'
import { openStorage } from './billboard-marks'
import {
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
} from './phone-turns'
import { WatchProvidersBlock } from './watch-providers'
import type { Vote } from './vote-swipe'

// The same-phone swipe's words (#1482, #1530). The hand-off says whose
// turn it is, how many films she votes on and that she gives at least one
// sim, and nothing of what the others voted.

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
  loading: {
    title: 'Sim ou não, um de cada vez',
    lead: 'Trazendo os filmes da Sessão…',
    /** "Começar" tapped before her deck came (#1584): the hand-off never
     * waits, her cards do. */
    cards: {
      title: (name: string) => `Vez de ${name}`,
      lead: 'Trazendo os seus filmes…',
    },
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
          film={turns.film}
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
      return <PhoneLoading close={close} />
    case 'out':
    case 'closed':
      return <Ended screen={turns.screen} close={close} />
  }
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
  if (loading(state.turns))
    return <CardsLoading name={person?.name ?? null} close={close} />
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

/** Her cards, asked and not here yet: she tapped "Começar" before they
 * came (#1584). */
function CardsLoading({
  name,
  close,
}: {
  name: string | null
  close: () => void
}) {
  const { cards } = PHONE_SWIPE.loading
  return (
    <Between
      title={name ? cards.title(name) : PHONE_SWIPE.title}
      lead={cards.lead}
      busy
    >
      <ToCartaz close={close} />
    </Between>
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
      {films !== null && (
        <p className="text-body-l text-balance">{handoff.task(films)}</p>
      )}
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
function PhoneLoading({ close }: { close: () => void }) {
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
