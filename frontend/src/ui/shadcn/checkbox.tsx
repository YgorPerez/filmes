import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'
import { Icon } from '../ds/icons'
import { cn } from './utils'

// shadcn's Checkbox (#2747), from the CLI (`pnpm --filter frontend shadcn add checkbox`), on Base UI's Checkbox,
// redrawn for the room as the app's (`packages/finder/ui/checkbox.tsx`, #2748): a 24px box in the `line-strong`
// outline (shadcn's `input`), filled with the velvet and the house check when marked, the focus ring of every control
// around it. Base UI keeps a hidden `<input>` beside it, so a form posts it with its `name` and `value`.

function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'relative grid size-6 shrink-0 cursor-pointer place-items-center rounded-xs border-[1.5px] border-input bg-raised text-primary-foreground transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink data-checked:border-primary data-checked:bg-primary data-disabled:cursor-default data-disabled:opacity-50',
        String(className ?? ''),
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator">
        <Icon name="check" size={16} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
