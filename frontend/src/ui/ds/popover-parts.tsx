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
  type MenuLinkProps,
  type PopoverProps,
} from './popover-shared'
import { themeOf } from './theme-of'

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

type PanelProps = Omit<PopoverProps, 'kind' | 'children' | 'defaultOpen'> & {
  open: boolean
  setOpen: (open: boolean) => void
  popup: RefObject<HTMLDivElement | null>
  children: ReactNode
}

/** Where what opens goes, known once it opens: the room of the screen
 * around the trigger and, in a sheet, the sheet itself, since a modal
 * `<dialog>` covers the body and takes no press out of it (#2969). */
function usePlace(open: boolean) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [place, setPlace] = useState<{
    theme?: string
    container?: HTMLElement
  }>()
  useLayoutEffect(() => {
    if (open)
      setPlace({
        theme: themeOf(anchor.current),
        container: anchor.current?.closest('dialog') ?? undefined,
      })
  }, [open])
  return { anchor, open: open && place !== undefined, place }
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
  children,
}: PanelProps) {
  const { anchor, place, ...panel } = usePlace(open)
  return (
    <DropdownMenu open={panel.open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        ref={anchor}
        aria-label={label}
        className={triggerClassName}
      >
        {trigger}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        ref={popup}
        aria-label={title}
        align={align}
        theme={place?.theme}
        container={place?.container}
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
  label,
  trigger,
  triggerClassName,
  title,
  align,
  popupClassName,
  children,
}: PanelProps) {
  const { anchor, place, ...panel } = usePlace(open)
  return (
    <ShadcnPopover open={panel.open} onOpenChange={setOpen}>
      <PopoverTrigger
        ref={anchor}
        aria-label={label}
        className={triggerClassName}
      >
        {trigger}
      </PopoverTrigger>
      <PopoverContent
        ref={popup}
        aria-label={title}
        align={align}
        theme={place?.theme}
        container={place?.container}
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
  ...props
}: PopoverProps & { startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const popup = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useBackClose(open, close, popup)
  const panel = { ...props, align, open, setOpen, popup }
  const body = typeof children === 'function' ? children(close) : children
  return kind === 'menu' ? (
    <MenuPanel {...panel}>{body}</MenuPanel>
  ) : (
    <PopoverPanel {...panel}>{body}</PopoverPanel>
  )
}
