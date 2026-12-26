import { faceLabel, menuTitle } from '@filmes/finder/profile-menu'
import { useState } from 'react'
import { HERO_FOCUS } from './button-class'
import { cx } from './cx'
import { Icon } from './icons'
import { onDemand, useOnceOpen } from './on-demand'
import { Popover } from './popover'
import type { ProfileFace, ProfileMenuProps } from './profile-menu-props'
import { WatcherFace } from './watcher-face'

// Her face in the bar, and the menu it opens (#3674, spec #3671): the faces of the Casa, a PIN typed right there, a
// group, and the rows of the page around it. From 900px it is a popover under the face; below, a sheet. This half is
// what every page carries: the faces and the PIN (`profile-menu-panel.tsx`), the popover and the sheet load on the
// first press.

const panel = onDemand(
  async () => (await import('./profile-menu-panel')).ProfileMenuPanel,
)
const sheet = onDemand(
  async () => (await import('./profile-menu-panel')).ProfileMenuSheet,
)

const isWide = () => window.matchMedia('(min-width: 900px)').matches

/** The face in use as the bar draws it: up to three of a group; a person's
 * outline before anyone is chosen. */
function BarFaces({ viewers }: { viewers: readonly ProfileFace[] }) {
  if (!viewers.length) return <Icon name="you" />
  return (
    <span className="flex -space-x-1.5">
      {viewers.slice(0, 3).map((viewer) => (
        <WatcherFace key={viewer.person} bar face={viewer} />
      ))}
    </span>
  )
}

export function ProfileMenu(props: ProfileMenuProps) {
  const [open, setOpen] = useState(false)
  // The sheet stays while closed: each opening starts on the faces again.
  const [visit, setVisit] = useState(0)
  const drawn = useOnceOpen(sheet, open)
  const viewers = props.households
    .flatMap(({ faces }) => faces)
    .filter(({ current }) => current)
  const title = menuTitle(viewers)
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
          setOpen(narrow)
          if (narrow) setVisit(visit + 1)
          return narrow
        }}
      >
        {(close) =>
          panel.draw(panel.isLoaded(), { ...props, close, focus: true }, null)
        }
      </Popover>
      {drawn &&
        sheet.draw(
          drawn === 'now',
          { ...props, open, visit, title, close: () => setOpen(false) },
          null,
        )}
    </>
  )
}
