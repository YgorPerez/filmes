// A screen story's page (#2723, spec #2709 D15): the page in the frame the
// app gives it (`framed` in `app-pages.tsx`), inside her shell when the page has
// a tab: the phone's bar under it, the TV's rail beside it. The tabs press
// nothing; the story shows where she is.
import type { ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { Brand, Navigation } from './cinema'
import { deviceDestinations, type Destination } from './navigation'
import { catalogLayout, pageWidth, RAIL_WIDTH } from './viewport'
import { useInsets, useViewport } from './viewport-root'

/** The width a page takes in `framed`: a short form, the title page, or
 * the catalog's full width. */
type Layout = 'compact' | 'film' | 'wide'

const press = () => undefined

export function ScreenFrame({
  television,
  tab,
  layout = 'compact',
  center = false,
  scrolls = true,
  children,
}: {
  television: boolean
  /** Her tab, for a page in her shell; none for one outside it. */
  tab?: Destination | 'search'
  layout?: Layout
  /** Entrar and Parear stand in the middle, as `framed` centres them. */
  center?: boolean
  /** False for a page that scrolls on its own (Início, the filters). */
  scrolls?: boolean
  children: ReactNode
}) {
  const { width, height } = useViewport()
  const { bottom } = useInsets()
  const { gutter, narrowPadding } = catalogLayout(
    pageWidth(width, television && !!tab),
    television,
  )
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
      className="bg-canvas"
      contentContainerStyle={{
        paddingHorizontal:
          layout === 'compact'
            ? narrowPadding(television ? 680 : 560)
            : layout === 'film'
              ? narrowPadding(television ? 940 : 680)
              : gutter,
        flexGrow: 1,
        justifyContent: center ? 'center' : 'flex-start',
        paddingVertical: television ? 30 : 24,
        gap: 18,
      }}
    >
      {!phone && <Brand />}
      <View style={{ gap: 16 }}>{children}</View>
    </ScrollView>
  ) : (
    children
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
      {!television && navigation}
    </View>
  )
}
