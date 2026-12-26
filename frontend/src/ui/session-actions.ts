import {
  buttonClass,
  CHOSEN_PRESSED,
  PRESSED_PILL,
  type ButtonSize,
  type ButtonVariant,
} from './ds/button-class'
import { cx } from './ds/cx'

// The Hoje screens' buttons in the Sala de cinema (#991, DESIGN.md
// Buttons), under the names the screens already used: `primary` and `big`
// are the screen's one velvet button (`big` the whole width, 52px);
// `option` is every other action, secondary, and reads as chosen when
// pressed (`aria-pressed`: the one chosen look of `ds/chosen.ts`, the
// velvet outline on the light velvet, in bold, #1215, #1350; never only the colour, since the screen reader
// hears "pressionado"); `commit` is the
// decisive step of a form when the velvet is taken, the secondary in bold;
// `link` is the quiet one, with no inline padding, so its words line up
// with the column's edge on their own row (#1462). A `className` passed in replaces the classes it
// conflicts with.

export type SessionButtonVariant =
  | 'primary'
  | 'big'
  | 'option'
  | 'commit'
  | 'link'
  | 'toggle'
  | 'toggle-compact'
  | 'toggle-subtle'
  | 'opener'
  | 'send'
  | 'skip'
  | 'tool'

const PRESSED_OPTION = `aria-pressed:border-2 ${CHOSEN_PRESSED}`

/** The room's button each name stands for, and what it adds. */
const LOOKS: Record<
  SessionButtonVariant,
  { variant?: ButtonVariant; size?: ButtonSize; adds?: string }
> = {
  primary: {},
  big: { size: 'lg' },
  option: {
    variant: 'secondary',
    adds: PRESSED_OPTION,
  },
  commit: { variant: 'secondary', adds: 'font-bold' },
  link: { variant: 'quiet', adds: 'justify-start px-0' },
  // An option with its ✓ before the word, the same width pressed or not.
  toggle: {
    variant: 'secondary',
    adds: cx(PRESSED_OPTION, 'gap-2', PRESSED_PILL),
  },
  // The Trocar and Já vi row's tighter pill: 16px a side, and pressed 8px a side around the smaller ✓ and its gap, so
  // the ✓ and the word never touch the outline (#272, #277, #1093, #1238).
  'toggle-compact': {
    variant: 'secondary',
    adds: cx(PRESSED_OPTION, 'gap-0.5 px-4 aria-pressed:px-2'),
  },
  // The same on a card: no fill, small words.
  'toggle-subtle': {
    variant: 'secondary',
    adds: cx(
      PRESSED_OPTION,
      'gap-0.5 border-line bg-transparent px-4 text-control-s aria-pressed:px-2',
    ),
  },
  // "Já vi ▾" (#1409): chosen by `data-chosen`, since it opens a sheet and is not pressed.
  opener: {
    variant: 'secondary',
    adds: 'gap-1.5 border-line bg-transparent px-3.5 text-control-s data-chosen:border-brand data-chosen:bg-brand-tint data-chosen:font-bold data-chosen:text-fg',
  },
  // The Cartaz's Enviar: outlined and at full ink while there is nothing to send.
  send: {
    adds: 'disabled:border-(length:--border-width-stroke) disabled:border-line-strong disabled:bg-sunken disabled:text-fg-2 disabled:opacity-100',
  },
  // The quiet one beside other words, not on its own row.
  skip: { variant: 'quiet', adds: 'justify-start px-2' },
  // The vote's bar: quiet, in ink, with its icon.
  tool: { variant: 'quiet', adds: 'justify-start gap-1.5 px-2 text-fg' },
}

/** The `Button` props of a name, for `SessionButton`. */
export function sessionLook(
  name: SessionButtonVariant = 'primary',
  className?: string,
) {
  const { adds, ...look } = LOOKS[name]
  return { ...look, className: cx('disabled:opacity-60', adds, className) }
}

/** Its classes, for a link that looks like one. */
export function buttonVariants({
  variant,
  className,
}: { variant?: SessionButtonVariant; className?: string } = {}) {
  return buttonClass(sessionLook(variant, className))
}
