import { EstimateBar } from './estimate-bar'
import type { LanguageMark as Mark } from '@filmes/finder/language-flags'
import type { CutPlay } from '@filmes/finder/cut-game'
import { loadingLine, loadingPhase } from '@filmes/finder/loading-screen'
import { useEstimate } from '@filmes/finder/progress'
import { use, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ClassIndRating } from '@filmes/engine'
import { Icon, InlineIcon } from './ds/icons'
import { LanguageMark } from './ds/language-flag'
import { Stars } from './ds/stars'
import { CutGame } from './ds/cut-game'
import { CUT_RECORD, type OpenPanel } from './player-loading'
import { usePanelDismiss } from './panel-dismiss'
import { PanelBack, focusInPanel, usePanelShape } from './player-panel-shape'
import {
  ratingWords,
  RATING_TITLE,
  RATING_MS,
  type ratingAtStart,
} from './opening-rating'
import { AgeRating } from './film-details'
import { EvidenceText } from './ds/film-header'
import './finder-player.css'

// The player's panel (#1939, map #1932): what a button of the bottom row opens (#1972): audio and subtitles, the details
// or the speed; Opções is a menu of submenus in the same frame (finder-player-menu.tsx, #2043). It only draws: the skin
// hands it the choices and what each one does. The device gives it its shape (player-panel-shape.ts, #3647), and all but
// the sheet sit inside the player's container, so they stay on screen in fullscreen.

export type PanelChoice = {
  value: string
  label: string
  /** At the row's right, such as a size. */
  detail?: string
  /** A line under the label, such as "atual" for the source in play. */
  note?: string
  /** A subtitle's language, as its flag and code before the label, and the
   * label as a screen reader says it, the language in full (#3551). */
  mark?: Mark
  spoken?: string
  /** The versions of a language, behind the arrow of its line (#3938). */
  versions?: readonly PanelChoice[]
  /** It is there to say why it cannot be chosen. */
  disabled?: boolean
}

export type PanelGroup = {
  error?: string
  label: string
  value: string
  /** The track in play, by its technical name, for Detalhes (#3185). */
  playing?: string
  choices: readonly PanelChoice[]
  /** What the group says when it has nothing to choose. */
  empty: string
  choose: (value: string) => void
  /** She pressed the one that is on already, and so says that it is hers. */
  confirm?: (value: string) => void
  /** Under the choices: who provided them, as a link (map #2650). */
  credit?: { text: string; url: string } | null
}

/** The small line under a row's label. */
export const Note = ({ children }: { children: ReactNode }) => (
  <span data-note className="text-caption break-words text-fg-2">
    {children}
  </span>
)

const ChoiceName = ({ choice }: { choice: PanelChoice }) => (
  <span className="flex min-w-0 flex-col">
    {choice.mark ? (
      <span className="flex flex-wrap items-center gap-x-2">
        <LanguageMark mark={choice.mark} />
        <span data-name>{choice.label}</span>
      </span>
    ) : (
      <span data-name>{choice.label}</span>
    )}
    {choice.note && <Note>{choice.note}</Note>}
  </span>
)

const VersionsButton = ({
  label,
  open,
}: {
  label: string
  open: () => void
}) => (
  <button
    type="button"
    data-versions={label}
    aria-label={'Versões: ' + label}
    onClick={open}
    className={round}
  >
    <Icon name="back" size={18} className="rotate-180 text-fg-2" />
  </button>
)

function ChoiceRow({
  choice,
  name,
  group,
  versions,
}: {
  choice: PanelChoice
  name: string
  group: PanelGroup
  /** Opens its versions, of a line with an arrow. */
  versions?: () => void
}) {
  const row = (
    <label className="relative flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-2 text-body-m hover:bg-lifted has-checked:font-semibold has-disabled:cursor-default has-disabled:text-fg-2 has-disabled:hover:bg-transparent has-focus-visible:outline-2 has-focus-visible:outline-fg">
      <input
        type="radio"
        name={name}
        value={choice.value}
        aria-label={
          choice.spoken &&
          [choice.spoken, choice.note].filter(Boolean).join(', ')
        }
        checked={choice.value === group.value}
        disabled={choice.disabled}
        data-line={versions && choice.label}
        onChange={() => group.choose(choice.value)}
        // A radio that is on says nothing of another press.
        onClick={() => {
          if (choice.value === group.value) group.confirm?.(choice.value)
        }}
        onKeyDownCapture={(event) => {
          // Space selects the focused radio before the player can toggle pause.
          if (event.key === ' ') event.stopPropagation()
          // The browser clicks no radio that is on already.
          const presses = event.key === ' ' || event.key === 'Enter'
          if (presses && !event.repeat && choice.value === group.value)
            group.confirm?.(choice.value)
        }}
        className="peer absolute inset-0 size-full cursor-pointer appearance-none opacity-0 disabled:cursor-default"
      />
      <InlineIcon
        name="check"
        className="size-[18px] shrink-0 opacity-0 peer-checked:opacity-100"
      />
      <ChoiceName choice={choice} />
      {choice.detail && (
        <span className="ml-auto text-fg-2">{choice.detail}</span>
      )}
    </label>
  )
  if (!versions) return row
  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1">{row}</div>
      <VersionsButton label={choice.label} open={versions} />
    </div>
  )
}

/** Who provided a list's subtitles, as their terms ask (map #2650). */
const Credit = ({ text, url }: { text: string; url: string }) => (
  <a
    href={url}
    target="_blank"
    rel="noopener noreferrer"
    className="mt-2 flex min-h-11 items-center rounded-sm px-2 text-caption text-fg-2 underline hover:text-fg focus-visible:outline-2 focus-visible:outline-fg"
  >
    {text}
  </a>
)

/** A row may leave the list while it has the focus, as a quality does once
 * nothing of it opened: the choice in use takes it, and the keys stay here. */
function useKeptFocus({ choices }: PanelGroup) {
  const list = useRef<HTMLFieldSetElement>(null)
  const row = useRef<string>(undefined)
  useEffect(() => {
    if (row.current === undefined) return
    if (choices.some(({ value }) => value === row.current)) return
    row.current = undefined
    if (document.activeElement === document.body)
      list.current
        ?.querySelector<HTMLInputElement>('input:checked')
        ?.focus({ preventScroll: true })
  }, [choices])
  return {
    ref: list,
    onFocus: ({ target }: { target: EventTarget }) => {
      row.current =
        target instanceof HTMLInputElement ? target.value : undefined
    },
  }
}

/** A group's choices, one radio each; the legend names them unless the
 * panel's heading already does. */
export function Choices({
  group,
  disabled = false,
  legend = true,
  onVersions,
}: {
  group: PanelGroup
  disabled?: boolean
  legend?: boolean
  /** Opens the versions of the line with that label. */
  onVersions?: (label: string) => void
}) {
  const name = useId()
  return (
    <fieldset
      {...useKeptFocus(group)}
      className="flex flex-col gap-1"
      disabled={disabled}
      aria-label={legend ? undefined : group.label}
    >
      {legend && <legend className="mb-2 text-title-s">{group.label}</legend>}
      {group.error && (
        <p role="alert" className="text-body-m">
          {group.error}
        </p>
      )}
      {!group.choices.length && (
        <p className="text-body-m text-fg-2">{group.empty}</p>
      )}
      {group.choices.map((choice) => (
        <ChoiceRow
          key={choice.value}
          choice={choice}
          name={name}
          group={group}
          versions={
            onVersions && choice.versions?.length
              ? () => onVersions(choice.label)
              : undefined
          }
        />
      ))}
      {group.credit && <Credit {...group.credit} />}
    </fieldset>
  )
}

const round =
  'grid size-11 shrink-0 place-items-center rounded-full hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg'

/** The × takes the focus as the panel opens; the choice in use, or a menu's
 * row, then takes it. One function, so React calls it only as the button arrives. */
const focusOnOpen = (button: HTMLButtonElement | null) =>
  button?.focus({ preventScroll: true })

const HEAD = {
  position: 'sticky',
  top: '-1rem',
  zIndex: 1,
  margin: '-1rem -1rem 0',
  padding: '0.25rem 0.25rem 0 1rem',
} as const

/** The frame's top: the way back from a submenu, the heading and the ×. */
function FrameHead({
  heading,
  title,
  onClose,
  onBack,
}: {
  heading: string
  title: string
  onClose: () => void
  onBack?: () => void
}) {
  return (
    // Stays on top while a long list scrolls, so the way back and the ×
    // never leave (a phone held sideways shows three rows). Inline: a
    // `sticky` utility here would beat the app's own variants of it.
    <div style={HEAD} className="flex items-center gap-1 bg-raised">
      {onBack && (
        <button
          type="button"
          aria-label="Voltar ao menu"
          onClick={onBack}
          className={round + ' -ml-2'}
        >
          <Icon name="back" size={20} />
        </button>
      )}
      <h2 id={heading} className="flex-1 text-title-s">
        {title}
      </h2>
      <button
        type="button"
        ref={focusOnOpen}
        aria-label="Fechar"
        onClick={onClose}
        className={round}
      >
        <InlineIcon name="close" className="size-4" />
      </button>
    </div>
  )
}

/** The panel's frame, in the shape of the device: a dialog with its heading,
 * the way back when it shows a submenu (`onBack`), and a small ×. Esc and a
 * tap outside close it too. */
export function PanelFrame({
  title,
  kind,
  onClose,
  onBack,
  frame,
  children,
}: {
  title: string
  /** What its button opens: a window goes over that button. */
  kind?: OpenPanel['kind']
  onClose: () => void
  onBack?: () => void
  /** The dialog element in its place, for a caller that moves focus inside
   * it. */
  frame?: (dialog: HTMLDialogElement | null) => void
  children: ReactNode
}) {
  const heading = useId()
  const { shape, page, anchor, own, hold } = usePanelShape(kind, frame)
  usePanelDismiss(own, onClose)
  const up = use(PanelBack)
  const dialog = (
    <dialog
      open
      ref={hold}
      aria-labelledby={heading}
      data-shape={shape}
      data-theme={page ? 'dark' : undefined}
      className={
        'm-0 flex w-full flex-col gap-4 overflow-y-auto border-line bg-raised p-4 text-fg ' +
        // Out of the player, the sheet brings its colours and font along
        // (finder-player.css).
        (page ? 'finder-player-sheet' : 'absolute z-40')
      }
    >
      <FrameHead
        heading={heading}
        title={title}
        onClose={onClose}
        onBack={onBack ?? up}
      />
      {children}
    </dialog>
  )
  if (!page) return dialog
  return (
    <>
      {/* Where the panel would be: its parent is the picture. */}
      <span ref={anchor} hidden />
      {createPortal(dialog, page)}
    </>
  )
}

/** The choice in use takes the focus; with none to take it, the × keeps it. */
function focusPicked(dialog: HTMLDialogElement | null) {
  const picked = dialog?.querySelector<HTMLElement>('input:checked:enabled')
  if (dialog && picked) focusInPanel(dialog, picked)
}

export function PlayerPanel({
  title,
  kind,
  groups,
  busy = false,
  onClose,
  footer,
  children,
}: {
  title: string
  kind?: OpenPanel['kind']
  groups: readonly PanelGroup[]
  /** A source is loading: the choices wait for it. */
  busy?: boolean
  onClose: () => void
  children?: ReactNode
  footer?: ReactNode
}) {
  return (
    <PanelFrame title={title} kind={kind} onClose={onClose} frame={focusPicked}>
      {children}
      {groups.map((group) => (
        <Choices
          key={group.label}
          group={group}
          disabled={busy}
          // One group under a heading of its name needs no legend.
          legend={groups.length > 1 || group.label !== title}
        />
      ))}
      {footer}
    </PanelFrame>
  )
}

/** The file may place a sign anywhere, regardless of the dialogue position. */
function crowded(corner: HTMLElement) {
  const frame = corner.parentElement
  if (!frame) return false
  if (
    frame.querySelector(
      '[data-skip], [data-language-line], [data-refused], [data-switch-notice] p',
    )
  )
    return true
  const box = corner.getBoundingClientRect()
  return Array.from(frame.querySelectorAll('[data-cue]')).some((cue) => {
    const line = cue.getBoundingClientRect()
    return (
      line.top < box.bottom &&
      line.bottom > box.top &&
      line.left < box.right &&
      line.right > box.left
    )
  })
}

function useOpeningRating(
  start: ReturnType<typeof ratingAtStart>,
  playing: boolean,
  clear: boolean,
) {
  const corner = useRef<HTMLDivElement>(null)
  const [visible, show] = useState(false)
  useEffect(() => {
    if (!playing) return
    start(true, false)
    if (!clear) return
    // Wait out the controls' fade.
    const timer = window.setTimeout(() => {
      if (start(true, true)) show(true)
    }, 300)
    return () => {
      window.clearTimeout(timer)
      start(false, false)
      show(false)
    }
  }, [playing, clear, start])
  useEffect(() => {
    const card = corner.current
    const frame = card?.parentElement
    if (!visible || !card || !frame) return
    const hide = () => show(false)
    const check = () => {
      if (crowded(card)) hide()
    }
    const timer = window.setTimeout(hide, RATING_MS)
    const observer = new MutationObserver(check)
    observer.observe(frame, { childList: true, subtree: true })
    frame.addEventListener('transitionend', check)
    window.addEventListener('resize', check)
    check()
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      frame.removeEventListener('transitionend', check)
      window.removeEventListener('resize', check)
    }
  }, [visible])
  return { corner, visible: visible && clear && playing }
}

export function OpeningRating({
  start,
  rating,
  playing,
  clear,
  high,
}: {
  start: ReturnType<typeof ratingAtStart>
  rating: ClassIndRating
  playing: boolean
  clear: boolean
  high: boolean
}) {
  const { corner, visible } = useOpeningRating(start, playing, clear)
  return (
    <div
      ref={corner}
      role="status"
      className={
        'pointer-events-none absolute left-3 @lg:left-6 ' +
        (high ? 'bottom-3 @lg:bottom-6' : 'top-3 @lg:top-6')
      }
    >
      {visible && (
        <>
          <span className="sr-only">{ratingWords(rating)}</span>
          <span
            aria-hidden="true"
            className="flex items-center gap-2 rounded-md bg-canvas/85 px-3 py-2 text-body-m font-semibold text-fg"
          >
            <AgeRating rating={rating} /> {RATING_TITLE}
          </span>
        </>
      )}
    </div>
  )
}

/** What the paused picture says once it has sat still about 5 s (#2050),
 * as a streaming service's: on a gradient from the left that leaves the
 * frame in sight, what is playing, its facts, the Nota, the synopsis and who
 * made it. */
export function PauseScreen({
  title,
  episode,
  facts = [],
  ageRating,
  genres = [],
  score,
  synopsis,
  directors = [],
  cast = [],
  evidence,
}: {
  title: string
  episode?: string
  /** Year and duration. */
  facts?: readonly (string | number | null | undefined)[]
  ageRating?: ClassIndRating | null
  genres?: readonly string[]
  /** Her Nota, else her Nota prevista. */
  score?: { predicted: boolean; text: string } | null
  synopsis?: string | null
  directors?: readonly { name: string }[]
  cast?: readonly { name: string }[]
  /** Her strongest Evidência for the film (#2052). */
  evidence?: string | null
}) {
  const heading = useId()
  const line = facts.filter(Boolean).join(' · ')
  return (
    <section
      aria-labelledby={heading}
      data-pause-screen
      className="pointer-events-none absolute inset-y-0 left-0 z-10 flex w-full flex-col justify-center p-4 pr-16 text-fg transition-opacity duration-700 starting:opacity-0 @lg:w-2/3 @lg:p-12 @lg:pr-24"
    >
      <div className="flex max-w-[36rem] flex-col gap-1 @lg:gap-2">
        <p id={heading} className="text-caption text-fg-2">
          Você está assistindo
        </p>
        <p className="line-clamp-2 text-title-m font-stretch-condensed @lg:text-display">
          {title}
        </p>
        {episode && <p className="text-title-s">{episode}</p>}
        {(line || ageRating) && (
          <p className="flex items-center gap-2 text-body-m text-fg-2">
            {line}
            {ageRating && <AgeRating rating={ageRating} />}
          </p>
        )}
        {genres.length > 0 && (
          <p className="text-body-m text-fg-2">{genres.join(', ')}</p>
        )}
        {score && <PauseScore {...score} />}
        <PauseAbout
          synopsis={synopsis}
          evidence={evidence}
          directors={directors}
          cast={cast}
        />
      </div>
    </section>
  )
}

/** Her Nota, or the Nota prevista in the mark's ink (#2052). */
function PauseScore({ predicted, text }: { predicted: boolean; text: string }) {
  return (
    <p className="text-body-m">
      {predicted ? 'Nota prevista: ' : 'Sua nota: '}
      <Stars
        rating={Number(text.replace(',', '.'))}
        predicted={predicted}
        className="font-semibold"
      />
    </p>
  )
}

const names = (people: readonly { name: string }[]) =>
  people.map((p) => p.name).join(', ')

/** The pause screen's synopsis, her strongest Evidência under it (#2052)
 * and the credits; on a small frame, only the Evidência. */
function PauseAbout({
  synopsis,
  evidence,
  directors,
  cast,
}: {
  synopsis?: string | null
  evidence?: string | null
  directors: readonly { name: string }[]
  cast: readonly { name: string }[]
}) {
  return (
    <>
      {synopsis && (
        <p className="mt-1 hidden text-body-m text-fg-2 @md:line-clamp-3">
          {synopsis}
        </p>
      )}
      {evidence && (
        <p className="line-clamp-2 text-body-m">
          <EvidenceText text={evidence} />
        </p>
      )}
      {directors.length > 0 && (
        <p className="hidden text-caption text-fg-2 @md:block">
          Direção: <span className="text-fg">{names(directors)}</span>
        </p>
      )}
      {cast.length > 0 && (
        <p className="hidden text-caption text-fg-2 @md:block">
          Elenco: <span className="text-fg">{names(cast.slice(0, 3))}</span>
        </p>
      )}
    </>
  )
}

/** What the loading screen says above the game: the title, a thin bar and one
 * short line. The bar keeps its row before there is an estimate, and on a
 * small frame, with no room to spare, the line always has its two (#2892).
 * Beside them the top corners are the buttons' (#3466). On the small player
 * they are alone between the two bars, in the middle (#3780). */
function LoadingLines({
  title,
  step,
  estimate,
  alone,
}: {
  title?: string
  step: string
  estimate: string
  alone: boolean
}) {
  return (
    <div
      style={alone ? { gridRow: '1 / -1' } : undefined}
      className={
        'flex w-full min-w-0 flex-col items-center gap-1 @lg:gap-3 ' +
        (alone ? 'justify-center' : 'justify-end px-16')
      }
    >
      {title && (
        <p className="line-clamp-2 w-full shrink-0 px-10 text-title-s @lg:text-title-m">
          {title}
        </p>
      )}
      <div className="flex h-1 w-full shrink-0 justify-center px-10">
        {estimate && <EstimateBar thin estimate={estimate} />}
      </div>
      <p
        role="status"
        className="min-h-[2lh] text-caption text-balance tabular-nums @lg:min-h-[1lh] @lg:text-body-m"
      >
        {loadingLine(step)}
      </p>
    </div>
  )
}

/** While a source starts (#1972): the title's wide image, dimmed, its name, a
 * thin bar and the real step in one short line (#3181). A tap on an empty
 * part of it starts Acertar o corte, under the line. The game holds the
 * middle row and the lines above keep their room, so nothing moves while
 * they change or when it starts (#2892). Without a wide image the screen
 * stays plain: a poster would be cropped to a strip. */
export function LoadingScreen({
  local = false,
  title,
  backdrop,
  step,
  cut,
  onCut,
  paused,
  game = true,
  recovering = false,
  still = false,
  children,
}: {
  /** Under the game. */
  children?: ReactNode
  /** The search went on past the first source: how long is not known. */
  recovering?: boolean
  /** It waits for her: nothing loads. */
  still?: boolean
  title?: string
  backdrop?: string | null
  step: string
  local?: boolean
  /** The game, kept by who outlives this screen. */
  cut?: CutPlay
  onCut?: (play: CutPlay) => void
  /** A panel is over the game. */
  paused?: boolean
  /** The small player has no room for it (#3654). */
  game?: boolean
}) {
  const [failedBackdrop, setFailedBackdrop] = useState<string>()
  const estimate = useEstimate(
    local ? 'play.motor' : 'play.direct',
    recovering ? 0 : loadingPhase(step),
  )
  return (
    <div
      data-cut-area
      className="absolute inset-0 z-40 grid place-items-center overflow-hidden bg-canvas text-fg"
    >
      {backdrop && backdrop !== failedBackdrop && (
        <img
          src={backdrop}
          onError={() => setFailedBackdrop(backdrop)}
          alt=""
          className="absolute inset-0 size-full object-cover opacity-30"
        />
      )}
      <div className="relative grid size-full grid-cols-1 grid-rows-[1fr_auto_1fr] justify-items-center gap-1 overflow-auto px-3 py-2 text-center @lg:gap-3">
        <LoadingLines
          title={title}
          step={step}
          estimate={still ? '' : estimate}
          alone={!game}
        />
        {game && (
          <CutGame
            record={CUT_RECORD}
            kept={cut}
            onPlay={onCut}
            paused={paused}
          />
        )}
        <div className="row-start-3">{children}</div>
      </div>
    </div>
  )
}
