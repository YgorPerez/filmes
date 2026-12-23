import { PERSON } from './account-labels'
import { CHOSEN_PART_LINE, CHOSEN_PART_TEXT } from './ds/option'

// The tag beside the Dono's name, wherever the Pessoas are listed; inside a chosen Presente chip it takes the chip's
// ink (#1281).

export function OwnerTag() {
  return (
    <span
      className={`rounded-pill border border-rule px-2 py-0.5 font-display text-label text-ink-2 uppercase ${CHOSEN_PART_LINE} ${CHOSEN_PART_TEXT}`}
    >
      {PERSON.owner}
    </span>
  )
}
