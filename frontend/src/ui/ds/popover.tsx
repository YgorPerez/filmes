import {
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
  useState,
} from 'react'
import {
  MenuRow,
  mousePress,
  onReach,
  type MenuLinkProps,
  type PopoverBase,
  type PopoverProps,
} from './popover-shared'
import { sheetOf } from './theme-of'

// Every popover of the web (#2745, spec #2709): a menu (`Menu`, shadcn's DropdownMenu, its rows `MenuLink`) or a
// panel of anything (`Popover`, shadcn's Popover), each over Base UI, which closes it on a second tap of what opened
// it, a press outside and Esc, giving the focus back; Back closes it too (`dismiss.ts`). The ⋯ of a card or a row, the
// avatar menu, the Cartaz's "?" and Explorar's chips are these.
//
// Base UI weighs more than a page should load for a button nobody may press: until the first press, the trigger is a
// plain button of the same look, and the press loads the rest (`overlay-parts.ts`) and opens it. One loaded, every
// popover after it renders whole.

type Parts = typeof import('./overlay-parts')

let parts: Parts | undefined
let loading: Promise<Parts> | undefined
const load = () =>
  (loading ??= import('./overlay-parts').then(
    (module) => (parts = module),
    (error: unknown) => {
      // The next reach or press asks again: kept, one failure would leave every popover closed until the page reloads.
      loading = undefined
      throw error
    },
  ))

function LazyPopover(props: PopoverProps) {
  const [loaded, setLoaded] = useState<Parts | undefined>(parts)
  const [startOpen, setStartOpen] = useState(props.defaultOpen === true)
  const [host, setHost] = useState<HTMLElement>()
  const [press] = useState(mousePress)
  const { preload } = props
  // With its panel, when that loads too: one that came after the popover would wait up to 300 ms more, as React holds
  // what replaces a fallback.
  const loadAll = async () => {
    const [module] = await Promise.all([
      load(),
      // The panel loads it again as it draws, and shows there why it failed.
      preload?.().catch(() => {}),
    ])
    return module
  }
  const open = useEffectEvent(
    () =>
      void loadAll().then(setLoaded, (error: unknown) => {
        // Closed again, for the next press to open it. The failure goes on to the Relatório de falha.
        setStartOpen(false)
        throw error
      }),
  )
  useEffect(() => {
    if (startOpen && !loaded) open()
  }, [startOpen, loaded])
  const reach = onReach(preload && (async () => void (await loadAll())))
  if (loaded)
    return <loaded.LoadedPopover {...props} startOpen={startOpen} host={host} />
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-haspopup={props.kind === 'menu' ? 'menu' : 'dialog'}
      aria-expanded={false}
      className={props.triggerClassName}
      {...reach}
      onPointerDown={(event) => {
        press.pointed(event)
        if (reach) reach.onPointerDown()
        else if (!props.instead) void load()
      }}
      onMouseDown={
        props.kind === 'popover' && !props.instead ? press.down : undefined
      }
      onClick={(event) => {
        if (press.ends(event)) return
        if (props.instead?.()) return
        if (!startOpen) props.onFirstOpen?.()
        setHost(sheetOf(event.currentTarget))
        setStartOpen(true)
      }}
    >
      {props.trigger}
    </button>
  )
}

/** A panel that opens under its trigger. */
export function Popover(props: Omit<PopoverProps, 'kind'>) {
  return <LazyPopover kind="popover" {...props} />
}

/** A menu that opens under its trigger: its rows are `MenuLink`s. */
export function Menu(
  props: PopoverBase & {
    children: ReactNode | ((close: () => void) => ReactNode)
  },
) {
  return <LazyPopover kind="menu" {...props} />
}

/** A row of a `Menu` that is a link: the arrows walk the rows, Enter or a
 * tap follows it. */
export function MenuLink(props: MenuLinkProps) {
  const row = useContext(MenuRow)
  return <>{row?.(props)}</>
}
