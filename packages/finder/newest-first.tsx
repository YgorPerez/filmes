import { type ReactNode, useEffect, useState } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { HomeOpening } from './home-opening'
import { Palette } from './palette'
// Asks the site for a signed update when the app comes back (#2757).
import { pagesMayOpen } from './update-check'
import { ViewportRoot } from './viewport-root'

/** Início on its way, as the app opens. */
function Opening() {
  return (
    <Palette dark>
      <HomeOpening />
    </Palette>
  )
}

/** Her pages, once the app runs the newest JavaScript its APK takes (#3328).
 * They do not open before: a link, a QR or the return from her sign-in is
 * still there for the pages of the restarted app. */
export function NewestFirst({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  const [open, setOpen] = useState(!pagesMayOpen)
  useEffect(() => void pagesMayOpen?.then(() => setOpen(true)), [])
  if (open) return children
  return (
    <ViewportRoot insets={insets}>
      <Opening />
    </ViewportRoot>
  )
}
