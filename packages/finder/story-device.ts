import {
  createElement,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  type ComponentProps,
} from 'react'
import { View, type NativeModules } from 'react-native'
import type { TrailerView as Native } from './device'
import { QR } from './story-qr'

// `./device` for a finder story: the browser has no FinderDeviceModule, and
// the `expo` that device.ts reads it through does not build for the web. No
// story calls a native operation, but Sua Conta clears her ZIP as it closes and
// the Convite de amizade draws its QR (#3201).
export const FinderDevice: (typeof NativeModules)[string] = {
  tick: () => {},
  accountZip: async () => null,
  // The APK reads the picture's pixels (`FilmLogo.kt`): here its name says it
  // would not read, and one with no answer yet never gets it.
  logo: async (url: string) => {
    if (url === 'unread') return null
    if (url === 'late') return new Promise(() => {})
    const image = new Image()
    image.src = url
    await image.decode()
    const { width, height } = image
    return JSON.stringify({ uri: url, width, height })
  },
  call: async (action: string) => {
    if (action !== 'site-qr') throw new Error('No story answer for ' + action)
    return JSON.stringify({ qr: QR })
  },
}

/** What YouTube says first of a story's video, by its id (#4521): the last
 * of `story-other-videos.ts` never answers. */
function firstWords(page: string) {
  if (page.includes('storyVideo4')) return { event: 'onError', info: 150 }
  if (page.includes('storyVideo5'))
    return { event: 'onError', info: 'no_web_view' }
  if (page.includes('storyVideo6')) return undefined
  return {
    event: 'infoDelivery',
    info: { playerState: 1, currentTime: 0, duration: 95 },
  }
}

/** What it says to an order, as `tv-video.ts` gives them. */
function answer(order: string) {
  const { func, args } = JSON.parse(order) as { func: string; args: unknown[] }
  if (func === 'seekTo') return { currentTime: args[0] }
  return { playerState: func === 'playVideo' ? 1 : 2 }
}

/** YouTube's player without YouTube: a flat picture that says at once that it
 * plays (#2971), and does what a video on the TV is told (#4521). */
export function TrailerView({
  style,
  page,
  sound,
  onSaid,
  ref,
}: ComponentProps<typeof Native>) {
  const say = useEffectEvent((message: object) =>
    onSaid({ nativeEvent: { message: JSON.stringify(message) } }),
  )
  useEffect(() => {
    const first = firstWords(page)
    if (first) say(first)
  }, [page])
  useImperativeHandle(ref, () => ({
    tell: async (order) =>
      onSaid({
        nativeEvent: {
          message: JSON.stringify({
            event: 'infoDelivery',
            info: answer(order),
          }),
        },
      }),
  }))
  return createElement(View, {
    testID: 'trailer',
    accessibilityLabel: sound ? 'com som' : 'sem som',
    style: [style, { backgroundColor: 'teal' }],
  })
}
