import type { ReactNode } from 'react'
import { Label } from '../shadcn/label'
import { Icon } from './icons'

// What every field has around its box: the label above, and the hint or the error under it (`field.tsx`,
// `text-area.tsx`).

export function Frame({
  id,
  label,
  hint,
  error,
  hideLabel = false,
  children,
}: {
  id: string
  label: string
  hint?: string
  error?: string
  hideLabel?: boolean
  children: ReactNode
}) {
  return (
    <div className="font-ui text-fg">
      <Label htmlFor={id} className={hideLabel ? 'sr-only m-0' : undefined}>
        {label}
      </Label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-caption text-fg-2">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={`${id}-error`}
          className="mt-1.5 flex items-start gap-1 text-caption text-error"
        >
          <Icon name="alert" size={16} className="shrink-0" />
          {error}
        </p>
      )}
    </div>
  )
}

export const describedBy = (id: string, hint?: string, error?: string) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined
