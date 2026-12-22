import { Radio as RadioPrimitive } from '@base-ui/react/radio'
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group'
import { cn } from './utils'

// shadcn's RadioGroup (#2747), from the CLI, on Base UI's: the arrows move
// between the items and the screen reader says "1 de 2". An item holds its
// words, so they name it; the look is the caller's (`ds/segmented.tsx`).

function RadioGroup({
  className,
  ...props
}: RadioGroupPrimitive.Props & { className?: string }) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      className={cn('flex', className)}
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
      className={cn('cursor-pointer', className)}
      {...props}
    />
  )
}

export { RadioGroup, RadioGroupItem }
