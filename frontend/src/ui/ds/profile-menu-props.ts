import type { ProfileChange } from '@filmes/finder/profile-menu-words'
import type { ReactNode } from 'react'

// What the menu of the face is given (#3674): the half every page carries (`profile-menu.tsx`) and the one the first
// press loads (`profile-menu-panel.tsx`) both read it.

/** A profile the menu offers. */
export type ProfileFace = {
  person: string
  name: string
  avatar?: { initial: string; color?: number; id?: string }
  /** A child's, by its badge ("Infantil"). */
  child?: unknown
  /** Asked at each change to her. */
  pin?: boolean
  /** Who watches now: one, or the whole group. */
  current?: boolean
}

export type ProfileMenuProps = {
  /** The faces by Casa; only two or more say their names. */
  households: readonly {
    id: string
    name: string
    faces: readonly ProfileFace[]
  }[]
  /** Opens her profile, with what she typed when she has a PIN. The menu goes
   * where the answer says, and stays on a refusal; a failure is an answer
   * too, never a throw. */
  change: (face: ProfileFace, pin?: string) => Promise<ProfileChange>
  /** Where a group is put together. */
  groupHref?: string
  /** The way to a second face, for whoever is alone in her Casa. */
  inviteHref?: string
  /** The rows after the faces. */
  children?: ReactNode
}
