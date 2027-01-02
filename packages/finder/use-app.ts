// The app's state (#2755), which decides the page she sees.
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  useColorScheme,
  AppState,
  Linking,
  DeviceEventEmitter,
} from 'react-native'
import {
  unstable_useIsNavigating as useIsNavigating,
  useNavigationContainerRef,
  usePathname,
  useRouter,
  useSegments,
} from 'expo-router'
import {
  approvalQr,
  device,
  drafts,
  network,
  openPlayer,
  startRefused,
  pendingLink,
  pages,
  client,
  liveClient,
  account,
  accountOf,
  liveAccount,
  lastLaunch,
  launchTv,
  home,
  openWeb,
} from './app-device'
import { ACTIONS, latestActions, pageParts } from './app-parts'
import { claimRemote, useTitlesFromPhones } from './app-remote'
import {
  facetScreen,
  nameScreen,
  type NameScreen,
  type FacetScreen,
  pageOf,
  type ProfilesHome,
  type ShelfScreen,
  type Shortcut,
  type Menu,
  type Screen,
  type ScreenLoader,
  type HouseholdScreen,
  nextVisit,
} from './app-screens'
import {
  ownSessions,
  sessionAccess,
  signedOut,
  lastShelves,
  shelfFor,
  lastShelfMemory,
  newerHome,
} from './app-shelves'
import {
  showFromTv,
  showViewing,
  statedShelves,
  stoppedOn,
  withShelf,
} from './app-viewing'
import { backStep, leavesWithCasa } from './back'
import { useCardMarks } from './card-marks'
import {
  afterViewing,
  updateLibrary,
  type DownloadEvent,
  pairingWatch,
  type PhonePlayback,
  type Profile,
  screenNavigation,
} from './client'
import { usePredictionRetry, type Filters } from './discovery'
import { exploreSearch } from './explore-search'
import { launchPhoneViewing, listenHandoff, type readHandoff } from './handoff'
import { returnToShelf, shelfRows } from './home'
import { homePlace } from './home-place'
import { listenLinks } from './incoming-link'
import { useHouseholdLink } from './household-link-screen'
import { useInvitation } from './invitation-screen'
import {
  screenTab,
  shellChrome,
  freshScreen,
  predictionOrder,
  pageOpening,
  homeReturn,
  type Tab,
} from './loading'
import { deviceDestinations } from './navigation'
import { landShown, toTop } from './page-frame'
import { useKeptPosterSize } from './poster-grid'
import { usePlaybackTerms } from './playback-terms-screen'
import { readQr } from './read-qr'
import { toast } from './toast'
import { personDraft, similarDraft, type AskDraft } from './request-guide'
import { placePath, screenPath, type Place } from './routes'
import { useArrived, useFollowPage } from './follow-page'
import { casaSessions } from './session-access'
import { beginChange, changeProfile, openedAs } from './profile-change'
import {
  exploreMemory,
  homeMemory,
  pageOwner,
  type ProfileVisit,
  profileReturn,
  withProfile,
} from './tab-pages'
import { nextLaunch } from './launch-shell'
import { FRESH_MS } from './page-cache'
import type { ProfileMenuSource } from './profile-menu-view'
import { filledFilm, type TitlePage } from './title-page'
import { type ProfileSection } from './profile-sections'
import { type Film } from './screens'
import { type MenuRow } from './settings-screens'
import type { TvTitle } from './live'
import { useAccountReturn } from './use-account-return'
import { toWatchList } from './to-watch-list'
import { openServices } from './services-page'
import { useHardwareBack } from './use-exit-hint'
import { useEditSync } from './use-edit-sync'
import { inSettings } from './you-words'
import { throughShelves } from './through-shelves'
import { useKeptPages, useNewerShelves } from './use-kept-pages'
import { useReports } from './use-reports'
import { useWaitingNotices } from './use-waiting-notices'
import { connectionBack } from './connection'
import { losesNothing } from './update-restart'
import { useScreen } from './use-screen'
import { useVisitState, visit } from './use-visit'
import { type ThemePreference } from './viewer-theme'
import { catalogLayout, pageWidth } from './viewport'
import { menuSource, watching } from './watching'
import { useViewport } from './viewport-root'

/** The film of a title with no card, from its page. */
const linkedFilm = (page: TitlePage, lookupCode?: string) =>
  filledFilm(
    {
      lookupCode,
      id: page.id,
      title: page.title ?? '',
      year: page.year,
      kind: page.kind ?? ('film' as const),
      anime: page.anime,
    },
    page,
  )

/** The step of a failed play that asks the Termos de reprodução (#2611), with
 * the play's household and attendees after it, from the native player. */
const TERMS_RECOVERY = 'terms '
/** A launch with no answer opens her downloads, when she has some. */
const LAUNCH = { instead: client.keptDownloads }
/** The items of the TV's menu that open nothing anew from their own page. */
const ROOT_TABS: Readonly<Record<string, Tab>> = {
  '/': 'today',
  '/para-ver': 'toWatch',
  '/voce': 'you',
}
const askHouseholdLink = (body: object) => network('link-da-casa', { ...body })
function homeResumeState() {
  let pending: string | undefined
  return {
    mark(id: string) {
      pending = id
    },
    consume(id: string) {
      const match = pending === id
      pending = undefined
      return match
    },
  }
}

/** Asks for the settings of the Casa, or of the profile `personal`: the
 * code someone approves, and its QR (#3039). */
async function startAdministration(id: string, personal?: string) {
  const { code, path, household } = await network('administrar', {
    action: 'start',
    ...(personal && { personal }),
  })
  const asked = {
    household,
    device: id,
    code,
    ...(personal && { person: personal }),
  }
  return {
    kind: 'administration' as const,
    id,
    personal,
    code,
    path,
    // A phone seldom shows the QR of her own page, which does not wait for it
    // (#4871).
    ...(personal && !device.television
      ? { approvalFor: asked }
      : { approval: await approvalQr(asked) }),
  }
}

/** How her shelves open: as her own Conta or not, and what the device
 * remembers of it. */
type OpenHow = Parameters<typeof shelfFor>[2] & Parameters<typeof openedAs>[2]

/** Whose shelves were asked last: an answer of before is not of who is in.
 * Another page opened meanwhile changes nothing of it. */
const openings = screenNavigation()

/** The shelf screen of `viewers`. A phone remembers only the chooser. Its group
 * lives in the open shell. */
async function shelfOf(
  show: {
    knownTerms: ReturnType<typeof usePlaybackTerms>['known']
    setHousehold: (household: string) => void
    setSelected: (id: undefined) => void
    setScreen: ReturnType<typeof useScreen>['setScreen']
  },
  home: ProfilesHome,
  viewers: Profile[],
  chooser: Profile,
  how: OpenHow = {},
): Promise<ShelfScreen> {
  const isLatest = openings.begin()
  show.setHousehold(home.household)
  show.knownTerms(home.playbackTerms)
  show.setSelected(undefined)
  const shell = {
    kind: 'shelf' as const,
    household: home.household,
    ...(home.playback === false && { playback: home.playback }),
    viewers,
    chooser,
    profiles: home.profiles,
  }
  // The TV's menu is there from her profile on (#3327), once she is in it.
  if (device.television)
    show.setScreen((current) =>
      current.kind === 'start' && current.shelves && !current.entering
        ? {
            ...current,
            tab: 'today',
            shell: {
              ...shell,
              shelf: { title: '', films: [] },
              pending: () => shelfOf(show, home, viewers, chooser),
            },
          }
        : current,
    )
  const shelf = await openedAs(
    () => shelfFor(viewers, chooser, how),
    () =>
      client.remember(
        home.household,
        device.television ? viewers : [chooser],
        chooser,
      ),
    { ...how, wanted: () => isLatest() && (how.wanted?.() ?? true) },
  )
  return { ...shell, shelf }
}

const tabOf = (screen: Screen) =>
  screenTab(screen) ??
  // Her settings are pages of Você; a TV's code page stands alone.
  (screen.kind === 'administration' && !device.television ? 'you' : undefined)

/** Her screen, what she has chosen and every way from one page to another.
 * It gives the root what no page owns, and each page its part, `pages`
 * (`app-parts.ts`). */
export function useApp() {
  useEditSync(account, device.television)
  const invitation = useInvitation(device.origin)
  const householdLink = useHouseholdLink(askHouseholdLink, device.television)
  const {
    screen: nextScreen,
    shelfShell: nextShell,
    setScreen,
    setShelves,
    open,
    interrupt,
    reread,
    afterDownload,
    returned,
  } = useScreen(device.television ? client.entrance : undefined)
  const pathname = usePathname()
  const nextPath = screenPath(nextScreen, device.television)
  const { screen, shelfShell } = useArrived(
    { screen: nextScreen, shelfShell: nextShell },
    (a, b) => a.screen === b.screen && a.shelfShell === b.shelfShell,
    nextPath,
    pathname,
    device.television,
  )
  // The Casa was refused while she saw kept pages: start over, as a launch.
  const [lastShelf] = useVisitState('lastShelf', lastShelfMemory)
  /** The phone's tabs she has been to (#3416). */
  const [lastExplore] = useVisitState('lastExplore', exploreMemory<ShelfScreen>)
  const [lastHome] = useVisitState('lastHome', () =>
    homeMemory<ProfilesHome>(FRESH_MS),
  )
  /** Para ver as she left it (#3684). */
  const [toWatch] = useVisitState('toWatch', toWatchList)
  /** The Casa's profiles, read again and kept: the menu of the face shows the
   * last ones (#3672). */
  const readHome = useCallback(
    async () => lastHome.passed(await home()),
    [lastHome],
  )
  /** The Termos de reprodução her Casa still has to accept, read again. */
  const readTerms = useCallback(async () => {
    const next = await readHome()
    if (next.kind !== 'profiles') throw new Error('No profiles')
    return next.playbackTerms
  }, [readHome])
  const visits = useRef(0)
  /** The changes of profile: a new one gives up the one on its way. */
  const [changes] = useState(screenNavigation)
  const restart = useCallback(() => {
    lastShelf.keep(undefined)
    void open(readHome, { shelves: true })
  }, [open, lastShelf, readHome])
  const { offline } = useKeptPages(reread, restart)
  useNewerShelves(screen, shelfShell)
  // Whether Início's own question, every few seconds, went unanswered: a
  // connection lost there turns up before any page is read (#2955).
  const [unanswered, setUnanswered] = useState(false)
  useEffect(
    () =>
      pages.listen((event) => {
        if (device.television && event.kind === 'profiles')
          lastShelf.keep(undefined)
      }),
    [lastShelf],
  )
  const playbackTerms = usePlaybackTerms(
    openPlayer,
    client.acceptPlaybackTerms,
    readTerms,
    startRefused,
  )
  const { watch, known: knownTerms, ask: askPlaybackTerms } = playbackTerms
  /** The play the player gave back for the terms: who played, asked with
   * the pending list read again. */
  const askTerms = useCallback(
    async (played: string) => {
      const { household: casa, attendees } = JSON.parse(played) as {
        household: string
        attendees: string[]
      }
      const next = await home().catch(() => undefined)
      if (next?.kind === 'profiles') knownTerms(next.playbackTerms)
      askPlaybackTerms(casa, attendees, () => undefined)
    },
    [knownTerms, askPlaybackTerms],
  )
  const [viewingRevision, setViewingRevision] = useState(0)
  const [playback, setPlayback] = useVisitState<PhonePlayback | undefined>(
    'playback',
    () => undefined,
  )
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderDownload',
      (data: string) => {
        const entry: DownloadEvent = JSON.parse(data)
        setScreen((current) => {
          if (current.kind !== 'library') return current
          const films = updateLibrary(current.person, current.films, entry)
          return films === current.films ? current : { ...current, films }
        })
      },
    )
    return () => listener.remove()
  }, [setScreen])
  const [verifiedPerson, setVerifiedPerson] = useVisitState<string | undefined>(
    'verifiedPerson',
    () => undefined,
  )
  const [household, setHousehold] = useVisitState('household', () => '')
  const [target, setTarget] = useState<ReturnType<typeof readHandoff>>(null)
  /** The link is spent or cancelled: a restart no longer brings it back. */
  const forgetTarget = useCallback(() => {
    setTarget(null)
    void pendingLink.spend()
  }, [])
  const [selected, setSelected] = useVisitState<string | undefined>(
    'selected',
    () => undefined,
  )
  /** Where she is on Início, which it opens on again (#3327). */
  const [place] = useVisitState('place', homePlace)
  // A film resumed from a Home card plays at once, and Back from the player
  // goes back to that card, as on Netflix (#2103): only a film that started
  // elsewhere (a phone, the next film) opens its page to be rated.
  const [homeResume] = useVisitState('homeResume', homeResumeState)
  const showPlayed = useEffectEvent((id: string, title: string | null) => {
    if (screen.kind !== 'shelf') return
    if (afterViewing(screen, id, title))
      return setScreen((current) =>
        current.kind === 'shelf'
          ? (afterViewing(current, id, title) ?? current)
          : current,
      )
    // Its page says its name (#3709). Until then she keeps the page she is on,
    // which `open` would take from under the player.
    const { chooser, film: before } = screen
    void client.title(chooser.person, id).then(
      (page) =>
        setScreen((current) =>
          current.kind === 'shelf' &&
          current.chooser.person === chooser.person &&
          current.film?.id === before?.id
            ? { ...current, film: linkedFilm(page) }
            : current,
        ),
      // A play with no connection: she comes back to the page she left.
      () => undefined,
    )
  })
  useEffect(() => {
    if (!device.television) return
    return visit.listen(
      'FinderPlaying',
      ({ id, title }: { id: string; title: string | null }) => {
        const fromHome = homeResume.consume(id)
        if (!fromHome) showPlayed(id, title)
        setSelected(id)
      },
    )
  }, [homeResume, setSelected])
  const [column, rememberColumn] = useState<number>()
  const [snapshot, setSnapshot] = useState<{
    key: string
    savedAt: string
    changed?: boolean
  }>()
  useEffect(
    () =>
      pages.listen((event) => {
        if (event.kind === 'saved' && /^(explorar|buscar):/.test(event.key))
          setSnapshot(event)
        if (event.kind === 'fresh')
          setSnapshot((last) =>
            last?.key === event.key ? { ...last, changed: true } : last,
          )
        if (event.kind === 'current')
          setSnapshot((last) => (last?.key === event.key ? undefined : last))
        if (event.kind === 'refused' || event.kind === 'profiles')
          setSnapshot(undefined)
      }),
    [],
  )
  const page = pageOf(screen)
  const refresh = useCallback(async () => {
    if (screen.kind !== 'shelf' || !screen.search?.filters) return
    const { cursor: _, ...filters } = screen.search.filters
    const next = await client.explore(screen.viewers[0].person, filters)
    const { results, offered } = predictionOrder(
      screen.search.results ?? next,
      next,
    )
    setScreen((current) =>
      current === screen
        ? {
            ...screen,
            search: {
              ...screen.search,
              query: screen.search?.query ?? '',
              filters,
              results,
              offered,
              films: results.films,
            },
          }
        : current,
    )
  }, [screen, setScreen])
  usePredictionRetry(
    page === 'search' &&
      screen.kind === 'shelf' &&
      !!screen.search?.results?.computing &&
      !screen.search.rating &&
      !screen.search.offered,
    refresh,
  )
  const { width } = useViewport()
  /** The Sessão whose vote has the whole page (#3313). */
  const [stage, setStage] = useState<string>()
  // Her tabs stay on every page of the shell, a page on its way
  // included (#2148); the TV keeps its rail while a page opens.
  const tab = shelfShell && tabOf(screen)
  /** The same of the page on its way to being drawn (`useArrived`). */
  const heading = nextShell && tabOf(nextScreen)
  // The TV's rail stays on every page (#2170), as the phone's bar does.
  const { rail } = shellChrome({
    tab,
    television: device.television,
    ask: page === 'ask',
  })
  const onHome = page === 'shelf' && screen.kind === 'shelf'
  // The TV's closed menu lies over Início's hero. Any other page, an Início
  // with no title too, starts beside it.
  const beside =
    rail &&
    !(
      (screen.kind === 'start' && screen.shape === 'home') ||
      (onHome && shelfRows(screen.shelf, screen.chooser.name).length > 0)
    )
  const { cardWidth, posterWidth } = catalogLayout(
    pageWidth(width, beside),
    device.television,
  )
  /** The size of Explorar's posters on this device (#2942). */
  const kept = useKeptPosterSize()
  // By hand: the launch runs again when it changes.
  const openViewers = useCallback(
    (home: ProfilesHome, viewers: Profile[], chooser: Profile, how?: OpenHow) =>
      shelfOf(
        { knownTerms, setHousehold, setSelected, setScreen },
        home,
        viewers,
        chooser,
        how,
      ),
    [knownTerms, setScreen, setHousehold, setSelected],
  )
  const showStop = useEffectEvent((play: PhonePlayback) => {
    setPlayback(play)
    newerHome.stopped(play, screen.kind === 'shelf' ? screen : shelfShell)
    setScreen((current) => stoppedOn(current, play))
  })
  useEffect(() => {
    return visit.listen('FinderPlayback', (data: string) => {
      const result = JSON.parse(data) as
        | PhonePlayback
        | { findShow: string; person: string; title: string; code: string }
      if (!('findShow' in result)) return showStop(result)
      void open(
        async () => {
          const fresh = await readHome()
          if (fresh.kind !== 'profiles') return fresh
          const profile = fresh.profiles.find((p) => p.person === result.person)
          if (!profile || profile.locked) return fresh
          const page = await client.title(profile.person, result.findShow)
          if (page.kind !== 'show') return fresh
          const shelf = await openViewers(fresh, [profile], profile)
          return {
            ...shelf,
            film: filledFilm(
              {
                lookupCode: result.code,
                id: page.id,
                title: result.title,
                year: page.year,
                kind: page.kind,
                anime: page.anime,
              },
              page,
            ),
          }
        },
        { shelves: true },
      )
    })
  }, [open, openViewers, readHome])
  /** The phone opens straight on her confirmed profile (#2246), her shell up
   * while her shelves come (#2170). */
  const launchPhone = useCallback(
    async (
      isCurrent: () => boolean,
      paired?: ProfilesHome,
      link?: typeof target,
    ): Promise<Screen> => {
      const { screen: next, opened } = await launchPhoneViewing(
        client,
        liveAccount,
        paired,
        link,
      )
      if (opened && isCurrent()) showViewing(opened, forgetTarget, watch)
      const start =
        next.kind === 'profiles' && 'start' in next ? next.start : undefined
      if (isCurrent())
        setVerifiedPerson('verified' in next ? next.verified : undefined)
      // Her Conta without a Casa (#3198): in, with the login under it.
      if (!start && next.kind !== 'downloads') lastLaunch.keep(null)
      if (next.kind === 'login') {
        const { signedIn, alone } = await account.access()
        return signedIn && alone ? { kind: 'you', back: next } : next
      }
      if (next.kind !== 'profiles') return next
      lastHome.keep(next)
      if (!start) return next
      const asOwn = 'verified' in next && next.verified === start.chooser.person
      const load = () =>
        openViewers(next, start.viewers, start.chooser, { asOwn })
      const shell: ShelfScreen = {
        kind: 'shelf',
        household: next.household,
        shelf: { title: '', films: [] },
        viewers: start.viewers,
        chooser: start.chooser,
        profiles: next.profiles,
        pending: load,
      }
      if (isCurrent())
        setScreen((current) =>
          current.kind === 'start'
            ? { ...current, tab: 'today', shell }
            : current,
        )
      return load()
    },
    [openViewers, setScreen, forgetTarget, watch, lastHome, setVerifiedPerson],
  )
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderConnection',
      connectionBack,
    )
    return () => listener.remove()
  }, [])
  const canRestart =
    losesNothing(screen) &&
    !target &&
    invitation.start === null &&
    !householdLink.step &&
    !playbackTerms.asking
  // In braces: the native call gives back a value, which React would take for
  // the effect's cleanup.
  useEffect(() => {
    device.updateScreen(canRestart)
  }, [canRestart])
  useEffect(() => {
    if (device.television) {
      if (!returned)
        void open(async () => lastHome.passed(await launchTv()), LAUNCH)
      return
    }
    return listenHandoff(
      // The link that opened the app was already followed.
      returned
        ? {
            getInitialURL: async () => null,
            addEventListener: (event, handler) =>
              Linking.addEventListener(event, handler),
          }
        : Linking,
      (next) => {
        if (returned && !next) return
        setTarget(next)
        let pending = next
        void open(
          (current) => {
            const link = pending
            pending = null
            return launchPhone(current, undefined, link)
          },
          { ...LAUNCH, shelves: true },
        )
      },
      pendingLink,
    )
  }, [open, launchPhone, lastHome, returned])
  const cameBack = useEffectEvent(() => {
    if (screen.kind === 'profiles' && !device.television) void open(readHome)
    // The player has just moved where a download goes on from (#2918).
    if (screen.kind === 'library')
      void client
        .library(screen.person)
        .then((films) =>
          setScreen((current) =>
            current.kind === 'library' && current.person === screen.person
              ? { ...current, films }
              : current,
          ),
        )
        .catch(() => undefined)
    if (device.television) void newerHome.played(screen, shelfShell, setScreen)
    // Where she stopped is on Para ver, and in Início's Continuar assistindo
    // on the phone (#3684): the TV's comes by `newerHome`.
    if (screen.kind === 'toWatch' || screen.kind === 'menu') {
      const { kind, back: shell } = screen
      if (!shell || shell.pending) return
      void pages
        .forgetToWatch(shell.chooser.person)
        .then(() =>
          setScreen((current) =>
            current.kind === kind
              ? { ...current, visit: nextVisit() }
              : current,
          ),
        )
      if (device.television) return
      return void liveClient
        .refreshShelf(shell.shelf, shell.viewers, shell.chooser)
        .then((shelf) =>
          setScreen((current) =>
            (current.kind === 'toWatch' || current.kind === 'menu') &&
            current.back?.viewers === shell.viewers
              ? withShelf(current, shelf)
              : current,
          ),
        )
        // What she sees stays; the next time she is back here it is read again.
        .catch(() => undefined)
    }
    if (screen.kind !== 'shelf' || screen.pending) return
    if (device.television) {
      // The player has just changed what she saw of a title: on the TV the
      // kept answers would bring the finished episode back (#2884).
      if (screen.film)
        void pages
          .forgetTitle(screen.chooser.person, screen.film.id)
          .then(() => setViewingRevision((revision) => revision + 1))
    } else {
      void liveClient
        .refreshShelf(screen.shelf, screen.viewers, screen.chooser)
        .then((shelf) => {
          lastShelves.remember(
            screen.viewers.map((v) => v.person),
            screen.chooser.person,
            shelf,
          )
          setScreen((current) =>
            current.kind === 'shelf' && current.viewers === screen.viewers
              ? { ...current, shelf }
              : current,
          )
        })
        .catch(() => undefined)
    }
  })
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') cameBack()
    })
    return () => subscription.remove()
  }, [])
  // The activity that comes back is already in front. What the player said
  // meanwhile is drawn first: the title that played may be another one.
  const [landed, land] = useState(!returned)
  useEffect(() => {
    if (landed && returned) return cameBack()
    void Promise.resolve().then(() => land(true))
  }, [landed, returned])
  // The pairing screen asks every few seconds whether the Dono approved it,
  // and again when the phone comes back from the browser (#2099).
  useEffect(() => {
    if (screen.kind !== 'pair') return
    const watch = pairingWatch(
      screen,
      client.resume,
      (next) => {
        if (!device.television && next.kind === 'profiles')
          void open((current) => launchPhone(current, next, target), {
            shelves: true,
          })
        else {
          // A new code keeps the way back of the one that ran out.
          const shown =
            next.kind === 'pair'
              ? { ...next, back: screen.back }
              : lastHome.passed(next)
          setScreen((current) => (current === screen ? shown : current))
        }
      },
      device.keepAwake,
    )
    // A QR she comes back to may have ended meanwhile (#3039).
    void watch.check()
    const timer = setInterval(() => void watch.check(), 5000)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void watch.check()
    })
    return () => {
      watch.stop()
      clearInterval(timer)
      subscription.remove()
    }
  }, [screen, setScreen, target, open, launchPhone, lastHome])
  /** `menu`: the Você she came from, which Back returns to (#2955). */
  async function library(person: string, name: string, menu?: Menu) {
    await open(
      async () => ({
        kind: 'library',
        person,
        name,
        films: await client.library(person),
        menu,
      }),
      { shape: 'list', tab: 'you' },
    )
  }
  function downloadsFrom(menu?: Menu) {
    void open(async () => ({ ...(await client.downloads()), menu }), {
      shape: 'list',
      tab: 'you',
    })
  }
  const downloads = () => downloadsFrom()
  /** `focus`: the row she comes back from. */
  function settings(from?: ShelfScreen, focus?: MenuRow) {
    const back = from ?? lastShelf.last()
    void open(
      async () => {
        const next = await readHome()
        return next.kind === 'profiles'
          ? {
              kind: 'menu',
              home: next,
              back,
              focus,
              ...(inSettings(focus) && { settings: true }),
            }
          : next
      },
      { shape: 'list', tab: 'you' },
    )
  }
  /** The profiles again, behind the Você or the Ajustes she sees. */
  function readBehind(isCurrent: () => boolean) {
    void readHome()
      .then((next) => {
        if (!isCurrent()) return
        setScreen((current) =>
          next.kind !== 'profiles'
            ? next
            : current.kind === 'menu'
              ? { ...current, home: next }
              : current,
        )
      })
      // The page she sees stays; still old, it is asked again on her next
      // visit.
      .catch(() => undefined)
  }
  /** Você from its tab: on the phone, with the profiles of the Casa the app
   * already has, asked again behind once they are old (#3416), unless that
   * would lock someone (`homeMemory`). */
  function openYou(shell: ShelfScreen) {
    const last = device.television ? undefined : lastHome.last(shell.household)
    if (!last) return settings(shell)
    const isCurrent = interrupt()
    setScreen({
      kind: 'menu',
      home: last.home,
      back: shell,
      visit: nextVisit(),
    })
    if (last.stale) readBehind(isCurrent)
  }
  // Opções › Você › Reprodução in the player (#2053): leaving it, the app
  // opens her settings, where the Perfil de reprodução is.
  useEffect(() => {
    return visit.listen(
      'FinderPlaybackSettings',
      (person: string) =>
        void open(async () => {
          // As the app has them: she is in her profile, and reading them again
          // would close its PIN.
          const shelf = lastShelf.last()
          const known = shelf && lastHome.last(shelf.household)?.home
          const next = known?.id ? known : await readHome()
          if (next.kind !== 'profiles' || !next.id) return next
          if (!next.profiles.some((p) => p.person === person))
            return {
              kind: 'accounts',
              id: next.id,
              profiles: next.profiles,
              section: 'playback',
            }
          return {
            ...(await startAdministration(next.id, person)),
            section: 'playback',
            // She is still in the profile she played from.
            menu: { kind: 'menu', home: next, back: lastShelf.last() },
          }
        }),
    )
  }, [open, lastShelf, lastHome, readHome])
  // The next step of a failed play (#2171), as the web's link: "Abrir a
  // Casa" opens its Ajustes técnicos here (#2988), "Entrar de novo" reads the start again,
  // which asks for the login when this device left the account. "Ver os
  // termos" (#2611) asks the Termos de reprodução of the profiles that
  // played, here, over the title she was on.
  useEffect(() => {
    return visit.listen('FinderPlaybackRecovery', (action: string) =>
      action.startsWith(TERMS_RECOVERY)
        ? void askTerms(action.slice(TERMS_RECOVERY.length))
        : void open(async () => {
            const next = await readHome()
            if (action !== 'casa' || next.kind !== 'profiles' || !next.id)
              return next
            return {
              kind: 'household',
              id: next.id,
              home: await client.household(),
              menu: { kind: 'menu', home: next, focus: 'household' },
              technical: true,
            }
          }),
    )
  }, [open, askTerms, readHome])
  /** The Casa's page (#2988), or its Ajustes técnicos, read again. */
  function openHousehold(menu: Menu, at?: HouseholdScreen) {
    const { id } = menu.home
    if (!id) return
    void open(
      async () => {
        const home = await client.household()
        return { ...at, kind: 'household', id, home, menu }
      },
      { shape: 'list', tab: 'you' },
    )
  }
  /** Asks the code of a Dono, for the Casa, or of `personal`, for her
   * profile. */
  function administer(
    id: string,
    {
      personal,
      menu,
      section,
      household,
      share,
    }: {
      personal?: string
      menu?: Menu
      section?: ProfileSection
      household?: Extract<Screen, { kind: 'administration' }>['household']
      /** The TV shows the Link da Casa, and nothing else (#3206). */
      share?: true
    },
  ) {
    void open(async () => ({
      ...(await startAdministration(id, personal)),
      section,
      menu,
      household,
      share,
    }))
  }
  function shortcut(from: Menu, kind: Shortcut) {
    const person = from.back?.chooser.person
    if (!person) return
    const menu = { ...from, focus: kind }
    if (kind === 'preview' || kind === 'taste')
      return setScreen({ kind: 'social', section: kind, person, menu })
    if (device.television)
      return setScreen({ kind: 'social', section: kind, person, menu })
    interrupt()
    setScreen({ kind: 'you', back: menu, initial: { person, kind } })
  }
  /** Editar perfil or Reprodução of the one who is watching, or of the one she
   * picks (#2961). */
  function profileSettings(menu: Menu, section: ProfileSection) {
    const { id, profiles } = menu.home
    if (!id) return
    const own = menu.back?.chooser.person
    if (own && profiles.some((p) => p.person === own))
      return administer(id, { personal: own, menu, section })
    setScreen({ kind: 'accounts', id, profiles, section, menu })
  }
  /** Her face, in every place that has it, as she has just left it. */
  const profileChanged = (page: Parameters<typeof withProfile>[1]) =>
    lastHome.change((home) => withProfile(home, page))
  // Leaving the site's settings returns to Você, not the picker (#2170), and
  // the Casa's to the page she opened them from (#2988). From her profile
  // nobody's PIN closes on the way (#3686).
  function leaveAdministration(
    {
      household,
      menu,
      personal,
      section = 'profile',
    }: Extract<Screen, { kind: 'administration' }>,
    visit?: ProfileVisit,
  ) {
    const left = network('administrar', { action: 'exit' }).catch(() => {})
    if (household)
      return void left.then(() =>
        openHousehold(household.from.menu, household.from),
      )
    const { focus, kept, stale, back } = profileReturn(menu, section, visit)
    if (back && back !== menu?.back) lastShelf.keep(back)
    if (
      back &&
      !back.pending &&
      personal === back.chooser.person &&
      visit?.namesChanged()
    ) {
      toWatch.forget()
      void newerHome.renamed(back).then((next) => {
        if (!next) return
        lastShelves.remember(
          back.viewers.map((v) => v.person),
          personal,
          next,
        )
        setShelves((current) =>
          throughShelves(current, personal, (shelf) =>
            shelf === back.shelf ||
            (next.session && shelf.session === next.session)
              ? next
              : shelf,
          ),
        )
      })
    }
    if (!personal || !back || !kept || (stale && device.television))
      return settings(back, personal ? focus : 'household')
    const isCurrent = interrupt()
    // Her pages kept here say the name and the Avatar she had.
    pages.invalidate()
    // It has the device read how she plays, for its own player, and closes no
    // PIN. Unanswered, the next reading of the profiles brings it.
    if (!stale)
      void left.then(() => client.library(personal)).catch(() => undefined)
    setScreen({
      kind: 'menu',
      home: kept,
      back,
      focus,
      ...(inSettings(focus) && { settings: true }),
    })
    // With no PIN to close, the profiles themselves are read again (#4871).
    if (stale) readBehind(isCurrent)
  }
  /** A shelf screen again; one still on its way opens (#2170). */
  function showShelf(shelf: ShelfScreen) {
    const saved = lastShelves.recall(
      shelf.viewers.map((v) => v.person),
      shelf.chooser.person,
    )
    const next = homeReturn(shelf, saved)
    if ('open' in next) {
      void open(next.open, { shelves: true, tab: 'today' })
      return
    }
    setScreen(next.show)
    // Her last shelves at once, the new ones in place when they come (#2711).
    if (next.refresh)
      void next
        .refresh(interrupt())
        .then((fresh) =>
          setScreen((current) =>
            // Refused on her way in: the picker, not her last shelves.
            fresh.kind === 'profiles' ? fresh : freshScreen(current, fresh),
          ),
        )
        .catch(() => undefined)
  }
  /** Início from a page that did not open: hers in her shell, or the launch
   * again. */
  function leaveUnopened() {
    if (shelfShell) goHome()
    else returnHome()
  }
  function goHome() {
    // Her Início is already on its way.
    if (!shelfShell || (screen.kind === 'start' && screen.shelves)) return
    interrupt()
    setSelected(undefined)
    // The phone's Início starts at its top; the TV's, where she left it.
    if (!device.television) place.clear()
    showShelf(returnToShelf(shelfShell))
  }
  useTitlesFromPhones(shelfShell, (body, own) =>
    (own ? watch : openPlayer)(body),
  )
  /** The TV's remote (#3036), over the page she is on. */
  function openRemote() {
    interrupt()
    // A page still on its way would never come: Início is behind instead.
    const under =
      screen.kind === 'start' && shelfShell ? returnToShelf(shelfShell) : screen
    if (screen.kind !== 'remote') setScreen({ kind: 'remote', back: under })
  }
  const changing = {
    client,
    changes,
    lastShelf,
    dropPlay: playbackTerms.decline,
    place,
    setSelected,
    setPlayback,
    setSnapshot,
    setScreen,
    open,
    interrupt,
    openViewers,
    recall: (person: string) =>
      device.television ? undefined : lastShelves.recall([person], person),
    readHome,
  }
  /** Quem vai assistir?; `group`: ready to choose several (#3672). */
  function switchProfile(group = false) {
    beginChange(changing)
    void open(
      async () => {
        const next = await readHome()
        return group && next.kind === 'profiles' ? { ...next, group } : next
      },
      { switching: true },
    )
  }
  /** The Casa's profiles as the app has them, without a new reading, which
   * locks the one in use. */
  const rosterOf = (shell: ShelfScreen): ProfilesHome =>
    lastHome.last(shell.household)?.home ?? {
      kind: 'profiles',
      household: shell.household,
      profiles: shell.profiles,
      ...(shell.playback === false && { playback: shell.playback }),
    }
  /** Another profile in place (#3672); `pin`: the one she has just typed. */
  const changeTo = (shell: ShelfScreen, person: string, pin?: string) =>
    changeProfile(changing, rosterOf(shell), person, {
      pin,
      account: verifiedPerson,
    })
  /** The menu of the face, on the TV. */
  const profileMenu = (shell: ShelfScreen): ProfileMenuSource =>
    menuSource(shell, () => rosterOf(shell), {
      changeTo,
      openHousehold,
      switchProfile: () => switchProfile(),
      watchTogether: () => switchProfile(true),
    })
  function accountChanged() {
    setVerifiedPerson(undefined)
    lastShelf.keep(undefined)
    setSavedThemes({})
    setPlayback(undefined)
    // A title a link was opening waited for her to sign in (#3199).
    void open((current) => launchPhone(current, undefined, target), {
      switching: true,
      shelves: true,
    })
  }
  const continueAccount = useAccountReturn({
    screen,
    setScreen,
    interrupt,
    accountChanged,
  })
  /** Enters the Casa of the link (#3206): the app starts over, with nothing
   * kept of the one it left. */
  async function enterHousehold() {
    const { step } = householdLink
    if (!(await householdLink.enter())) return
    if (step?.step === 'invite' && step.leaves) drafts.forget()
    interrupt()
    void pages.reset().catch(() => undefined)
    if (!device.television) return accountChanged()
    lastShelf.keep(undefined)
    setPlayback(undefined)
    void open(readHome, { switching: true })
  }
  useEffect(() => {
    if (screen.kind === 'shelf') lastShelf.keep(screen)
    else if (['profiles', 'login', 'pair'].includes(screen.kind)) {
      lastShelf.keep(undefined)
      place.clear()
      toWatch.forget()
    }
  }, [screen, lastShelf, place, toWatch])
  function leave() {
    const shelf = lastShelf.last()
    if (shelf) showShelf(shelf)
    return !!shelf
  }
  /** Início, never the login or the picker (#2170): the shelf she last
   * left, or her launch again. */
  function returnHome() {
    if (leave()) return
    const launch: ScreenLoader = device.television
      ? readHome
      : (current) => launchPhone(current)
    const left = screen.kind === 'downloads' && screen.kind
    void open(
      async (current) => {
        const next = await launch(current)
        // The login's focus is on the way back to Downloads (#2918).
        return left && next.kind === 'login' ? { ...next, from: left } : next
      },
      { ...LAUNCH, shelves: !device.television },
    )
  }
  // Início on the phone's remote (#3036): the native side has left the player
  // and what was open over the page.
  const remoteHome = useEffectEvent(() => {
    invitation.exit()
    householdLink.close()
    playbackTerms.decline()
    // A page that did not open (#3170) may have no shell to go home to.
    if (screen.kind === 'error' && !shelfShell) returnHome()
    else goHome()
  })
  useEffect(() => {
    return visit.listen('FinderRemoteHome', () => remoteHome())
  }, [])
  // The router holds the path of the page she sees (#2755): her pages here
  // write it, a link's too (incoming-link.ts).
  const owner =
    shelfShell &&
    pageOwner(shelfShell.household, shelfShell.chooser.person, verifiedPerson)
  useEffect(() => {
    if (screen.kind === 'shelf') lastExplore.see(owner, screen)
  }, [screen, owner, lastExplore])
  const router = useRouter()
  const segments = useSegments()
  const container = useNavigationContainerRef()
  const report = useReports({
    screen,
    shell: shelfShell,
    guest: invitation.start !== null,
    pathname,
    segments,
  })
  const notices = useWaitingNotices(screen, shelfShell)
  const shownPath = screenPath(screen, device.television)
  const navigating = useIsNavigating()
  useFollowPage({
    navigating,
    path: nextPath,
    pathname,
    router,
    container,
    television: device.television,
  })
  const waitingPlace = useRef<Place>(undefined)
  /** How many times she pressed Back, for the page the TV keeps (#4877). */
  const [backs, countBack] = useState(0)
  function back(): boolean {
    const step = backStep(screen, !!shelfShell)
    if (device.television && !['exit', 'system'].includes(step.step))
      countBack((n) => n + 1)
    if ('clearSelection' in step) setSelected(undefined)
    switch (step.step) {
      case 'exit':
        return atHome()
      case 'system':
        return false
      case 'picker':
        switchProfile()
        return true
      case 'home':
        goHome()
        return true
      case 'return-home':
        returnHome()
        return true
      case 'leave':
        return leave()
      case 'launch':
        void open((current) => launchPhone(current), { shelves: true })
        return true
      case 'downloads':
        downloadsFrom(step.menu as Menu | undefined)
        return true
      case 'shelf':
        showShelf(step.to as ShelfScreen)
        return true
      case 'show': {
        const { to } = step
        setScreen(
          to.kind === 'toWatch' || to.kind === 'menu'
            ? { ...to, visit: nextVisit() }
            : to,
        )
        return true
      }
    }
  }
  const { exiting, atHome } = useHardwareBack({
    screen,
    next: nextScreen,
    setScreen,
    back,
    television: device.television,
    hasShell: !!shelfShell,
  })
  const { liveSearch, openSearch, changeGroup, discoverFilms, returnToSearch } =
    exploreSearch({
      household,
      lastShelf,
      interrupt,
      setScreen,
      setSelected,
      setSnapshot,
      openViewers,
    })
  const [skipped, skip] = useState<readonly string[]>([])
  const stated = useMemo(
    () => statedShelves(setShelves, lastShelf.last),
    [setShelves, lastShelf],
  )
  const marks = useCardMarks(
    liveClient,
    shelfShell?.viewers.find((v) => v.person === shelfShell.chooser.person),
    stated,
  )
  const [savedThemes, setSavedThemes] = useVisitState<
    Record<string, ThemePreference>
  >('savedThemes', () => ({}))
  /** The Casa took this device out (#3373), as the site answered the native
   * side: her pages close at once, and the film with them (`monitor` in
   * FinderStore.kt). A guest's Sessão is no page of the Casa. */
  const leftCasa = useEffectEvent(() => {
    // Whoever has this device next finds no one's answers, whatever is open now.
    drafts.forget()
    if (invitation.start !== null || !leavesWithCasa(screen.kind)) return
    householdLink.close()
    playbackTerms.decline()
    interrupt()
    void pages.reset().catch(() => undefined)
    toast('Este aparelho não está mais na Casa.')
    if (!device.television) return accountChanged()
    lastShelf.keep(undefined)
    setPlayback(undefined)
    void open(readHome, { switching: true })
  })
  useEffect(() => {
    return visit.listen('FinderLeftCasa', () => leftCasa())
  }, [])
  const system = useColorScheme()
  const viewer = shelfShell?.chooser
  // Another profile's edits go with its own proof, while it is open (#3680).
  useEditSync(
    viewer && viewer.person !== verifiedPerson
      ? accountOf(viewer.person, verifiedPerson)
      : undefined,
    device.television,
  )
  const roster = shelfShell?.profiles
  // Whose face the next launch opens with, whichever way she came in.
  useEffect(() => {
    if (device.television || !viewer || !roster) return
    lastLaunch.keep(nextLaunch(viewer, roster, verifiedPerson))
  }, [viewer, roster, verifiedPerson])
  useEffect(
    () =>
      pages.listen((event) => {
        if (
          (event.kind === 'refused' && event.personal) ||
          (event.kind === 'revoked' && event.key.startsWith('conta:'))
        )
          setVerifiedPerson(undefined)
      }),
    [setVerifiedPerson],
  )
  const preference =
    viewer && (savedThemes[viewer.person] ?? viewer.playbackProfile?.theme)
  const phone = !!tab && !device.television
  /** O que assistir?, back to `back`. */
  function ask(back: ShelfScreen, start?: AskDraft, from?: NameScreen) {
    void open(
      async () => ({
        kind: 'ask',
        access: await sessionAccess(back),
        back,
        start,
        from,
      }),
      pageOpening('ask', 'text'),
    )
  }
  const ownAccount = (shell: ShelfScreen) =>
    verifiedPerson === shell.chooser.person
  /** The Sessões of who this launch saw signed in (#3416): the page opens at
   * once, and her Conta is asked behind whether it is still hers. */
  function openSessions(shell: ShelfScreen) {
    const isCurrent = interrupt()
    const { person } = shell.chooser
    setScreen({
      kind: 'sessions',
      access: ownSessions,
      back: shell,
      visit: ++visits.current,
    })
    void signedOut(person).then((out) => {
      if (!out || !isCurrent()) return
      setScreen((current) =>
        current.kind === 'sessions'
          ? { ...current, access: casaSessions(client, person) }
          : current,
      )
    })
  }
  // The tab she is on, with the one she has just tapped and is not drawn yet:
  // on two quick taps Explorar took itself for the lit one and started over
  // (#3416).
  const tapped = useRef<string>(tab)
  useLayoutEffect(() => {
    tapped.current = tab
  }, [tab])
  /** What each tab opens (#2755); the router follows to its path. */
  function tabActions(shell: ShelfScreen) {
    return {
      today: goHome,
      explore: (again?: boolean) => {
        interrupt()
        // Her lit tab starts over; from another one it is as she left it.
        const left =
          device.television || (again ?? tab === 'explore')
            ? undefined
            : lastExplore.last(owner, shell)
        if (left?.search) return returnToSearch(shell, left.search)
        const others = shell.viewers.slice(1)
        discoverFilms(
          returnToShelf(shell),
          others.length ? { grupo: others.map((v) => v.person).join(',') } : {},
        )
      },
      sessions: () => {
        if (!device.television && ownAccount(shell)) return openSessions(shell)
        void open(
          async () => ({
            kind: 'sessions',
            access: await sessionAccess(shell),
            back: shell,
          }),
          pageOpening('sessions', 'list'),
        )
      },
      ask: () => ask(shell),
      friends: () => {
        interrupt()
        setScreen({ kind: 'friends', back: shell, visit: ++visits.current })
      },
      /** The phone's is a page of Você, which Back returns to (#3684). */
      toWatch: () => {
        interrupt()
        setScreen({
          kind: 'toWatch',
          back: shell,
          ...(!device.television && {
            menu: { kind: 'menu', home: rosterOf(shell), back: shell },
          }),
          visit: nextVisit(),
        })
      },
      you: () => openYou(shell),
      search: () => {
        interrupt()
        openSearch(returnToShelf(shell))
      },
    }
  }
  /** O que assistir? for more like the title of `screen`. */
  const askSimilar = (screen: ShelfScreen, film: Film) =>
    ask(screen, similarDraft(film))
  /** O que assistir? with the person of `from`; Back returns to her page. */
  const askWith = (from: NameScreen, id: string, name: string) =>
    ask(from.back, personDraft(id, name), { ...from, name })
  /** Explorar with `filters`, from a theme of the Parecidos of a title (#3842)
   * or the page of a studio, a country or a language (#3818); Back returns to
   * it. Hers alone, as a link's filters. */
  const exploreFrom = (screen: ShelfScreen | FacetScreen, filters: Filters) => {
    interrupt()
    discoverFilms(
      {
        ...returnToShelf(screen.kind === 'facet' ? screen.back : screen),
        exploredFrom: screen,
        search: { query: '', filters },
      },
      filters,
    )
  }
  /** A title with no card to bring its name: the page itself says it. `from`:
   * the page Back returns to. */
  function openTitle(
    shell: ShelfScreen,
    id: string,
    from?: ShelfScreen['from'],
    /** The episode a show's page opens on, as `T2E5`. */
    lookupCode?: string,
    /** The season it opens on, for one the Catálogo may not have yet. */
    newSeason?: number,
  ) {
    void open(
      async () => {
        const page = await client.title(shell.chooser.person, id)
        return {
          ...returnToShelf(shell),
          from,
          film: { ...linkedFilm(page, lookupCode), newSeason },
        }
      },
      { shape: 'film' },
    )
  }
  /** A page a link asks for (#2755), from the site or as `finder://`. One that needs her shelves waits for them. */
  function openPlace(place: Place) {
    // The TV shows this QR, it never opens one.
    if (place.page === 'control' && device.television) return
    if (place.page === 'site') {
      // In a browser, never in the app: the site's verified link would come
      // straight back here (#2788).
      openWeb(placePath(place))
      return
    }
    const asked = 'filters' in place ? place.filters : undefined
    const filters = place.page === 'explore' ? place.filters : undefined
    const season = place.page === 'title' ? place.season : undefined
    if (!asked && season === undefined && placePath(place) === shownPath) return
    if (place.page === 'downloads') return downloads()
    const shell = shelfShell
    // Início is where her launch lands anyway.
    if (!shell) {
      if (place.page !== 'today') waitingPlace.current = place
      if (place.page === 'control')
        toast('Entre na Casa da TV para conectar o celular.')
      return
    }
    if (filters) {
      interrupt()
      // Hers alone, as the link says it: a group would drop its order and
      // its marks. The kept filters stay until she changes one of these.
      return discoverFilms(
        {
          ...returnToShelf(shell),
          search: { query: filters.q ?? '', filters },
        },
        filters,
      )
    }
    switch (place.page) {
      case 'title':
        return openTitle(shell, place.id, undefined, undefined, season)
      case 'facet':
        interrupt()
        return setScreen(
          facetScreen(returnToShelf(shell), place.facet, {
            filters: place.filters,
          }),
        )
      case 'name':
        interrupt()
        return setScreen(nameScreen(returnToShelf(shell), place, place.filters))
      case 'control':
        // The remote says how it went.
        claimRemote(place.code)
        return openRemote()
      case 'session':
        return void open(
          async () => ({
            kind: 'session',
            id: place.id,
            access: await sessionAccess(shell),
            back: shell,
          }),
          pageOpening('session', 'list'),
        )
      case 'friends':
        if (device.television) return settings(shell)
        return tabActions(shell).friends()
      case 'search':
        return tabActions(shell)[device.television ? 'search' : 'explore']()
      case 'services':
        return openServices({ open }, shell)
      default:
        return tabActions(shell)[place.page]()
    }
  }
  /** Ler QR, in Você on the phone (#3038), from `person`'s profile. */
  const scanQr = (person: string) =>
    void readQr({
      person,
      session: invitation.follow,
      household: householdLink.follow,
      control: (code) => openPlace({ page: 'control', code }),
    })
  const openLink = useEffectEvent((place: Place) => {
    // The invitation is a window over every page: the link's page would open
    // behind it (#2918). It stays while the page has to wait for a login.
    if (place.page === 'downloads' || (shelfShell && place.page !== 'site'))
      invitation.exit()
    openPlace(place)
  })
  useEffect(() => listenLinks((place) => openLink(place)), [])
  // Ver mais detalhes in the player (#3466): it closes, and the title's page
  // is behind it, a show's on the episode that played.
  const openPlayed = useEffectEvent((film: string, code?: string) => {
    if (!shelfShell || !code)
      return openLink({ page: 'title', id: film, show: !!code })
    if (screen.kind === 'shelf' && screen.film?.id === film)
      return setScreen({
        ...screen,
        film: { ...screen.film, lookupCode: code },
      })
    openTitle(shelfShell, film, undefined, code)
  })
  const [conversation, setConversation] = useState<{
    person: string
    target: string
    code: string
  }>()
  useEffect(() => {
    return visit.listen('FinderPlayerDetails', (data: string) => {
      const {
        film,
        code,
        conversation: comments,
        person,
      } = JSON.parse(data) as {
        conversation?: boolean
        person?: string
        film: string
        code?: string
      }
      const parts = code?.match(/^T(\d+):?E(\d+)$/)
      if (comments && person && code && parts) {
        setConversation({
          person,
          code,
          target: `episode:${film}.${parts[1]}.${parts[2]}`,
        })
        return
      }
      openPlayed(film, code)
    })
  }, [])
  // A link that came before her shelves opens once they are here.
  const ready = !!shelfShell
  const openWaiting = useEffectEvent(() => {
    const place = waitingPlace.current
    waitingPlace.current = undefined
    if (place) openPlace(place)
  })
  useEffect(() => {
    if (ready) openWaiting()
  }, [ready])
  const rootTab = shownPath && ROOT_TABS[shownPath]
  function navigation(shell: ShelfScreen) {
    // As the Casa has them now: she may have just changed her Avatar.
    const { profiles } = rosterOf(shell)
    const faces = watching(shell).map(
      (viewer) => profiles.find((p) => p.person === viewer.person) ?? viewer,
    )
    const go = tabActions(shell)
    return deviceDestinations(device.television).map(({ id, label, icon }) => ({
      id,
      name: label,
      icon,
      // Her tab opens its page, and the page its path; her tab again starts
      // it over.
      go: () => {
        // The TV's menu on the page she is on: the remote goes back into it.
        if (device.television && id === rootTab && landShown()) return
        const again = tapped.current === id
        tapped.current = id
        go[id](again)
        if (!device.television && again) toTop()
      },
      // On the TV her face is the menu's first item (#3673).
      faces: id === 'you' && !device.television ? faces : undefined,
      waits: id === 'you' && notices.mark,
    }))
  }
  const askFilm = (shell: ShelfScreen) => tabActions(shell).ask()
  const tvSearch =
    device.television &&
    screen.kind === 'shelf' &&
    !!screen.search &&
    !screen.search.filters &&
    (page === 'search' || !!screen.film)
  const actions = {
    accountChanged,
    administer,
    askFilm,
    askSimilar,
    askWith,
    back,
    changeGroup,
    changeTo,
    continueAccount,
    discoverFilms,
    downloads,
    downloadsFrom,
    /** Tenho um código de Sessão. */
    enterSession: invitation.enter,
    exploreFrom,
    goHome,
    openStarted: (back: ShelfScreen) => {
      interrupt()
      toWatch.fromHome()
      setScreen({ kind: 'toWatch', back, visit: nextVisit() })
    },
    /** The page of a tab, as its button in the menu opens it. */
    goTo: (shell: ShelfScreen, id: Tab) =>
      navigation(shell)
        .find((item) => item.id === id)
        ?.go(),
    leaveAdministration,
    profileChanged,
    library,
    liveSearch,
    openHousehold,
    openPlace,
    openSearch,
    /** A row of a Histórico, or the TV's remote, opens its title once her shelves are behind it;
     * Back returns to `from`. */
    openTitleFrom: (
      from: ShelfScreen['from'],
      id: string,
      lookupCode?: string,
    ) => {
      if (shelfShell) openTitle(shelfShell, id, from, lookupCode)
    },
    profileSettings,
    report,
    scanQr,
    settings,
    shortcut,
    showShelf,
    switchProfile: () => switchProfile(),
    watchHere: (title: TvTitle) => {
      if (shelfShell) void showFromTv(title, shelfShell, watch)
    },
    watchTogether: () => switchProfile(true),
  } satisfies Record<(typeof ACTIONS)[number], unknown>
  const [latest] = useState(() => latestActions<typeof actions>(ACTIONS))
  useLayoutEffect(() => latest.keep(actions))
  // What the pages take. Nothing here is made at each drawing: one
  // such value would draw them at every change.
  const drawn = {
    ...latest.actions,
    afterDownload,
    askPlaybackTerms,
    cardWidth,
    choosePosters: kept.choose,
    column,
    /** No connection, or none for Início's own question (#2955). */
    cutOff: !!offline || unanswered,
    forgetTarget,
    /** Others watch with her in the shell behind the page. */
    group: !!shelfShell && shelfShell.viewers.length > 1,
    homeResume,
    household,
    inShell: !!shelfShell,
    interrupt,
    lastShelf,
    launchPhone,
    marks,
    notices: notices.notices,
    offline: !!offline,
    open,
    openViewers,
    phone,
    place,
    playback,
    posterSize: kept.size,
    posterWidth,
    rail,
    rememberColumn,
    requestAndReread: notices.notices.requestAndReread,
    selected,
    setHousehold,
    setPlayback,
    setSavedThemes,
    setScreen,
    setSelected,
    setStage,
    setUnanswered,
    setViewingRevision,
    skip,
    skipped,
    snapshot,
    stage,
    target,
    toWatch,
    /** What she has not finished, in Continuar assistindo. */
    unfinished: shelfShell?.shelf.unfinished,
    verifiedPerson,
    /** Who chooses in the shell behind the page. */
    viewer: viewer?.person,
    viewingRevision,
    /** What waits for her on the TV, in Você. */
    waiting: notices.shown,
    watch,
    width: pageWidth(width, beside),
  }
  return {
    beside,
    cardWidth,
    downloads,
    enterHousehold,
    exiting,
    goHome,
    heading,
    householdLink,
    invitation,
    leaveUnopened,
    navigation,
    offline,
    openRemote,
    owner,
    conversation:
      conversation &&
      shelfShell &&
      conversation.person === shelfShell.chooser.person &&
      !watching(shelfShell).some((p) => p.child)
        ? {
            target: conversation.target,
            code: conversation.code,
            viewer: conversation.person,
            account: accountOf(conversation.person, verifiedPerson),
            close: () => setConversation(undefined),
          }
        : undefined,
    pages: pageParts(drawn),
    phone,
    playbackTerms,
    preference,
    profileMenu,
    rail,
    report,
    screen,
    segments,
    shelfShell,
    shownPath,
    backs,
    stage,
    system,
    tab,
    tvSearch,
  }
}

/** What each page takes. */
export type Pages = ReturnType<typeof useApp>['pages']
