import { NativeSelect, NativeSelectOption } from './shadcn/native-select'
import type { Source } from '@filmes/finder/web-player'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Icon } from './ds/icons'
import { Choices, PanelFrame, type PanelGroup } from './finder-player-panel'

// Opções (#2043, map #2041): a menu of rows in the player's side panel. Each row says what is chosen now and opens its own
// submenu, with the way back to the menu; a row may also be a control that acts at once (Janela flutuante, Transmitir) or
// a link out of the player. A later ticket adds its row (Qualidade, Aparência da legenda, Você › Reprodução) to the list
// the skin hands over, without touching this file.

export type MenuRow = {
  /** Unique in the menu: names the row and the submenu it opens. */
  label: string
  /** What is chosen now, at the row's right. */
  value?: string
  icon?: ReactNode
} & (
  | {
      /** Opens the group's choices, one radio each. */
      list: PanelGroup
    }
  | {
      /** Opens a submenu of its own, under the row's label. */
      page: ReactNode
    }
  | {
      /** A row the caller draws, which acts at once (a Video.js button, a
       * link): it gets the row's class and body. */
      render: (row: { className: string; children: ReactNode }) => ReactNode
    }
)

const rowClass =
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
      <span className="flex-1">{row.label}</span>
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
  open,
}: {
  row: MenuRow
  icons: boolean
  open: () => void
}) {
  if ('render' in row)
    return row.render({
      className: rowClass,
      children: <RowBody row={row} opens={false} icons={icons} />,
    })
  return (
    <button
      type="button"
      data-menu-row={row.label}
      onClick={open}
      className={rowClass}
    >
      <RowBody row={row} opens icons={icons} />
    </button>
  )
}

const visible = (element: HTMLElement) => element.getClientRects().length > 0

/** Whether the focused control answers the key itself: a select, or a slider's
 * arrows, which the player's hotkeys must not take either. */
function keepsKey(event: KeyboardEvent) {
  const { target } = event
  if (target instanceof HTMLSelectElement) return true
  const slides =
    target instanceof HTMLInputElement &&
    target.type === 'range' &&
    event.key.startsWith('Arrow')
  if (slides) event.stopPropagation()
  return slides
}

/** The arrows as a remote's D-pad: up and down along the menu, right into a
 * row's submenu, left back out of it. Handled here, before the player's
 * hotkeys (which seek and change the volume on the arrows) see them. */
function menuKeys(
  dialog: HTMLDialogElement,
  view: () => string | undefined,
  back: () => void,
) {
  const listener = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (keepsKey(event)) return
    if (view() !== undefined) {
      if (event.key !== 'ArrowLeft' && event.key !== 'Backspace') return
      event.preventDefault()
      back()
      return
    }
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (event.key === 'ArrowRight' && target.dataset.menuRow) {
      event.preventDefault()
      target.click()
    } else if (step) {
      const items = [
        ...dialog.querySelectorAll<HTMLElement>(
          'button:enabled,a[href],select',
        ),
      ].filter(visible)
      event.preventDefault()
      items[items.indexOf(target) + step]?.focus()
    }
  }
  dialog.addEventListener('keydown', listener)
  return () => dialog.removeEventListener('keydown', listener)
}

/** Where focus lands when the view changes: the chosen item of a submenu,
 * or, back in the menu, the row that opened it. */
function focusView(dialog: HTMLDialogElement, opened: string | undefined) {
  const body = dialog.querySelector('[data-menu-body]')
  const target = opened
    ? (body?.querySelector<HTMLElement>('input:checked') ??
      body?.querySelector<HTMLElement>('button,a[href],input'))
    : body?.querySelector<HTMLElement>('[aria-current="true"]')
  if (!target) return
  // In the middle of the panel, clear of its sticky head: the browser would
  // scroll it to the top edge, under the head, and scroll the page too.
  target.focus({ preventScroll: true })
  const offset =
    target.getBoundingClientRect().top - dialog.getBoundingClientRect().top
  dialog.scrollTop += offset - dialog.clientHeight / 2
}

/** Which submenu is open, with the menu's keys and the focus each view takes. */
function useMenuView(first?: string, onView?: (view?: string) => void) {
  const [opened, setOpened] = useState(first)
  const tell = useEffectEvent((view?: string) => onView?.(view))
  // Turning the phone draws the panel anew, as a sheet or beside the picture:
  // its keys and the place she had in it go to the new one.
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null)
  const view = useRef(opened)
  const left = useRef<string>(undefined)
  const back = useCallback(() => {
    left.current = view.current
    setOpened(undefined)
  }, [])
  useEffect(() => {
    if (view.current !== opened) tell(opened)
    view.current = opened
  }, [opened])
  useEffect(() => {
    if (dialog) return menuKeys(dialog, () => view.current, back)
  }, [dialog, back])
  useEffect(() => {
    if (!dialog) return
    if (!opened && left.current)
      dialog
        .querySelector<HTMLElement>(
          `[data-menu-row="${CSS.escape(left.current)}"]`,
        )
        ?.focus()
    else focusView(dialog, opened)
  }, [dialog, opened])
  return { opened, setOpened, setDialog, back }
}

/** Opções: the menu, or the submenu of one of its rows. */
export function PlayerMenu({
  title,
  rows,
  busy = false,
  view,
  onView,
  onClose,
}: {
  title: string
  rows: readonly MenuRow[]
  /** A source is loading: the lists wait for it. */
  busy?: boolean
  /** The submenu it starts in, for who draws the menu anew. */
  view?: string
  onView?: (view?: string) => void
  onClose: () => void
}) {
  const { opened, setOpened, setDialog, back } = useMenuView(view, onView)
  const row = rows.find((r) => r.label === opened)
  const icons = rows.some((r) => r.icon)
  return (
    <PanelFrame
      title={row?.label ?? title}
      frame={setDialog}
      onClose={onClose}
      onBack={row && back}
    >
      <div data-menu-body className="flex flex-col gap-1">
        {!row &&
          rows.map((r) => (
            <Row
              key={r.label}
              row={r}
              icons={icons}
              open={() => setOpened(r.label)}
            />
          ))}
        {row && 'list' in row && (
          <Choices group={row.list} disabled={busy} legend={false} />
        )}
        {row && 'page' in row && row.page}
      </div>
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
  return <PlayerMenu title="Episódios" rows={rows} onClose={onClose} />
}
