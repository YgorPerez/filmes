// The frame of a finder story (#2722, ADR 0008): the phone's dark room as
// the app opens it (`index.tsx`), with uniwind's stylesheet and the APK's
// faces. Both apply while the story is open and stop with it, so the web
// stories that Storybook shows after it keep the site's own.
import { useLayoutEffect, type ReactNode } from 'react'
import { useWindowDimensions, View } from 'react-native'
import room from './story.css?inline'
import regular from '../../frontend/src/fonts/archivo-latin-500.ttf?url'
import strong from '../../frontend/src/fonts/archivo-latin-650.ttf?url'
import title from '../../frontend/src/fonts/archivo-condensed-latin-800.ttf?url'
import { closeAnnouncement, openAnnouncement } from './announce'
import { Palette } from './palette'
import { closeQuestion } from './question'
import { Questions } from './questions'
import type { Insets } from './viewport'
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

/** The sheet, in the page from the first story on and on only while one is
 * open. uniwind indexes a sheet's rules a moment after it enters the page,
 * and a field reads its colour (`accent-fg-2`) from that index as it first
 * renders: a sheet that came and went with each story would be read before
 * it was indexed. Its `media` turns it on and off instead. */
const sheet = document.createElement('style')
sheet.dataset.finder = 'story'
sheet.media = 'not all'
sheet.textContent = faces + '\n' + room
document.head.append(sheet)

let open = 0

function show() {
  open++
  sheet.media = 'all'
  return () => {
    if (--open === 0) sheet.media = 'not all'
    // The app has one question for every screen: one a story leaves open
    // would open over the next and hold its focus (#3274).
    closeQuestion()
    // So has it one announcement, which would hold the TV's focus (#4230).
    const said = openAnnouncement()
    if (said) closeAnnouncement(said)
  }
}

export function StoryFrame({
  children,
  light = false,
  insets,
  stage,
}: {
  children: ReactNode
  light?: boolean
  /** The system bars; a story with some shows a page with the tab bar. */
  insets?: Insets
  /** The page reaches under them, as the vote does. */
  stage?: boolean
}) {
  const { height } = useWindowDimensions()
  useLayoutEffect(show, [])
  return (
    <View style={{ minHeight: height }}>
      <ViewportRoot insets={insets}>
        <Palette dark={!light} tabBar={!!insets} stage={stage}>
          {children}
          <Questions />
        </Palette>
      </ViewportRoot>
    </View>
  )
}
