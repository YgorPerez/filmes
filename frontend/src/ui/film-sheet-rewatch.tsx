import { REWATCH } from './billboard-rewatch.copy'
import { buttonVariants } from './kit/button-variants'
import { Icon } from './kit/icon'
import { MarkText, PRESSED_PILL } from './kit/option'

// Já vi, mas reveria in the swipe's film sheet (#401): a pill that stays
// pressed. It is no answer of the deck: it goes with her Voto on the film,
// the film stays on the list, and her Já visto of it weighs nothing
// against it. A Vi e gostei / Vi e não gostei on the film wins over it.

export function RewatchToggle({
  on,
  onChange,
}: {
  on: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <div className="flex flex-col items-center gap-xs">
      <button
        type="button"
        aria-pressed={on}
        onClick={() => onChange(!on)}
        className={buttonVariants({
          variant: 'option',
          className: `gap-sm ${PRESSED_PILL}`,
        })}
      >
        {on && <Icon name="check" className="size-4 shrink-0" />}
        <MarkText>{REWATCH.sheet}</MarkText>
      </button>
      {on && (
        <p className="text-center text-meta text-case-ink-2">
          {REWATCH.sheetOn}
        </p>
      )}
    </div>
  )
}
