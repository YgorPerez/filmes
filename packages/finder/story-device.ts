import { createElement, useEffect, type ComponentProps } from 'react'
import { View, type NativeModules } from 'react-native'
import type { TrailerView as Native } from './device'

// `./device` for a finder story: the browser has no FinderDeviceModule, and
// the `expo` that device.ts reads it through does not build for the web. No
// story calls a native operation, but Sua Conta clears her ZIP as it closes.
export const FinderDevice: (typeof NativeModules)[string] = {
  accountZip: async () => null,
}

/** The hero's trailer without YouTube: a flat picture that says at once
 * that it plays (#2971). */
export function TrailerView({
  style,
  sound,
  onSaid,
}: ComponentProps<typeof Native>) {
  useEffect(() => {
    const message = '{"event":"infoDelivery","info":{"playerState":1}}'
    onSaid({ nativeEvent: { message } })
  }, [onSaid])
  return createElement(View, {
    testID: 'trailer',
    accessibilityLabel: sound ? 'com som' : 'sem som',
    style: [style, { backgroundColor: 'teal' }],
  })
}
