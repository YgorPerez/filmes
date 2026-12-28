import {
  startTransition,
  useOptimistic,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { View } from 'react-native'
import { Navigation } from './cinema'
import type { LaunchShell } from './launch-shell'
import { deviceDestinations } from './navigation'
import { Faces, type Face } from './profile-menu-view'

type Items = (ComponentProps<typeof Navigation>['items'][number] & {
  /** Whoever is watching, on Você (#3686); empty while it is not known. */
  faces?: readonly Face[]
})[]

const nowhere = () => undefined

/** The tabs while her shell is only expected, at a launch or on the way to
 * another profile, as it comes: every profile has the same ones (#3680). */
export const launchTabs = ({ face }: LaunchShell): Items =>
  deviceDestinations(false).map(({ id, label, icon }) => ({
    id,
    name: label,
    icon,
    go: nowhere,
    faces: id === 'you' ? (face ? [face] : []) : undefined,
  }))

/** The faces in an icon's height: her Avatar, or her initial on her colour. */
function TabFace({
  faces,
  origin,
}: {
  faces: readonly Face[]
  origin: string
}) {
  return (
    <View
      testID="face"
      className="h-6 min-w-6 flex-row items-center justify-center"
    >
      {faces.length ? (
        <Faces
          faces={faces}
          // In a group each one has a rim of 2.
          size={faces.length > 1 ? 20 : 24}
          origin={origin}
          over="-ml-2 border-raised"
        />
      ) : (
        <View className="size-6 rounded-full bg-sunken" />
      )}
    </View>
  )
}

/** The phone's tab bar, with `children` over it. While `still` it only takes
 * its place: no tap and no reader reaches it. The box is the same before and
 * after, so its icons are not drawn again. The tapped tab is lit at once, in a
 * drawing of its own (#4816): it is one state with the page, and waited for the
 * whole of it. */
export function PhoneTabs({
  still,
  current,
  items,
  origin,
  children,
}: {
  still: boolean
  current: string
  items: Items
  /** The app's address, where the Avatars are. */
  origin: string
  children?: ReactNode
}) {
  const [lit, light] = useOptimistic(current)
  return (
    <View
      style={{ pointerEvents: still ? 'none' : 'auto' }}
      importantForAccessibility={still ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={still}
    >
      {children}
      <Navigation
        current={lit}
        items={items.map(({ faces, go, ...item }) => ({
          ...item,
          go: () =>
            startTransition(() => {
              light(item.id ?? item.icon)
              go()
            }),
          picture: faces && <TabFace faces={faces} origin={origin} />,
        }))}
        still={still}
      />
    </View>
  )
}
