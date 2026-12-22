import { Radio as RadioPrimitive } from '@base-ui/react/radio'
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group'
import { cn } from './utils'

// shadcn's RadioGroup (#2747), from the CLI, on Base UI's: the arrows move
// between the items and the screen reader says "1 de 2". An item holds its
// words, so they name it. The look is the segmented control's
// (`ds/segmented.tsx`, DESIGN.md): a sunken track, the chosen item lifted
// and in bold.

function RadioGroup({
  className,
  ...props
}: RadioGroupPrimitive.Props & { className?: string }) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      className={cn(
        'inline-flex w-full rounded-md bg-sunken p-1 font-ui',
        className,
      )}
      {...props}
    />
  )
}

function RadioGroupItem({
  className,
  ...props
}: RadioPrimitive.Root.Props & { className?: string }) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-item"
      className={cn(
        'flex min-h-10 flex-1 cursor-pointer items-center justify-center rounded-sm px-3 text-control-s text-fg-2 transition-colors duration-(--duration-state) hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-ink data-checked:bg-lifted data-checked:font-bold data-checked:text-fg',
        className,
      )}
      {...props}
    />
  )
}

export { RadioGroup, RadioGroupItem }
