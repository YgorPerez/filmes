// The class joiner of the React Native Reusables pieces (#2748, ADR 0016):
// clsx, then tailwind-merge taught the site's scale, so a `text-title-s`
// (a size) and a `text-on-brand` (a colour) both survive, and a later
// `rounded-md` replaces an earlier `rounded-full`.
import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'
import { tokens } from './theme.gen.ts'

const merge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: Object.keys(tokens.text) }],
    },
    theme: {
      radius: Object.keys(tokens.radius),
      spacing: Object.keys(tokens.spacing),
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs))
}
