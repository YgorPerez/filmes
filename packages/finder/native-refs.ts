import type { ComponentRef } from 'react'
import type { ScrollView, TVFocusGuideView, View } from 'react-native'

// React Native 0.88 types View and ScrollView as function components (#2754):
// their instances are these. react-native-tvos adds requestTVFocus to a
// View's at runtime (Libraries/Components/View/View.js).
export type ViewNode = ComponentRef<typeof View> & { requestTVFocus(): void }
/** A `TVFocusGuideView`'s: where the remote goes as it comes in. */
export type FocusGuide = ComponentRef<typeof TVFocusGuideView>
export type ScrollNode = ComponentRef<typeof ScrollView>
