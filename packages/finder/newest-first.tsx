import { type ReactNode, useEffect, useState } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { device } from './app-device'
import { PageSkeleton } from './page-skeleton'
import { Palette } from './palette'
// Asks the site for a signed update when the app comes back (#2757).
import { pagesMayOpen } from './update-check'
import { catalogLayout, pageWidth } from './viewport'
import { useViewport, ViewportRoot } from './viewport-root'

/** Início on its way, as the app opens. */
function Opening() {
  const { width } = useViewport()
  const { cardWidth } = catalogLayout(
    pageWidth(width, false),
    device.television,
  )
  return (
    <Palette dark>
      <PageSkeleton shape="home" poster={cardWidth} tv={device.television} />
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
