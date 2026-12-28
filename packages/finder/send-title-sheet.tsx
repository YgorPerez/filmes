// The list of TVs over the app's pages (#4937), drawn once at the app's root.
import { useSyncExternalStore } from 'react'
import { openWeb } from './app-device'
import { sender } from './app-remote'
import { TV_GUIDE_PATH } from './tv-guide'
import { SendTitleView } from './send-title-view'

export function SendTitle() {
  const step = useSyncExternalStore(sender.subscribe, sender.shown)
  if (!step) return null
  return (
    <SendTitleView
      step={step}
      pick={sender.pick}
      code={sender.code}
      answer={sender.answer}
      guide={() => {
        sender.close()
        openWeb(TV_GUIDE_PATH)
      }}
      close={sender.close}
    />
  )
}
