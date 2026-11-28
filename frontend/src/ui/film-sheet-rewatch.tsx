import { REWATCH } from './billboard-rewatch.copy'
import { ActionHint, PressedPill } from './kit/pressed-pill'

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
    <ActionHint hint={on ? REWATCH.sheetOn : null}>
      <PressedPill pressed={on} onChange={onChange}>
        {REWATCH.sheet}
      </PressedPill>
    </ActionHint>
  )
}
