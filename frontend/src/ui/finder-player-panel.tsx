import { EstimateBar } from './estimate-bar'
import type { SyncState } from '@filmes/finder/web-player'
import type { CutPlay } from '@filmes/finder/cut-game'
import { loadingLine, loadingPhase } from '@filmes/finder/loading-screen'
import { useEstimate } from '@filmes/finder/progress'
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import type { ClassIndRating } from '@filmes/engine'
import { Icon, InlineIcon } from './ds/icons'
import { Stars } from './ds/stars'
import { CutGame } from './ds/cut-game'
import { CUT_RECORD } from './player-loading'
import { usePanelDismiss } from './panel-dismiss'
import { AgeRating } from './film-details'
import { EvidenceText } from './ds/film-header'
import './finder-player.css'

// The player's side panel (#1939, map #1932): what a button of the bottom row opens (#1972), in one column at the right
// of the picture, as on the Android player: audio and subtitles, the details or the speed; Opções is a menu of submenus in
// the same frame (finder-player-menu.tsx, #2043). It sits inside the player's container, so it stays on screen in
// fullscreen. It only draws: the skin hands it the choices and what each one does. On a phone in portrait (#2051) the
// picture is a strip across the page, too short for a column: there the frame is a sheet from the picture's foot to the
// screen's, over the page and its tabs, so the film stays in view above it; in landscape and fullscreen it is the side
// panel again.

export type PanelChoice = {
  value: string
  label: string
  details?: ReactNode
  /** A line under the label, such as "atual" for the source in play. */
  note?: string
  /** The heading it sits under, such as a subtitle's language (#2047). */
  section?: string
  /** Its section is under "Mostrar mais", closed until opened. */
  folded?: boolean
}

export type PanelGroup = {
  error?: string
  label: string
  value: string
  /** What plays, by its technical name, for Detalhes (#3185). */
  playing?: string
  choices: readonly PanelChoice[]
  /** What the group says when it has nothing to choose. */
  empty: string
  choose: (value: string) => void
  /** Under the choices: who provided them, as a link (map #2650). */
  credit?: { text: string; url: string } | null
}

function ChoiceRow({
  choice,
  name,
  group,
}: {
  choice: PanelChoice
  name: string
  group: PanelGroup
}) {
  return (
    <label className="relative flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-2 text-body-m hover:bg-lifted has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-fg">
      <input
        type="radio"
        name={name}
        value={choice.value}
        checked={choice.value === group.value}
        onChange={() => group.choose(choice.value)}
        onKeyDownCapture={(event) => {
          // Space selects the focused radio before the player can toggle pause.
          if (event.key === ' ') event.stopPropagation()
        }}
        className="peer absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
      />
      <InlineIcon
        name="check"
        className="size-[18px] shrink-0 opacity-0 peer-checked:opacity-100"
      />
      <span className="flex min-w-0 flex-col">
        {choice.label}
        {choice.note && (
          <span className="text-caption break-words text-fg-2">
            {choice.note}
          </span>
        )}
      </span>
    </label>
  )
}

/** The choices in order, each section under its heading. */
function Rows({
  choices,
  name,
  group,
}: {
  choices: readonly PanelChoice[]
  name: string
  group: PanelGroup
}) {
  return choices.map((choice, index) => (
    <div key={choice.value} className="contents">
      {choice.section && choice.section !== choices[index - 1]?.section && (
        <p className="mt-3 px-2 text-caption text-fg-2">{choice.section}</p>
      )}
      <ChoiceRow choice={choice} name={name} group={group} />
      {choice.details}
    </div>
  ))
}

/** A group's choices, one radio each; the legend names them unless the
 * panel's heading already does. Folded sections go under "Mostrar mais",
 * open when the choice in use is there. */
export function Choices({
  group,
  disabled = false,
  legend = true,
}: {
  group: PanelGroup
  disabled?: boolean
  legend?: boolean
}) {
  const name = useId()
  const open = group.choices.filter((choice) => !choice.folded)
  const folded = group.choices.filter((choice) => choice.folded)
  return (
    <fieldset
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
      <Rows choices={open} name={name} group={group} />
      {folded.length > 0 && (
        <details
          open={folded.some((choice) => choice.value === group.value)}
          className="group flex flex-col gap-1"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-sm px-2 text-body-m hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg">
            Mostrar mais
            <InlineIcon
              name="chevron"
              className="size-5 transition-transform group-open:rotate-180"
            />
          </summary>
          <Rows choices={folded} name={name} group={group} />
        </details>
      )}
      {group.credit && (
        <a
          href={group.credit.url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 flex min-h-11 items-center rounded-sm px-2 text-caption text-fg-2 underline hover:text-fg focus-visible:outline-2 focus-visible:outline-fg"
        >
          {group.credit.text}
        </a>
      )}
    </fieldset>
  )
}

const round =
  'grid size-12 shrink-0 place-items-center rounded-full hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg'

/** A phone held upright (the app's phone width, under 900px). */
const PORTRAIT = '(orientation: portrait) and (max-width: 899px)'

function watchSheet(change: () => void) {
  const query = matchMedia(PORTRAIT)
  query.addEventListener('change', change)
  document.addEventListener('fullscreenchange', change)
  return () => {
    query.removeEventListener('change', change)
    document.removeEventListener('fullscreenchange', change)
  }
}

/** True on a phone held upright, out of fullscreen: the panel is a sheet. */
export function useSheet() {
  return useSyncExternalStore(
    watchSheet,
    () => matchMedia(PORTRAIT).matches && !document.fullscreenElement,
    () => false,
  )
}

/** The sheet's top: the picture's foot, brought into the upper half of the
 * screen as the sheet opens, and followed as the page scrolls; never lower
 * than 60% of the screen, so a short page still leaves the sheet room. */
function useSheetTop(sheet: boolean) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [top, setTop] = useState(0)
  useLayoutEffect(() => {
    const picture = anchor.current?.parentElement
    if (!sheet || !picture) return
    const { top, bottom } = picture.getBoundingClientRect()
    if (top < 0 || bottom > innerHeight / 2)
      picture.scrollIntoView({ block: 'start' })
    const place = () =>
      setTop(
        Math.min(
          Math.max(picture.getBoundingClientRect().bottom, 0),
          innerHeight * 0.6,
        ),
      )
    place()
    addEventListener('scroll', place, { passive: true })
    addEventListener('resize', place)
    return () => {
      removeEventListener('scroll', place)
      removeEventListener('resize', place)
    }
  }, [sheet])
  return { anchor, top }
}

const SIDE =
  'absolute inset-y-0 right-0 left-auto z-40 h-full max-w-80 border-l'

/** Fechar takes the focus as the panel opens; a menu then moves it to its
 * row. One function, so React calls it only as the button arrives. */
const focusOnOpen = (button: HTMLButtonElement | null) =>
  button?.focus({ preventScroll: true })

const HEAD = {
  position: 'sticky',
  top: '-1rem',
  zIndex: 1,
  margin: '-1rem -1rem 0',
  padding: '1rem 1rem 0.5rem',
} as const

/** The frame's top: the way back from a submenu, the heading and Fechar. */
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
    // Stays on top while a long list scrolls, so the way back and Fechar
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
      <h2
        id={heading}
        className={'flex-1 ' + (onBack ? 'text-title-s' : 'text-title-m')}
      >
        {title}
      </h2>
      <button
        type="button"
        ref={focusOnOpen}
        aria-label="Fechar"
        onClick={onClose}
        className={round}
      >
        <InlineIcon name="close" className="size-5" />
      </button>
    </div>
  )
}

/** The side panel's frame: a dialog at the right of the picture with its
 * heading, the way back when it shows a submenu (`onBack`), and Fechar. Esc
 * and a tap outside close it too. */
export function PanelFrame({
  title,
  onClose,
  onBack,
  frame,
  children,
}: {
  title: string
  onClose: () => void
  onBack?: () => void
  /** The dialog element, for a caller that moves focus inside it. */
  frame?: (dialog: HTMLDialogElement | null) => void
  children: ReactNode
}) {
  const heading = useId()
  const own = useRef<HTMLDialogElement>(null)
  const sheet = useSheet()
  // The sheet is another dialog: the caller hears of each.
  const hold = useCallback(
    (dialog: HTMLDialogElement | null) => {
      own.current = dialog
      frame?.(dialog)
    },
    [frame],
  )
  usePanelDismiss(own, onClose)
  const { anchor, top } = useSheetTop(sheet)
  const dialog = (
    <dialog
      open
      ref={hold}
      aria-labelledby={heading}
      data-theme={sheet ? 'dark' : undefined}
      style={sheet ? { top } : undefined}
      className={
        'm-0 flex max-h-none w-full flex-col gap-6 overflow-y-auto border-line bg-raised p-4 text-fg ' +
        // Out of the player, the sheet brings its colours and font along
        // (finder-player.css).
        (sheet ? 'finder-player-sheet' : SIDE)
      }
    >
      <FrameHead
        heading={heading}
        title={title}
        onClose={onClose}
        onBack={onBack}
      />
      {children}
    </dialog>
  )
  if (!sheet) return dialog
  return (
    <>
      {/* Where the panel would be: its parent is the picture. */}
      <span ref={anchor} hidden />
      {createPortal(dialog, document.body)}
    </>
  )
}

const focusPicked = (dialog: HTMLDialogElement | null) =>
  dialog
    ?.querySelector<HTMLElement>('input:checked')
    ?.focus({ preventScroll: true })

export function PlayerPanel({
  title,
  groups,
  busy = false,
  atChoice = false,
  onClose,
  footer,
  children,
}: {
  title: string
  groups: readonly PanelGroup[]
  /** A source is loading: the choices wait for it. */
  busy?: boolean
  /** The focus starts on the choice in use, not on Fechar. */
  atChoice?: boolean
  onClose: () => void
  children?: ReactNode
  footer?: ReactNode
}) {
  return (
    <PanelFrame
      title={title}
      onClose={onClose}
      frame={atChoice ? focusPicked : undefined}
    >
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

/** The film or episode, as the Detalhes panel tells it (#2055): its facts,
 * the ratings, the synopsis and who made it. */
export function FilmFacts({
  title,
  episode,
  facts,
  ageRating,
  ratings = [],
  synopsis,
  directors = [],
  cast = [],
}: {
  title: string
  episode?: string
  facts: readonly (string | number | null | undefined)[]
  ageRating?: ClassIndRating | null
  /** Each rating; a Nota prevista in the app's light (DESIGN, Two Lights). */
  ratings?: readonly { text: string; predicted?: boolean }[]
  synopsis?: string | null
  directors?: readonly { name: string }[]
  cast?: readonly { name: string }[]
}) {
  const line = facts.filter(Boolean).join(' · ')
  return (
    <div className="flex flex-col gap-2">
      <p className="text-title-m font-stretch-condensed">{title}</p>
      {episode && <p className="text-title-s">{episode}</p>}
      {(line || ageRating) && (
        <p className="flex items-center gap-2 text-caption text-fg-2">
          {line}
          {ageRating && <AgeRating rating={ageRating} />}
        </p>
      )}
      {ratings.length > 0 && (
        <p className="text-body-m">
          {ratings.map(({ text, predicted }, i) => (
            <span key={text} className={predicted ? 'text-mark-ink' : ''}>
              {i > 0 && ' · '}
              {text}
            </span>
          ))}
        </p>
      )}
      {synopsis && <p className="text-body-m text-fg-2">{synopsis}</p>}
      {directors.length > 0 && (
        <p className="text-caption text-fg-2">
          Direção: <span className="text-fg">{names(directors)}</span>
        </p>
      )}
      {cast.length > 0 && (
        <p className="text-caption text-fg-2">
          Elenco: <span className="text-fg">{names(cast.slice(0, 5))}</span>
        </p>
      )}
    </div>
  )
}

/** One line of Em reprodução: what it is, then its notes. */
export type PlayingFact = {
  label: string
  value: string
  notes?: readonly (string | false | undefined)[]
}

/** What is playing (#2055): the source and the subtitle as Opções and
 * Legenda name them, the audio by its technical name (#3185). */
export function PlayingFacts({ facts }: { facts: readonly PlayingFact[] }) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <h3 id={heading} className="text-title-s">
        Em reprodução
      </h3>
      <dl className="flex flex-col gap-3">
        {facts.map(({ label, value, notes = [] }) => (
          <div key={label} className="flex flex-col">
            <dt className="text-caption text-fg-2">{label}</dt>
            <dd className="text-body-m">{value}</dd>
            {notes.filter(Boolean).map((note) => (
              <dd key={note} className="text-caption wrap-anywhere text-fg-2">
                {note}
              </dd>
            ))}
          </div>
        ))}
      </dl>
    </section>
  )
}

/** What the loading screen says above the game: the title, a thin bar and one
 * short line. The bar keeps its row before there is an estimate, and on a
 * small frame, with no room to spare, the line always has its two (#2892).
 * Beside them the top corners are the buttons' (#3466). */
function LoadingLines({
  title,
  step,
  estimate,
}: {
  title?: string
  step: string
  estimate: string
}) {
  return (
    <div className="flex w-full min-w-0 flex-col items-center justify-end gap-1 px-16 @lg:gap-3">
      {title && (
        <p className="w-full shrink-0 truncate px-8 text-title-s @lg:text-title-m">
          {title}
        </p>
      )}
      <div className="flex h-1 w-full shrink-0 justify-center px-8">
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
  children,
}: {
  children?: ReactNode
  title?: string
  backdrop?: string | null
  step: string
  local?: boolean
  /** The game, kept by who outlives this screen. */
  cut?: CutPlay
  onCut?: (play: CutPlay) => void
  /** A panel is over the game. */
  paused?: boolean
}) {
  const [failedBackdrop, setFailedBackdrop] = useState<string>()
  const estimate = useEstimate(
    local ? 'play.motor' : 'play.direct',
    children ? 0 : loadingPhase(step),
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
        <LoadingLines title={title} step={step} estimate={estimate} />
        <CutGame
          record={CUT_RECORD}
          kept={cut}
          onPlay={onCut}
          paused={paused}
        />
        <div className="row-start-3">{children}</div>
      </div>
    </div>
  )
}

/** A panel's button that acts at once. */
export const outlined =
  'min-h-11 rounded-full border border-line px-3 text-body-m hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg'

/** What the sync says of the chosen subtitle. */
const SYNC_STATUS: Record<SyncState, string> = {
  synced: 'Sincronizada automaticamente',
  speech: 'Legenda sincronizada pelo áudio',
  raw: 'No tempo original da legenda',
  reading: 'Sincronizando a legenda pelo áudio…',
  unreadable:
    'Não deu para ler o áudio deste arquivo. Acerte a legenda pelo atraso.',
}

/** Sincronização automática (#2048), under the subtitles when the chosen one
 * came aligned to the file or is synced by the audio (#2641): Desfazer puts
 * back the timing it came with, and Sincronizar de novo aligns it again
 * around what is playing now. The delay below still moves it on top. */
export function SyncControls({
  state,
  onUndo,
  onAgain,
}: {
  state: SyncState
  onUndo: () => void
  onAgain: () => void
}) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <h3 id={heading} className="text-title-s">
        Sincronização
      </h3>
      <p role="status" className="text-body-m">
        {SYNC_STATUS[state]}
      </p>
      <div className="flex gap-2">
        {(state === 'synced' || state === 'speech') && (
          <button type="button" className={outlined} onClick={onUndo}>
            Desfazer
          </button>
        )}
        <button type="button" className={outlined} onClick={onAgain}>
          Sincronizar de novo
        </button>
      </div>
      <p className="text-caption text-fg-2">
        Sincronizar de novo acerta a legenda pelo trecho que está passando.
      </p>
    </section>
  )
}

/** The subtitle delay (#1943), under the subtitles: − and + move it a tenth
 * of a second, and it is kept for the file on every device. */
export function DelayStepper({
  value,
  onLess,
  onMore,
  disabled = false,
}: {
  /** As it reads: "+0,3 s". */
  value: string
  onLess: () => void
  onMore: () => void
  disabled?: boolean
}) {
  const heading = useId()
  const step =
    'grid size-11 place-items-center rounded-full border border-line text-title-s hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg disabled:opacity-50'
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <h3 id={heading} className="text-title-s">
        Atraso da legenda
      </h3>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={step}
          aria-label="0,1 s antes"
          disabled={disabled}
          onClick={onLess}
        >
          −
        </button>
        <output
          aria-live="polite"
          className="min-w-16 text-center text-body-m tabular-nums"
        >
          {value}
        </output>
        <button
          type="button"
          className={step}
          aria-label="0,1 s depois"
          disabled={disabled}
          onClick={onMore}
        >
          +
        </button>
      </div>
      <p className="text-caption text-fg-2">
        Legenda depois da fala? Toque −. Antes da fala? Toque +. Vale para este
        arquivo em todos os aparelhos.
      </p>
    </section>
  )
}
