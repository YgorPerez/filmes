import { requireNativeModule, requireNativeView } from 'expo'
import type { ComponentType } from 'react'
import type { NativeModules, ViewProps } from 'react-native'

// The app's native operations (#2754): FinderDeviceModule in
// modules/finder-device, on the Expo Modules API. Each screen states the part
// it calls, as it did with React Native's NativeModules.
export const FinderDevice: (typeof NativeModules)[string] =
  requireNativeModule('FinderDevice')

/** The hero's trailer (#2971): a web view that takes no focus and no touch
 * (`TrailerView.kt`). It shows `page` and tells what the player there said. */
export const TrailerView: ComponentType<
  ViewProps & {
    page: string
    /** The player's sound; it starts muted. */
    sound: boolean
    onSaid: (event: { nativeEvent: { message: string } }) => void
  }
> = requireNativeView('FinderDevice')
