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
  | 'remove'
  | 'choice'
  | 'menu'
  | BlockVariant
/** A button that holds more than its words. */
type BlockVariant = 'card' | 'row' | 'cover'
export type ButtonSize =
  | 'md'
  | 'lg'
  | 'compact'
  | 'square'
  | 'hero'
  | 'seat'
  | 'seat-dense'

const BASE =
  'inline-flex cursor-pointer select-none items-center justify-center gap-2 font-ui no-underline transition-[border-color,transform] duration-(--duration-state) ease-(--ease-house) active:scale-[0.98] disabled:cursor-default disabled:opacity-50 disabled:active:scale-100 aria-disabled:opacity-50'
const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const QUIET =
  'rounded-sm px-2 text-brand-ink underline-offset-4 hover:underline'
const SECONDARY =
  'rounded-md border-(length:--border-width-stroke) border-line-strong bg-raised text-fg hover:border-fg'
/** The focus ring over the hero's picture: ink, since the velvet is lost on a dark still. */
export const HERO_FOCUS =
  'outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-fg'

const BLOCK =
  'flex w-full min-w-0 cursor-pointer text-left font-ui text-fg focus-visible:outline-2 focus-visible:outline-brand-ink'

/** The boxes that hold more than words (#3193): they take no size, and what is inside sets the text's. */
const BLOCKS: Record<BlockVariant, string> = {
  // A number or a ring in its box, chosen (`aria-pressed`) or open (`aria-expanded`).
  card: cx(
    BLOCK,
    'rounded-md border-(length:--border-width-stroke) border-line bg-raised hover:border-line-strong focus-visible:outline-offset-2',
    'aria-expanded:border-brand aria-expanded:bg-brand-tint',
    'aria-pressed:border-brand aria-pressed:bg-brand-tint aria-pressed:font-bold aria-pressed:hover:border-brand',
  ),
  // A line of a list that opens.
  row: cx(
    BLOCK,
    'min-h-14 items-center gap-3 rounded-sm py-2 hover:bg-sunken focus-visible:-outline-offset-2',
  ),
  // A picture, whole.
  cover: cx(BLOCK, 'rounded-md focus-visible:outline-offset-2'),
}

const isBlock = (variant: ButtonVariant): variant is BlockVariant =>
  Object.hasOwn(BLOCKS, variant)

const VARIANTS: Record<Exclude<ButtonVariant, BlockVariant>, string> = {
  // Disabled, the velvet goes: a faded velvet read as a light velvet, the
  // chosen look, so the action that cannot run yet is neutral (#1350).
  primary:
    'rounded-md bg-brand text-on-brand hover:brightness-110 disabled:bg-sunken disabled:text-fg-2 disabled:hover:brightness-100',
  secondary: SECONDARY,
  quiet: cx(QUIET, 'min-h-11'),
  // The quiet one in neutral ink, for what asks for care and is not a
  // choice of hers, which the velvet would say (#1366).
  neutral:
    'min-h-11 rounded-sm px-2 text-fg-2 underline-offset-4 hover:text-fg hover:underline',
  danger:
    'rounded-md border-(length:--border-width-stroke) border-error bg-raised text-error hover:bg-sunken',
  // The quiet one that opens a removal (Apagar), before its confirm.
  remove: cx(QUIET, 'min-h-11 text-error'),
  // The secondary that stays pressed (`aria-pressed`). One an import keeps
  // so cannot be pressed, and is true all the same: never faded.
  choice: cx(
    SECONDARY,
    CHOSEN_PRESSED,
    'aria-pressed:aria-disabled:opacity-100',
  ),
  // A row of the title page's ⋯: the words from the left edge.
  menu: 'w-full justify-start gap-3 rounded-sm px-3 text-left text-fg hover:bg-sunken',
}

type SeatSize = 'seat' | 'seat-dense'

const SIZES: Record<Exclude<ButtonSize, SeatSize>, string> = {
  md: 'min-h-control px-4 text-control-m',
  lg: 'min-h-control-lg w-full px-5 text-control-m',
  /** Beside others in one row of the phone. */
  compact: 'min-h-control px-3.5 text-control-m',
  /** Only an icon, in the outline. */
  square: 'min-h-control w-control px-0 text-control-m',
  hero: cx('min-h-control px-4 text-control-m', HERO_FOCUS),
}

// A filter's chip, the seat of the room: its corners are the seat's, and its colours the state's, so it takes no variant.
const SEAT =
  'inline-flex min-h-control min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-t-seat-top rounded-b-seat-bottom border-(length:--border-width-stroke) font-ui text-control-s no-underline transition-[background-color,border-color,color] duration-(--duration-state) ease-(--ease-house) select-none'

function seatState({ selected, excluded }: SeatState) {
  if (excluded) return 'border-excluded bg-excluded text-on-excluded'
  return selected
    ? 'border-brand bg-brand-tint font-bold text-fg'
    : 'border-line-strong bg-raised text-fg hover:border-fg'
}

/** Assistir and her marks under a title (#2948): the phone's whole column,
 * with more space on wide desktops. */
export const HEAD_COLUMN = 'w-full min-[560px]:max-w-88 min-[1200px]:max-w-128'

/** A page's `lg` action from 900px (#1360): the phone's full width, capped
 * at the content's 320px on a wide page, never a 1000px velvet bar. */
export const PAGE_ACTION = 'min-[900px]:max-w-80'

/** A seat's state, as the app's `Button` takes it (`packages/finder/ui/button.tsx`). */
export type SeatState = { selected?: boolean; excluded?: boolean }

/** The classes of a button, for a link that looks like one. */
export function buttonClass({
  variant = 'primary',
  size = 'md',
  selected,
  excluded,
  className,
}: {
  variant?: ButtonVariant
  size?: ButtonSize
  className?: string
} & SeatState = {}) {
  if (size === 'seat' || size === 'seat-dense')
    return cx(
      SEAT,
      size === 'seat' ? 'px-3' : 'min-w-0 px-2',
      FOCUS,
      seatState({ selected, excluded }),
      className,
    )
  if (isBlock(variant)) return cx(BLOCKS[variant], className)
  return cx(BASE, FOCUS, SIZES[size], VARIANTS[variant], className)
}

/** The padding of `MARK_PILL` (`option.tsx`) for a button that says its
 * state in `aria-pressed`. */
export const PRESSED_PILL = 'px-5.5 aria-pressed:pr-2.5 aria-pressed:pl-2.25'

const OPTION = `rounded-md border-(length:--border-width-stroke) border-line-strong bg-raised px-3.5 text-fg hover:border-fg aria-pressed:border-2 ${CHOSEN_PRESSED}`

// Form controls and links share the button base. Their secondary action can also stay pressed, or commit a change in
// a nested form.
const variants = cva(cx(BASE, 'min-h-control gap-2 text-control-m'), {
  variants: {
    variant: {
      primary: cx(VARIANTS.primary, 'px-3.5'),
      big: cx(VARIANTS.primary, 'min-h-13 w-full px-5.5'),
      option: OPTION,
      // The option that shows its ✓ while pressed, the same width either way.
      toggle: cx(OPTION, 'gap-2', PRESSED_PILL),
      // A choice that is a button (a Programa, a time): the pill of a Clima's option, marked the same way (#1166),
      // with the room of its ✓ kept. The option button has the `md` corner (#1213); this one keeps the pill, as the
      // Climas beside it.
      pill: cx(
        OPTION,
        'gap-2 rounded-full',
        PRESSED_PILL,
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
      ),
      // An option of more than one line, from the left edge.
      row: cx(OPTION, 'flex-col items-start py-2 text-left'),
      // The step a form exists for when the screen's one velvet is taken
      // or too loud (#330: "Gravar" of an edit, "Tirar de vez"): the
      // secondary in bold. Never the pressed look, which says chosen:
      // under a marked group option, it read as one more choice (#347).
      commit:
        'rounded-md border-(length:--border-width-stroke) border-line-strong bg-raised px-3.5 text-control-m font-bold text-fg hover:border-fg',
      link: 'justify-start px-0 text-control-s text-fg-2 underline underline-offset-3 active:scale-100',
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

export const FIELD = `min-h-control py-[9px] ${FIELD_BOX}`

// One row of a small menu in the design system (#992): 44px tall at least, the words from the left edge, a long one
// wrapping, the whole width a target; the menu sits on the raised tone with a 1px line (`MENU_PANEL`).

const ROW =
  'flex min-h-11 w-full cursor-pointer items-center justify-start text-left font-ui no-underline'

export const MENU_ROW = `${ROW} gap-3 rounded-sm px-3 py-2 text-control-m text-fg transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink`

/** An action of a card's sheet (`card-menu.tsx`), as wide as the marks over
 * it and as the app's (#2947). */
export const CARD_ACTION = buttonClass({
  variant: 'secondary',
  className: 'min-h-12 w-full',
})

/** The Session menu fits its longer actions on the same 44px target. */
export const COMPACT_MENU_ROW = `${ROW} gap-2.5 rounded-sm px-2.5 py-1.5 text-control-s text-fg hover:bg-sunken`

/** The ⋯ that opens a page's or a row's other actions, one look everywhere (#2990): the bare dots in a 44px circle,
 * lit under the pointer. */
export const MENU_DOTS =
  'relative z-10 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-2 transition-colors duration-(--duration-state) hover:bg-sunken hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-ink'

export const MENU_PANEL = 'rounded-md border border-line bg-raised p-1 font-ui'

/** The name of a group of rows, over them. */
export const MENU_LABEL = 'px-3 pt-2 pb-1 text-overline text-fg-2 uppercase'

const CHIPS =
  '-mx-gutter -my-1 flex gap-2 overflow-x-auto px-gutter py-1 *:shrink-0'

/** One line of chips that scrolls sideways at every width: the years, which
 * may be dozens. */
export const CHIP_STRIP = cx(CHIPS, 'scrollbar-pointer')

/** One line of chips: it scrolls sideways on the phone, to the screen's
 * edges, and wraps from 900px. */
export const CHIP_LINE = cx(
  CHIPS,
  '[scrollbar-width:none]',
  'min-[900px]:mx-0 min-[900px]:flex-wrap min-[900px]:overflow-visible min-[900px]:px-0',
)
