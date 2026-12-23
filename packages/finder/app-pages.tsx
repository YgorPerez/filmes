// Which file draws each screen.
import { type ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice } from './access'
import { device } from './app-device'
import { pageOf, layoutOf, type ShelfScreen, type Screen } from './app-screens'
import { Brand, body } from './cinema'
import { devicePage } from './device-screen'
import { downloadsPage, unlockPage, libraryPage } from './downloads-screen'
import { errorPage } from './error-screen'
import { explorePage } from './explore-screen'
import { editsFilters, filterPage } from './filter-route'
import { homePage } from './home-screen'
import { loginPage, pairPage } from './login-screen'
import { accountsPage, administrationPage } from './manage-screens'
import { type PageFrame } from './page-frame'
import { PageSkeleton } from './page-skeleton'
import { profilesPage } from './profiles-screen'
import { sessionsPage, sessionPage } from './session-pages'
import { titlePage } from './title-screen'
import { socialPage, importPage, sitePage } from './tv-you-screens'
import { type App } from './use-app'
import { focusRoom, PageFrameContext } from './use-landing'
import { youPage, personalPage } from './you-screen'

/** Her pages, one for each kind of screen (#2755). */
type Views = {
  [K in Screen['kind']]: (
    app: App,
    screen: Extract<Screen, { kind: K }>,
    frame: PageFrame,
  ) => ReactNode
}

/** Her pages (#2755), one for each kind of screen: the route she is on draws
 * the one it keeps. They are functions, not components, so what they read
 * outside React (the last shelf, her kept Sessões) is read on every draw. */
const views: Views = {
  start: (app, screen) => (
    <PageSkeleton shape={screen.shape} poster={app.cardWidth} />
  ),
  login: loginPage,
  pair: pairPage,
  profiles: profilesPage,
  error: errorPage,
  shelf: shelfPage,
  menu: youPage,
  you: personalPage,
  friends: personalPage,
  social: socialPage,
  import: importPage,
  site: sitePage,
  device: devicePage,
  accounts: accountsPage,
  administration: administrationPage,
  sessions: sessionsPage,
  session: sessionPage,
  downloads: downloadsPage,
  unlock: unlockPage,
  library: libraryPage,
}

/** The shelf screen's pages: the filters, a title, Explorar or Início. */
function shelfPage(app: App, screen: ShelfScreen, frame: PageFrame) {
  const { film, search } = screen
  if (editsFilters(search)) return filterPage(app, screen, search)
  if (film) return titlePage(app, screen, film, frame)
  if (search) return explorePage(app, screen, search)
  return homePage(app, screen, frame)
}

const show = (app: App, screen: Screen, frame: PageFrame) =>
  (
    views[screen.kind] as (
      app: App,
      screen: Screen,
      frame: PageFrame,
    ) => ReactNode
  )(app, screen, frame)
/** A page in its frame (#2755), drawn by the route that keeps it: it
 * scrolls on its own, as Início and the TV's Buscar scroll their rows. */
export function framed(app: App, screen: Screen, frame: PageFrame) {
  const { gutter, narrowPadding, phone, goHome } = app
  const page = pageOf(screen)
  const layout = layoutOf(screen)
  const compact = !['shelf', 'search', 'film'].includes(layout)
  // The filters keep their foot under what scrolls (#2770).
  if (
    page === 'shelf' ||
    page === 'filters' ||
    (device.television &&
      page === 'search' &&
      screen.kind === 'shelf' &&
      !screen.search?.filters)
  )
    return show(app, screen, frame)
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      ref={frame.attach}
      onScroll={frame.scrolled}
      key={device.television ? page : screen.kind}
      fadingEdgeLength={focusRoom}
      className="bg-canvas"
      contentContainerStyle={{
        paddingHorizontal: compact
          ? narrowPadding(device.television ? 680 : 560)
          : layout === 'film'
            ? narrowPadding(device.television ? 940 : 680)
            : gutter,
        flexGrow: 1,
        // Only the pages before her shell stand in the middle; the others
        // start at the top, so their titles never jump between them.
        justifyContent: ['login', 'pair'].includes(layout)
          ? 'center'
          : 'flex-start',
        paddingVertical: device.television ? 30 : 24,
        gap: 18,
      }}
    >
      {!phone && (
        <Brand onHome={screen.kind === 'shelf' ? goHome : undefined} />
      )}
      <View key={page} style={{ gap: 16 }}>
        <PageFrameContext value={frame}>
          {show(app, screen, frame)}
        </PageFrameContext>
        {['device', 'login', 'pair', 'error'].includes(screen.kind) && (
          <Choice quiet onPress={() => device.updates(true)}>
            <Text className={body}>Versões e atualizações</Text>
          </Choice>
        )}
      </View>
    </ScrollView>
  )
}
