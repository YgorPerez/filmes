import { AppLink } from './ds/button'
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  type FormEventHandler,
  useId,
} from 'react'
import { Icon, InlineIcon, InlineIcon as VoteCueIcon } from './ds/icons'
import { personColors } from '@filmes/engine/person-colors'
import { Avatar } from './ds/avatar'
import { buttonVariants } from './session-actions'
import { weekdayDate } from './dates'
import { cx } from './ds/cx'
import { coverWordStyle } from './ds/nota'
import { TmdbImage, type ImageLoad } from './ds/tmdb-image'
import {
  echoes,
  ANNOTATION,
  EARLIER_ADDITIONS,
  REWATCH,
} from './billboard-lines'
import { pairwiseDecisionSubmit } from '#/content/session-mutations'
import { MutationForm } from '#/ui/post-form'
import type { WaitingAnswers } from '@filmes/engine'
import { GROUP_PICK, PAIRWISE } from './request-summary'
import { VOTES, SIDE, type Vote, type Cue } from './vote-sides'

// The marks of the Hoje screens in the Sala de cinema (#991, DESIGN.md), with the props of the Locadora's kit pieces
// they replace there (the price sticker, the state stickers, the tape, the shelf label and the hand note), so the
// Cartaz, the Link da Sessão and its swipe read the same way and the other tabs keep theirs until they move. Flat, no
// turn, no sticker colour: a state is a word on a chip, and only what the app thinks of a film (novo, escolha do app)
// wears the aisle light.

/** The film's number in the list: a small outlined square, tabular. */
export function PriceSticker({
  children,
  compact = false,
  className = '',
}: {
  children: ReactNode
  compact?: boolean
  className?: string
}) {
  return (
    <span
      className={cx(
        'inline-grid shrink-0 place-items-center rounded-sm border border-line-strong bg-raised text-fg tabular-nums',
        compact ? 'size-6 text-control-s' : 'size-8 text-title-s',
        className,
      )}
    >
      {children}
    </span>
  )
}

const KINDS = {
  /** What came in since: the app's word, in the aisle light. */
  new: 'bg-mark text-on-mark',
  /** Trocado: the taken seat. */
  swap: 'bg-excluded text-on-excluded',
  /** Sim: what she chose, in velvet. */
  yes: 'bg-brand text-on-brand',
  /** Já vi of every Presente: an outline, no colour. */
  seen: 'border-2 border-fg bg-raised text-fg',
  /** Escolha do app (#1001): the app's word. */
  pick: 'bg-mark text-on-mark',
} as const

/** A state word on the cover: novo, trocar, sim, já vi, escolha do app. */
export function Sticker({
  kind,
  children,
  className = '',
}: {
  kind: keyof typeof KINDS
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cx(
        'inline-block rounded-xs px-1.5 py-0.5 text-overline uppercase',
        KINDS[kind],
        className,
      )}
    >
      {children}
    </span>
  )
}

/** The word on the novo seal. */
const NEW_STICKER = 'novo'

/** Novo, on any film that came in (#380). */
export function NewSticker({ className = '' }: { className?: string }) {
  return (
    <Sticker kind="new" className={className}>
      {NEW_STICKER}
    </Sticker>
  )
}

/** A film's cover, 2:3: the poster or, without one (or when it fails to
 * load), the title set condensed on the sunken tone from the top, at any
 * width: the type shrinks with the cover (`cover-title`), so a narrow one
 * in a numbered row reads as a title, never as a letter beside the number
 * (#1225). Decorative: the title is always written beside it. */
export function SessionCover({
  poster,
  title,
  sizes,
  load = 'lazy',
  className = '',
}: {
  poster: string | null
  title: string
  sizes: string
  load?: ImageLoad
  className?: string
}) {
  const [broken, setBroken] = useState(false)
  const image = useRef<HTMLImageElement>(null)
  // A poster that failed before hydration fired no onError React saw.
  useEffect(() => {
    const img = image.current
    if (img?.complete && img.naturalWidth === 0) setBroken(true)
  }, [])
  return (
    <div
      className={cx(
        '@container relative aspect-[2/3] overflow-hidden rounded-md bg-sunken',
        className,
      )}
    >
      {poster && !broken ? (
        <TmdbImage
          ref={image}
          src={poster}
          kind="poster"
          sizes={sizes}
          load={load}
          alt=""
          onError={() => setBroken(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          lang="pt-BR"
          className="cover-title absolute inset-0 line-clamp-3 text-fg font-stretch-condensed"
          style={coverWordStyle(title)}
        >
          {title}
        </span>
      )}
    </div>
  )
}

/** The night's request in words, one line of facts ("Vocês dois · até
 * 2h05 · leve"); `label` is what a screen reader hears. Then what the
 * Dono said and what she added, each a quote of her own. */
export function ShelfLabel({
  items,
  label,
  note,
  added = [],
  single = false,
  tag,
  after,
}: {
  items: readonly string[]
  label?: string
  note?: string | null
  added?: readonly string[]
  /** The kit's size switch; one size here. */
  compact?: boolean | 'narrow'
  /** One line, cut with an ellipsis. */
  single?: boolean
  /** A short word beside the line: the version ("v2"). */
  tag?: string
  /** What follows the facts on their line: the Cartaz's Painel (#1407). */
  after?: ReactNode
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex max-w-full flex-wrap items-baseline gap-x-2">
        <p
          role="img"
          aria-label={label ?? items.join(' · ')}
          className={cx('min-w-0 text-title-s text-fg', single && 'truncate')}
        >
          {items.map((item, index) => (
            <span key={item}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              <span>{item}</span>
            </span>
          ))}
        </p>
        {tag && <span className="shrink-0 text-caption text-fg-2">{tag}</span>}
        {after}
      </div>
      {note && <HandNote>{note}</HandNote>}
      <AddedNotes added={added.filter((words) => !echoes(words, items))} />
    </div>
  )
}

/** What she added since, as quiet lines, never chips (#1352): an
 * acrescentar is her words, and a chip reads as a filter that is on. The
 * last shows; the earlier ones fold behind "pedido anterior" (#1092),
 * after it, so the request reads as it is now. One the label already says
 * (the duration it set) is left out by the caller. `folded`: all of them
 * behind the fold, under the Cartaz's redo notice (#1407). */
export function AddedNotes({
  added,
  folded = false,
}: {
  added: readonly string[]
  folded?: boolean
}) {
  const last = added.at(-1)
  if (last === undefined) return null
  const earlier = folded ? added : added.slice(0, -1)
  return (
    <>
      {!folded && <Annotation words={last} />}
      {earlier.length > 0 && (
        <details className="max-w-full">
          <summary className="flex min-h-touch cursor-pointer list-none items-center text-caption font-semibold text-fg underline underline-offset-2 [&::-webkit-details-marker]:hidden">
            {EARLIER_ADDITIONS}
          </summary>
          <div className="flex flex-col items-start gap-2 pb-2">
            {earlier.map((words) => (
              <Annotation key={words} words={words} />
            ))}
          </div>
        </details>
      )}
    </>
  )
}

function Annotation({ words }: { words: string }) {
  return (
    <p className="text-caption text-pretty text-fg-2">{ANNOTATION(words)}</p>
  )
}

/** What the Dono wrote, as she wrote it, on the sunken tone. */
function HandNote({
  children,
}: {
  children: string
  compact?: boolean | 'narrow'
  tilt?: 'left' | 'right'
}) {
  return (
    <p className="rounded-md bg-sunken px-3 py-2 text-body-m text-pretty text-fg">
      {children}
    </p>
  )
}

// The page of a Hoje screen in the Sala de cinema (#991): the room's tone edge to edge, the page's column with a 16px
// gutter on the phone, and the way back first, a link with the back arrow, 44px tall. Nova Sessão, Contar como foi,
// Editar o pedido and Editar Presentes have it; a screen with its own action bar keeps this way back on the phone,
// and ends on that bar: no room of the page's under it, which read as an empty band between the bar and the footer
// (#1427). The frame and its column take the window's height left (`data-fill`), so a form that fills the column
// (`STEP_FORM`) keeps its bar at the window's foot on a short step of Pedir filme too, where `sticky` alone left it
// mid-screen (#1532).

export function SessionFrame({
  back,
  backTo,
  wide = false,
  backAction,
  children,
}: {
  /** In place of the link: the way back of a step of Pedir filme
   * (#1480), which goes back one step. */
  backAction?: ReactNode
  /** From 900px the wide column: the Cartaz, so a card's Evidência reads
   * beside the poster in long lines (#1093), and the Sessões list, in two
   * columns of cards (#1427). */
  wide?: boolean
  /** Where the way back leads, in words ("Sessões"). */
  back: string
  backTo: string
  children: ReactNode
}) {
  return (
    <div
      data-fill=""
      className="flex flex-1 flex-col bg-canvas font-ui text-fg"
    >
      <main
        className={`mx-auto flex w-full max-w-page flex-1 flex-col gap-6 px-4 pt-2 pb-10 has-[[data-action-bar]]:pb-0 min-[900px]:pt-6 ${wide ? 'min-[900px]:max-w-wide' : ''}`}
      >
        {backAction ?? (
          <AppLink
            href={backTo}
            className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-sm px-2 text-control-m text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            <Icon name="back" size={20} />
            {back}
          </AppLink>
        )}
        {children}
      </main>
    </div>
  )
}

/** A Presente by her slug and her name. */
type Named = { readonly slug: string; readonly name: string }

/** A Presente as the avatar takes her: her colour by her slug among the
 * Session's (The One Color Per Person Rule, #1224), her initial. */
const asPerson = (person: Named, colors: ReadonlyMap<string, number>) => ({
  color: colors.get(person.slug) ?? 1,
  initial: person.name.slice(0, 1).toUpperCase(),
  name: person.name,
})

/** The Presentes' avatars side by side, so every initial shows (#272);
 * decoration beside their names, so a screen reader skips them. */
export function Avatars({ people }: { people: readonly Named[] }) {
  const colors = personColors(people.map((p) => p.slug))
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 gap-0.5">
      {people.map((person) => (
        <Avatar key={person.slug} person={asPerson(person, colors)} />
      ))}
    </span>
  )
}

/** One Presente's avatar, in her colour among `people`, the Session's. */
export function PersonAvatar({
  person,
  people,
}: {
  person: Named
  people: readonly string[]
}) {
  return (
    <span aria-hidden="true" className="inline-flex">
      <Avatar person={asPerson(person, personColors(people))} />
    </span>
  )
}

/** A Session's day as every Session screen says it (#272): "sex, 20
 * nov", on one line (#1359): beside the Cartaz's kind it broke as
 * "Qui, 10 / dez". */
export function SessionDate({ date }: { date: string }) {
  return (
    <time dateTime={date} className="whitespace-nowrap">
      {weekdayDate(date)}
    </time>
  )
}

/** "Nova Sessão": the screen's main action, with the drawn +. */
export function NewSessionLink({
  children,
  quiet = false,
}: {
  children: ReactNode
  /** An outline, for a screen that already has its orange button (#272). */
  quiet?: boolean
}) {
  return (
    <AppLink
      href="/sessoes/nova"
      className={buttonVariants({ variant: quiet ? 'option' : 'primary' })}
    >
      <InlineIcon name="plus" className="size-[18px]" />
      {children}
    </AppLink>
  )
}

/** The night's request: its items on the shelf label, with the Dono's
 * words on the yellow paper; with no items, the paper alone, so an empty
 * rail never shows. */
export function NightRequest({
  items,
  note,
  added = [],
}: {
  items: readonly string[]
  note: string | null
  /** What the Dono added from the Cartaz since, in order (#272). */
  added?: readonly string[]
}) {
  if (items.length > 0)
    return <ShelfLabel items={items} note={note} added={added} />
  if (!note && added.length === 0) return null
  return (
    <div className="flex flex-col items-start gap-xs">
      {note && <HandNote>{note}</HandNote>}
      <AddedNotes added={added} />
    </div>
  )
}

const film = (f: { title: string; year: number | null }) =>
  PAIRWISE.film(f.title, f.year)

/** What one Presente sent: the groups she picked, then her pairs, then
 * her Vi e gostei / Vi e não gostei and her Já vi, mas reveria. */
function WaitingList({
  waiting: { groups, answers, seen },
}: {
  waiting: WaitingAnswers
}) {
  const { owner } = PAIRWISE
  return (
    <ul className="list-disc pl-5">
      {groups.map((g) => (
        <li key={g.id}>
          {GROUP_PICK.chose(g.name, g.films.map((f) => f.title).join(', '))}
        </li>
      ))}
      {answers.map((a) => (
        <li key={`${a.chosen.id}-${a.other.id}`}>
          {owner.prefers(film(a.chosen), film(a.other))}
        </li>
      ))}
      {seen.map((g) => (
        <li key={g.film.id}>
          {g.reaction === 'rewatch'
            ? REWATCH.waiting(film(g.film))
            : owner.saw(film(g.film), g.reaction === 'like')}
        </li>
      ))}
    </ul>
  )
}

/** The Session's page: the groups picked (#415), the Perguntas par a par,
 * the swipe's Vi e gostei / Vi e não gostei (#378) and the Já vi, mas
 * reveria (#401) that wait for the Dono, by Presente, each with "gravar"
 * (her yes: they become taste) and "descartar", posted to `/sessoes/<id>/perguntas`. Nothing when none
 * waits. */
export function PairwiseAnswers({
  action,
  waiting,
  post,
}: {
  action: string
  waiting: ReadonlyArray<WaitingAnswers>
  post?: { onSubmit: FormEventHandler<HTMLFormElement>; busy: string | null }
}) {
  const { owner } = PAIRWISE
  if (waiting.length === 0) return null
  return (
    <section
      aria-labelledby="perguntas-par-a-par"
      className="flex flex-col gap-lg rounded-md border border-line bg-raised p-xl"
    >
      <h2 id="perguntas-par-a-par" className="text-title-m">
        {owner.title}
      </h2>
      <p className="text-fg-2">{owner.lead}</p>
      {waiting.map((hers) => (
        <MutationForm
          submit={pairwiseDecisionSubmit}
          values={{ presente: hers.person }}
          key={hers.person}

          action={action}
          onSubmit={post?.onSubmit}
          aria-label={hers.name}
          className="flex flex-col gap-sm"
        >
          <h3 className="font-bold">{hers.name}</h3>
          <WaitingList waiting={hers} />

          <div className="flex flex-wrap gap-sm">
            <button
              type="submit"
              name="decisao"
              disabled={post != null && post.busy !== null}
              value="gravar"
              className={buttonVariants({ variant: 'option' })}
            >
              {owner.record(hers.name)}
            </button>
            <button
              type="submit"
              name="decisao"
              disabled={post != null && post.busy !== null}
              value="descartar"
              className={buttonVariants({ variant: 'link' })}
            >
              {owner.discard}
            </button>
          </div>
        </MutationForm>
      ))}
      {post?.busy === 'decisao' && <p role="status">{owner.sending}</p>}
    </section>
  )
}

// What the swipe shows of an answer (#1340): the whole screen in the colour of the side the card goes to, and the
// card's big written stamp, so the colour never says it alone. Both read a `Cue` (`vote-swipe.ts`), from a drag, a
// thrown card or anything else that drives them, the first-time tutorial included (#1341), with no Voto behind it.

/** How strong the screen's colour gets at the line. */
const TINT = 0.42

/** The screen in the colour of the side the card goes to, stronger with
 * the distance. It sits behind everything in its stacking context (the
 * deck's dialog), so the card and the buttons stay on top of it. Under
 * the finger (`held`) it follows at once; else it fades in and out. */
export function SwipeTint({
  cue,
  held = false,
}: {
  cue: Cue | null
  held?: boolean
}) {
  return (
    <div
      aria-hidden="true"
      data-swipe-tint={cue?.vote ?? ''}
      style={{ opacity: cue ? cue.near * TINT : 0 }}
      className={`pointer-events-none absolute inset-0 -z-10 ${held ? '' : 'transition-opacity duration-(--duration-sheet) ease-house motion-reduce:transition-none'} ${cue ? SIDE[cue.vote].fill : ''}`}
    />
  )
}

/** The written answer on the card: SIM, NÃO, VI E GOSTEI, VI E NÃO
 * GOSTEI, in the side's colour. */
const STAMP_TEXT: Readonly<Record<Vote, string>> = {
  want: 'Quero',
  yes: VOTES.stampYes,
  no: VOTES.stampNo,
  never: VOTES.stampNo,
  like: VOTES.stampLike,
  dislike: VOTES.stampDislike,
}

/** Where each stamp goes on the poster: SIM on the left, as the card
 * leaves to the right, NÃO on the right, the two "vi" in the middle,
 * away from the edge the card leaves by. */
const STAMP_PLACE: Readonly<Record<Vote, string>> = {
  want: 'top-2xl left-2xl',
  yes: 'top-2xl left-2xl',
  no: 'top-2xl right-2xl',
  never: 'top-2xl right-2xl',
  like: 'top-1/3 left-1/2 -translate-x-1/2',
  dislike: 'top-2xl left-1/2 -translate-x-1/2',
}

/** The stamp of the answer the card goes toward, faint where it shows and
 * whole at the line. A stamp the size of the card it marks, read at arm's
 * length (#1238). */
export function SwipeStamp({ vote, near, shared }: Cue & { shared?: boolean }) {
  const side = SIDE[vote]
  return (
    <span className={`absolute ${STAMP_PLACE[vote]}`} style={{ opacity: near }}>
      <span
        className={`inline-block rounded-sm px-3 py-1.5 text-title-l font-stretch-condensed uppercase whitespace-nowrap ${side.fill} ${side.on}`}
      >
        {shared && vote === 'yes' ? 'Topo' : STAMP_TEXT[vote]}
      </span>
    </span>
  )
}

// The swipe's first-time tutorial (#1341): its steps and the example card's loop. It only shows each move: the card
// plays it, with the screen's colour and the stamp (`Cue`, #1340), over and over until she taps Próximo, and the deck
// lights the button of that side with it. The card goes to the side and comes back; it is never thrown off (#1415).
// Nothing is voted. Under `prefers-reduced-motion` the card stands at its side, coloured and stamped, without the
// motion.

/** The four moves, in the order the tutorial shows them, then the rule. */
const TUTORIAL_STEPS = ['yes', 'no', 'like', 'dislike', 'rule'] as const

type TutorialStep = (typeof TUTORIAL_STEPS)[number]

/** Where the example card is: its offset along the move, in percent of
 * its own width, its turn and the cue it shows. It never leaves the
 * screen, so the step always shows the card it teaches (#1415). */
type Pose = {
  offset: number
  turn: number
  cue: Cue | null
}

const REST: Pose = { offset: 0, turn: 0, cue: null }

/** One loop, in milliseconds: rest, the drag to the step's side, a pause
 * there with the stamp whole, and the card coming back to the middle. */
const CYCLE = 2800

const DRAG = [350, 1150] as const

const BACK = [2000, 2500] as const

/** How far the drag goes, in percent of the card's width: the swipe's
 * line (`vote-swipe.ts`, 35%). */
const TUTORIAL_LINE = 35

/** Under reduced motion, where the card stands. */
const STAND = 22

/** The card's turn per percent of offset, in degrees. */
const TUTORIAL_TURN = 0.4

const between = (t: number, [from, to]: readonly [number, number]) =>
  Math.min(1, Math.max(0, (t - from) / (to - from)))

/** Eased out, as the finger slows near the line. */
const easeOut = (p: number) => 1 - (1 - p) ** 3

/** Eased both ways, as the card settles back in the middle. */
const easeInOut = (p: number) =>
  p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2

/** The pose at `t` milliseconds into the loop of `vote`. */
function poseAt(vote: Vote, t: number): Pose {
  const turns = vote === 'yes' || vote === 'no'
  const sign = vote === 'yes' || vote === 'dislike' ? 1 : -1
  const at = (p: number): Pose => ({
    offset: sign * TUTORIAL_LINE * p,
    turn: turns ? sign * TUTORIAL_LINE * p * TUTORIAL_TURN : 0,
    cue: p > 0 ? { vote, near: p } : null,
  })
  if (t < DRAG[0]) return REST
  if (t < DRAG[1]) return at(easeOut(between(t, DRAG)))
  if (t < BACK[0]) return at(1)
  return at(1 - easeInOut(between(t, BACK)))
}

/** The pose that stands still: at its side, under reduced motion. */
const standing = (vote: Vote): Pose => ({
  ...poseAt(vote, 0),
  offset: vote === 'yes' || vote === 'dislike' ? STAND : -STAND,
  turn:
    vote === 'yes'
      ? STAND * TUTORIAL_TURN
      : vote === 'no'
        ? -STAND * TUTORIAL_TURN
        : 0,
  cue: { vote, near: 1 },
})

/** No motion: the visitor asked for it, or there is no animation frame. */
const voteTutorialStill = () =>
  typeof window === 'undefined' ||
  typeof window.requestAnimationFrame !== 'function' ||
  (typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches)

/** The example card's pose for `step`, looping while it shows; each
 * step's loop starts from the card at rest. */
function usePose(step: TutorialStep | null): Pose {
  const vote = step === null || step === 'rule' ? null : step
  const [clock, setClock] = useState<{ vote: Vote | null; t: number }>({
    vote,
    t: 0,
  })
  const moving = vote !== null && !voteTutorialStill()
  useEffect(() => {
    if (!moving) return
    const start = performance.now()
    const loop = { frame: 0 }
    const tick = (now: number) => {
      setClock({ vote, t: (now - start) % CYCLE })
      loop.frame = window.requestAnimationFrame(tick)
    }
    loop.frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(loop.frame)
  }, [moving, vote])
  if (vote === null) return REST
  if (!moving) return standing(vote)
  return poseAt(vote, clock.vote === vote ? clock.t : 0)
}

/** The tutorial's state: whether it shows, the step and the card's pose.
 * It opens by itself while `due`, and again on "?" (`show`); Pular and
 * Começar close it and call `done`. */
export function useTutorial(due: boolean, done: () => void) {
  const [at, setAt] = useState<number | null>(due ? 0 : null)
  const step = at === null ? null : TUTORIAL_STEPS[at]!
  const pose = usePose(step)
  const close = () => {
    setAt(null)
    done()
  }
  return {
    step,
    place: (at ?? 0) + 1,
    total: TUTORIAL_STEPS.length,
    pose,
    show: () => setAt(0),
    next: () =>
      at !== null && at + 1 < TUTORIAL_STEPS.length ? setAt(at + 1) : close(),
    skip: close,
  }
}

export type Tutorial = ReturnType<typeof useTutorial>

// The swipe's first-time tutorial (#1341), in place of the text that
// stood above the card: the side's colour, dimmed by a scrim, with an
// example card on it, not a film of the Session (#1415). Four steps, one per move, and the rule last.
// The card plays each move (`vote-swipe.ts`) and the deck lights
// the button of that side; she only reads and taps Próximo. Pular is on
// every step. Nothing here votes.

const { tutorial: COPY } = VOTES

/** The example card: a blank poster, named as an example, at the deck's
 * size, where the pose puts it. */
function ExampleCard({ pose, step }: { pose: Pose; step: TutorialStep }) {
  const vertical = step === 'like' || step === 'dislike'
  const move = vertical
    ? `translate(0, ${pose.offset / 1.5}%)`
    : `translate(${pose.offset}%, 0)`
  return (
    <div
      aria-hidden="true"
      data-example-card
      style={{
        width: 'min(100cqw, 340px, calc(100cqh * 2 / 3))',
        transform: `${move} rotate(${pose.turn}deg)`,
      }}
      className="relative grid aspect-[2/3] place-items-center overflow-hidden rounded-md border border-line-strong bg-raised text-fg-2"
    >
      <VoteCueIcon name="film" className="size-16" />
      <span className="absolute inset-x-0 bottom-0 px-lg pb-lg text-left text-title-m text-fg">
        {COPY.card}
      </span>
      {pose.cue && <SwipeStamp {...pose.cue} />}
    </div>
  )
}

/** What a step says: the move's name and how to make it, by touch or by
 * keyboard; the last one, the rule. */
function StepText({
  step,
  headingId,
}: {
  step: TutorialStep
  headingId: string
}) {
  const said = COPY[step]
  return (
    <div className="flex flex-col gap-xs">
      <h2
        id={headingId}
        // Each step takes the focus, so a screen reader hears it.
        ref={(heading) => heading?.focus()}
        tabIndex={-1}
        className="text-title-l font-stretch-condensed outline-none"
      >
        {said.title}
      </h2>
      {step === 'rule' && <p className="text-body">{COPY.ruleText}</p>}
      <p className="text-body text-fg-2">
        <span className="keyboard:hidden">{said.touch}</span>
        <span className="hidden keyboard:inline">{said.keys}</span>
      </p>
    </div>
  )
}

/** Where she is in the tutorial: a dot per step, the current one filled,
 * read as "Dica 1 de 5", so it never reads as the deck's film count
 * (#1415). */
function StepDots({ place, total }: { place: number; total: number }) {
  return (
    <p className="flex flex-1 items-center gap-xs">
      <span className="sr-only">{COPY.of(place, total)}</span>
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

/** Próximo and Começar: ink on the side's colour, so the velvet stays the
 * deck's (#1415). */
const NEXT = buttonVariants({
  className: 'self-start bg-fg text-canvas focus-visible:outline-fg',
})

/** The tutorial over the deck, from its top to the buttons, which stay
 * below it and light up with the card. */
export function SwipeTutorial({
  tutorial: { step, place, total, pose, next, skip },
}: {
  tutorial: Tutorial
}) {
  const headingId = useId()
  if (step === null) return null
  const last = place === total
  return (
    <section
      aria-labelledby={headingId}
      data-swipe-tutorial={step}
      className="relative isolate flex min-h-0 flex-1 flex-col"
    >
      <SwipeTint cue={pose.cue} held />
      {/* The scrim dims the colour, so the example card stands out. */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-scrim" />
      <div className="mx-auto flex w-full max-w-page items-center gap-xs px-4 pt-top-safe">
        <StepDots place={place} total={total} />
        <button
          type="button"
          onClick={skip}
          className={buttonVariants({
            variant: 'link',
            className: '-mr-sm min-h-touch px-sm text-fg',
          })}
        >
          {COPY.skip}
        </button>
      </div>
      <div className="grid min-h-0 flex-1 place-items-center overflow-hidden px-sm py-xs [container-type:size]">
        <ExampleCard pose={pose} step={step} />
      </div>
      <div className="mx-auto flex w-full max-w-page flex-col gap-md px-4 pb-md">
        <StepText key={step} step={step} headingId={headingId} />
        <button type="button" onClick={next} className={NEXT}>
          {last ? COPY.start : COPY.next}
        </button>
      </div>
    </section>
  )
}
