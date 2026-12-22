// `react-native` in the Storybook (#2722, ADR 0008): `frontend/.storybook/vite.config.ts`
// sends every finder import of it here, and this file's own import of it to
// uniwind's web components over react-native-web. What follows is what the
// web lacks: the TV's focus guide and the APK's `asset:/` images, which
// the build draws from the site's icons (`frontend/scripts/finder-assets.ts`).
import type { ComponentProps } from 'react'
import { Image as WebImage, View } from 'react-native'

export * from 'react-native'

/** The TV's focus guide: on the web, focus moves by itself. */
export function TVFocusGuideView(props: ComponentProps<typeof View>) {
  return <View {...props} />
}

/** A transparent pixel in place of an `asset:/` image. */
const NOTHING =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

export function Image(props: ComponentProps<typeof WebImage>) {
  const { source } = props
  const packaged =
    typeof source === 'object' &&
    source !== null &&
    'uri' in source &&
    source.uri?.startsWith('asset:/')
  return <WebImage {...props} source={packaged ? { uri: NOTHING } : source} />
}
