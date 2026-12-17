/** The Avatar gallery (#1951): our own SVGs in `frontend/src/ui/avatars/`,
 * the flat animals at its root and the portraits under `anime/`. A new
 * Avatar is its file plus one line here; the id is its path without `.svg`,
 * and the person's file keeps that id (`avatar:`). */
export const AVATAR_GROUPS = [
  ['bichos', 'Bichos'],
  ['retratos', 'Retratos'],
] as const

export type AvatarGroup = (typeof AVATAR_GROUPS)[number][0]

export type Avatar = {
  readonly id: string
  readonly group: AvatarGroup
  /** What a screen reader says of it. */
  readonly name: string
}

export const AVATARS: readonly Avatar[] = [
  { id: 'fox', group: 'bichos', name: 'Raposa' },
  { id: 'monkey', group: 'bichos', name: 'Macaco' },
  { id: 'capybara', group: 'bichos', name: 'Capivara' },
  { id: 'anime/amber', group: 'retratos', name: 'Amber' },
]

/** The gallery's Avatar of an id; an id it does not have (one taken out,
 * one only another version knows) reads as none, and she keeps her initial. */
export const avatarOf = (id: string | null | undefined) =>
  id ? AVATARS.find((avatar) => avatar.id === id) : undefined

/** Each group with its Avatars, in the gallery's order. */
export const avatarGroups = () =>
  AVATAR_GROUPS.map(([group, title]) => ({
    group,
    title,
    avatars: AVATARS.filter((avatar) => avatar.group === group),
  }))

/** Where the app serves an Avatar: the SVG for a browser, sharp at any
 * size, and a PNG (`AVATAR_PNG_SIZE` square) for the phone and the TV,
 * whose image view draws no SVG. Null for an id the gallery lacks. */
export function avatarImage(
  id: string | null | undefined,
  format: 'svg' | 'png',
  origin = '',
) {
  const avatar = avatarOf(id)
  return avatar ? `${origin}/avatares/${avatar.id}.${format}` : null
}

/** The PNG's side: 4× the TV picker's largest face, crisp on a 4K screen. */
export const AVATAR_PNG_SIZE = 512
