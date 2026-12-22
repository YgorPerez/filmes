// The site's buttons on the phone and the TV (#2150, #2719): the variants of
// `frontend/src/ui/ds/button-class.ts`, under The One Velvet Rule (DESIGN.md).
// `primary` is the screen's one filled velvet; `secondary`, every other action
// that matters, an outline in `line-strong` on the raised tone, never the grey
// fill it had; `quiet`, text only; `danger`, the error outline, never a red
// fill. Only focus draws the 3px ring of the box; the variant's own outline is
// drawn inside it (`outline`, with the raised tone), so the focused one still
// reads as focused on the TV. A selected choice is filled (#2101), so chosen
// never reads as focused.

export type ChoiceVariant = 'primary' | 'secondary' | 'quiet' | 'danger'

export type ChoiceKind = {
  compact: boolean
  excluded?: boolean
  selected?: boolean
  quiet: boolean
  card: boolean
  primary: boolean
  danger?: boolean
}

/** The words of a choice in its variant: on the velvet, in the error colour,
 * or in ink. */
export const CHOICE_LABEL: Record<ChoiceVariant, string> = {
  primary: 'text-title-s text-on-brand',
  secondary: 'text-title-s text-fg',
  quiet: 'text-title-s text-fg',
  danger: 'text-title-s text-error',
}

// Inside the box's transparent 3px border, which only focus paints: the raised
// tone and the 1.5px line of the web, a 3px gap from the box's edge.
const OUTLINE =
  'pointer-events-none absolute inset-0 rounded-[9px] border-[1.5px] bg-raised'

export function choiceVariant(kind: ChoiceKind): ChoiceVariant {
  if (kind.primary) return 'primary'
  if (kind.danger) return 'danger'
  if (kind.quiet || kind.card) return 'quiet'
  return 'secondary'
}

/** The classes of a choice: its box, the variant's outline drawn inside the
 * focus ring (none for a fill, a chip or text), and its words. */
export function choiceLook(kind: ChoiceKind): {
  box: string
  outline?: string
  label: string
} {
  const variant = choiceVariant(kind)
  const outlined =
    !kind.compact &&
    !kind.excluded &&
    !kind.selected &&
    (variant === 'secondary' || variant === 'danger')
  const fill = kind.excluded
    ? 'bg-excluded'
    : variant === 'primary'
      ? 'bg-brand active:opacity-82'
      : kind.selected
        ? 'bg-brand-tint'
        : variant === 'quiet'
          ? 'bg-transparent'
          : kind.compact
            ? 'bg-sunken'
            : 'bg-transparent'
  const box = [
    kind.compact
      ? 'min-h-12 min-w-12 max-w-full justify-center rounded-full border-[3px] border-transparent'
      : 'min-h-[50px] min-w-12 max-w-full justify-center gap-2 rounded-md border-[3px] border-transparent',
    kind.compact
      ? 'px-3 py-1'
      : kind.card
        ? 'p-[3px]'
        : kind.quiet
          ? 'px-1.5 py-2.5'
          : 'px-3.5 py-2.5',
    kind.excluded ? 'focus:border-brand' : 'focus:border-fg',
    fill,
    kind.excluded || variant === 'primary'
      ? ''
      : 'focus:bg-lifted active:bg-lifted',
  ].join(' ')
  return {
    box,
    outline: outlined
      ? `${OUTLINE} ${variant === 'danger' ? 'border-error' : 'border-line-strong'}`
      : undefined,
    label: CHOICE_LABEL[variant],
  }
}
