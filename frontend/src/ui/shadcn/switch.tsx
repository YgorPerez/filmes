import { Switch as SwitchPrimitive } from '@base-ui/react/switch'
import { cn } from './utils'

// shadcn's Switch (#2747), from the CLI (`pnpm --filter frontend shadcn add switch`), on Base UI's Switch, redrawn
// for the room: off, the sunken track in the `line-strong` outline (shadcn's `input`) with the quieter thumb; on, the
// ink track with the raised thumb at its end. Ink, not the app's velvet (`packages/finder/ui/switch.tsx`, #2748): on
// the web the velvet is the screen's one action (#2731). The control is 44px tall around its 28px track, so a finger
// finds it.

function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'group/switch inline-flex h-control w-14 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-ink data-disabled:cursor-default data-disabled:opacity-60',
        String(className ?? ''),
      )}
      {...props}
    >
      <span className="flex h-7 w-12 items-center rounded-full border-[1.5px] border-input bg-sunken px-0.5 transition-colors duration-(--duration-state) group-data-checked/switch:border-fg group-data-checked/switch:bg-fg">
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className="size-5 rounded-full bg-fg-2 transition-transform duration-(--duration-state) data-checked:translate-x-5 data-checked:bg-raised motion-reduce:transition-none"
        />
      </span>
    </SwitchPrimitive.Root>
  )
}

export { Switch }
