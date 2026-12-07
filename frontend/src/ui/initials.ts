/** Up to two initials: the first letter of the first two words. */
export const initialsOf = (name: string) =>
  name
    .split(/[\s+]+/u)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').charAt(0))
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
