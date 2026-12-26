import { type ReactNode, useContext, useEffect, useState } from 'react'
import {
  MenuRow,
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
  (loading ??= import('./overlay-parts').then((module) => (parts = module)))

function LazyPopover(props: PopoverProps) {
  const [loaded, setLoaded] = useState<Parts | undefined>(parts)
  const [startOpen, setStartOpen] = useState(props.defaultOpen === true)
  const [host, setHost] = useState<HTMLElement>()
  useEffect(() => {
    if (startOpen && !loaded) void load().then(setLoaded)
  }, [startOpen, loaded])
  if (loaded)
    return <loaded.LoadedPopover {...props} startOpen={startOpen} host={host} />
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-haspopup={props.kind === 'menu' ? 'menu' : 'dialog'}
      aria-expanded={false}
      className={props.triggerClassName}
      onPointerDown={() => props.instead || void load()}
      onClick={(event) => {
        if (props.instead?.()) return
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
