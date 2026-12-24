import type { ComponentProps } from 'react'
import { FIELD_BOX } from '../ds/button-class'
import { Icon } from '../ds/icons'
import { cn } from './utils'

// shadcn's NativeSelect (#2747), from the CLI (`pnpm --filter frontend shadcn add native-select`), redrawn for the
// room: the browser's own `<select>` in the field's box (`FIELD_BOX`), 48px tall, with the house chevron in place of
// Lucide's. On a phone it opens the system's picker.

function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return (
    <div data-slot="native-select-wrapper" className="relative">
      <select
        data-slot="native-select"
        className={cn(
          'block min-h-12 w-full cursor-pointer appearance-none pr-10',
          FIELD_BOX,
          className,
        )}
        {...props}
      />
      <Icon
        name="chevronDown"
        size={20}
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-fg-2"
      />
    </div>
  )
}

function NativeSelectOption(props: ComponentProps<'option'>) {
  return <option data-slot="native-select-option" {...props} />
}

export { NativeSelect, NativeSelectOption }
