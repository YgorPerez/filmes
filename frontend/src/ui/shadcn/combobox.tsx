import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox'
import { cn } from './utils'

// shadcn's Combobox (#2745), from the CLI (`pnpm --filter frontend shadcn add combobox`), on Base UI's: a field whose
// list opens under it as she types; the arrows walk it, Enter takes the option walked to, Esc and a press outside
// close it. Redrawn for the room (DESIGN.md, Elevation: no shadow, a 1px line on the raised tone; options of 44px)
// and cut to the parts a screen uses. The field is the screen's own (`FIELD`), through `className`.

const ShadcnCombobox = ComboboxPrimitive.Root

function ComboboxInput(props: ComboboxPrimitive.Input.Props) {
  return <ComboboxPrimitive.Input data-slot="combobox-input" {...props} />
}

/** The list's panel, as wide as the field, under it, in `container`. */
function ComboboxContent({
  className,
  sideOffset = 6,
  container,
  ...props
}: ComboboxPrimitive.Popup.Props &
  Pick<ComboboxPrimitive.Positioner.Props, 'sideOffset'> &
  Pick<ComboboxPrimitive.Portal.Props, 'container'>) {
  return (
    <ComboboxPrimitive.Portal container={container}>
      <ComboboxPrimitive.Positioner
        side="bottom"
        align="start"
        sideOffset={sideOffset}
        collisionPadding={8}
        // Always under the field, as the list before it: flipped above, it
        // covered the field's own label and what was already chosen. The
        // page scrolls to a long list's end.
        collisionAvoidance={{ side: 'none' }}
        className="isolate z-50"
      >
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          className={cn(
            'flex max-h-[min(60vh,420px)] w-(--anchor-width) max-w-(--available-width) flex-col overflow-hidden rounded-md border border-line bg-raised font-ui text-fg outline-none',
            String(className ?? ''),
          )}
          {...props}
        />
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  )
}

function ComboboxList(props: ComboboxPrimitive.List.Props) {
  // The list scrolls, not the panel: Base UI makes the list focusable (out
  // of the tab order), and a scrolling region needs to be.
  return (
    <ComboboxPrimitive.List
      data-slot="combobox-list"
      className="min-h-0 overflow-y-auto overscroll-contain"
      {...props}
    />
  )
}

function ComboboxItem({ className, ...props }: ComboboxPrimitive.Item.Props) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      className={cn(
        'flex min-h-11 cursor-pointer items-center border-line px-lg py-xs outline-none select-none not-first:border-t hover:bg-sunken data-highlighted:bg-sunken',
        String(className ?? ''),
      )}
      {...props}
    />
  )
}

export {
  ShadcnCombobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
}
