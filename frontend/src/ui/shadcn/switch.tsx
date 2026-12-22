import { Switch as SwitchPrimitive } from '@base-ui/react/switch'
import { cn } from './utils'

// shadcn's Switch (#2747), from the CLI (`pnpm --filter frontend shadcn add switch`), on Base UI's Switch, redrawn
// for the room as the app's (`packages/finder/ui/switch.tsx`, #2748): the velvet track when on, the `line-strong` one
// (shadcn's `input`) when off, the ink thumb. The control is 44px tall around its 28px track, so a finger finds it.

function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'group/switch inline-flex h-touch w-14 shrink-0 cursor-pointer items-center justify-center rounded-pill focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-ink data-disabled:cursor-default data-disabled:opacity-60',
        String(className ?? ''),
      )}
      {...props}
    >
      <span className="flex h-7 w-12 items-center rounded-pill bg-input p-0.5 transition-colors duration-(--duration-state) group-data-checked/switch:bg-primary">
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className="size-6 rounded-pill bg-fg transition-transform duration-(--duration-state) data-checked:translate-x-5 motion-reduce:transition-none"
        />
      </span>
    </SwitchPrimitive.Root>
  )
}

export { Switch }
