import {
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { AppLink } from './button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '../shadcn/dropdown-menu'
import {
  PopoverContent,
  PopoverTrigger,
  ShadcnPopover,
} from '../shadcn/popover'
import { useBackClose } from './dismiss'
import {
  MenuRow,
  mousePress,
  onReach,
  type MenuLinkProps,
  type PopoverProps,
} from './popover-shared'
import { sheetOf, themeOf } from './theme-of'

// What `popover.tsx` loads on the first press: the menus and panels whole, on shadcn's pieces over Base UI.

/** A menu's row that is a link, through the router where it can go. */
function MenuLinkRow({
  href,
  current,
  onClick,
  className,
  children,
}: MenuLinkProps) {
  return (
    <DropdownMenuLinkItem
      closeOnClick
      render={<AppLink href={href} onClick={onClick} />}
      aria-current={current ? 'true' : undefined}
      className={className}
    >
      {children}
    </DropdownMenuLinkItem>
  )
}

type PanelProps = Omit<
  PopoverProps,
  'kind' | 'children' | 'defaultOpen' | 'instead'
> & {
  open: boolean
  setOpen: (open: boolean) => void
  popup: RefObject<HTMLDivElement | null>
  /** What opens may be a sheet over the trigger, where the mouse would come up: a panel's trigger waits for the click. */
  waits: boolean
  /** The sheet the first press was in. */
  host?: HTMLElement
  children: ReactNode
}

/** Where what opens goes: the room of the screen around the trigger and, in
 * a sheet, the sheet itself (`host`), since a modal `<dialog>` covers the
 * body and takes no press out of it (#2969). */
function usePlace(open: boolean, host: HTMLElement | undefined) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [theme, setTheme] = useState<string>()
  const [container, setContainer] = useState(host)
  useLayoutEffect(() => {
    if (open) setTheme(themeOf(anchor.current))
  }, [open])
  // Before the first press, so nothing that opens moves.
  useLayoutEffect(() => {
    setContainer(sheetOf(anchor.current))
  }, [])
  return { anchor, theme, container }
}

function MenuPanel({
  open,
  setOpen,
  popup,
  label,
  trigger,
  triggerClassName,
  title,
  align,
  popupClassName,
  preload,
  host,
  children,
}: PanelProps) {
  const { anchor, theme, container } = usePlace(open, host)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        ref={anchor}
        aria-label={label}
        className={triggerClassName}
        {...onReach(preload)}
      >
        {trigger}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        ref={popup}
        aria-label={title}
        align={align}
        theme={theme}
        container={container}
        className={popupClassName}
      >
        <MenuRow.Provider value={MenuLinkRow}>{children}</MenuRow.Provider>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function PopoverPanel({
  open,
  setOpen,
  popup,
  waits,
  label,
  trigger,
  triggerClassName,
  title,
  align,
  popupClassName,
  preload,
  host,
  children,
}: PanelProps) {
  const { anchor, theme, container } = usePlace(open, host)
  const [press] = useState(mousePress)
  const reach = onReach(preload)
  return (
    <ShadcnPopover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        ref={anchor}
        aria-label={label}
        className={triggerClassName}
        {...reach}
        onPointerDown={(event) => {
          press.pointed(event)
          reach?.onPointerDown()
        }}
        onMouseDown={waits ? undefined : press.down}
        onClick={(event) => {
          if (press.ends(event)) event.preventBaseUIHandler()
        }}
      >
        {trigger}
      </PopoverTrigger>
      <PopoverContent
        ref={popup}
        aria-label={title}
        align={align}
        theme={theme}
        container={container}
        className={popupClassName}
      >
        {children}
      </PopoverContent>
    </ShadcnPopover>
  )
}

export function LoadedPopover({
  kind,
  startOpen,
  children,
  align = 'start',
  instead,
  ...props
}: PopoverProps & { startOpen: boolean; host?: HTMLElement }) {
  const [open, set] = useState(startOpen)
  const setOpen = (next: boolean) => {
    if (!next || !instead?.()) set(next)
  }
  const popup = useRef<HTMLDivElement>(null)
  const close = useCallback(() => set(false), [])
  useBackClose(open, close, popup)
  const panel = {
    ...props,
    align,
    open,
    setOpen,
    popup,
    waits: instead !== undefined,
  }
  const body = typeof children === 'function' ? children(close) : children
  return kind === 'menu' ? (
    <MenuPanel {...panel}>{body}</MenuPanel>
  ) : (
    <PopoverPanel {...panel}>{body}</PopoverPanel>
  )
}
