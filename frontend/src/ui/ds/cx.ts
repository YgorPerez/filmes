import { extendTailwindMerge } from 'tailwind-merge'

// Class lists merged the Tailwind way: of two classes that set the same thing, the later one stays. A primitive puts
// the caller's `className` last, so `formButtonClass({ className: 'min-h-[64px]' })` replaces the variant's
// `min-h-control` instead of losing to it in the CSS order (#268).
//
// tailwind-merge only knows Tailwind's own scales; these are the room's (`ui/ds/tokens.css`), so it can tell
// `text-control-m` (a size) from `text-on-brand` (a colour). `charts.test.tsx` checks the lists against the file.

export const TOKENS = {
  color: [
    'on-person',
    'person-1',
    'person-2',
    'person-3',
    'person-4',
    'person-5',
    'person-6',
    'classind-l',
    'classind-10',
    'classind-12',
    'classind-14',
    'classind-16',
    'classind-18',
    'on-classind',
    'on-classind-light',
    'swipe-no',
    'on-swipe-no',
    'swipe-yes',
    'on-swipe-yes',
    'swipe-like',
    'on-swipe-like',
    'swipe-dislike',
    'on-swipe-dislike',
    'canvas',
    'raised',
    'sunken',
    'lifted',
    'fg',
    'fg-2',
    'line',
    'line-strong',
    'logo-fold',
    'logo-front',
    'logo-shade',
    'brand',
    'on-brand',
    'brand-ink',
    'brand-tint',
    'mark',
    'on-mark',
    'mark-ink',
    'excluded',
    'on-excluded',
    'error',
    'ok',
    'scrim',
    'subtitle-white',
    'subtitle-yellow',
    'subtitle-cyan',
    'subtitle-green',
    'subtitle-edge',
  ],
  text: [
    'display',
    'title-l',
    'title-m',
    'title-s',
    'body-l',
    'body-m',
    'control-m',
    'control-s',
    'caption',
    'overline',
    'tab-label',
    'display-wide',
    'poster-title',
  ],
  radius: ['xs', 'sm', 'md', 'lg', 'seat-top', 'seat-bottom'],
  spacing: [
    'top-safe',
    'safe-bottom',
    'sheet-foot',
    'gutter',
    'gutter-wide',
    'section',
    'group',
    'control',
    'control-lg',
    'tab-bar',
    'tab-room',
    'toast-lift',
  ],
} as const

const merge = extendTailwindMerge({
  extend: {
    theme: {
      color: [...TOKENS.color],
      text: [...TOKENS.text],
      radius: [...TOKENS.radius],
      spacing: [...TOKENS.spacing],
    },
  },
})

/** The classes, the later of two conflicting ones winning; falsy parts
 * drop out. */
export const cx = (
  ...classes: readonly (string | false | null | undefined)[]
) => merge(...classes.filter((c): c is string => typeof c === 'string'))

/** A `cva` that merges the caller's `className` last, so it replaces the
 * variant's classes it conflicts with. */
export const withMergedClasses =
  <P extends object>(variants: (props?: P) => string) =>
  ({ className, ...props }: P & { className?: string } = {} as P) =>
    cx(variants(props as P), className)
