import { faceLabel, menuTitle } from '@filmes/finder/profile-menu'
import type { ProfileChange } from '@filmes/finder/profile-menu-words'
import { useState, type ReactNode } from 'react'
import { Avatar } from './avatar'
import { HERO_FOCUS } from './button-class'
import { cx } from './cx'
import { Icon } from './icons'
import { onDemand } from './on-demand'
import { Popover } from './popover'
import { Sheet } from './sheet'

// Her face in the bar, and the menu it opens (#3674, spec #3671): the faces of the Casa, a PIN typed right there, a
// group, and the rows of the page around it. From 900px it is a popover under the face; below, a sheet. This half is
// what every page carries: the faces and the PIN (`profile-menu-panel.tsx`), the popover and the sheet load on the
// first press.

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

const panel = onDemand(
  async () => (await import('./profile-menu-panel')).ProfileMenuPanel,
)

const isWide = () => window.matchMedia('(min-width: 900px)').matches

/** The face in use as the bar draws it: up to three of a group; a person's
 * outline before anyone is chosen. */
function BarFaces({ viewers }: { viewers: readonly ProfileFace[] }) {
  if (!viewers.length) return <Icon name="you" />
  return (
    <span className="flex -space-x-1.5">
      {viewers.slice(0, 3).map((viewer) => (
        <Avatar key={viewer.person} bar person={personOf(viewer)} />
      ))}
    </span>
  )
}

/** What the Avatar asks of a profile. */
export const personOf = ({ name, avatar }: ProfileFace) => ({
  name,
  initial: avatar?.initial ?? name.slice(0, 1),
  color: avatar?.color ?? 1,
  ...(avatar?.id && { id: avatar.id }),
})

export function ProfileMenu(props: ProfileMenuProps) {
  const [sheet, setSheet] = useState(false)
  const closeSheet = () => setSheet(false)
  const viewers = props.households
    .flatMap(({ faces }) => faces)
    .filter(({ current }) => current)
  const title = menuTitle(viewers)
  const draw = (close: () => void, focus: boolean) =>
    panel.draw(panel.isLoaded(), { ...props, close, focus }, null)
  return (
    <>
      <Popover
        label={faceLabel(viewers)}
        title={title}
        align="end"
        triggerClassName={cx(
          'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-full px-1.5 text-fg hover:bg-sunken',
          HERO_FOCUS,
        )}
        trigger={
          <>
            <BarFaces viewers={viewers} />
            <Icon name="chevronDown" size={16} className="text-fg-2" />
          </>
        }
        popupClassName="w-72 p-3"
        instead={() => {
          const narrow = !isWide()
          void panel.preload()
          setSheet(narrow)
          return narrow
        }}
      >
        {(close) => draw(close, true)}
      </Popover>
      <Sheet open={sheet} onClose={closeSheet} title={title}>
        {draw(closeSheet, false)}
      </Sheet>
    </>
  )
}
