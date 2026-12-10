import { buttonVariants } from './kit/button-variants'
import { ActionHint } from './kit/pressed-pill'
import { NEVER_AGAIN } from './never-again.copy'

// Nunca mais (#400): a film Veto in one tap, each person for herself. The
// film leaves the list as a Trocado of hers, and the Veto is recorded on
// her at once. Buttons, never a swipe gesture.
//
// - On the Cartaz, the first item of a card's ⋯ (#1409,
//   `billboard-card-marks.tsx`): pressed, it turns the Trocar on
//   (`withSwap`), and the text says `nunca mais`.
// - In a film's sheet on the Link da Sessão (#377), a Presente's answer
//   for that film, sent with her Votos.

/** The film sheet's button, with what it does under it, on the sheet's
 * dark foot. */
export function NeverAgainButton({ onPress }: { onPress: () => void }) {
  return (
    <ActionHint hint={NEVER_AGAIN.hint}>
      <button
        type="button"
        onClick={onPress}
        className={buttonVariants({ variant: 'option' })}
      >
        {NEVER_AGAIN.label}
      </button>
    </ActionHint>
  )
}
