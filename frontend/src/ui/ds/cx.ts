import { extendTailwindMerge } from 'tailwind-merge'

// Class lists merged the Tailwind way for the design system's pieces (#986):
// of two classes that set the same thing, the later one stays, so a caller's
// `className` replaces the piece's. tailwind-merge only knows Tailwind's own
// scales; these are the tokens of `ds/tokens.css`, so it can tell
// `text-title-s` (a size) from `text-fg` (a colour). `cx.test.ts` checks the
// lists against the file.

export const DS_TOKENS = {
  color: [
    'canvas',
    'raised',
    'sunken',
    'lifted',
    'fg',
    'fg-2',
    'line',
    'line-strong',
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
    'swipe-no',
    'on-swipe-no',
    'swipe-yes',
    'on-swipe-yes',
    'swipe-like',
    'on-swipe-like',
    'swipe-dislike',
    'on-swipe-dislike',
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
} as const

const merge = extendTailwindMerge({
  extend: {
    theme: {
      color: [...DS_TOKENS.color],
      text: [...DS_TOKENS.text],
      radius: [...DS_TOKENS.radius],
    },
  },
})

/** The classes, the later of two conflicting ones winning; falsy parts
 * drop out. */
export const cx = (
  ...classes: readonly (string | false | null | undefined)[]
) => merge(...classes.filter((c): c is string => typeof c === 'string'))
