// The one look of what she chose (#1215, #1350; DESIGN.md, Veludo): the
// velvet outline around the light velvet (`brand-tint`), its text in ink
// (`fg`) and bold, the same as an included filter chip and a chosen Nota.
// The filled velvet stays the screen's one action (The One Velvet Rule): a
// screen of many choices (Contar, Nova Sessão, the Diário form) showed a
// fill on each, next to its submit. A ✓ or the number in bold says it too,
// never the colour alone. Ink on the tint is about 15:1 in light and 13:1
// in dark. `CHOSEN_CHECKED` is for a label around a checked input,
// `CHOSEN_PRESSED` for a button with `aria-pressed`, `CHOSEN_CURRENT` for a
// tab that is a link with `aria-current="page"` (#1283). The border is the
// velvet as well, so hovering a chosen one keeps it.

export const CHOSEN_CHECKED =
  'has-checked:border-brand has-checked:bg-brand-tint has-checked:text-fg has-checked:font-bold has-checked:hover:border-brand'

export const CHOSEN_PRESSED =
  'aria-pressed:border-brand aria-pressed:bg-brand-tint aria-pressed:text-fg aria-pressed:font-bold aria-pressed:hover:border-brand'

export const CHOSEN_CURRENT =
  'aria-[current=page]:border-brand aria-[current=page]:bg-brand-tint aria-[current=page]:text-fg aria-[current=page]:font-bold aria-[current=page]:hover:border-brand'

// A "none" option (sem nota, sem reação) or a side the form picks for her
// is not her choice while it is only the default (#1282): checked and still
// the input's `:default`, it keeps the ✓ but stays in the plain outline, on
// the surface and in regular weight, apart from what she picked. Picking it
// again after another changes nothing the form posts, so it stays quiet; any
// other option she marks is velvet. Goes with `CHOSEN_CHECKED`, whose
// selectors it outweighs (two pseudo-classes against one).
export const CHOSEN_DEFAULT =
  'has-[:checked:default]:border-ink has-[:checked:default]:bg-surface has-[:checked:default]:text-ink has-[:checked:default]:font-normal has-[:checked:default]:hover:border-ink'
