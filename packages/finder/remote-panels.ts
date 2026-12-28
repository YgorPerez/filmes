import type { LanguageMark } from './language-flags.ts'
import type { liveController, Playback, TvAccepts } from './live.ts'
import { playbackLists } from './remote-control.ts'
import type { SourceCard } from './source-card.ts'

// The panels of the TV's player in its remote (#3765, #3766): the remote asks for
// one by name when she opens it, and the TV answers with what its own panel
// has (`PlayerPanel.kt`), row by row. Nothing here says what a list holds.

/** The panels the remote opens, in the player's order. The TV says which ones
 * it has among what it takes (`TV_ACCEPTS`). */
const PANELS = [
  { name: 'voice', label: 'Voz' },
  { name: 'subtitles', label: 'Legenda' },
  { name: 'quality', label: 'Qualidade' },
  { name: 'episodes', label: 'Episódios' },
  { name: 'details', label: 'Detalhes' },
  { name: 'options', label: 'Opções' },
] as const
export type PanelName = (typeof PANELS)[number]['name']

/** From the remote. `take` answers with a row of the panel's last `sample`:
 * `by` moves a stepper, `value` a slider. */
export type PanelAsk = { type: 'panel'; name: PanelName } & (
  | { do: 'open' | 'close' }
  | { do: 'back'; sample: number }
  | { do: 'take'; sample: number; row: number; by?: number; value?: number }
)

/** A row, a stepper or a slider goes by its number in the frame. */
export type PanelRow = {
  row: number
  label: string
  selected?: boolean
  note?: string
  /** Heads the run of rows that share it. */
  section?: string
  disabled?: boolean
  /** A language no source is known to have: it can still be picked. */
  unsure?: boolean
  /** Opens a page over this one. */
  opens?: boolean
  /** The number that opens the other versions of the language, which the
   * arrow beside the row takes (#3939). A TV from before says none. */
  versions?: number
  /** What the screen reader says in place of the label. */
  spoken?: string
  mark?: LanguageMark
  /** Drawn in place of the label, which says it in words. */
  card?: Omit<SourceCard, 'spoken'>
}
export type PanelStepper = {
  row: number
  value: string
  less: string
  more: string
  lessSpoken?: string
  moreSpoken?: string
  /** Holding a button repeats the step. */
  holds?: boolean
}
export type PanelSlider = {
  row: number
  name: string
  min: number
  max: number
  step: number
  value: number
  /** The value in words. */
  said: string
  /** How many of the value make one in the words, for a step that is no whole
   * number. */
  parts?: number
}
/** A line of Detalhes, or of what a report takes with it. */
export type PanelFact = {
  value: string
  /** Before the value, which has none in the film's own lines. */
  label?: string
  notes?: string[]
  /** How it is drawn; none for plain text. */
  kind?: 'title' | 'subtitle' | 'quiet' | 'file'
  /** How much of the value, from its start, is in the mark's ink. */
  marked?: number
  /** The age rating's seal, after the value. */
  seal?: 'L' | '10' | '12' | '14' | '16' | '18'
}
export type PanelSection = {
  title: string
  note?: string
  facts?: PanelFact[]
  /** What plays, as the card of a source. */
  card?: SourceCard
  rows?: PanelRow[]
  stepper?: PanelStepper
  slider?: PanelSlider
  /** The rows below the slider. */
  under?: PanelRow[]
  credit?: { text: string; url: string }
}

/** From the TV, to the remote that asked. */
export type PanelFrame = { type: 'panel'; name: string } & (
  | { closed: true }
  | {
      closed?: never
      /** The rows the numbers are of. The TV refuses an older one's, and
       * says the panel again. */
      sample: number
      title: string
      /** The page under this one. */
      back?: string
      sections: PanelSection[]
    }
)
export type OpenPanel = Exclude<PanelFrame, { closed: true }>

/** What an older TV cannot do, beside the lists it has. */
const OLDER_TV =
  'Atualize o Finder na TV para ver aqui as mesmas opções do player.'

/** The buttons of what plays: the panels to `ask` for or, on an older TV,
 * its `lists`, with a `note` on what it is missing. None while the next episode counts down. */
export function panelButtons(
  state: Playback,
  remote: ReturnType<typeof liveController>,
  accepts: readonly TvAccepts[] = [],
) {
  if (state.countdown !== undefined)
    return { ask: [], lists: [], note: undefined }
  const ask = PANELS.filter(
    ({ name }) =>
      accepts.includes(name) &&
      (name !== 'episodes' || state.episodeId !== undefined),
  )
  return {
    ask,
    lists: ask.length ? [] : playbackLists(state, remote),
    note: accepts.includes('lists') ? undefined : OLDER_TV,
  }
}

/** How long the TV has to answer with a panel, and what is said then. A late
 * answer still opens it. */
export const PANEL_MS = 15_000
export const SILENT_TV = 'A TV não respondeu. Feche e tente de novo.'

/** The panel she opened, and what the TV had said until then. */
export type OpenedPanel = { name: PanelName; before?: PanelFrame }

/** What an opened panel shows: none once the TV closed it. */
export function openPanel(
  opened?: OpenedPanel,
  frame?: PanelFrame,
): { waiting: boolean; panel?: OpenPanel } | undefined {
  if (!opened) return
  if (!frame || frame === opened.before || frame.name !== opened.name)
    return { waiting: true }
  return frame.closed ? undefined : { waiting: false, panel: frame }
}

/** How often a held step is said, and how many steps it is then: the TV's
 * own button moves ten in each second. */
export const HOLD_MS = 500
const HOLD_STEPS = 5
/** A press comes up to this long after the finger is up. */
const SAME_TOUCH_MS = 300

/** The − or the + of a stepper, pressed or held. */
export function panelHold(
  /** Runs it every `HOLD_MS`; what it gives back stops it. */
  repeat: (run: () => void) => () => void,
  now = Date.now,
) {
  let stop: (() => void) | undefined
  let held = false
  let ended = -Infinity
  function up() {
    if (!stop) return
    stop()
    stop = undefined
    if (held) ended = now()
  }
  return {
    down(step: (by: number) => void, by: 1 | -1) {
      up()
      held = false
      stop = repeat(() => {
        held = true
        step(by * HOLD_STEPS)
      })
    },
    up,
    press(step: (by: number) => void, by: 1 | -1) {
      if (now() - ended >= SAME_TOUCH_MS) step(by)
    },
  }
}

/** The row as the screen reader hears it. */
export function rowWords({ label, spoken = label, note, opens }: PanelRow) {
  if (opens) return spoken + ', abre outra página'
  return note ? `${spoken}, ${note}` : spoken
}

/** What the arrow of a row with versions says, as in the player. */
export const versionsWords = ({ label }: PanelRow) => 'Versões: ' + label

/** The value in two: the part in the mark's ink, and the rest. */
export const inkOf = ({ value, marked = 0 }: PanelFact) =>
  [value.slice(0, marked), value.slice(marked)] as const

/** Tells a section from the others of its page, which may share its title: by
 * the first number in it. */
export const sectionKey = ({ title, rows, slider, stepper }: PanelSection) =>
  `${title} ${(rows?.[0] ?? slider ?? stepper)?.row}`

const numeral = (value: number) => String(value).replace('.', ',')

/** The value she aims at with a slider, in the TV's words for the one it
 * has. */
export const aimedWords = (
  { value, said, parts = 1 }: Pick<PanelSlider, 'value' | 'said' | 'parts'>,
  aimed: number,
) => said.replace(numeral(value / parts), numeral(aimed / parts))
