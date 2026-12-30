import {
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import {
  MenuRow,
  onReach,
  type MenuLinkProps,
  type PopoverBase,
  type PopoverProps,
} from './popover-shared'
import { sheetOf } from './theme-of'
import { whenRests } from '../when-rests'

// Every popover of the web (#2745, spec #2709): a menu (`Menu`, shadcn's DropdownMenu, its rows `MenuLink`) or a
// panel of anything (`Popover`, shadcn's Popover), each over Base UI, which closes it on a second tap of what opened
// it, a press outside and Esc, giving the focus back; Back closes it too (`dismiss.ts`). The ⋯ of a card or a row, the
// avatar menu, the Cartaz's "?" and Explorar's chips are these.
//
// Base UI weighs more than a page should load for a button nobody may press: until the first press, the trigger is a
// plain button of the same look, and the press loads the rest (`overlay-parts.ts`) and opens it. One loaded, every
// popover after it renders whole.

type Parts = typeof import('./overlay-parts')

const file = () => import('./overlay-parts')
let parts: Parts | undefined
let loading: Promise<Parts> | undefined
const load = () =>
  (loading ??= file().then(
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
  const button = useRef<HTMLButtonElement>(null)
  const { atRest = false } = props
  const rested = useEffectEvent(() => {
    // A phone has the bar's trigger in the page, hidden.
    if (!button.current?.getClientRects().length) return
    // The files alone: `parts` would draw the popover whole at the next page, and its first opening would wait for the
    // fade, about 35 ms more. What does not come is asked for again as she reaches for the trigger.
    void Promise.all([file(), preload?.()]).catch(() => {})
  })
  useEffect(() => {
    if (atRest) return whenRests(() => rested())
  }, [atRest])
  if (loaded)
    return <loaded.LoadedPopover {...props} startOpen={startOpen} host={host} />
  return (
    <button
      ref={button}
      type="button"
      aria-label={props.label}
      aria-haspopup={props.kind === 'menu' ? 'menu' : 'dialog'}
      aria-expanded={false}
      className={props.triggerClassName}
      onPointerDown={() => props.instead || void load()}
      {...onReach(preload && (async () => void (await loadAll())))}
      onClick={(event) => {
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
