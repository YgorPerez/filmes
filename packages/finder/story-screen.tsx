// A screen story's page (#2723, spec #2709 D15): the page in the frame the
// app gives it (`framed` in `app-pages.tsx`), inside her shell when the page has
// a tab: the phone's bar under it, the TV's menu beside it (`TvShell`). The tabs press
// nothing; the story shows where she is.
import { useState, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { Brand, Navigation } from './cinema'
import { pageFrame } from './page-frame'
import { PageFrameContext } from './use-landing'
import { deviceDestinations, type Destination } from './navigation'
import { TvShell } from './tv-shell'
import { pageRoom, pageWidth, type PageLayout } from './viewport'
import { useInsets, useViewport } from './viewport-root'

const press = () => undefined

const PAGE = {}

export function ScreenFrame({
  television,
  tab,
  layout = 'compact',
  center = false,
  scrolls = true,
  stage = false,
  bar,
  beside = true,
  waits = false,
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
  /** The vote fills the page (#3313), on the phone with no tabs. */
  stage?: boolean
  /** Over the phone's tabs: the bar of an open TV (#3037). */
  bar?: ReactNode
  /** The TV's menu stands beside the page; Início runs under it. */
  beside?: boolean
  /** Something waits in Você, on the TV (#3425). */
  waits?: boolean
  children: ReactNode
}) {
  const { width, height } = useViewport()
  const [frame] = useState(pageFrame)
  const { attach, scrolled } = frame
  const { top, bottom } = useInsets()
  const items =
    tab &&
    deviceDestinations({ television, person: 'ana', account: 'ana' }).map(
      ({ id, label, icon }) => ({
        id,
        name: label,
        icon,
        go: press,
        waits: waits && id === 'you',
      }),
    )
  const navigation = items && (
    <Navigation
      vertical={television}
      labels={television && beside}
      current={tab}
      items={items}
    />
  )
  const page = scrolls ? (
    <ScrollView
      ref={attach}
      onScroll={scrolled}
      // Every frame, as Android tells it.
      scrollEventThrottle={16}
      className="bg-canvas"
      scrollEnabled={!stage}
      contentContainerStyle={{
        ...((television || !stage) &&
          pageRoom(pageWidth(width, television && !!tab), television, layout)),
        ...(stage ? { flex: 1 } : { flexGrow: 1 }),
        justifyContent: center ? 'center' : 'flex-start',
        gap: 18,
      }}
    >
      {!tab && <Brand />}
      <View style={stage ? { flex: 1 } : { gap: 16 }}>
        <PageFrameContext value={frame}>{children}</PageFrameContext>
      </View>
    </ScrollView>
  ) : (
    <PageFrameContext value={frame}>{children}</PageFrameContext>
  )
  return (
    // The tab bar reaches under the gesture bar.
    <View
      style={{
        height:
          television || !(tab || stage)
            ? height
            : height + bottom + (stage ? top : 0),
      }}
    >
      {television ? (
        <TvShell
          path="/"
          screen={PAGE}
          beside={!!tab && beside}
          draw={() => page}
          menu={navigation}
        />
      ) : (
        <View style={{ flex: 1 }}>{page}</View>
      )}
      {tab && !television && !stage && bar}
      {!television && !stage && navigation}
    </View>
  )
}
