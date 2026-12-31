import { requireNativeModule, requireNativeView } from 'expo'
import type { ComponentType, Ref } from 'react'
import type { NativeModules, ViewProps } from 'react-native'

// The app's native operations (#2754): FinderDeviceModule in
// modules/finder-device, on the Expo Modules API. Each screen states the part
// it calls, as it did with React Native's NativeModules.
export const FinderDevice: (typeof NativeModules)[string] =
  requireNativeModule('FinderDevice')

/** What a video on the TV is told (#4521), in the words of YouTube's script. */
export type TrailerPlayer = { tell(order: string): Promise<void> }

/** YouTube's player on the TV, for the hero's trailer (#2971) and a video she
 * opened (#4521): a web view that takes no focus and no touch
 * (`TrailerView.kt`). It shows `page` and tells what the player there said. */
export const TrailerView: ComponentType<
  ViewProps & {
    page: string
    /** The player's sound; it starts muted. */
    sound: boolean
    /** The TV's screen saver waits. */
    awake?: boolean
    /** It ends as she leaves the app: React takes no view away behind another. */
    endsAway?: boolean
    ref?: Ref<TrailerPlayer>
    onSaid: (event: { nativeEvent: { message: string } }) => void
  }
> = requireNativeView('FinderDevice')
