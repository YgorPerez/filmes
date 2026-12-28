import { NativeSelect, NativeSelectOption } from './shadcn/native-select'
import type { Source } from '@filmes/finder/web-player'
import {
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Icon } from './ds/icons'
import {
  Choices,
  PanelFrame,
  type PanelChoice,
  type PanelGroup,
} from './finder-player-panel'
import type { OpenPanel } from './player-loading'
import { PanelBack, focusInPanel } from './player-panel-shape'

// Opções (#2043, map #2041): a menu of rows in the player's side panel. Each row says what is chosen now and opens its own
// submenu, with the way back to the menu; a row may also be a control that acts at once (Janela flutuante, Transmitir) or
// a link out of the player. A later ticket adds its row (Qualidade, Você › Reprodução) to the list the skin hands over,
// without touching this file. Legenda is a menu too (finder-player-subtitles.tsx, #3551).

export type MenuRow = {
  /** Unique in the menu: names the row and the submenu it opens. */
  label: string
  /** The submenu's heading, when it is not the label. */
  heading?: string
  /** What is chosen now, at the row's right. */
  value?: string
  icon?: ReactNode
  /** How many its submenu has, after the label: "Outros idiomas (3)". */
  count?: number
} & (
  | {
      /** Opens the group's choices, one radio each. */
      list: PanelGroup
    }
  | {
      /** The choices themselves; the arrow of a language opens its versions,
       * under its label. */
      lines: PanelGroup
      /** Who provided the choices shown. */
      creditOf?: (shown: readonly PanelChoice[]) => PanelGroup['credit']
    }
  | {
      /** Opens a submenu of its own, under the row's label. */
      page: ReactNode
    }
  | {
      /** Opens a menu of more rows, one level down. */
      rows: readonly MenuRow[]
    }
  | {
      /** Opens another panel in this one's place. */
      enter: () => void
    }
  | {
      /** A row the caller draws, which acts at once (a Video.js button, a
       * link): it gets the row's class and body. */
      render: (row: { className: string; children: ReactNode }) => ReactNode
    }
)

export const rowClass =
  'flex min-h-12 w-full shrink-0 items-center gap-3 rounded-sm px-2 text-left text-body-m hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg data-disabled:opacity-40 data-hidden:hidden [&_svg]:shrink-0'

function RowBody({
  row,
  opens,
  icons,
}: {
  row: MenuRow
  opens: boolean
  /** Another row has an icon: this one keeps its room, so the words line up. */
  icons: boolean
}) {
  return (
    <>
      {icons && (
        <span className="grid size-6 place-items-center [&_svg]:size-5">
          {row.icon}
        </span>
      )}
      <span className="flex-1">
        {row.label}
        {row.count !== undefined && ` (${row.count})`}
      </span>
      {row.value && (
        <span className="min-w-0 truncate text-fg-2">{row.value}</span>
      )}
      {opens && <Icon name="back" size={18} className="rotate-180 text-fg-2" />}
    </>
  )
}

function Row({
  row,
  icons,
  busy,
  open,
}: {
  row: MenuRow
  icons: boolean
  busy: boolean
  open: (label: string) => void
}) {
  if ('lines' in row)
    return (
      <Choices
        group={{ ...row.lines, credit: row.creditOf?.(row.lines.choices) }}
        disabled={busy}
        legend={false}
        onVersions={open}
      />
    )
  if ('render' in row)
    return row.render({
      className: rowClass,
      children: <RowBody row={row} opens={false} icons={icons} />,
    })
  return (
    <button
      type="button"
      data-menu-row={row.label}
      onClick={'enter' in row ? row.enter : () => open(row.label)}
      className={rowClass}
    >
      <RowBody row={row} opens icons={icons} />
    </button>
  )
}

const visible = (element: HTMLElement) => element.getClientRects().length > 0

/** Whether the focused control answers the key itself: a select, a list's
 * radio (up and down), or a slider's
 * arrows, which the player's hotkeys must not take either. */
function keepsKey(event: KeyboardEvent) {
  const { target } = event
  if (target instanceof HTMLSelectElement) return true
  if (target instanceof HTMLInputElement && target.type === 'radio')
    return event.key === 'ArrowUp' || event.key === 'ArrowDown'
  const slides =
    target instanceof HTMLInputElement &&
    target.type === 'range' &&
    event.key.startsWith('Arrow')
  if (slides) event.stopPropagation()
  return slides
}

/** ← and → go between − and +; at the last of them the key ends there, so the
 * film does not move. ← on − is the way back. */
function movesStep(event: KeyboardEvent, target: HTMLElement) {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  const steps = target.closest('[data-steps]')?.querySelectorAll('button')
  if (!by || !steps) return false
  const next = [...steps][[...steps].indexOf(target as HTMLButtonElement) + by]
  next?.focus()
  if (next || by > 0) event.preventDefault()
  return Boolean(next) || by > 0
}

/** A language's own radio, and the arrow beside it. */
const lineOf = (label: string, dialog: HTMLDialogElement) =>
  dialog.querySelector<HTMLElement>(`[data-line="${CSS.escape(label)}"]`)
const arrowOf = (label: string | undefined, dialog: HTMLDialogElement) =>
  label === undefined
    ? undefined
    : dialog.querySelector<HTMLElement>(
        `[data-versions="${CSS.escape(label)}"]`,
      )

/** Up and down: the row before or after this one. Among radios they are the
 * browser's own. */
const rowStep = ({ key }: KeyboardEvent, target: HTMLElement) =>
  target instanceof HTMLInputElement && target.type === 'radio'
    ? undefined
    : { ArrowUp: -1, ArrowDown: 1 }[key]

/** Left, from a language's arrow to its radio, or out of the menu. */
function stepsOut(
  { key }: KeyboardEvent,
  line: string | undefined,
  dialog: HTMLDialogElement,
  back: () => boolean,
) {
  if (key === 'ArrowLeft' && line) {
    lineOf(line, dialog)?.focus()
    return true
  }
  return (key === 'ArrowLeft' || key === 'Backspace') && back()
}

/** Right, into a row's submenu or a language's versions. */
function stepsIn(
  { key }: KeyboardEvent,
  target: HTMLElement,
  dialog: HTMLDialogElement,
) {
  if (key !== 'ArrowRight') return false
  const { menuRow, line } = target.dataset
  const opener = menuRow ? target : arrowOf(line, dialog)
  opener?.click()
  return !!opener
}

/** Up and down, along the menu. */
function stepsAlong(
  event: KeyboardEvent,
  target: HTMLElement,
  dialog: HTMLDialogElement,
) {
  const step = rowStep(event, target)
  if (!step) return false
  const items = [
    ...dialog.querySelectorAll<HTMLElement>(
      'button:enabled,a[href],select,summary,input:checked',
    ),
  ].filter(visible)
  items[items.indexOf(target) + step]?.focus()
  return true
}

/** The arrows as a remote's D-pad: up and down along the menu, right into a
 * row's submenu, left back out of it. Handled here, before the player's
 * hotkeys (which seek and change the volume on the arrows) see them. */
function menuKeys(
  dialog: HTMLDialogElement,
  /** False with nowhere to go back to. */
  back: () => boolean,
) {
  const listener = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (keepsKey(event) || movesStep(event, target)) return
    if (
      stepsOut(event, target.dataset.versions, dialog, back) ||
      stepsIn(event, target, dialog) ||
      stepsAlong(event, target, dialog)
    )
      event.preventDefault()
  }
  dialog.addEventListener('keydown', listener)
  return () => dialog.removeEventListener('keydown', listener)
}

/** Where focus lands in a view: the chosen item, or the first of a submenu
 * with none. */
function focusView(dialog: HTMLDialogElement, opened: string | undefined) {
  // A field over the menu took it as it came: the VLC's.
  if (dialog.contains(document.activeElement?.closest('select') ?? null)) return
  const body = dialog.querySelector('[data-menu-body]')
  const target = opened
    ? (body?.querySelector<HTMLElement>('input:checked') ??
      body?.querySelector<HTMLElement>('button,a[href],input'))
    : body?.querySelector<HTMLElement>('[aria-current="true"],input:checked')
  if (target) focusInPanel(dialog, target)
}

/** Which submenu is open, by the rows that led to it, with the menu's keys and
 * the focus each view takes. */
function useMenuView(last?: string) {
  const up = use(PanelBack)
  const [path, setPath] = useState<string[]>([])
  const opened = path.at(-1)
  // Turning the phone draws the panel anew, as a sheet or beside the picture:
  // its keys and the place she had in it go to the new one.
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null)
  const left = useRef(last)
  const open = (label: string) => {
    left.current = undefined
    setPath([...path, label])
  }
  const back = () => {
    left.current = opened
    setPath(path.slice(0, -1))
  }
  const backByKey = useEffectEvent(() => {
    if (opened) back()
    else up?.()
    return Boolean(opened ?? up)
  })
  useEffect(() => {
    if (dialog) return menuKeys(dialog, () => backByKey())
  }, [dialog])
  useEffect(() => {
    if (!dialog) return
    // The line that opened the page she left; a pick there may take it away.
    const line =
      left.current &&
      (dialog.querySelector<HTMLElement>(
        `[data-menu-row="${CSS.escape(left.current)}"]`,
      ) ??
        lineOf(left.current, dialog))
    if (line) focusInPanel(dialog, line)
    else focusView(dialog, opened)
  }, [dialog, opened])
  return { path, open, setDialog, back }
}

/** The page behind the arrow of the language `label`. */
function versionsOf(
  rows: readonly MenuRow[],
  label: string,
): MenuRow | undefined {
  for (const row of rows) {
    const line =
      'lines' in row && row.lines.choices.find((c) => c.label === label)
    if (line && line.versions?.length)
      return {
        label,
        list: {
          ...row.lines,
          label,
          choices: line.versions,
          credit: row.creditOf?.(line.versions),
        },
      }
  }
  return undefined
}

/** The row whose submenu is open, or none for the menu itself. */
function openRow(rows: readonly MenuRow[], path: readonly string[]) {
  let row: MenuRow | undefined
  for (const label of path) {
    // A language first: Voz and Legenda are also the names of their lists.
    row = versionsOf(rows, label) ?? rows.find((r) => r.label === label)
    // A chooser can become a direct action when only one TV remains.
    if (row && 'render' in row) return undefined
    rows = row && 'rows' in row ? row.rows : []
  }
  return row
}

/** A menu, or the submenu of one of its rows. */
export function PlayerMenu({
  title,
  kind,
  rows,
  busy = false,
  top,
  intro,
  footer,
  last,
  onClose,
}: {
  title: string
  kind: OpenPanel['kind']
  rows: readonly MenuRow[]
  /** A source is loading: the lists wait for it. */
  busy?: boolean
  /** Over the rows. */
  top?: ReactNode
  /** Over the menu, apart from it. */
  intro?: ReactNode
  /** Under them, in every view. */
  footer?: ReactNode
  /** The row she came back to. */
  last?: string
  onClose: () => void
}) {
  const { path, open, setDialog, back } = useMenuView(last)
  const row = openRow(rows, path)
  const menu = row ? 'rows' in row && row.rows : rows
  const icons = rows.some((r) => r.icon)
  return (
    <PanelFrame
      title={row ? (row.heading ?? row.label) : title}
      kind={kind}
      frame={setDialog}
      onClose={onClose}
      onBack={row && back}
    >
      {!row && intro}
      <div data-menu-body className="flex flex-col gap-1">
        {!row && top}
        {menu &&
          menu.map((r) => (
            <Row key={r.label} row={r} icons={icons} busy={busy} open={open} />
          ))}
        {row && 'list' in row && (
          <Choices group={row.list} disabled={busy} legend={false} />
        )}
        {row && 'page' in row && row.page}
      </div>
      {footer}
    </PanelFrame>
  )
}

function seasonSelector(
  seasons: number[],
  season: number,
  setSeason: (season: number) => void,
): MenuRow {
  return {
    label: 'Temporada',
    render: () => (
      <NativeSelect
        aria-label="Temporada"
        value={season}
        onChange={(event) => {
          event.currentTarget.focus()
          setSeason(Number(event.currentTarget.value))
        }}
      >
        {seasons.map((number) => (
          <NativeSelectOption key={number} value={number}>
            Temporada {number}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    ),
  }
}

export function EpisodeMenu({
  source,
  advance,
  onClose,
}: {
  source: Pick<Source, 'seasonEpisodes' | 'allEpisodes'>
  advance?: (episode: string) => void
  onClose: () => void
}) {
  const items = source.allEpisodes ?? source.seasonEpisodes ?? []
  const seasons = [...new Set(items.map((item) => item.season))]
  const [season, setSeason] = useState(
    () => items.find((item) => item.current)?.season ?? seasons[0],
  )
  const rows: MenuRow[] = []
  if (seasons.length > 1) rows.push(seasonSelector(seasons, season, setSeason))
  for (const item of items) {
    if (item.season !== season) continue
    const unavailable = 'unavailable' in item && item.unavailable === true
    rows.push({
      label: item.label,
      value: unavailable ? 'Indisponível' : undefined,
      icon: item.current && <Icon name="check" size={20} />,
      render: ({ className, children }) => (
        <button
          type="button"
          className={className}
          disabled={unavailable}
          data-disabled={unavailable || undefined}
          aria-current={item.current}
          onClick={() => {
            onClose()
            if (!item.current) advance?.(item.episode)
          }}
        >
          {children}
        </button>
      ),
    })
  }
  return (
    <PlayerMenu
      title="Episódios"
      kind="episodes"
      rows={rows}
      onClose={onClose}
    />
  )
}
