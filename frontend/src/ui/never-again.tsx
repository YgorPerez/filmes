import { Icon } from './billboard-icons'
import { buttonVariants } from './kit/button-variants'
import { MarkText, PRESSED_PILL } from './kit/option'
import { NEVER_AGAIN } from './never-again.copy'

// Nunca mais (#400): a film Veto in one tap, each person for herself. The
// film leaves the list as a Trocado of hers, and the Veto is recorded on
// her at once. Buttons, never a swipe gesture.
//
// - On the Cartaz, the Dono's toggle beside Trocar: pressed, it turns the
//   Trocar on (`withSwap`), and the text says `nunca mais`.
// - In a film's sheet on the Link da Sessão (#377), a Presente's answer
//   for that film, sent with her Votos.

/** The Cartaz's toggle, shaped as its Trocar: the ✓ before the word while
 * pressed, the same width pressed or not. */
export function NeverAgainToggle({
  pressed,
  onChange,
}: {
  pressed: boolean
  onChange: (pressed: boolean) => void
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
      className={buttonVariants({
        variant: 'option',
        className: `gap-sm ${PRESSED_PILL}`,
      })}
    >
      {pressed && <Icon name="check" className="size-4 shrink-0" />}
      <MarkText>{NEVER_AGAIN.label}</MarkText>
    </button>
  )
}

/** The film sheet's button, with what it does under it, on the sheet's
 * dark foot. */
export function NeverAgainButton({ onPress }: { onPress: () => void }) {
  return (
    <div className="flex flex-col items-center gap-xs">
      <button
        type="button"
        onClick={onPress}
        className={buttonVariants({ variant: 'option' })}
      >
        {NEVER_AGAIN.label}
      </button>
      <p className="text-center text-meta text-case-ink-2">
        {NEVER_AGAIN.hint}
      </p>
    </div>
  )
}
