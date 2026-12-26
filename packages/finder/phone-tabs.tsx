import type { ComponentProps, ReactNode } from 'react'
import { View } from 'react-native'
import { avatarImage } from './avatars'
import { Navigation } from './cinema'
import type { LaunchShell } from './launch-shell'
import { deviceDestinations } from './navigation'

type Items = ComponentProps<typeof Navigation>['items']

const nowhere = () => undefined

/** The tabs of a launch that only expects her shell, as it comes: Amigos
 * needs the site to say who she is. */
export const launchTabs = (
  { face }: LaunchShell,
  online: boolean,
  origin: string,
): Items =>
  deviceDestinations({
    television: false,
    person: 'her',
    account: online ? 'her' : undefined,
  }).map(({ id, label, icon }) => ({
    id,
    name: label,
    icon,
    go: nowhere,
    image:
      id === 'you' ? avatarImage(face?.avatar?.id, 'png', origin) : undefined,
  }))

/** The phone's tab bar, with `children` over it. While `still` it only takes
 * its place: no tap and no reader reaches it. The box is the same before and
 * after, so its icons are not drawn again. */
export function PhoneTabs({
  still,
  current,
  items,
  children,
}: {
  still: boolean
  current: string
  items: Items
  children?: ReactNode
}) {
  return (
    <View
      style={{ pointerEvents: still ? 'none' : 'auto' }}
      importantForAccessibility={still ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={still}
    >
      {children}
      <Navigation current={current} items={items} still={still} />
    </View>
  )
}
