import { requireNativeModule } from 'expo'
import type { NativeModules } from 'react-native'

// The app's native operations (#2754): FinderDeviceModule in
// modules/finder-device, on the Expo Modules API. Each screen states the part
// it calls, as it did with React Native's NativeModules.
export const FinderDevice: (typeof NativeModules)[string] =
  requireNativeModule('FinderDevice')
