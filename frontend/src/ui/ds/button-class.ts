import { cva } from 'class-variance-authority'
import { cx, withMergedClasses } from './cx'

// The one look of what she chose (#1215, #1350; DESIGN.md, Veludo): the velvet outline around the light velvet
// (`brand-tint`), its text in ink (`fg`) and bold, the same as an included filter chip and a chosen Nota. The filled
// velvet stays the screen's one action (The One Velvet Rule): a screen of many choices (Contar, Nova Sessão, the
// Diário form) showed a fill on each, next to its submit. A ✓ or the number in bold says it too, never the colour
// alone. Ink on the tint is about 15:1 in light and 13:1 in dark. `CHOSEN_CHECKED` is for a label around a checked
// input, `CHOSEN_PRESSED` for a button with `aria-pressed`, `CHOSEN_CURRENT` for a tab that is a link with
// `aria-current="page"` (#1283). The border is the velvet as well, so hovering a chosen one keeps it. A "none" option
// (sem nota, sem reação) or a side the form picks for her takes the same look while checked: a black outline beside
// it read as a third chosen state (#1282 had it, #1423 took it out).

export const CHOSEN_CHECKED =
  'has-checked:border-brand has-checked:bg-brand-tint has-checked:text-fg has-checked:font-bold has-checked:hover:border-brand'

export const CHOSEN_PRESSED =
  'aria-pressed:border-brand aria-pressed:bg-brand-tint aria-pressed:text-fg aria-pressed:font-bold aria-pressed:hover:border-brand'

export const CHOSEN_CURRENT =
  'aria-[current=page]:border-brand aria-[current=page]:bg-brand-tint aria-[current=page]:text-fg aria-[current=page]:font-bold aria-[current=page]:hover:border-brand'

// The classes of the design system's buttons (#986), apart from the components in `button.tsx`, so a link can look
// like a button.

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'quiet'
  | 'neutral'
  | 'danger'
export type ButtonSize = 'md' | 'lg'

const BASE =
  'inline-flex cursor-pointer select-none items-center justify-center gap-2 font-ui no-underline transition-[border-color,transform] duration-(--duration-state) ease-(--ease-house) active:scale-[0.98] disabled:cursor-default disabled:opacity-50 disabled:active:scale-100 aria-disabled:opacity-50'
const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const VARIANTS: Record<ButtonVariant, string> = {
  // Disabled, the velvet goes: a faded velvet read as a light velvet, the
  // chosen look, so the action that cannot run yet is neutral (#1350).
  primary:
    'rounded-md bg-brand text-on-brand hover:brightness-110 disabled:bg-sunken disabled:text-fg-2 disabled:hover:brightness-100',
  secondary:
    'rounded-md border-(length:--border-width-stroke) border-line-strong bg-raised text-fg hover:border-fg',
  quiet: 'rounded-sm px-2 text-brand-ink underline-offset-4 hover:underline',
  // The quiet one in neutral ink, for what asks for care and is not a
  // choice of hers, which the velvet would say (#1366).
  neutral:
    'rounded-sm px-2 text-fg-2 underline-offset-4 hover:text-fg hover:underline',
  danger:
    'rounded-md border-(length:--border-width-stroke) border-error bg-raised text-error hover:bg-sunken',
}

const SIZES: Record<ButtonSize, string> = {
  md: 'min-h-11 px-4 text-control-m',
  lg: 'min-h-13 w-full px-5 text-control-m',
}

/** A page's `lg` action from 900px (#1360): the phone's full width, capped
 * at the content's 320px on a wide page, never a 1000px velvet bar. */
export const PAGE_ACTION = 'min-[900px]:max-w-80'

/** The classes of a button, for a link that looks like one. */
export function buttonClass({
  variant = 'primary',
  size = 'md',
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return cx(
    BASE,
    FOCUS,
    SIZES[size],
    VARIANTS[variant],
    (variant === 'quiet' || variant === 'neutral') && 'min-h-11 px-2',
    className,
  )
}

// Form controls and links share the button base. Their secondary action can also stay pressed, or commit a change in
// a nested form.
const variants = cva(cx(BASE, 'min-h-touch gap-sm text-control-m'), {
  variants: {
    variant: {
      primary: cx(VARIANTS.primary, 'px-xl'),
      big: cx(VARIANTS.primary, 'min-h-13 w-full px-3xl'),
      option: `rounded-md border-(length:--border-width-stroke) border-rule-strong bg-surface px-xl text-ink hover:border-ink aria-pressed:border-2 ${CHOSEN_PRESSED}`,
      // The step a form exists for when the screen's one velvet is taken
      // or too loud (#330: "Gravar" of an edit, "Tirar de vez"): the
      // secondary in bold. Never the pressed look, which says chosen:
      // under a marked group option, it read as one more choice (#347).
      commit:
        'rounded-md border-(length:--border-width-stroke) border-rule-strong bg-surface px-xl text-control-m font-bold text-ink hover:border-ink',
      link: 'justify-start px-0 text-control-s text-ink-2 underline underline-offset-3 active:scale-100',
    },
  },
  defaultVariants: { variant: 'primary' },
})

export const formButtonClass = withMergedClasses(variants)

// A field (DESIGN.md, Campos), the same as `ds/field.tsx` draws (#1035): sunken, no outline until focus (one 2px ring
// of ink against the box, never the browser's own, #1166, nor the velvet's double ring, which read as the screen's
// action, #1458), at least 44px tall, the system's font, the placeholder in `fg-2`; a field marked `aria-invalid`
// takes the error outline. Inputs, selects and textareas all take it; the label over it is `FieldLabel`
// (`field-label.tsx`).
/** A search field's lens, drawn at its start (#1458); the field takes
 * `FIELD_LENS_ROOM` so the text clears it. */
export const SEARCH_LENS =
  'pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-fg-2'
export const FIELD_LENS_ROOM = 'pl-10'

export const FIELD_BOX =
  'rounded-md border-(length:--border-width-stroke) border-transparent bg-sunken px-3.5 font-ui text-body-m text-fg placeholder:text-fg-2 focus:outline-2 focus:outline-offset-0 focus:outline-fg aria-invalid:border-error aria-invalid:focus:border-error aria-invalid:focus:outline-error'

export const FIELD = `min-h-touch py-[9px] ${FIELD_BOX}`

// One row of a small menu in the design system (#992): 44px tall at least, the words from the left edge, a long one
// wrapping, the whole width a target; the menu sits on the raised tone with a 1px line (`MENU_PANEL`).

const ROW =
  'flex min-h-11 w-full cursor-pointer items-center justify-start text-left font-ui no-underline'

export const MENU_ROW = `${ROW} gap-3 rounded-sm px-3 py-2 text-control-m text-fg transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink`

/** The Session menu fits its longer actions on the same 44px target. */
export const COMPACT_MENU_ROW = `${ROW} gap-md rounded-rail px-md py-xs text-control text-ink hover:bg-surface-2`

export const MENU_PANEL = 'rounded-md border border-line bg-raised p-1 font-ui'

/** The name of a group of rows, over them. */
export const MENU_LABEL = 'px-3 pt-2 pb-1 text-overline text-fg-2 uppercase'

/** The padding of `MARK_PILL` (`option.tsx`) for a button that says its
 * state in `aria-pressed`. */
export const PRESSED_PILL = 'px-3xl aria-pressed:px-[9.5px]'

/** A choice that is a button (a Programa, a time): the pill of a Clima's
 * option, marked the same way (#1166), with the room of its ✓ kept. The
 * option button has the `md` corner (#1213); this one keeps the pill, as
 * the Climas beside it. */
export const CHOICE_PILL = formButtonClass({
  variant: 'option',
  className: `rounded-pill gap-sm ${PRESSED_PILL} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`,
})

/** One icon slot of a card's row (#1368): 44px tall, 38px wide, so three
 * fit a phone's column of the grid on one line. */
export const POSTER_SLOT =
  'inline-flex h-11 w-9.5 cursor-pointer items-center justify-center rounded-full transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-brand-ink'
