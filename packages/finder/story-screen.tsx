// A screen story's page (#2723, spec #2709 D15): the page in the frame the
// app gives it (`framed` in `app-pages.tsx`), inside her shell when the page has
// a tab: the phone's bar under it, the TV's rail beside it. The tabs press
// nothing; the story shows where she is.
import { useState, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { Brand, Navigation } from './cinema'
import { pageFrame } from './page-frame'
import { PageFrameContext } from './use-landing'
import { deviceDestinations, type Destination } from './navigation'
import { pageRoom, pageWidth, RAIL_WIDTH, type PageLayout } from './viewport'
import { useInsets, useViewport } from './viewport-root'

const press = () => undefined

export function ScreenFrame({
  television,
  tab,
  layout = 'compact',
  center = false,
  scrolls = true,
  bar,
  children,
}: {
  television: boolean
  /** Her tab, for a page in her shell; none for one outside it. */
  tab?: Destination | 'search'
  layout?: PageLayout
  /** Entrar and Parear stand in the middle, as `framed` centres them. */
  center?: boolean
  /** False for a page that scrolls on its own (Início, the filters, a title). */
  scrolls?: boolean
  /** Over the phone's tabs: the bar of an open TV (#3037). */
  bar?: ReactNode
  children: ReactNode
}) {
  const { width, height } = useViewport()
  const [frame] = useState(pageFrame)
  const { attach, scrolled } = frame
  const { bottom } = useInsets()
  const items =
    tab &&
    deviceDestinations({ television, person: 'ana', account: 'ana' }).map(
      ({ id, label, icon }) => ({ id, name: label, icon, go: press }),
    )
  const navigation = items && (
    <Navigation
      vertical={television}
      labels={television}
      current={tab}
      items={items}
    />
  )
  const phone = !!tab && !television
  const page = scrolls ? (
    <ScrollView
      ref={attach}
      onScroll={scrolled}
      // Every frame, as Android tells it.
      scrollEventThrottle={16}
      className="bg-canvas"
      contentContainerStyle={{
        ...pageRoom(pageWidth(width, television && !!tab), television, layout),
        flexGrow: 1,
        justifyContent: center ? 'center' : 'flex-start',
        gap: 18,
      }}
    >
      {!phone && <Brand />}
      <View style={{ gap: 16 }}>
        <PageFrameContext value={frame}>{children}</PageFrameContext>
      </View>
    </ScrollView>
  ) : (
    <PageFrameContext value={frame}>{children}</PageFrameContext>
  )
  return (
    // The tab bar reaches under the gesture bar.
    <View style={{ height: phone ? height + bottom : height }}>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {television && navigation && (
          <View style={{ width: RAIL_WIDTH, justifyContent: 'center' }}>
            {navigation}
          </View>
        )}
        <View style={{ flex: 1 }}>{page}</View>
      </View>
      {phone && bar}
      {!television && navigation}
    </View>
  )
}
