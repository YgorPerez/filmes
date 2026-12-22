// The frame of a finder story (#2722, ADR 0008): the phone's dark room as
// the app opens it (`index.tsx`), with uniwind's stylesheet and the APK's
// faces. Both go in while the story is open and leave with it, so the web
// stories that Storybook shows after it keep the site's own.
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { useWindowDimensions, View } from 'react-native'
import room from './story.css?inline'
import regular from '../../frontend/src/fonts/archivo-latin-500.ttf?url'
import strong from '../../frontend/src/fonts/archivo-latin-650.ttf?url'
import title from '../../frontend/src/fonts/archivo-condensed-latin-800.ttf?url'
import { Palette } from './palette'
import { ViewportRoot } from './viewport-root'

// The APK's names for the faces (`modules/finder-device/android/build.gradle`, ADR 0016).
const FACES = {
  'archivo-regular': regular,
  'archivo-strong': strong,
  'archivo-title': title,
}

const faces = Object.entries(FACES)
  .map(
    ([family, url]) =>
      `@font-face { font-family: '${family}'; src: url('${url}') format('truetype'); }`,
  )
  .join('\n')

export function StoryFrame({ children }: { children: ReactNode }) {
  const { height } = useWindowDimensions()
  // The screen draws once the sheet is in: uniwind reads a class's colour
  // (a field's `accent-fg-2`) from the page's styles as it first renders.
  const [styled, setStyled] = useState(false)
  useLayoutEffect(() => {
    const style = document.createElement('style')
    style.dataset.finder = 'story'
    style.textContent = faces + '\n' + room
    document.head.append(style)
    setStyled(true)
    return () => style.remove()
  }, [])
  return (
    <View style={{ minHeight: height }}>
      <ViewportRoot>
        <Palette dark>{styled && children}</Palette>
      </ViewportRoot>
    </View>
  )
}
