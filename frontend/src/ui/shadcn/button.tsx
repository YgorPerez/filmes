import type { VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import {
  buttonClass,
  formButtonClass,
  type ButtonSize,
  type ButtonVariant,
  type SeatState,
} from '../ds/button-class'
import { cn } from './utils'

// shadcn's Button (#2747), from the CLI (`pnpm --filter frontend shadcn add
// button`), the plain `<button>` of shadcn's classic Button: Base UI's adds
// only what no button here uses (a focusable disabled state, `render`), and
// about 30 KB to the shell every page loads. Its variants are the room's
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
  selected,
  excluded,
  type = 'button',
  ...props
}: ComponentProps<'button'> & {
  variant?: ButtonVariant
  size?: ButtonSize | 'icon'
} & SeatState) {
  return (
    <button
      data-slot="button"
      type={type}
      className={
        size === 'icon'
          ? cn(ICON, className)
          : buttonClass({ variant, size, selected, excluded, className })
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
}: ComponentProps<'button'> & VariantProps<typeof formButtonClass>) {
  return (
    <button
      data-slot="button"
      type={type}
      className={formButtonClass({ variant, className })}
      {...props}
    />
  )
}

export { ShadcnButton, FormButton }
