import type { ReactNode } from 'react'
import { formButtonClass } from './button-class'
import { InlineIcon as Icon } from './icons'
import { MarkText, PRESSED_PILL } from './option'

// A pill that stays pressed (`aria-pressed`), shaped as a marked Option: the
// ✓ before the word while pressed, the same width pressed or not. And the
// centred block that puts what a button does under it, on a sheet's dark
// foot. The Cartaz's Nunca mais and the film sheet's Já vi, mas reveria are
// both.

export function PressedPill({
  pressed,
  onChange,
  children,
}: {
  pressed: boolean
  onChange: (pressed: boolean) => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
      className={formButtonClass({
        variant: 'option',
        className: `gap-sm ${PRESSED_PILL}`,
      })}
    >
      {pressed && <Icon name="check" className="size-4 shrink-0" />}
      <MarkText>{children}</MarkText>
    </button>
  )
}

/** A button with what it does under it; no hint, no line. */
export function ActionHint({
  hint,
  children,
}: {
  hint: string | null
  children: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-xs">
      {children}
      {hint !== null && (
        <p className="text-center text-meta text-case-ink-2">{hint}</p>
      )}
    </div>
  )
}
