import {
  repeatPractice,
  sharedSides,
  type SharedStage,
} from '@filmes/finder/session-view'
import { PARTICIPATION } from './billboard-lines'
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  useEffectEvent,
  useSyncExternalStore,
} from 'react'
import type { DeckFilm, PhoneFilm } from '#/platform/session-votes'
import { openStorage } from './billboard-marks'
import { VOTE_BATCH_SIZE } from '#/content/paths'
import { useHydrated } from './post-form'
import type { BillboardPerson } from '@filmes/engine'
import type { LinkPerson } from '#/platform/session-link'
import { peekSheet } from './came-from'

// The group swipe's words on the Link da Sessão (#182, #275). The guest learns what a não does before the first card,
// not after.
const { who } = PARTICIPATION

const count = (n: number, one: string, many: string) =>
  n === 0 ? `nenhum ${one}` : `${n} ${n === 1 ? one : many}`

export const VOTES = {
  title: 'Sim ou não?',
  /** The recap's title: every card is answered, she is reviewing. */
  review: 'Revise seus votos',
  /** The legend, one line (#1100): each word after the button's glyph,
   * the heart only for Sim and the eye with a check for Já vi, so no
   * stranger reads a "vi" as a like. */
  rule: {
    /** What a não does. Starts with "Um": a sentence that starts with
     * "Não" read as a negation (#967, #1037). */
    noDoes: 'Um não já tira o filme da noite, pra todo mundo.',
  },
  /** Her own line on the guest's sheet, in place of "sem fato" (#1100). */
  unknownTaste: 'Ainda não sabemos do seu gosto',
  /** Opens the film's full sheet (#377): the card's "i" button and the
   * "i" key (#939). */
  more: 'Mais sobre o filme',
  /** The "?" in the deck's bar (#420), which opens the tutorial again
   * (#1341). */
  help: 'Como votar',
  tutorial: {
    of: (n: number, total: number) => `Dica ${n} de ${total}`,
    card: 'Filme de exemplo',
    skip: 'Pular',
  },
  /** Her own Nota prevista on the card: "previsto 8,3". */
  /** The Cartaz's order, rating first (#1238); the public card has no
   * votes to add. */
  imdb: (rating: string) => `${rating} IMDb`,
  /** "previsto pra você", the sheet's "previsto" with whose it is. */
  predicted: (text: string) => `previsto pra você ${text}`,
  of: (n: number, total: number) => `Filme ${n} de ${total}`,
  /** What a screen reader hears when the card changes. */
  now: (n: number, total: number, title: string) =>
    `Filme ${n} de ${total}: ${title}`,
  wentBack: (title: string) => `Voltou: ${title}`,
  no: 'Não',
  yes: 'Sim',
  /** The "vi" gestures (#378): up and down. */
  like: 'Vi e gostei',
  dislike: 'Vi e não gostei',
  /** Undoes the last card's Voto and shows that card again. */
  back: 'Desfazer',
  /** The way out of the deck, to the link's list; her Votos not sent are
   * lost. */
  leave: 'Sair e ver a lista',
  leaveUnsent: 'Sair sem enviar os votos e ver a lista',
  /** Sair asks first with answers on the screen: they are not sent. */
  leaveAsk: (n: number) =>
    `Sair sem enviar? ${n === 1 ? 'Seu voto se perde' : `Seus ${n} votos se perdem`}.`,
  leaveYes: 'Sair sem enviar',
  leaveNo: 'Continuar votando',
  summary: (yes: number, no: number, seen = 0) =>
    [
      count(yes, 'sim', 'sins'),
      count(no, 'não', 'nãos'),
      ...(seen > 0 ? [count(seen, 'já visto', 'já vistos')] : []),
    ].join(' · '),
  recap: 'Toque em outro voto pra mudar antes de enviar.',
  /** Mudar votos: the recap opens on her earlier Votos (#340). */
  kept: 'Seus votos de antes estão marcados. Mude o que quiser e envie.',
  /** What a screen reader hears after the last card. The count is the
   * recap's own line, never said twice (#1043). */
  end: 'Fim dos filmes. Revise e envie.',
  /** The name of a recap row's switch. */
  voteOn: (title: string) => `Voto em ${title}`,
  /** A recap row shows only her answer; this opens the four (#1457). */
  change: 'mudar',
  changeOn: (title: string) => `Mudar o voto em ${title}`,
  leaving: (titles: readonly string[]) =>
    `Vai sair da noite: ${titles.join(', ')}.`,
  send: 'Enviar votos',
  sending: 'Enviando votos…',
  restart: 'Recomeçar',
  /** Recomeçar asks first: it erases every answer on the screen. */
  restartAsk: (n: number) =>
    `Apagar ${n === 1 ? 'a resposta' : `as ${n} respostas`} e começar de novo?`,
  restartYes: 'Apagar e recomeçar',
  restartNo: 'Manter',
  sent: 'Votos enviados',
  /** Her next round, right after she sent one (#1529, #1530). */
  nextRound:
    'Seus votos contaram. Mais uma rodada: primeiro os filmes a que os outros deram sim.',
  /** Her round had no sim: more films, in the same turn. */
  moreFilms: 'Nenhum sim ainda: mais filmes. Dê pelo menos um sim.',
  /** The title over a failure she cannot fix. */
  stuck: {
    falha: 'Seus votos não foram contados',
    regerar: 'Votos contados',
  },
  lineup: 'A lista da noite agora',
  /** Under it, after sending: the list may still move (#939); what
   * follows is optional, so no "nothing else to do" before it (#1288). */
  after: 'A lista ainda pode mudar com os votos dos outros.',
  revote: 'Mudar votos',
  list: 'Ver a lista',
  /** Short enough to stay on one line of the pill at 390px, with "1 min"
   * kept whole (pass 4 F5). */
  questions: 'Responder perguntas (1\u00a0min)',
  /** Her sim on films another Presente's não had already taken out, on an
   * older deck: the engine skipped them (pass 4 F3). */
  stale: (titles: readonly string[]) =>
    `Já tinha saído da noite antes do seu sim: ${titles.join(', ')}.`,
  notices: {
    votado: 'Pronto, seus votos contaram.',
    atualizada: 'Pronto, seus votos contaram e a lista da noite já mudou.',
    /** The line under the list names what her não took out (pass 5 F3). */
    regerada: 'Pronto, seus votos contaram e a lista da noite foi refeita.',
    mais: 'Nenhum sim ainda: mais filmes para você.',
    pedido: 'Pronto, a lista foi refeita com o seu pedido.',
  },
  refusals: {
    regerar: (owner: string | null) =>
      `Seus votos foram contados, mas a lista não foi refeita. Fale com ${who(owner)}.`,
    indisponivel: () =>
      'Não deu para enviar os votos agora. Tente de novo daqui a pouco.',
    falha: (owner: string | null) =>
      `Deu um problema do nosso lado. Fale com ${who(owner)}.`,
  },
} as const

export const VOTE_ASK = {
  title: 'Nada agradou? O que você quer hoje?',
  lead: 'Nenhum sim nos filmes que vieram. Diga o que você quer e a lista é refeita.',
  moods: 'Clima',
  moodsHint: 'outro Clima refaz a lista inteira',
  request: 'Pedido',
  requestHint: '“algo leve pra rir”, “só 1h30”, “nada de terror”',
  send: 'Pedir outra lista',
  /** While her batch is on its way. */
  dealing: 'Nenhum sim ainda: buscando mais 5 filmes…',
} as const

// The colour of each side of the swipe (#1340, DESIGN.md "Os quatro lados do swipe"): the screen's tint, the card's
// stamp and the lit button of that side wear it. Nunca mais leaves like a não, so it wears the não's. The classes are
// written whole, for Tailwind to find them.

/** One side's colour as a fill (`fill`) and as text on it (`on`). */
type Side = { fill: string; on: string }

export const SIDE: Readonly<Record<Vote, Side>> = {
  no: { fill: 'bg-swipe-no', on: 'text-on-swipe-no' },
  never: { fill: 'bg-swipe-no', on: 'text-on-swipe-no' },
  want: { fill: 'bg-swipe-yes', on: 'text-on-swipe-yes' },
  yes: { fill: 'bg-swipe-yes', on: 'text-on-swipe-yes' },
  like: { fill: 'bg-swipe-like', on: 'text-on-swipe-like' },
  dislike: { fill: 'bg-swipe-dislike', on: 'text-on-swipe-dislike' },
}

// The swipe's gesture and its motion (#420), apart from the card that shows them (`session-votes.tsx`). A drag
// answers when it passes 35% of the card's width, or when the finger lifts still moving fast (a flick); it locks to
// one axis once it has moved 12px. A short drag springs back. A Voto, from the drag, a button or an arrow key, flies
// the card off in its direction, turning, while the next card grows from behind; only when it is gone does the Voto
// count. Under `prefers-reduced-motion` nothing moves and the Voto counts at once; the card still gets the stamp and
// the screen the colour of the answer it goes toward, which are not motion but what the drag will do (#1340).
// Crossing the line buzzes the phone once, where the browser lets it.

/** What she answers on a card: a Voto, a Vi e gostei / Vi e não gostei,
 * or, from the film's sheet, her Nunca mais (#400): a não, and a film
 * Veto on her, which leaves like one. A drag never gives it. */
export type Vote = 'want' | 'yes' | 'no' | 'like' | 'dislike' | 'never'

// The original Link gestures still drive the four physical directions.
export const sharedChoice = (
  side: Exclude<Vote, 'never'>,
  stage: SharedStage,
) => {
  if (side === 'want') return side
  const direction = {
    yes: 'right',
    no: 'left',
    like: 'up',
    dislike: 'down',
  } as const
  return sharedSides[stage][direction[side]]
}

type Point = { x: number; y: number }

const STILL: Point = { x: 0, y: 0 }

/** The share of the card's width a drag must pass to answer. */
const LINE = 0.35

/** How far the finger moves before the drag picks its axis, in pixels. */
const LOCK = 12

/** How far a press may move and still be a tap, in pixels. */
const TAP = 8

/** A flick: at least this fast at the lift, in pixels per millisecond,
 * measured over the last `FLICK_WINDOW` milliseconds, and at least
 * `FLICK_MIN` pixels long, so a twitch is not a Voto. */
const FLICK_SPEED = 0.5

const FLICK_WINDOW = 100

const FLICK_MIN = 30

/** The share of the line where the answer shows: the card's stamp and
 * the screen's colour, together, so the colour never says it alone. */
const STAMP_AT = 0.4

/** A card's width when the page has no layout to measure (a test): a
 * phone's. */
const PHONE = 320

/** The card's turn per pixel dragged sideways, in degrees. */
const TURN = 0.06

/** The fly-off: how long, and how far it turns. */
const EXIT_MS = 280

const EXIT_TURN = {
  want: 24,
  yes: 24,
  no: -24,
  never: -24,
  like: -8,
  dislike: 8,
} as const

/** The way back of a short drag: a spring that overshoots a little. */
const SPRING = 'transform 420ms cubic-bezier(0.34, 1.56, 0.64, 1)'

/** The fly-off accelerates out, like a card thrown. */
const THROW = `transform ${EXIT_MS}ms cubic-bezier(0.5, 0, 0.75, 0)`

/** The next card growing to its place. */
export const GROW = `transform ${EXIT_MS}ms cubic-bezier(0.16, 1, 0.3, 1)`

/** No motion: the visitor asked for it, or there is no window. */
const still = () =>
  typeof window === 'undefined' ||
  typeof window.matchMedia !== 'function' ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** The answer of a drag of `d` pixels along `axis`. */
const answerOf = (axis: 'x' | 'y', d: number): Vote => {
  if (axis === 'x') return d > 0 ? 'yes' : 'no'
  return d < 0 ? 'like' : 'dislike'
}

/** The axis a drag of `raw` locks to, once it has moved `LOCK` pixels:
 * the one it moved most along. */
const lockOf = (raw: Point): 'x' | 'y' | null => {
  if (Math.hypot(raw.x, raw.y) < LOCK) return null
  return Math.abs(raw.x) >= Math.abs(raw.y) ? 'x' : 'y'
}

/** The drag `raw`, along `axis` only. */
const along = (raw: Point, axis: 'x' | 'y' | null): Point => {
  if (axis === 'x') return { x: raw.x, y: 0 }
  if (axis === 'y') return { x: 0, y: raw.y }
  return STILL
}

/** The speed along `axis` at time `t`, position `at`, from the oldest of
 * `samples` in the last `FLICK_WINDOW` milliseconds; none, no speed. */
const speedOf = (
  samples: readonly (Point & { t: number })[],
  axis: 'x' | 'y',
  at: Point,
  t: number,
) => {
  const from = samples.find((s) => t - s.t <= FLICK_WINDOW)
  if (!from || t <= from.t) return 0
  return (at[axis] - from[axis]) / (t - from.t)
}

/** What a lift ends in: the answer the drag reached, or none. */
function released(
  raw: Point,
  axis: 'x' | 'y' | null,
  width: number,
  speed: number,
): Vote | null {
  if (!axis) return null
  const d = raw[axis]
  const far = Math.abs(d) >= width * LINE
  const flick =
    Math.abs(d) >= FLICK_MIN &&
    Math.abs(speed) >= FLICK_SPEED &&
    Math.sign(speed) === Math.sign(d)
  return far || flick ? answerOf(axis, d) : null
}

/** Where the pointer of `event` is. */
const pointOf = (event: PointerEvent) => ({
  x: event.clientX,
  y: event.clientY ?? 0,
})

/** How far the pointer of `event` is from where `at` started. */
const rawOf = (event: PointerEvent, at: Gesture) => {
  const p = pointOf(event)
  return { x: p.x - at.start.x, y: p.y - at.start.y }
}

/** The lift of `event` on the gesture `at`: how far it went, and the
 * answer it reached, if any. */
function liftOf(event: PointerEvent, at: Gesture) {
  const raw = rawOf(event, at)
  if (!at.axis) at.axis = lockOf(raw)
  const speed = at.axis
    ? speedOf(at.samples, at.axis, pointOf(event), event.nativeEvent.timeStamp)
    : 0
  return { raw, vote: released(raw, at.axis, at.width, speed) }
}

/** A press on the card: where it started, and the card's width. */
function startOf(event: PointerEvent): Gesture {
  const start = pointOf(event)
  return {
    start,
    axis: null,
    // A tilted card has a wider bounding box. The voting line stays fixed.
    width: (event.currentTarget as HTMLElement).offsetWidth || PHONE,
    samples: [{ ...start, t: event.nativeEvent.timeStamp }],
  }
}

/** A move of the gesture `at`: it locks its axis once far enough, keeps
 * the sample, and gives where the card goes. Once it is a drag, the
 * release may land over the bar on top of the card (a swipe up ends
 * there): the card keeps the pointer until then. A tap keeps no
 * pointer. */
function follow(event: PointerEvent, at: Gesture): Point {
  const raw = rawOf(event, at)
  if (!at.axis) at.axis = lockOf(raw)
  if (Math.hypot(raw.x, raw.y) >= TAP)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  at.samples.push({ ...pointOf(event), t: event.nativeEvent.timeStamp })
  return along(raw, at.axis)
}

/** How near the line a card dragged to `drag` is, from 0 to 1, and the
 * answer it shows by then: its stamp and the screen's colour, faint where
 * they show and whole at the line (#1340). */
function nearness(drag: Point, width: number) {
  const line = width * LINE
  const axis = drag.x !== 0 ? 'x' : drag.y !== 0 ? 'y' : null
  const d = axis ? drag[axis] : 0
  return {
    progress: Math.min(1, Math.abs(d) / line),
    stamp: axis && Math.abs(d) >= line * STAMP_AT ? answerOf(axis, d) : null,
  }
}

// Drive the same drag, stamp, tint and button as a finger, without submitting a vote.
export function useDemonstration(
  demo: Parameters<typeof repeatPractice>[0],
  expected: 'yes' | 'no' | 'like' | 'dislike',
) {
  const frame = useRef(0)
  const card = useRef<HTMLElement>(null)
  const [sample, setSample] = useState<ReturnType<typeof preview> | null>(null)
  useEffect(() => {
    if (!card.current || still()) return
    const width = card.current.offsetWidth
    const stop = repeatPractice(demo, () => {
      cancelAnimationFrame(frame.current)
      const start = performance.now()
      const tick = (now: number) => {
        const elapsed = Math.max(0, now - start)
        if (elapsed >= 680) {
          // Land before re-enabling the spring used for a real release.
          setSample(preview(STILL, width, true))
          frame.current = requestAnimationFrame(() => setSample(null))
          return
        }
        const progress =
          elapsed < 220
            ? 1 - (1 - elapsed / 220) ** 3
            : Math.min(1, (680 - elapsed) / 340) ** 2
        setSample(
          preview(offset(expected, width * LINE * progress), width, true),
        )
        frame.current = requestAnimationFrame(tick)
      }
      frame.current = requestAnimationFrame(tick)
    })
    return () => {
      stop?.()
      cancelAnimationFrame(frame.current)
      setSample(null)
    }
  }, [demo, expected])
  return { card, reduced: still(), sample: demo !== 'still' && sample }
}

function preview(drag: Point, width: number, held: boolean) {
  return { drag, held, ...nearness(drag, width) }
}

/** A short buzz, where the browser has one and lets the page use it. */
const buzz = () => {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator)
    navigator.vibrate(12)
}

type Gesture = {
  start: Point
  axis: 'x' | 'y' | null
  width: number
  samples: (Point & { t: number })[]
  /** Past the line on the last move. */
  over?: boolean
}

type SwipeOptions = {
  /** The card's film: a new card starts at rest. */
  card: string
  answer: (vote: Vote, from: Point) => void
  short?: () => void
  tap: () => void
  /** Off while the card flies. */
  enabled: boolean
}

/** The card dragged: it follows the finger along its axis, gets the
 * sticker of the answer near the line, and answers past it or with a
 * flick (`answer`, with where the card is). A tap opens the sheet. */
export function useSwipe({ card, answer, tap, enabled, short }: SwipeOptions) {
  const [dragged, setDragged] = useState({ card, at: STILL })
  const drag = dragged.card === card ? dragged.at : STILL
  const setDrag = (at: Point) => setDragged({ card, at })
  const [held, setHeld] = useState(false)
  const [width, setWidth] = useState(PHONE)
  const gesture = useRef<Gesture | null>(null)
  const onPointerDown = (event: PointerEvent) => {
    if (!enabled || (event.target as HTMLElement).closest('button')) return
    gesture.current = startOf(event)
    setWidth(gesture.current.width)
    setHeld(true)
  }
  const onPointerMove = (event: PointerEvent) => {
    const at = gesture.current
    if (!at) return
    const to = follow(event, at)
    // Crossing the line, where letting go votes, buzzes once (#1340).
    const over = nearness(to, at.width).progress >= 1
    if (over && !at.over) buzz()
    at.over = over
    setDrag(to)
  }
  const onPointerUp = (event: PointerEvent) => {
    const at = gesture.current
    if (!at) return
    gesture.current = null
    setHeld(false)
    const { raw, vote } = liftOf(event, at)
    // The card is at rest again, even when it answers: the fly-off starts
    // from `along(...)`, and a card that comes back on Desfazer comes back
    // straight (round 2 of #420).
    setDrag(STILL)
    if (vote) {
      answer(vote, along(raw, at.axis))
      return
    }
    if (!at.axis && Math.hypot(raw.x, raw.y) < TAP) tap()
    else short?.()
  }
  const onPointerCancel = () => {
    gesture.current = null
    setHeld(false)
    setDrag(STILL)
  }
  return {
    ...preview(drag, width, held),
    reset: () => setDrag(STILL),
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
  }
}

/** Where a card dragged to `drag` sits, turned by how far it went
 * sideways, less on a vertical swipe; under reduced motion, where it was. */
export const placed = (drag: Point) =>
  (drag.x === 0 && drag.y === 0) || still()
    ? undefined
    : `translate(${drag.x}px, ${drag.y}px) rotate(${(drag.x || drag.y * 0.55) * TURN}deg)`

function offset(vote: Vote, far: number, from = STILL) {
  if (vote === 'like' || vote === 'dislike')
    return { x: from.x, y: vote === 'like' ? -far : far }
  return { x: vote === 'no' || vote === 'never' ? -far : far, y: from.y }
}

/** Where a card thrown for `vote` from `from` ends: well past the
 * screen, in the Voto's direction, turning. */
const thrown = (vote: Vote, from: Point) => {
  const far = Math.max(window.innerWidth, window.innerHeight) * 1.5
  const to = offset(vote, far, from)
  return `translate(${to.x}px, ${to.y}px) rotate(${EXIT_TURN[vote]}deg)`
}

type Leaving = { vote: Vote; from: Point }

/** What the swipe shows of an answer, whoever drives it: the Voto it
 * goes toward (`vote`) and how near it is, from 0 to 1 (`near`). The
 * screen's colour (`SwipeTint`), the card's stamp (`VoteCard`'s `top`)
 * and the button of that side read it; a card thrown is a whole cue. */
export type Cue = { vote: Vote; near: number }

/** The cue of a card on the deck: the one thrown, else the one dragged. */
export const cueOf = (
  swipe: { stamp: Vote | null; progress: number },
  toss: { cue: Cue | null },
): Cue | null =>
  toss.cue ?? (swipe.stamp ? { vote: swipe.stamp, near: swipe.progress } : null)

/** The Voto on its way out: `fling` throws the card, and the Voto counts
 * (`cast`) when it is gone, by its transition's end or, if the browser
 * never sends one, a moment after. Under reduced motion it counts at
 * once. Nothing here votes by itself: `cast` is whatever the caller
 * makes of it, so a tutorial can throw a card with no Voto (#1340). */
export function useThrow(cast: (vote: Vote) => void) {
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  const done = useRef<Leaving | null>(null)
  const finish = () => {
    const gone = done.current
    if (!gone) return
    done.current = null
    setLeaving(null)
    cast(gone.vote)
  }
  useEffect(() => {
    if (!leaving) return
    const late = window.setTimeout(finish, EXIT_MS + 150)
    return () => window.clearTimeout(late)
  })
  return {
    leaving: leaving !== null,
    fling: (vote: Vote, from: Point = STILL) => {
      if (done.current) return
      if (still()) {
        cast(vote)
        return
      }
      done.current = { vote, from }
      setLeaving(done.current)
    },
    finish,
    /** The thrown card's cue: its Voto, whole. */
    cue: leaving ? { vote: leaving.vote, near: 1 } : null,
    /** The thrown card's transform and transition, if it is flying. */
    style: leaving
      ? { transform: thrown(leaving.vote, leaving.from), transition: THROW }
      : null,
  }
}

/** The transition of a card at rest: none under the finger, the spring
 * after it. */
export const resting = (held: boolean) => (held ? 'none' : SPRING)

// The same N films for everyone (#1511): while she swipes, another Presente's não takes a film out and the Session is
// redone with the next one in its place. The cards she has not reached follow: a film that left the screen gives its
// place to a film of the screen her deck does not have yet, in the screen's order. The cards she already answered
// stay as they are, and the films that came in for them are the ones that "chegou depois" once she sends (#939).
// Every card she has not reached takes the screen's `match` too: whether her yes on it ends the voting.

/** Her deck with the cards from `reached` on following `screen`, the
 * current screen's films; the same array when nothing changed. */
export function refillDeck<F extends Pick<DeckFilm, 'id' | 'mine' | 'match'>>(
  deck: readonly F[],
  reached: number,
  screen: readonly F[],
): readonly F[] {
  const now = new Map(screen.map((film) => [film.id, film]))
  const held = new Set(deck.map((film) => film.id))
  const spare = screen.filter((film) => !held.has(film.id) && !film.mine)
  let changed = false
  const next = deck.map((film, i) => {
    if (i < reached) return film
    const current = now.get(film.id)
    const replaced = current ?? spare.shift()
    if (replaced === undefined) return film
    if (replaced.id !== film.id || replaced.match !== film.match) changed = true
    return replaced
  })
  return changed ? next : deck
}

// The swipe in progress on the Link da Sessão, kept in this browser's
// localStorage until she sends (#967): a reload mid-swipe used to start
// again at "Filme 1 de 5" with every Voto lost. Each film keeps its
// reveria too (#1211): the review showed "Já vi, mas reveria" kept, and a
// reload dropped it. Per Sessão and Presente (Mudar votos apart), by
// film: a redo between the reload and her next card keeps the Votos on
// the films still in the deck, in order. Storage
// that throws or is missing keeps nothing, and the deck works as before.
// Code, not a piece.

export type LinkVote =
  | Vote
  | 'ratedLike'
  | 'ratedDislike'
  | 'love'
  | 'hate'
  | 'again'
export const linkYes = (vote: LinkVote | undefined) =>
  vote === 'yes' || vote === 'again'

const VALID_VOTES: ReadonlySet<string> = new Set([
  'yes',
  'ratedLike',
  'ratedDislike',
  'love',
  'hate',
  'again',
  'no',
  'like',
  'dislike',
  'never',
])

/** The key of one Presente's draft on one Session. */
export const draftKey = (session: string, person: string, revote: boolean) =>
  `filmes-votos:${session}:${person}${revote ? ':mudar' : ''}`

/** What a draft gives back: the Votos, as the deck's answers, and the
 * films she said she would rewatch (#401). */
type Draft = { votes: LinkVote[]; rewatch: string[] }

const NO_DRAFT: Draft = { votes: [], rewatch: [] }

/** One film's entry: the LinkVote alone, or `{ vote, rewatch: true }` when she
 * marked the reveria (the vote may be missing: marked on the card she is
 * on, before she answers it). */
function entryOf(kept: unknown): { vote?: LinkVote; rewatch: boolean } {
  const isVote = (v: unknown): v is LinkVote =>
    typeof v === 'string' && VALID_VOTES.has(v)
  if (isVote(kept)) return { vote: kept, rewatch: false }
  if (typeof kept !== 'object' || kept === null) return { rewatch: false }
  const { vote, rewatch } = kept as Record<string, unknown>
  return { vote: isVote(vote) ? vote : undefined, rewatch: rewatch === true }
}

/** The draft kept under `key`: the Votos of the longest run of `films`,
 * from the first, that each has one, and the reveria on any of `films`. */
export function readDraft(key: string, films: readonly string[]): Draft {
  try {
    const kept: unknown = JSON.parse(openStorage()?.getItem(key) ?? '{}')
    if (typeof kept !== 'object' || kept === null) return NO_DRAFT
    const byFilm = kept as Record<string, unknown>
    const votes: LinkVote[] = []
    let running = true
    const rewatch: string[] = []
    for (const film of films) {
      const { vote, rewatch: again } = entryOf(byFilm[film])
      if (again) rewatch.push(film)
      if (running && vote) votes.push(vote)
      else running = false
    }
    return { votes, rewatch }
  } catch {
    return NO_DRAFT
  }
}

/** Keeps `votes` on `films`, and the reveria on `rewatch`, under `key`;
 * none of either, the draft goes. */
export function writeDraft(
  key: string,
  films: readonly string[],
  votes: readonly LinkVote[],
  rewatch: ReadonlySet<string> = new Set(),
): void {
  try {
    const store = openStorage()
    const marked = films.filter((film) => rewatch.has(film))
    if (votes.length === 0 && marked.length === 0) {
      store?.removeItem(key)
      return
    }
    const byFilm: Record<string, unknown> = Object.fromEntries(
      votes.map((vote, i) => [films[i], vote]),
    )
    for (const film of marked) {
      const vote = byFilm[film]
      byFilm[film] =
        vote === undefined ? { rewatch: true } : { vote, rewatch: true }
    }
    store?.setItem(key, JSON.stringify(byFilm))
  } catch {
    // Full or blocked: the draft is only a convenience.
  }
}

/** The draft's place in the deck: once the page hydrates, the Votos kept
 * come back (`restore`, during that render, as React derives state), and
 * from then on each change is kept. Before that, nothing is written: the
 * deck's first render, empty, would erase the draft. */
export function useDraft(
  key: string | null,
  films: readonly string[],
  votes: readonly LinkVote[],
  rewatch: ReadonlySet<string>,
  /** Sets the deck's Votos and reveria: the state setters of the component
   * that calls this hook. */
  restore: (draft: Draft) => void,
) {
  const hydrated = useHydrated()
  const ids = films.join(',')
  const deck = key === null ? null : `${key}|${ids}`
  const [read, setRead] = useState<string | null>(null)
  if (hydrated && deck !== null && read !== deck) {
    setRead(deck)
    const kept = readDraft(key!, films)
    if (kept.votes.length > 0 || kept.rewatch.length > 0) restore(kept)
  }
  useEffect(() => {
    if (key !== null && read === `${key}|${ids}`)
      writeDraft(key, ids.split(','), votes, rewatch)
  }, [key, ids, votes, rewatch, read])
}

// Each não saved at once, and the refill when her deck ends (#1586, map #1503). Her não is her Trocado the moment she
// taps it, and the Session is redone in the background; her sims and Vis still go when she sends. Her own cards don't
// move while she swipes: only once her deck ends with no sim does a batch of 5 films come at its end, from the
// rebuilt list, without what she already has. A batch that also ends with no sim asks "Nada agradou?" instead of a
// third. Desfazer of a saved não takes it back on the server: the card that came in its place and that she has not
// reached goes, and a batch not shown yet is worked out again.

/** The films a batch brings. */
export const BATCH_SIZE = VOTE_BATCH_SIZE

/** What comes once she answered her last card: send (she gave a sim),
 * a batch (her first deck had none), or Nada agradou? (her batch had
 * none either). Without saving each não (no `live`), always send. */
export function afterDeck(
  votes: readonly LinkVote[],
  batched: boolean,
): 'send' | 'batch' | 'ask' {
  if (votes.some(linkYes)) return 'send'
  return batched ? 'ask' : 'batch'
}

/** The batch out of her next round, up to `BATCH_SIZE` films she does not
 * have yet, in the round's order. */
export function batchOf<F extends { id: string }>(
  round: readonly F[],
  held: readonly { id: string }[],
): F[] {
  const have = new Set(held.map((film) => film.id))
  return round.filter((film) => !have.has(film.id)).slice(0, BATCH_SIZE)
}

/** Her nãos to save and to take back: the nãos she has now against those
 * already saved. A Nunca mais is no não here: it goes when she sends. */
export function noChanges(
  films: readonly { id: string }[],
  votes: readonly LinkVote[],
  saved: ReadonlySet<string>,
): { save: string[]; undo: string[] } {
  const now = new Set(
    films.filter((_, i) => votes[i] === 'no').map((film) => film.id),
  )
  return {
    save: [...now].filter((film) => !saved.has(film)),
    undo: [...saved].filter((film) => !now.has(film)),
  }
}

/** Her deck once she took a saved não back: the cards from `reached` on
 * whose film came in in its place go, and a batch she has not reached
 * yet (`batchAt`, where it starts) goes whole, to be worked out again. */
export function afterUndo<F extends { id: string }>(
  films: readonly F[],
  reached: number,
  batchAt: number | null,
  replacements: readonly string[],
): { films: readonly F[]; batchAt: number | null } {
  if (batchAt !== null && reached < batchAt)
    return { films: films.slice(0, batchAt), batchAt: null }
  const gone = new Set(replacements)
  const next = films.filter((film, i) => i < reached || !gone.has(film.id))
  return {
    films: next.length === films.length ? films : next,
    batchAt,
  }
}

// The swipe's nãos saved as she taps them, and her batch (#1586, map #1503): the rules are `session-votes.tsx`; this
// keeps the calls one after another, so a Desfazer never overtakes the não it takes back, and the batch waits for
// both. Client only.

/** What the deck calls to save each não at once. Absent, the nãos go
 * with the rest when she sends (before #1586, and the Mudar votos). */
export type LiveVotes<F extends { id: string } = { id: string }> = {
  /** Saves her não; false when it was not kept. */
  no: (film: string) => Promise<boolean>
  /** Takes back her saved não; the films that came in its place, or
   * null when it was not taken back. */
  undo: (film: string) => Promise<readonly string[] | null>
  /** Her next round, from the list her nãos rebuilt. */
  round: () => Promise<readonly F[]>
}

type LiveState<F extends { id: string }> = {
  films: readonly F[]
  setFilms: (update: (films: readonly F[]) => readonly F[]) => void
  votes: readonly LinkVote[]
}

/** A promise already settled: nothing waits yet. */
const SETTLED: Promise<unknown> = Promise.resolve()

/** Saves and takes back her nãos as she answers, and deals her batch once
 * her deck ends with no sim. `saved`: the nãos the server has, which the
 * form leaves out; `asking`: Nada agradou?; `dealing`: the batch is on
 * its way. */
export function useLiveVotes<F extends { id: string }>(
  live: LiveVotes<F> | null,
  { films, setFilms, votes }: LiveState<F>,
) {
  const chain = useRef<Promise<unknown>>(SETTLED)
  const wanted = useRef<ReadonlySet<string>>(new Set())
  const dealt = useRef(false)
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set())
  const [batchAt, setBatchAt] = useState<number | null>(null)
  const [spent, setSpent] = useState(false)

  const queue = (task: () => Promise<unknown>) => {
    chain.current = chain.current.then(task, task)
  }
  // Her não taken back: the cards that came in its place go, and a batch
  // she has not reached goes whole, to be worked out again.
  const undone = useEffectEvent((film: string, came: readonly string[]) => {
    setSaved((s) => new Set([...s].filter((f) => f !== film)))
    const reached = votes.length
    setFilms((now) => afterUndo(now, reached, batchAt, came).films)
    if (batchAt !== null && reached < batchAt) {
      setBatchAt(null)
      setSpent(false)
    }
  })
  const sync = useEffectEvent(
    (deck: readonly F[], answers: readonly LinkVote[]) => {
      if (!live) return
      const { save, undo } = noChanges(deck, answers, wanted.current)
      if (save.length === 0 && undo.length === 0) return
      const undoing = new Set(undo)
      wanted.current = new Set(
        [...wanted.current, ...save].filter((f) => !undoing.has(f)),
      )
      for (const film of save)
        queue(async () => {
          if (await live.no(film)) setSaved((s) => new Set([...s, film]))
        })
      for (const film of undo)
        queue(async () => {
          const came = await live.undo(film)
          if (came !== null) undone(film, came)
        })
    },
  )
  useEffect(() => {
    sync(films, votes)
  }, [films, votes])

  const ended = votes.length >= films.length && films.length > 0
  const next = live && ended ? afterDeck(votes, batchAt !== null) : 'send'
  const wantsBatch = next === 'batch' && !spent
  const batch = useEffectEvent((round: readonly F[]) => {
    dealt.current = false
    const more = batchOf(round, films)
    if (more.length === 0) {
      setSpent(true)
      return
    }
    setBatchAt(films.length)
    setFilms((now) => [...now, ...more])
  })
  const deal = useEffectEvent(() => {
    if (!live || dealt.current) return
    dealt.current = true
    queue(async () => batch(await live.round().catch(() => [])))
  })
  useEffect(() => {
    if (wantsBatch) deal()
  }, [wantsBatch])

  return { saved, dealing: wantsBatch, asking: next === 'ask' }
}

// Recomendar opens the same-phone swipe over the new Cartaz (#1482). The address stays the Cartaz's
// (`?feito=aberta`): Nova Sessão leaves the new Session's id in this tab's storage as its post lands, and the Cartaz
// takes it once, on its first render. A reload, another tab or the page before the JavaScript open the Cartaz alone.
// Client only.

const KEY = 'filmes-escolher'

/** Where a Nova Sessão post went: a Session it opened asks for the swipe. */
export function askPhoneSwipe(to: string) {
  const url = new URL(to, window.location.origin)
  const opened = /^\/sessoes\/([^/]+)$/u.exec(url.pathname)?.[1]
  if (
    !opened ||
    opened === 'nova' ||
    url.searchParams.get('feito') !== 'aberta'
  )
    return
  try {
    sessionStorage.setItem(KEY, decodeURIComponent(opened))
  } catch {
    // Storage off: the Cartaz opens alone.
  }
}

/** Whether Nova Sessão just opened `session` and asked for the swipe. */
export function phoneAsked(session: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    return sessionStorage.getItem(KEY) === session
  } catch {
    return false
  }
}

/** The ask is taken: a reload opens the Cartaz alone. */
export function forgetPhoneAsk() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing kept, nothing to forget.
  }
}

// "Voltar à votação" (#1530): the same-phone turns stay in this browser while the flow is closed, until the match,
// and the Session's Votar reopens them on the turn and card where they stopped. Votar asks the route's swipe to open
// by an event: the head and the swipe are apart.

const VOTING = 'filmes-votacao:'
const OPEN_EVENT = 'filmes-votar'
const SAVED_EVENT = 'filmes-votacao'

/** Asks the Session page's swipe to open. */
export function openVoting(session: string) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: session }))
}

/** Calls `open` whenever Votar asks for the swipe of `session`; gives
 * what stops listening. */
export function onOpenVoting(session: string, open: () => void) {
  const listen = (event: Event) => {
    if ((event as CustomEvent<unknown>).detail === session) open()
  }
  window.addEventListener(OPEN_EVENT, listen)
  return () => window.removeEventListener(OPEN_EVENT, listen)
}

const local = () => (typeof window === 'undefined' ? null : openStorage())

/** The turns of `session` this browser keeps, as they were saved; null
 * with none or with storage off. */
export function savedVoting(session: string): unknown {
  try {
    const raw = local()?.getItem(VOTING + session)
    return raw ? (JSON.parse(raw) as unknown) : null
  } catch {
    return null
  }
}

const changed = (session: string) =>
  window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail: session }))

/** Keeps the turns of `session`, or forgets them (`null`). */
export function saveVoting(session: string, saved: unknown) {
  try {
    const storage = local()
    if (!storage) return
    const key = VOTING + session
    const before = storage.getItem(key)
    if (saved === null) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify(saved))
    if ((before === null) !== (saved === null)) changed(session)
  } catch {
    // Full or off: the flow starts again next time.
  }
}

/** Calls `change` whenever the turns of `session` start or stop being
 * kept; gives what stops listening. */
function onSavedVoting(session: string, change: () => void) {
  const listen = (event: Event) => {
    if ((event as CustomEvent<unknown>).detail === session) change()
  }
  window.addEventListener(SAVED_EVENT, listen)
  return () => window.removeEventListener(SAVED_EVENT, listen)
}

/** Whether this browser keeps unfinished turns of `session`: Votar says
 * "Voltar à votação". False on the server and before the JavaScript. */
export function useVotingKept(session: string): boolean {
  return useSyncExternalStore(
    (change) => onSavedVoting(session, change),
    () => savedVoting(session) !== null,
    () => false,
  )
}

// The turns of the same-phone swipe (#1482, #1530), as plain data: the Dono's phone goes around the sofa, one
// Presente at a time, until a match (#1529).
//
// - Each turn is the engine's deck for her (`nextDeck`: the others' sins
//   first, then the films nobody voted on, the list's size), asked once
//   the post before it was kept (`waiting`). The phone asks for it after
//   whose turn came before; the server goes around the sofa, skipping who
//   is away and who has nothing left to vote on.
// - Nobody waits for it (#1584): once a turn ends, the hand-off to the
//   next one here shows at once, and her deck loads while the phone
//   changes hands. The server may skip her (nothing left to vote on): the
//   hand-off then names whoever it dealt. Only "Começar" tapped before the
//   deck came shows her cards loading.
// - The first turn is the Dono's who holds the phone (the server puts her
//   first), with no hand-off; anyone else's first turn has one.
// - Her turn needs at least one sim: with only nãos (or Vis), she goes
//   again, on a batch of 5 more films, with no hand-off (`again`); a batch
//   with no sim either asks Nada agradou? (`ask`, #1586), and her request
//   deals her a fresh turn. While someone here still waits for a turn
//   after hers, Nada agradou? passes the turn on instead (`pass`, #1643):
//   her turn ends with no sim, and only the last one here asks for
//   another list, which redoes it for everyone.
// - Each não is saved the moment she taps it (#1586: `no` of the step),
//   her Trocado at once, and Desfazer takes it back (`undoneNo`); the
//   turn's post carries the rest.
// - The first film every Presente here said yes to is the match, the
//   moment the last of them says it; alone, her first sim. It ends the
//   voting: tonight's film.
// - "Iara não está aqui" skips her: she votes by the Link, and stays out
//   of the phone's match. Whoever is left here may already agree on a
//   film (`match` of the deal).
// - With no deck for anyone here and no match, the voting ran out: the
//   film with the most sins here wins (`most`), or nothing, with no sim.
//
// Each turn that ends, or the sim that makes the match, posts that Presente's answers (`TurnPost`). The whole state
// is plain data, so the Session page keeps it while the flow is closed: "Voltar à votação" reopens it on the turn and
// card where they stopped.

/** The film a turn needs: its id and who said yes to it before her. */
export type TurnFilm = { id: string; yes: readonly string[] }

type TurnsScreen =
  | 'deal'
  | 'handoff'
  | 'cards'
  | 'ask'
  | 'match'
  | 'most'
  | 'out'
  | 'closed'

export type Turns<F extends TurnFilm = TurnFilm> = {
  starter?: string
  /** Who takes turns, in order. */
  people: readonly string[]
  /** Who is not here tonight: she votes by the Link. */
  away: readonly string[]
  /** Whose turn; null before the first deal. */
  person: string | null
  /** The films of her turn, in order, and her answers so far. */
  deck: readonly F[]
  answers: readonly LinkVote[]
  /** Her turn goes on on more films: her deck before had no sim. */
  again: boolean
  /** What the next deal asks, while `waiting` (or on the `deal`
   * screen): `batch`, her deck had no sim (#1586). */
  ask: { after: string | null; again: boolean; batch?: boolean }
  /** Her deck is asked and has not come yet: the hand-off, or her cards
   * loading, show meanwhile (#1584). Absent in turns kept before. */
  waiting?: boolean
  screen: TurnsScreen
  /** The match, or the film with the most sins; `confirmed` when the
   * engine already made it tonight's film. */
  film: F | null
  confirmed: boolean
}

/** What a turn that ends sends: her answers, as the link's deck does, and
 * the films she was dealt. */
export type TurnPost = {
  rated?: string
  love?: string[]
  hate?: string[]
  rewatch?: string[]
  person: string
  deck: string[]
  want?: string[]
  willing?: string[]
  yes: string[]
  no: string[]
  like: string[]
  dislike: string[]
  never: string[]
}

/** The next turn, as the server deals it (`PhoneDeal`). */
export type Deal<F extends TurnFilm> = {
  person: string | null
  films: readonly F[]
  match: F | null
  most: F | null
  tonight: F | null
}

/** A step of the turns: what they become, the turn's post when it ends,
 * and the film of a não to save now (#1586). */
type Step<F extends TurnFilm> = {
  turns: Turns<F>
  post: TurnPost | null
  no: string | null
}

const here = (t: Turns<TurnFilm>) => {
  const away = new Set(t.away)
  return t.people.filter((p) => !away.has(p))
}

/** Before the first deal: the Dono's phone, so no hand-off before hers. */
export function startTurns<F extends TurnFilm>(
  people: readonly string[],
): Turns<F> {
  return {
    people,
    away: [],
    person: null,
    deck: [],
    answers: [],
    again: false,
    ask: { after: null, again: false },
    waiting: false,
    screen: 'deal',
    film: null,
    confirmed: false,
  }
}

/** Whether a deal is asked for: before the first one, and between turns
 * while the hand-off shows. Turns kept before #1584 have no `waiting`. */
export const asking = (t: Turns<TurnFilm>) =>
  t.screen === 'deal' || t.waiting === true

/** Who the phone guesses goes next after `after`, as the server's turn
 * order does: around the sofa, skipping who is away. The server may still
 * skip her, with nothing left to vote on. */
function guessNext(t: Turns<TurnFilm>, after: string): string {
  const people = new Set(here(t))
  const at = t.people.indexOf(after)
  const order = [...t.people.slice(at + 1), ...t.people.slice(0, at + 1)]
  return order.find((p) => people.has(p)) ?? after
}

/** Whether more than one Presente takes turns tonight. */
export const together = (t: Turns<TurnFilm>) => here(t).length > 1

/** The deal came: her deck, or how the voting ended. Null: the Session no
 * longer opens on this phone. */
export function dealt<F extends TurnFilm>(
  t: Turns<F>,
  deal: Deal<F> | null,
): Turns<F> {
  if (!asking(t)) return t
  const done = { ...t, waiting: false }
  if (deal === null) return { ...done, screen: 'closed' }
  if (deal.tonight)
    return { ...done, screen: 'match', film: deal.tonight, confirmed: true }
  if (deal.person === null) {
    if (deal.match) return { ...done, screen: 'match', film: deal.match }
    return deal.most
      ? { ...done, screen: 'most', film: deal.most }
      : { ...done, screen: 'out' }
  }
  const turn = {
    ...done,
    person: deal.person,
    deck: deal.films,
    answers: [],
    // Only a batch is her turn going on (#1586): after her Nada agradou?
    // she has a fresh one.
    again: deal.person === t.person && t.ask.again && t.ask.batch === true,
  }
  // The first turn is on the Dono's phone, in her hands already (the
  // server puts her first); anyone else's has the hand-off (#1584).
  if (t.screen === 'deal' && t.ask.after === null)
    return {
      ...turn,
      screen: deal.person === t.people[0] ? 'cards' : 'handoff',
    }
  // The hand-off (or her cards, loading) already shows: she keeps it,
  // with her deck. The server dealt someone else: the hand-off names her.
  if (deal.person === t.person && t.screen !== 'deal')
    return { ...turn, screen: t.screen }
  if (turn.again) return { ...turn, screen: 'cards' }
  return { ...turn, screen: 'handoff' }
}

/** Her answers so far, to send: her nãos went as she tapped them. */
function postOf<F extends TurnFilm>(t: Turns<F>): TurnPost {
  const of = (vote: LinkVote) =>
    t.deck.filter((_, i) => t.answers[i] === vote).map((f) => f.id)
  return {
    person: t.person ?? '',
    deck: t.deck.map((f) => f.id),
    yes: [...of('yes'), ...of('want'), ...of('again')],
    love: [...of('love'), ...of('again')],
    hate: of('hate'),
    rewatch: of('again'),
    rated: [...of('ratedLike'), ...of('ratedDislike')].join(','),
    ...(t.starter &&
      !t.away.length && { want: of('want'), willing: of('yes') }),
    no: [],
    like: [...of('like'), ...of('ratedLike')],
    dislike: [...of('dislike'), ...of('ratedDislike')],
    never: of('never'),
  }
}

/** Her answer to the card she is on. */
export function answer<F extends TurnFilm>(
  t: Turns<F>,
  vote: LinkVote,
): Step<F> {
  const film = t.deck[t.answers.length]
  if (t.screen !== 'cards' || film === undefined || t.person === null)
    return { turns: t, post: null, no: null }
  const person = t.person
  const turns = { ...t, answers: [...t.answers, vote] }
  const no = vote === 'no' ? film.id : null
  const others = here(t).filter((p) => p !== person)
  const yes = new Set(film.yes)
  if ((linkYes(vote) || vote === 'want') && others.every((p) => yes.has(p)))
    return {
      turns: { ...turns, screen: 'match', film },
      post: postOf(turns),
      no,
    }
  if (turns.answers.length < turns.deck.length) return { turns, post: null, no }
  // Her deck is done: the next turn is dealt after her post is kept, and
  // the phone does not wait for it (#1584). With no sim she goes again,
  // her cards loading, on a batch of 5 (#1586); else the hand-off to the
  // next one here. A batch with no sim either asks what she wants.
  const again = !turns.answers.some((v) => linkYes(v) || v === 'want')
  if (again && t.again)
    return { turns: { ...turns, screen: 'ask' }, post: postOf(turns), no }
  return {
    turns: {
      ...turns,
      person: again ? person : guessNext(t, person),
      deck: [],
      answers: [],
      again,
      screen: again ? 'cards' : 'handoff',
      ask: again
        ? { after: person, again, batch: true }
        : { after: person, again },
      waiting: true,
    },
    post: postOf(turns),
    no,
  }
}

/** The film whose saved não her Desfazer takes back (#1586), or null
 * when her last answer of this turn is no não. */
export function undoneNo<F extends TurnFilm>(t: Turns<F>): string | null {
  const at = t.answers.length - 1
  return t.screen === 'cards' && !t.waiting && t.answers[at] === 'no'
    ? (t.deck[at]?.id ?? null)
    : null
}

/** Nada agradou? sent (#1586): her fresh turn, her cards loading from the
 * list her request redid. */
export const asked = <F extends TurnFilm>(t: Turns<F>): Turns<F> =>
  t.screen === 'ask'
    ? {
        ...t,
        deck: [],
        answers: [],
        again: false,
        screen: 'cards',
        ask: { after: t.person, again: true },
        waiting: true,
      }
    : t

/** Who waits for a turn after hers, around the sofa from the Dono:
 * Nada agradou? passes the turn on to her (#1643). Null for the last one
 * here, whose Nada agradou? asks for another list. */
export function waitingAfter(t: Turns<TurnFilm>): string | null {
  if (t.person === null) return null
  const people = here(t)
  const at = people.indexOf(t.person)
  return at === -1 ? null : (people[at + 1] ?? null)
}

/** "Passar a vez" on Nada agradou? (#1643): her turn ends with no sim,
 * her answers already sent, and the hand-off goes to whoever waits after
 * her, as after a turn. */
export function pass<F extends TurnFilm>(t: Turns<F>): Turns<F> {
  const next = t.screen === 'ask' ? waitingAfter(t) : null
  if (next === null || t.person === null) return t
  return {
    ...t,
    person: next,
    deck: [],
    answers: [],
    again: false,
    screen: 'handoff',
    ask: { after: t.person, again: false },
    waiting: true,
  }
}

/** Desfazer: takes back her last answer of this turn. */
export function undo<F extends TurnFilm>(t: Turns<F>): Turns<F> {
  return t.screen === 'cards' && !t.waiting && t.answers.length > 0
    ? { ...t, answers: t.answers.slice(0, -1) }
    : t
}

/** The hand-off's "Começar": her deck. */
export const begin = <F extends TurnFilm>(t: Turns<F>): Turns<F> =>
  t.screen === 'handoff' ? { ...t, screen: 'cards' } : t

/** "Iara não está aqui": she skips her turn and votes by the Link. Only
 * while someone else is here. The hand-off goes to the next one at once,
 * as after a turn (#1584). */
export function skip<F extends TurnFilm>(t: Turns<F>): Turns<F> {
  if (t.screen !== 'handoff' || !together(t) || t.person === null) return t
  const away = { ...t, away: [...t.away, t.person] }
  return {
    ...away,
    person: guessNext(away, t.person),
    deck: [],
    answers: [],
    again: false,
    screen: 'handoff',
    ask: { after: t.person, again: false },
    waiting: true,
  }
}

/** Whether the voting is still going: "Voltar à votação" reopens it. */
export const unfinished = (t: Turns<TurnFilm>) =>
  t.screen === 'deal' ||
  t.screen === 'handoff' ||
  t.screen === 'cards' ||
  t.screen === 'ask'

/** Her cards are asked and not here yet: "Começar" came first. */
export const loading = (t: Turns<TurnFilm>) =>
  t.screen === 'cards' && t.waiting === true

// What the same-phone swipe (`phone-swipe.tsx`) leaves behind while its flow is closed: the turns this browser keeps,
// and the mark Back from a name follows to the swipe (#1530, #1534).

/** The turns as this browser keeps them while the flow is closed. */
export type SavedTurns = {
  turns: Turns<PhoneFilm>
  rewatch: string[]
  people: BillboardPerson[]
  voters: LinkPerson[]
}

const SCREENS = new Set(['deal', 'handoff', 'cards', 'ask'])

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

/** What the swipe marks for Back from a name in a film's sheet (#1534):
 * the Session; the turns themselves are the ones this browser keeps. */
export type KeptPhone = { phone: string }

/** Whether Back from a name comes to `session`'s swipe. */
export function keptPhone(session: string): KeptPhone | null {
  const kept = peekSheet()?.state as Partial<KeptPhone> | undefined
  return kept?.phone === session ? { phone: session } : null
}
