// A screen story's page (#2723, spec #2709 D15): the page in the frame the
// app gives it (`framed` in `app-pages.tsx`), inside her shell when the page has
// a tab: the phone's bar under it, the TV's closed menu beside it (`TvShell`). The tabs press
// nothing; the story shows where she is.
import { useState, type ComponentProps, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { Brand, Navigation } from './cinema'
import { pageFrame } from './page-frame'
import { PageFrameContext } from './use-landing'
import { deviceDestinations, type DeviceDestination } from './navigation'
import { PhoneTabs } from './phone-tabs'
import { RailFace, type ProfileMenuSource } from './profile-menu-view'
import { HOUSEHOLD } from './story-household'
import { ORIGIN } from './story-you'
import { TvShell } from './tv-shell'
import { pageRoom, pageWidth, type PageLayout } from './viewport'
import { useInsets, useViewport } from './viewport-root'

const press = () => undefined

const PAGE = {}

/** Ana, alone, whose menu presses nothing. */
export const ANAS: ProfileMenuSource = {
  profiles: () => HOUSEHOLD,
  viewers: HOUSEHOLD.slice(0, 1),
  casa: true,
  unlock: async () => undefined,
  change: press,
  rows: { group: press },
}

/** The TV's menu as the app draws it, her face first (#3673). */
export const TvMenu = ({
  menu = ANAS,
  ...props
}: Pick<ComponentProps<typeof Navigation>, 'current' | 'items'> & {
  menu?: ProfileMenuSource
}) => (
  <Navigation
    vertical
    {...props}
    face={(item) => (
      <RailFace {...item} origin={ORIGIN} viewers={menu.viewers} menu={menu} />
    )}
  />
)

export function ScreenFrame({
  television,
  tab,
  brand = !tab,
  layout = 'compact',
  center = false,
  scrolls = true,
  stage = false,
  bar,
  beside = true,
  waits = false,
  menu = ANAS,
  children,
}: {
  television: boolean
  /** Her tab, for a page in her shell; none for one outside it. */
  tab?: DeviceDestination | 'search'
  /** The logo over a page outside her shell. */
  brand?: boolean
  layout?: PageLayout
  /** Entrar and Parear stand in the middle, as `framed` centres them. */
  center?: boolean
  /** False for a page that scrolls on its own (Início, the filters, a title). */
  scrolls?: boolean
  /** The vote fills the page (#3313), on the phone with no tabs. */
  stage?: boolean
  /** Over the phone's tabs: the bar of an open TV (#3037). */
  bar?: ReactNode
  /** The page starts beside the TV's closed menu; Início runs under it. */
  beside?: boolean
  /** Something waits in Você, on the TV (#3425). */
  waits?: boolean
  /** Who is watching, and the menu of the TV's face, for a story that uses
   * it. */
  menu?: ProfileMenuSource
  children: ReactNode
}) {
  const { width, height } = useViewport()
  const [frame] = useState(pageFrame)
  const { attach, scrolled } = frame
  const { top, bottom } = useInsets()
  const items =
    tab &&
    deviceDestinations(television).map(({ id, label, icon }) => ({
      id,
      name: label,
      icon,
      go: press,
      waits: waits && id === 'you',
    }))
  const navigation =
    items &&
    (television ? (
      <TvMenu current={tab} items={items} menu={menu} />
    ) : (
      <PhoneTabs
        still={false}
        current={tab}
        items={items.map((item) => ({
          ...item,
          faces: item.id === 'you' ? menu.viewers : undefined,
        }))}
        origin={ORIGIN}
      />
    ))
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
      {brand && <Brand />}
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
