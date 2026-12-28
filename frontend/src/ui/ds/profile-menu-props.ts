import type { ProfileChange } from '@filmes/finder/profile-menu-words'
import type { ReactNode } from 'react'

// What the menu of the face is given (#3674): the half every page carries (`profile-menu.tsx`) and the one the first
// press loads (`profile-menu-panel.tsx`), also drawn in a phone's Você (#3685), both read it.

/** What Query keeps the faces read as; `readAs`: which choice of them. */
export const facesKey = (readAs = 'menu') => ['profile-faces', readAs] as const

/** A profile the menu offers. */
export type MenuFace = {
  person: string
  name: string
  avatar?: { initial: string; color?: number; id?: string }
  /** A child's, by its badge ("Infantil"). */
  child?: unknown
  /** Asked at each change to her. */
  pin?: boolean
  /** The Casa she opens in, by its slug, when the browser is in several. */
  household?: string
  /** Who signed in: only she resets her PIN here (`forgotHref`). */
  own?: boolean
}

/** What of the menu is read on its first press, on the signed-in site
 * (#3678). */
export type MenuRead = Pick<ProfileMenuProps, 'households' | 'inviteHref'>

export type ProfileMenuProps = {
  /** Reads the faces when the menu opens, in place of the ones given. */
  load?: () => Promise<MenuRead>
  /** What it keeps them as, when the browser shows more than one choice of
   * them. */
  readAs?: string
  /** The faces by Casa; only two or more say their names. */
  households: readonly {
    id: string
    name: string
    faces: readonly MenuFace[]
  }[]
  /** Who watches now: one, or the whole group. */
  viewers: readonly MenuFace[]
  /** Opens her profile, with what she typed when she has a PIN. The menu goes
   * where the answer says, and stays on a refusal; a failure is an answer
   * too, never a throw. */
  change: (face: MenuFace, pin?: string) => Promise<ProfileChange>
  /** "Quem vai assistir?", for a PIN that opens nobody: the faces here may
   * be old. */
  pickerHref?: string
  /** Where a group is put together. */
  groupHref?: string
  /** The way to a second face, for whoever is alone in her Casa. */
  inviteHref?: string
  /** Where whoever has no Casa creates one. */
  createHref?: string
  /** "Esqueci o PIN" posts here: Google says who she is. */
  forgotHref?: string
  /** The rows after the faces. */
  children?: ReactNode
}
