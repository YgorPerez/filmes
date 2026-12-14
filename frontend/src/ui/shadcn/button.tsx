import { Button as ButtonPrimitive } from '@base-ui/react/button'
import type { VariantProps } from 'class-variance-authority'
import { formButtonClass } from '../ds/button-class'

export function ShadcnButton({
  className,
  variant,
  type = 'button',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof formButtonClass>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      type={type}
      className={formButtonClass({
        variant,
        className: String(className ?? ''),
      })}
      {...props}
    />
  )
}
