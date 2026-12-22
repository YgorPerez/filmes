import type { NativeModules } from 'react-native'

// `./device` for a finder story: the browser has no FinderDeviceModule, and
// the `expo` that device.ts reads it through does not build for the web. No
// story calls a native operation.
export const FinderDevice: (typeof NativeModules)[string] = {}
