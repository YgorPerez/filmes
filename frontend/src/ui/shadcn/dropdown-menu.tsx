import { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { cn } from './utils'

// shadcn's DropdownMenu (#2745), from the CLI (`pnpm --filter frontend shadcn add dropdown-menu`), on Base UI's Menu:
// the arrows walk the rows, Enter or a tap takes one, Esc, a press outside or a second tap of the trigger closes it
// and gives the focus back. Redrawn for the room (DESIGN.md, Elevation: no shadow, a 1px line on the raised tone; rows
// of 44px) and cut to the parts a screen uses: the menu and its rows that are links.

const DropdownMenu = MenuPrimitive.Root

function DropdownMenuTrigger(props: MenuPrimitive.Trigger.Props) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
}

function DropdownMenuContent({
  align = 'start',
  side = 'bottom',
  sideOffset = 8,
  className,
  theme,
  container,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<MenuPrimitive.Positioner.Props, 'align' | 'side' | 'sideOffset'> & {
    /** The room of the screen it opened in (`data-theme`). */
    theme?: string
    /** Where it is drawn: the body when absent. */
    container?: HTMLElement
  }) {
  return (
    <MenuPrimitive.Portal container={container}>
      <MenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        align={align}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={8}
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          data-theme={theme}
          className={cn(
            'flex max-h-[min(var(--available-height),60dvh,24rem)] w-72 max-w-[calc(100vw-16px)] origin-(--transform-origin) flex-col overflow-y-auto overscroll-contain rounded-md border border-line bg-raised p-1 font-ui text-fg outline-none transition-opacity duration-(--duration-state) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none',
            String(className ?? ''),
          )}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

/** A row that is a link (`render` gives the router's): the menu closes
 * when it is followed. */
function DropdownMenuLinkItem({
  className,
  ...props
}: MenuPrimitive.LinkItem.Props) {
  return (
    <MenuPrimitive.LinkItem
      data-slot="dropdown-menu-item"
      className={cn(
        'flex min-h-11 items-center gap-2 rounded-sm px-3 text-control-s text-fg no-underline outline-none select-none hover:bg-sunken data-highlighted:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink',
        String(className ?? ''),
      )}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
}
