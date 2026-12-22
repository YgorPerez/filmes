import { Button as ButtonPrimitive } from '@base-ui/react/button'
import type { VariantProps } from 'class-variance-authority'
import {
  buttonClass,
  formButtonClass,
  type ButtonSize,
  type ButtonVariant,
} from '../ds/button-class'
import { cn } from './utils'

// shadcn's Button (#2747), from the CLI (`pnpm --filter frontend shadcn add
// button`), on Base UI's Button. Its variants are the room's
// (`ds/button-class.ts`, DESIGN.md, Botões): `primary` is the screen's one
// velvet, `secondary`, `quiet` and `danger` the rest, each 44px tall at
// least. `FormButton` takes the form controls' variants (`option`,
// `commit`...), for the screens of the old world. `size="icon"` is a round
// 44px button that is only a drawn icon, with no variant's box.

const ICON =
  'inline-flex size-11 cursor-pointer items-center justify-center rounded-full text-fg transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-ink'

function ShadcnButton({
  className,
  variant,
  size,
  type = 'button',
  ...props
}: ButtonPrimitive.Props & {
  className?: string
  variant?: ButtonVariant
  size?: ButtonSize | 'icon'
}) {
  return (
    <ButtonPrimitive
      data-slot="button"
      type={type}
      className={
        size === 'icon'
          ? cn(ICON, className)
          : buttonClass({ variant, size, className })
      }
      {...props}
    />
  )
}

function FormButton({
  className,
  variant,
  type = 'button',
  ...props
}: ButtonPrimitive.Props & {
  className?: string
} & VariantProps<typeof formButtonClass>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      type={type}
      className={formButtonClass({ variant, className })}
      {...props}
    />
  )
}

export { ShadcnButton, FormButton }
