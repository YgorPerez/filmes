import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { cn } from './utils'

// shadcn's Popover (#2745), from the CLI (`pnpm --filter frontend shadcn add popover`), on Base UI's: a panel under
// its trigger that closes on a second tap of the trigger, a press outside and Esc, and gives the focus back. Redrawn
// for the room (DESIGN.md, Elevation: no shadow, a 1px line on the raised tone) and cut to the parts a screen uses.
// The panel goes to the body, so a carousel's clip never cuts it; `theme` keeps the room it opened in.

const ShadcnPopover = PopoverPrimitive.Root

function PopoverTrigger(props: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = 'center',
  side = 'bottom',
  sideOffset = 8,
  theme,
  container,
  ...props
}: PopoverPrimitive.Popup.Props &
  Pick<PopoverPrimitive.Positioner.Props, 'align' | 'side' | 'sideOffset'> & {
    /** The room of the screen it opened in (`data-theme`). */
    theme?: string
    /** Where it is drawn: the body when absent. */
    container?: HTMLElement
  }) {
  return (
    <PopoverPrimitive.Portal container={container}>
      <PopoverPrimitive.Positioner
        align={align}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={8}
        className="isolate z-50"
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          data-theme={theme}
          className={cn(
            'flex max-h-(--available-height) max-w-[calc(100vw-16px)] origin-(--transform-origin) flex-col overflow-y-auto overscroll-contain rounded-md border border-line bg-raised p-lg font-ui text-fg outline-none transition-opacity duration-(--duration-state) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none',
            String(className ?? ''),
          )}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

export { ShadcnPopover, PopoverContent, PopoverTrigger }
