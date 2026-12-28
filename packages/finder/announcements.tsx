// Draws the announcement there is (#3789, announce.ts) at the foot of the
// screen, over whatever is on. The app's root draws it once.
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { BackHandler, Platform, View } from 'react-native'
import {
  ANNOUNCED_MS,
  closeAnnouncement,
  onAnnouncement,
  openAnnouncement,
  type Announced as Open,
} from './announce'
import type { ViewNode } from './native-refs'
import { focusedSpot } from './question'
import { landFocus } from './tv-focus'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** One of them. The TV's remote starts on its action, and goes back to where
 * it was when it closes, unless she took it elsewhere by then. */
function Announced({ announcement }: { announcement: Open }) {
  const { text, action, back } = announcement
  const button = useRef<ViewNode>(null)
  useEffect(() => {
    const timer = setTimeout(
      () => closeAnnouncement(announcement),
      ANNOUNCED_MS,
    )
    return () => clearTimeout(timer)
  }, [announcement])
  useEffect(() => {
    if (!Platform.isTV || !action) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      closeAnnouncement(announcement)
      return true
    })
    const own = button.current
    return () => {
      listener.remove()
      // One that took its place has the remote, and gives it back itself.
      if (focusedSpot() === own && !openAnnouncement()?.action)
        landFocus(true, back)
    }
  }, [announcement, action, back])
  return (
    <View
      className="absolute inset-x-0 bottom-20 items-center px-4"
      style={{ pointerEvents: 'box-none' }}
    >
      <View className="w-full max-w-[560px] flex-row items-center gap-3 rounded-md border border-line bg-raised p-3">
        <Text
          accessibilityLiveRegion="polite"
          className="flex-1 text-body-m text-fg"
        >
          {text}
        </Text>
        {action && (
          <Button
            ref={button}
            focusable
            hasTVPreferredFocus={Platform.isTV}
            onPress={() => {
              closeAnnouncement(announcement)
              action.press()
            }}
          >
            <Text>{action.label}</Text>
          </Button>
        )}
      </View>
    </View>
  )
}

export function Announcements() {
  const announcement = useSyncExternalStore(
    onAnnouncement,
    openAnnouncement,
    openAnnouncement,
  )
  if (!announcement) return null
  return <Announced key={announcement.id} announcement={announcement} />
}
