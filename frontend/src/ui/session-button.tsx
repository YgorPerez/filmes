import type { ComponentProps } from 'react'
import { sessionLook, type SessionButtonVariant } from './session-actions'
import { ShadcnButton } from './shadcn/button'

/** shadcn's Button under the names the Session's screens use
 * (`session-actions.ts`); a link takes `buttonVariants`. */
export function SessionButton({
  variant,
  className,
  ...props
}: ComponentProps<'button'> & { variant?: SessionButtonVariant }) {
  return <ShadcnButton {...props} {...sessionLook(variant, className)} />
}
