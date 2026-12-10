import type { ReactNode } from 'react'
import { buttonClass } from './ds/button-class'

// A list row's "Tirar" (#1428): a quiet "Tirar" that opens the confirmation
// under it, whose button is the danger one. A danger outline on every row
// of Quem está, the Coleção and Queremos ver read as alarm; the colour
// waits for the step that removes. Without the JavaScript, the fold is a
// plain <details> and the form inside it a plain post.

export function RemoveFold({
  label,
  what,
  children,
}: {
  /** The quiet button: "Tirar". */
  label: string
  /** What it takes off, for a screen reader: each row's "Tirar" says
   * which. */
  what: string
  /** The form with the danger button that removes. */
  children: ReactNode
}) {
  return (
    <details className="flex flex-col items-end">
      <summary
        className={buttonClass({
          variant: 'quiet',
          className: 'w-fit cursor-pointer list-none',
        })}
      >
        {label}
        <span className="sr-only"> {what}</span>
      </summary>
      <div className="pt-xs">{children}</div>
    </details>
  )
}
