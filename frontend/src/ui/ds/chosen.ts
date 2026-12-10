// The one look of what she chose (#1215; DESIGN.md, Veludo): the velvet
// seat, filled, its text in `on-brand` and bold, the same as an included
// filter chip and a chosen Nota. A ✓ or the number in bold says it too,
// never the colour alone. `CHOSEN_CHECKED` is for a label around a checked
// input, `CHOSEN_PRESSED` for a button with `aria-pressed`, `CHOSEN_CURRENT`
// for a tab that is a link with `aria-current="page"` (#1283). The border
// is the velvet as well, so hovering a chosen one keeps it.

export const CHOSEN_CHECKED =
  'has-checked:border-brand has-checked:bg-brand has-checked:text-on-brand has-checked:font-bold has-checked:hover:border-brand'

export const CHOSEN_PRESSED =
  'aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-on-brand aria-pressed:font-bold aria-pressed:hover:border-brand'

export const CHOSEN_CURRENT =
  'aria-[current=page]:border-brand aria-[current=page]:bg-brand aria-[current=page]:text-on-brand aria-[current=page]:font-bold aria-[current=page]:hover:border-brand'
