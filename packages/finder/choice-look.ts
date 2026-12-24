// The site's buttons on the phone and the TV (#2150, #2719): the variants of
// `frontend/src/ui/ds/button-class.ts`, under The One Velvet Rule (DESIGN.md).
// `primary` is the screen's one filled velvet; `secondary`, every other action
// that matters, an outline in `line-strong` on the raised tone, never the grey
// fill it had; `quiet`, text only; `danger`, the error outline, never a red
// fill. What a choice looks like is its `face`; its box is transparent and
// only holds the 3px ring that focus paints around it, so the focused one
// reads as focused on the TV whatever its face, and a selected one (the
// velvet outline over the light velvet, as `chosen.ts`) never does (#2804).

import { NATIVE_RING } from './focus-ring.ts'

export type ChoiceVariant = 'primary' | 'secondary' | 'quiet' | 'danger'

export type ChoiceKind = {
  compact: boolean
  excluded?: boolean
  selected?: boolean
  quiet: boolean
  card: boolean
  primary: boolean
  danger?: boolean
  disabled?: boolean
  /** A row of a list (`ListRow`) or a field the TV's remote opens
   * (`TextField`): their words start at the left. A `seat` is a filter's
   * chip, rounder on top than at the foot (DESIGN.md). */
  shape?: 'row' | 'field' | 'seat'
}

/** The words of a choice in its variant: on the velvet, in the error colour,
 * or in ink. */
export const CHOICE_LABEL: Record<ChoiceVariant, string> = {
  primary: 'text-title-s text-on-brand',
  secondary: 'text-title-s text-fg',
  quiet: 'text-title-s text-fg',
  danger: 'text-title-s text-error',
}

// The face fills the box inside its focus ring, so every one of a row is the
// same height. The box gives the ring's 3px back to what is around it, so a
// face lines up with a field or a title above it. No `max-w-full` on those:
// it would cap the box at its parent, 6px short.
const FACE = 'pointer-events-none absolute inset-0'

export function choiceVariant(kind: ChoiceKind): ChoiceVariant {
  if (kind.primary) return 'primary'
  if (kind.danger) return 'danger'
  if (kind.quiet || kind.card) return 'quiet'
  return 'secondary'
}

/** The fill and the outline of a choice, or none for text and a card. */
function faceOf(kind: ChoiceKind, variant: ChoiceVariant) {
  // Off is neutral, never a faded velvet (The One Velvet Rule).
  if (kind.disabled && (variant !== 'quiet' || kind.selected))
    return kind.selected ? 'border-2 border-line-strong bg-sunken' : 'bg-sunken'
  if (kind.excluded) return 'bg-excluded'
  if (variant === 'primary') return 'bg-brand'
  if (kind.selected) return 'border-2 border-brand bg-brand-tint'
  if (variant === 'quiet') return undefined
  if (variant === 'danger') return 'border-[1.5px] border-error bg-raised'
  if (kind.shape === 'row') return 'bg-raised'
  if (kind.shape === 'field') return 'border border-line-strong bg-sunken'
  if (kind.compact) return 'bg-sunken'
  return 'border-[1.5px] border-line-strong bg-raised'
}

/** The space around the words, inside the ring. A quiet choice's words start
 * where the text above them does. */
function roomOf(kind: ChoiceKind) {
  if (kind.compact)
    return 'm-[-3px] min-h-[50px] min-w-[50px] items-center px-3 py-1'
  if (kind.card) return 'min-h-[50px] min-w-12 max-w-full p-[3px]'
  if (kind.shape === 'row') return 'm-[-3px] min-h-[62px] px-3.5 py-2.5'
  if (kind.shape === 'field') return 'm-[-3px] min-h-[58px] px-[13px] py-3'
  if (kind.shape === 'seat')
    return 'm-[-3px] min-h-[50px] min-w-[50px] items-center px-3 py-1'
  if (kind.quiet)
    return 'my-[-3px] ml-[-9px] min-h-[50px] min-w-[50px] px-1.5 py-2.5'
  return 'm-[-3px] min-h-[50px] min-w-[50px] items-center px-3.5 py-2.5'
}

/** The corners of the box and of the face, 3px inside it. */
function cornersOf(kind: ChoiceKind) {
  if (kind.shape === 'seat')
    return {
      box: 'rounded-t-[15px] rounded-b-sm',
      face: 'rounded-t-md rounded-b-[5px]',
    }
  if (kind.compact) return { box: 'rounded-full', face: 'rounded-full' }
  return { box: 'rounded-md', face: 'rounded-[9px]' }
}

/** The classes of a choice: its box, the face drawn inside the focus ring
 * (none for text and a card), and its words. */
export function choiceLook(kind: ChoiceKind): {
  box: string
  face?: string
  label: string
} {
  const variant = choiceVariant(kind)
  const face = faceOf(kind, variant)
  const corners = cornersOf(kind)
  return {
    box: [
      'justify-center gap-2 border-[3px] border-transparent bg-transparent',
      corners.box,
      roomOf(kind),
      kind.excluded ? 'focus:border-brand' : 'focus:border-fg',
      NATIVE_RING,
      face ? 'active:opacity-82' : 'focus:bg-lifted active:bg-lifted',
    ].join(' '),
    face: face && `${FACE} ${corners.face} ${face}`,
    label: kind.disabled ? 'text-title-s text-fg-2' : CHOICE_LABEL[variant],
  }
}
