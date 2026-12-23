// The site's Tailwind classes on the phone and the TV (#2150).
import { BackLink, ListRow, PageTitle } from './page-parts'
import './global.css'
import { PhoneInbox } from './phone-inbox'
import { Disconnect } from './disconnect'
import { Palette, useColors } from './palette'
import { deviceDestinations } from './navigation'
import { backStep } from './back'
import {
  inShellPath,
  placePath,
  routeMove,
  screenPath,
  type Place,
} from './routes'
import {
  useFocusEffect,
  usePathname,
  useRouter,
  useSegments,
} from 'expo-router'
import { pageFrame, toTop, type PageFrame } from './page-frame'
import { focusRoom, PageFrameContext } from './use-landing'
import { Routes, Transient, type FinderRoutes } from './route-page'
import {
  type ThemePreference,
  viewerTheme,
  viewingScreen,
} from './viewer-theme'
import {
  showAction,
  seasonFor,
  chooseEpisode,
  caughtUpLabel,
  type ShowProgressView,
} from './title-page'
import { TvSearch } from './tv-search'
import {
  restoreCard,
  groupShelf,
  cardInfo,
  cardLabel,
  returnToShelf,
  withProgress,
} from './home'
import { PhoneEpisode, SeasonSelector } from './phone-episodes'
import {
  Catalog,
  CardMenu,
  Brand,
  Navigation,
  TitleCard,
  heading,
  body,
} from './cinema'
import { phoneDestination } from './send-to-phone'
import { useEditSync } from './use-edit-sync'
import { Casting } from './casting'
import { catalogPage, highlightVisit } from './catalog-memory'
import { listenLinks } from './incoming-link'
import { viewerFilters } from './filter-fields'
import { Manage } from './manage'
import {
  discoveryStatus,
  usePredictionRetry,
  type Filters,
  type Discovery,
} from './discovery'
import { FilterScreen, type FilterScreenProps } from './filter-screens'
import {
  clockText,
  playbackStatus,
  liveController,
  playbackButtons,
  type RemoteFrame,
} from './live'
import {
  type ReactNode,
  type SetStateAction,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  useColorScheme,
  AppState,
  Linking,
  BackHandler,
  DeviceEventEmitter,
  Image,
  ScrollView,
  Text,
  ToastAndroid,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { ViewNode } from './native-refs'
import { FinderDevice } from './device'
import { EXIT_HINT, exitGuard } from './last-viewers'
import { catalogLayout, pageWidth } from './viewport'
import { episodesFocus, type EpisodesStep } from './tv-focus'
import { useViewport, ViewportRoot } from './viewport-root'
import { Input } from './ui/input'
import { SearchField } from './search-field'
import { Library, DownloadAction, DownloadDestination } from './downloads'
import {
  Choice,
  Credential,
  label,
  Login,
  Viewers,
  WatchTogether,
  Ratings,
  PinPrompt,
  ProfileAvatar,
  link,
  primaryLabel,
} from './access'
import { PlayLabel } from './play-action'
import {
  afterViewing,
  updateLibrary,
  type DownloadEvent,
  downloadReceiver,
  discoveryViewers,
  screenNavigation,
  finderClient,
  type Episode,
  type Season,
  type Download,
  type Home,
  pairingWatch,
  halfWatched,
  phoneAction,
  type PhonePlayback,
  type Profile,
  type ShelfData,
} from './client'
import {
  canExpand,
  catalogSearch,
  titleFilters,
  searchEntry,
  preferredHighlight,
  galleryText,
  chipVisit,
  galleryVisit,
  keyboardGallery,
  titleDetail,
  TitleSearch,
  type Search,
} from './title-search'
import { tvTitleSearch, searchRequest, searchScope } from './tv-title-search'
import {
  playbackChooser,
  viewingSelection,
  targetViewing,
  launchPhoneViewing,
  listenHandoff,
  pendingLinks,
  type readHandoff,
} from './handoff'
import { EpisodePicker, Shelf, type Film } from './screens'
import { theme } from './theme'
import { SETTINGS } from './settings'
import { QualitySettings, SettingsMenu, type MenuRow } from './settings-screens'
import { avatarImage } from './avatars'
import { PairScreen } from './pair-screen'
import { confirmEpisodes, episodeCounts } from './episode-marks'
import { useShowProgress } from './show-progress'
import { personalClient } from './personal'
import { receiveFailures } from './failure-report'
import { appFailures, reportPage } from './app-failure-report'
import { optionRowLabel } from './player-options'
import * as Updates from 'expo-updates'
import { bundleName, routeOf, watchErrors } from './app-errors'
import version from './app-version.json'
import { FailureNotice, FailureReportsScreen } from './failure-notice'
import { PersonalArea } from './personal-screens'
import { ImportScreen } from './import-screen'
import { PersonalStatsArea } from './personal-stats-screen'
import { PairedFriends, TvSocial, type SocialSection } from './tv-social'
import { SiteQrScreen } from './site-links'
import { TasteScreen } from './taste-screen'
import type { SitePath } from './site-pages'
import {
  opening,
  screenTab,
  shellAfter,
  shellChrome,
  shelfMemory,
  recoveringShelves,
  shelfRecovery,
  freshScreen,
  predictionOrder,
  pageOpening,
  homeReturn,
  keptAnswer,
  type Opening,
  type Tab,
} from './loading'
import { PageSkeleton, ResultsSkeleton } from './page-skeleton'
import { Skeleton } from './ui/skeleton'
import { GridRating } from './grid-rating'
import { ExploreChips, FiltersChip } from './explore-chips'
import { EXPLORE_WORDS } from './explore-words'
import { ViewingChoices } from './viewing-choices'
import { useCardMarks } from './card-marks'
import { SuppliedChoice } from './supplied-choice'
import { TellSession } from './tell-session'
import { SessionScreen } from './session-screen'
import { InvitationScreen, useInvitation } from './invitation-screen'
import { PlaybackTermsScreen, usePlaybackTerms } from './playback-terms-screen'
import { SessionsScreen } from './sessions-screen'
import { afterFilm, viewerSessions, type SessionAccess } from './session-access'
import { ActionCell, TitleHeader, TitleSections } from './title-sections'
import {
  devicePageStore,
  offlineNote,
  savedOn,
  authorizedPages,
  pageKey,
  deadline,
  phoneRead,
} from './page-cache'
import { ask } from './question'
import { Questions } from './questions'
import { toast } from './toast'

const device: {
  origin: string
  practiced: boolean
  finishPractice(): void
  television: boolean
  updates(manual: boolean): void
  updateScreen(safe: boolean, ready: boolean): void
  editingForm: (active: boolean) => void
  view(body: string): void
  /** Looks for the sources [body] would play, ahead of the tap (#2803); null when its page was left. */
  prepare(body: string | null): void
  control(action: string, body: string): void
  call(action: string, body: string | null): Promise<string>
  /** Writes what is about to close the app (#2935). */
  crashed: (failure: string) => void
} = FinderDevice
const globals = globalThis as {
  ErrorUtils?: Parameters<typeof watchErrors>[0]['errors']
  HermesInternal?: Parameters<typeof watchErrors>[0]['hermes']
}
/** Hears the errors of every screen (#2935), and where she is as one comes. */
const lookAt = watchErrors({
  errors: globals.ErrorUtils,
  hermes: globals.HermesInternal,
  bundle: bundleName(
    version.code,
    Updates.isEmbeddedLaunch ? null : Updates.updateId,
  ),
  call: (action, body) => device.call(action, body),
  crashed: device.crashed,
})
let practiced = device.practiced
function finishPractice() {
  practiced = true
  device.finishPractice()
}
async function network(action: string, body?: Record<string, unknown>) {
  return JSON.parse(
    await device.call(action, body ? JSON.stringify(body) : null),
  )
}
/** A page of the site the app has none for, in the browser. */
function openWeb(path: string) {
  device
    .call('navegador', JSON.stringify({ path }))
    .catch(() => toast('Não foi possível abrir o navegador.'))
}
/** The native player, with the play's JSON. */
const openPlayer = (body: string) => device.view(body)
const leaveReady = () => () => {
  device.prepare(null)
}
/** A title page she stays on gets the play of its main button ready (#2803).
 * On the phone a page she opens over it leaves it mounted (#2755), so it is
 * the focus, not the mount, that says whether she is on it. */
function GetReady({ body }: { body: string }) {
  useFocusEffect(
    useCallback(() => {
      let timer = setTimeout(() => device.prepare(body), 1000)
      // What waited closed when the app left the screen.
      const back = AppState.addEventListener('change', (state) => {
        clearTimeout(timer)
        if (state === 'active')
          timer = setTimeout(() => device.prepare(body), 1000)
      })
      return () => {
        clearTimeout(timer)
        back.remove()
      }
    }, [body]),
  )
  useFocusEffect(leaveReady)
  return null
}
/** The step of a failed play that asks the Termos de reprodução (#2611), with
 * the play's household and attendees after it, from the native player. */
const TERMS_RECOVERY = 'terms '
/** A title a link opened: the player, and what kept it from opening. The
 * link is spent unless a Continuar no app waits for the right profile. */
function showViewing(
  opened: Awaited<ReturnType<typeof targetViewing>>,
  spend: () => void,
  watch: (body: string) => void,
) {
  if (!opened.keep) spend()
  if (opened.notice) toast(opened.notice)
  if (opened.viewing) watch(JSON.stringify(opened.viewing))
  else if (!opened.notice) toast('Não foi possível encontrar esse episódio.')
}
/** A Continuar no app she has not opened yet, kept on the phone (#2577). */
const pendingLink = pendingLinks({
  read: async () => {
    const held = JSON.parse(await device.call('continuacao', null)) as unknown
    return typeof held === 'string' ? held : null
  },
  write: async (held) =>
    void (await device.call(
      'continuacao',
      JSON.stringify({ held: held ?? '' }),
    )),
})
/** What she has seen stays on the device across launches (#2152). */
const pages = authorizedPages(
  network,
  devicePageStore((action, body) => device.call(action, body)),
)
const request = pages.request
const client = finderClient(request)

const receiver = downloadReceiver(network)
const liveClient = finderClient((action, body) =>
  pages.request(action, body, true),
)
const account = personalClient(request, device.origin)
// Identity must come from the live grant, never a kept profile page.
const liveAccount = personalClient(network)
/** Her open Sessões, kept for Início's Sessão de hoje (#2711). */
const keptSessions = keptAnswer(liveAccount.sessions)
/** The TV's QR of a page of the site (#2173), drawn natively. */
const siteQr = async (path: SitePath) =>
  (await network('site-qr', { path })) as { url: string; qr: string }
function DeviceName({
  name,
  id,
  refresh,
}: {
  name?: string
  id: string
  refresh: () => void
}) {
  const [value, setValue] = useState(name ?? '')
  const [editing, edit] = useState(false)
  const [error, fail] = useState(false)
  const [saving, save] = useState(false)
  useEffect(() => {
    device.editingForm(editing || saving)
    return () => device.editingForm(false)
  }, [editing, saving])
  async function rename() {
    if (saving || !value.trim()) return
    save(true)
    try {
      await request('nome', { name: value.trim() })
      refresh()
    } catch {
      fail(true)
      save(false)
    }
  }
  return (
    <>
      <Text className={body} style={{ marginTop: 12 }}>
        {name ?? 'Aparelho'} · {id.slice(-4).toUpperCase()}
      </Text>
      {editing ? (
        <>
          <Credential
            limit={48}
            title="Nome do aparelho"
            value={value}
            change={setValue}
            television={device.television}
            secret={false}
          />
          {error && (
            <Text accessibilityRole="alert" className={body}>
              Não foi possível salvar o nome.
            </Text>
          )}
          <Choice onPress={() => void rename()}>
            <Text className={label}>
              {saving ? 'Salvando…' : 'Salvar nome'}
            </Text>
          </Choice>
          <Choice quiet onPress={() => edit(false)}>
            <Text className={label}>Cancelar</Text>
          </Choice>
        </>
      ) : (
        <Choice quiet onPress={() => edit(true)}>
          <Text className={label}>Renomear aparelho</Text>
        </Choice>
      )}
    </>
  )
}
function StorageSettings({ television }: { television: boolean }) {
  const limits = television ? [4096, 2048, 1024, 512, 0] : [1024, 512, 0]
  const [status, show] = useState<{ limit: number; available: number }>()
  const [notice, tell] = useState('')
  async function configure(input: { limit?: number; clear?: boolean } = {}) {
    try {
      const next = await network('cache', input)
      if (input.clear || input.limit !== undefined) await pages.clear()
      show(next)
      tell(input.clear ? 'Cache limpo.' : '')
    } catch {
      tell(
        'Não foi possível atualizar o cache. Escolha o limite ou limpe o cache novamente.',
      )
    }
  }
  useEffect(() => {
    void network('cache').then(show, () =>
      tell('Não foi possível ler o cache.'),
    )
  }, [])
  return (
    <>
      <Text className={heading}>Cache automático</Text>
      {!status && notice !== '' && (
        <Choice quiet onPress={() => void configure()}>
          <Text className={link}>Tentar novamente</Text>
        </Choice>
      )}
      {status && (
        <>
          <Text className={body}>
            Páginas e vídeos compatíveis · até {status.available} MB agora.
            Alterar o limite limpa o cache. Os downloads ficam separados.
          </Text>
          {limits.map((limit) => (
            <Choice
              key={limit}
              selected={!television && limit === status.limit}
              quiet
              onPress={() => {
                if (limit !== status.limit) void configure({ limit })
              }}
            >
              <Text className={label}>
                {limit === status.limit ? '✓ ' : ''}
                {limit === 0
                  ? 'Não guardar vídeos'
                  : limit === limits[0]
                    ? television
                      ? 'Automático · até 4 GB'
                      : 'Automático · até 1 GB'
                    : 'Até ' + limit + ' MB'}
              </Text>
            </Choice>
          ))}
          <Choice quiet onPress={() => void configure({ clear: true })}>
            <Text className={link}>Limpar páginas e vídeos em cache</Text>
          </Choice>
        </>
      )}
      {notice !== '' && (
        <Text accessibilityRole="alert" className={body}>
          {notice}
        </Text>
      )}
    </>
  )
}
function DeviceQuality() {
  const [value, setValue] = useState<number>()
  const [retry, setRetry] = useState<{ maxResolution?: number }>()
  async function change(input?: { maxResolution?: number }) {
    try {
      const result = await network('qualidade', input)
      if (
        input?.maxResolution !== undefined &&
        result.maxResolution !== input.maxResolution
      )
        return setRetry(input)
      setValue(result.maxResolution)
      setRetry(undefined)
    } catch {
      setRetry(input ?? {})
    }
  }
  useEffect(() => {
    network('qualidade').then(
      (read: { maxResolution: number }) => setValue(read.maxResolution),
      () => setRetry({}),
    )
  }, [])
  return (
    <>
      {retry && (
        <>
          <Text accessibilityRole="alert" className={body}>
            {retry.maxResolution
              ? 'Não foi possível salvar a qualidade.'
              : 'Não foi possível ler a qualidade.'}
          </Text>
          <Choice quiet onPress={() => void change(retry)}>
            <Text className={link}>Tentar novamente</Text>
          </Choice>
        </>
      )}
      {(value !== undefined || !retry) && (
        <QualitySettings
          value={value}
          choose={(maxResolution) => void change({ maxResolution })}
        />
      )}
    </>
  )
}
type ProfilesHome = Extract<Home, { kind: 'profiles' }>
/** What a Casa an admin has not let play shows in place of the play action (#2610). */
const PLAYBACK_OFF = 'A reprodução não está liberada nesta Casa.'
/** A launch that says nothing for a minute offers Tentar novamente (#2885). */
const START_TIMEOUT = 60000
type ShelfScreen = Extract<Screen, { kind: 'shelf' }>
type SessionsScreen = {
  kind: 'sessions'
  access: SessionAccess
  back: ShelfScreen
}
/** Relatórios de falha of `person`, as Você read her profile now. */
function reportsOf(person: string, menu: Menu): Screen {
  const profile = menu.home.profiles.find((p) => p.person === person)
  return profile ? { kind: 'reports', profile, menu } : menu
}
/** The pages of hers Você opens (#1952). */
type Shortcut =
  | 'friends'
  | 'history'
  | 'lists'
  | 'taste'
  | 'stats'
  | 'review'
  | 'preview'
/** The avatar menu (#1952); from the shelves it goes back to them. */
type Menu = {
  focus?: MenuRow
  kind: 'menu'
  home: ProfilesHome
  back?: ShelfScreen
}
type Screen =
  | Opening
  /** Sua Conta on a phone (#2102), back to where it opened. */
  | {
      kind: 'you'
      initial?: {
        person: string
        kind: 'stats' | 'history' | 'lists' | 'review'
      }
      back?: Screen
    }
  | { kind: 'friends'; back: ShelfScreen }
  /** The open Sessões and Pedir filme (#2172), back to the home. */
  | SessionsScreen
  /** A Sessão (#2156), back to the list it opened from, or the home. */
  | {
      kind: 'session'
      id: string
      access: SessionAccess
      back: ShelfScreen
      list?: SessionsScreen
      originCard?: string
    }
  | { kind: 'accounts'; id: string; profiles: Profile[]; menu?: Menu }
  | Menu
  | { kind: 'device'; home: ProfilesHome; menu: Menu }
  /** Relatórios de falha of the profile in use (#2930). */
  | { kind: 'reports'; profile: Profile; menu: Menu }
  | { kind: 'import'; menu: Menu; profile: Profile }
  | { kind: 'site'; target?: SitePath; menu: Menu }
  /** Her Perfil and Listas on the TV (#2155), back to the menu. */
  | {
      kind: 'social'
      section: SocialSection | 'friends' | 'taste' | 'stats' | 'review'
      person: string
      menu: Menu
    }
  | {
      kind: 'administration'
      id: string
      code: string
      personal?: string
      path?: string
      /** Her Você, when she came from it: leaving goes back to it. */
      menu?: Menu
    }
  /** `tab`: the page that failed keeps her tabs (#2170). */
  | {
      kind: 'error'
      retry?: ScreenLoader
      /** What she was opening (#2709): the same options try it again. */
      options?: OpenOptions
      timeout?: boolean
      tab?: Tab
    }
  | Awaited<ReturnType<typeof client.startPhone>>
  | { kind: 'unlock'; person: string; name: string }
  | { kind: 'library'; person: string; name: string; films: Download[] }
  | {
      kind: 'shelf'
      household: string
      shelf: ShelfData
      recovery?: Promise<
        { kind: 'ready'; shelf: ShelfData } | { kind: 'refused' | 'failed' }
      >
      failedShelves?: boolean
      film?: Film & { lookupCode?: string }
      fromSession?: Extract<Screen, { kind: 'session' }>
      /** The Histórico whose row opened this title (#2885). */
      from?: Extract<Screen, { kind: 'you' | 'friends' | 'social' }>
      target: boolean
      /** The Casa plays nothing (#2610): no play action, no download. */
      playback?: false
      viewers: Profile[]
      chooser: Profile
      profiles: Profile[]
      search?: Search
      /** Her shelves on their way at a cold launch: the shell's Início
       * opens them (#2170). */
      pending?: ScreenLoader
    }

const home = device.television ? client.home : client.onlinePhone

function PhoneRemote({
  onHome,
  downloads,
  inDownloads,
  film,
  household,
  person,
  viewer,
  closed,
  beforeCast,
}: {
  onHome: () => void
  downloads: () => void
  inDownloads: boolean
  film?: Film
  /** The Casa plays nothing (#2610): no "Assistir na TV". */
  closed?: boolean
  /** Asks her the Termos de reprodução (#2611) on the phone, when she has
   * not accepted them, before the TV plays as her. */
  beforeCast: (cast: () => void) => void
  household: string
  person: string
  viewer: string
}) {
  const [destination, setDestination] = useState('')
  const color = useColors()
  const [frame, setFrame] = useState<RemoteFrame>()
  const [remote] = useState(() =>
    liveController((message) =>
      device.control('send', JSON.stringify(message)),
    ),
  )
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderControl',
      (data: string) => {
        const next = JSON.parse(data) as RemoteFrame
        remote.receive(next)
        setFrame(next)
      },
    )
    return () => {
      listener.remove()
      device.control('close', '')
    }
  }, [remote])
  function action(title: string, run: () => void, key = title) {
    return (
      <Choice key={key} onPress={run}>
        <Text className={label}>{title}</Text>
      </Choice>
    )
  }
  const { height } = useViewport()
  const inactive = !frame || frame.type === 'closed'
  return (
    <View
      style={{
        paddingHorizontal: 18,
        paddingTop: height < 480 ? 8 : 20,
        paddingBottom: 10,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <Brand onHome={onHome} />
        <Choice
          compact
          quiet
          onPress={downloads}
          selected={inDownloads}
          accessibilityLabel="Downloads"
        >
          <Image
            source={{ uri: 'asset:/download.png' }}
            style={{
              width: 24,
              height: 24,
              tintColor: inDownloads ? color.brandInk : color.fg,
            }}
          />
        </Choice>
        {inactive && (
          <Choice
            compact
            accessibilityLabel="Controlar uma TV"
            onPress={() =>
              device.control(
                'open',
                JSON.stringify({ type: 'list', household, person }),
              )
            }
          >
            <Text className={label} numberOfLines={1}>
              Controlar TV
            </Text>
          </Choice>
        )}
      </View>
      {frame?.type === 'closed' && (
        <Text className={label}>Controle desconectado.</Text>
      )}
      {!inactive && (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={{ maxHeight: Math.min(320, height * 0.42) }}
        >
          <View style={{ gap: 8 }}>
            {frame.type !== 'list' && (
              <Text className={label}>
                Transmitir como {viewer} · TV {destination}
              </Text>
            )}
            {frame.type === 'list' &&
              (frame.ids.length ? (
                frame.ids.map((id) =>
                  action('TV ' + id.slice(-4).toUpperCase(), () => {
                    setDestination(id.slice(-4).toUpperCase())
                    device.control(
                      'send',
                      JSON.stringify({
                        type: 'request',
                        household,
                        person,
                        id,
                      }),
                    )
                  }),
                )
              ) : (
                <Text className={label}>Nenhuma TV em reprodução.</Text>
              ))}
            {frame.type === 'waiting' && (
              <Text className={label}>
                Confirme o controle {frame.controller.slice(-4).toUpperCase()}{' '}
                na TV.
              </Text>
            )}
            {frame.type === 'ready' &&
              (closed ? (
                <Text className={label}>{PLAYBACK_OFF}</Text>
              ) : film ? (
                action('Assistir na TV · ' + film.title, () =>
                  beforeCast(() => remote.cast({ film: film.id })),
                )
              ) : (
                <Text className={label}>
                  Escolha um filme para assistir na TV.
                </Text>
              ))}
            {frame.type === 'idle' && (
              <Text className={label}>Sem reprodução na TV.</Text>
            )}
            {frame.type === 'state' && (
              <>
                <Text className={label}>{playbackStatus(frame)}</Text>
                {playbackButtons(frame, remote).map(({ label: title, run }) =>
                  action(title, run),
                )}
              </>
            )}
            {(frame.type === 'ready' || frame.type === 'state') && (
              <Casting
                key={frame.type === 'ready' ? 'ready' : frame.generation}
                remote={remote}
                load={() =>
                  network('transmitir', { household, attendees: [person] })
                }
                button={action}
                message={(text) => <Text className={label}>{text}</Text>}
                search={(query, update) => (
                  <Input
                    className="border-0"
                    accessibilityLabel="Buscar filme ou episódio"
                    placeholder="Buscar filme ou episódio"
                    value={query}
                    onChangeText={update}
                  />
                )}
              />
            )}
            {action('Sair do controle', () => {
              device.control('close', '')
              setFrame(undefined)
            })}
          </View>
        </ScrollView>
      )}
    </View>
  )
}

function ShowEpisodes({
  lookupCode,
  reveal,
  chooser,
  show,
  seriesImage,
  resume,
  download,
  paired,
  initialAttendees,
  profiles,
  play,
  getReady,
  viewerProgress,
  header,
  actions,
}: {
  lookupCode?: string
  reveal: (target: ViewNode) => void
  chooser: Pick<Profile, 'person' | 'name'>
  viewerProgress?: ShowProgressView
  /** The top of the page, with the series' play action in it. */
  header: (play?: ReactNode) => ReactNode
  actions: ReactNode
  show: string
  seriesImage?: string | null
  resume?: { episode?: Episode; position: number }
  paired?: (season: number, episodeId?: string) => ReactNode
  download: (target: Season | Episode) => ReactNode
  initialAttendees: string[]
  profiles: Profile[]
  play: (episode: Episode, attendees: string[]) => void
  getReady: (episode: Episode, attendees: string[]) => ReactNode
}) {
  const [pairedClient] = useState(() =>
    personalClient(async (_, input) =>
      network('acao', {
        ...(input.body as Record<string, unknown> | undefined),
        acao: input.path,
        person: chooser.person,
        film: show,
      }),
    ),
  )
  const history = useShowProgress(
    show,
    chooser.person,
    chooser.name,
    device.television ? undefined : liveAccount,
    pairedClient,
  )
  const [menu, setMenu] = useState<string>()
  const { progress } = history
  const [seasons, setSeasons] = useState<Season[] | null>()
  const [current, setCurrent] = useState<number | undefined>(() =>
    lookupCode ? Number(/^T(\d+)E/.exec(lookupCode)?.[1]) : undefined,
  )
  const [savedAt, setSavedAt] = useState<string>()
  const person = initialAttendees[0]
  const [tvAttendees, setAttendees] = useState(initialAttendees)
  const attendees = device.television ? tvAttendees : initialAttendees
  const [locked, setLocked] = useState<Profile>()
  const [step, setStep] = useState<EpisodesStep>('opened')
  // Android scrolls to a new focus target only after the rows have a layout.
  const targetRef = useRef<ViewNode>(null)
  const viewer = progress?.person === chooser.person ? progress : viewerProgress
  const interrupted = resume?.position ? resume.episode?.episode : undefined
  const { play: primary, caughtUp } = showAction(
    seasons?.flatMap((s) => s.episodes.filter((e) => e.playable)) ?? [],
    attendees.includes(chooser.person) ? viewer : undefined,
    attendees.includes(chooser.person) ? interrupted : undefined,
  )
  // Heard while the page is open: the server answers after the kept rows show.
  useEffect(
    () =>
      pages.listen((event) => {
        if (
          !('key' in event) ||
          event.key !== pageKey('episodios', { person, show })
        )
          return
        if (event.kind === 'saved' && device.television)
          setSavedAt(event.savedAt)
        if (event.kind === 'current' || event.kind === 'fresh')
          setSavedAt(undefined)
        if (event.kind === 'fresh')
          void client.seasons(person, show).then(setSeasons, () => undefined)
      }),
    [person, show],
  )
  useEffect(() => {
    let active = true
    if (seasons !== undefined) return
    void client.seasons(person, show).then(
      (rows) => {
        if (active) setSeasons(rows)
      },
      () => {
        if (active) setSeasons(null)
      },
    )
    return () => {
      active = false
    }
  }, [person, show, seasons])
  const selectedSeason = seasonFor(seasons ?? [], current, {
    interrupted,
    next: viewer?.next,
  })
  const seasonNumber = selectedSeason?.number
  const [details, setDetails] = useState<ReadonlyMap<string, Episode>>()
  useEffect(() => {
    if (seasonNumber === undefined) return
    const controller = new AbortController()
    void client.seasons(person, show, seasonNumber).then(
      (rows) => {
        const season = rows.find((row) => row.number === seasonNumber)
        if (!controller.signal.aborted && season)
          setDetails(
            new Map(season.episodes.map((item) => [item.episode, item])),
          )
      },
      () => {
        /* The catalog rows stay playable without TMDB. */
      },
    )
    return () => {
      controller.abort()
    }
  }, [person, show, seasonNumber])
  if (seasons === undefined)
    return (
      <>
        {header(<Skeleton className="h-11 min-w-48" />)}
        {actions}
      </>
    )
  if (seasons === null)
    return (
      <>
        {header()}
        {actions}
        <Choice
          onPress={() => {
            setSeasons(undefined)
          }}
        >
          <Text className={label}>Tentar buscar episódios novamente</Text>
        </Choice>
      </>
    )
  if (!selectedSeason)
    return (
      <>
        {header()}
        {actions}
        <Text className={label}>Sem episódios numerados no Catálogo.</Text>
      </>
    )
  if (locked)
    return (
      <>
        {header()}
        <PinPrompt
          profile={locked}
          television={device.television}
          unlock={client.unlock}
          cancel={() => setLocked(undefined)}
          done={() => {
            setAttendees([...attendees, locked.person])
            setLocked(undefined)
          }}
        />
      </>
    )
  const counts = episodeCounts(seasons, new Set(progress?.watched))
  const chosen = selectedSeason
  const target =
    chosen.episodes.find((e) => e.code === lookupCode) ??
    chosen.episodes.find((e) => e.episode === interrupted) ??
    chosen.episodes.find((e) => e.code === viewer?.next) ??
    chosen.episodes[0]
  const focus = episodesFocus(step, !!primary)
  return (
    <>
      {primary && getReady(primary.item, attendees)}
      {header(
        <View className="flex-row flex-wrap items-center gap-2">
          {primary && (
            <Choice
              primary
              preferred={focus.play}
              onPress={() => play(primary.item, attendees)}
            >
              <PlayLabel>{primary.label}</PlayLabel>
            </Choice>
          )}
          {caughtUp && <Text className={label}>{caughtUpLabel}</Text>}
          <Choice
            primary={!primary}
            preferred={focus.choose}
            onPress={() => {
              if (targetRef.current) reveal(targetRef.current)
              setStep('episode')
            }}
          >
            <Text className={primary ? label : primaryLabel}>
              {chooseEpisode}
            </Text>
          </Choice>
        </View>,
      )}
      {device.television && (
        <>
          {savedAt && (
            <Text className={label}>
              Episódios salvos em {savedOn(savedAt)}
            </Text>
          )}
          <Text className={label}>Quem está assistindo?</Text>
          <View className="flex-row flex-wrap gap-2">
            {profiles.map((profile) => {
              const selected = attendees.includes(profile.person)
              const name = (
                <Text
                  className={label}
                  style={{
                    color: selected ? theme.color.brandInk : theme.color.fg,
                  }}
                >
                  {selected ? '✓ ' : ''}
                  {profile.name}
                </Text>
              )
              return profile.person === person ? (
                <View key={person} className="p-[13px]">
                  {name}
                </View>
              ) : (
                <Choice
                  key={profile.person}
                  selected={selected}
                  onPress={() =>
                    !selected && profile.locked
                      ? setLocked(profile)
                      : setAttendees(
                          selected
                            ? attendees.filter((id) => id !== profile.person)
                            : [...attendees, profile.person],
                        )
                  }
                >
                  {name}
                </Choice>
              )
            })}
          </View>
        </>
      )}
      {history.busy ? (
        <Text accessibilityLiveRegion="polite" className={label}>
          Salvando…
        </Text>
      ) : history.failed ? (
        <Choice quiet onPress={history.retry}>
          <Text className={label}>
            {history.failed === 'refresh'
              ? 'Falha ao atualizar o progresso. Atualizar novamente'
              : 'Não foi possível confirmar a gravação. Tentar salvar de novo'}
          </Text>
        </Choice>
      ) : (
        progress && (
          <Text accessibilityLiveRegion="polite" className={label}>
            {progress.name} · {progress.watched.length} de{' '}
            {seasons.reduce((sum, row) => sum + row.episodes.length, 0)} vistos
            {progress.next ? ' · Próximo: ' + progress.next : ''}
          </Text>
        )
      )}
      {actions}
      <EpisodePicker
        seasons={[chosen]}
        resume={interrupted}
        season={(_, rows) => (
          <View style={{ gap: 8 }}>
            <SeasonSelector
              seasons={seasons}
              chosen={chosen}
              select={(number) => {
                setStep('season')
                setCurrent(number)
              }}
              download={
                <>
                  {paired?.(chosen.number)}
                  {download(chosen)}
                </>
              }
            />
            {rows}
          </View>
        )}
        row={(item, resumed) => {
          const watched = (progress ?? viewer)?.watched.includes(item.episode)
          const undo = history.undo === item.episode
          const next = viewer ? viewer.next === item.code : resumed
          const count = counts.get(item.episode) ?? 0
          const mark =
            progress &&
            !history.busy &&
            !history.failed &&
            (undo || !watched) &&
            (!undo && !next && menu !== item.episode ? (
              <Choice
                quiet
                compact
                accessibilityLabel={'Mais sobre ' + item.code}
                onPress={() => setMenu(item.episode)}
              >
                <Text className={label}>•••</Text>
              </Choice>
            ) : (
              <Choice
                quiet
                compact
                accessibilityLabel={
                  (undo ? 'Desfazer marcação até ' : 'Vi até aqui, ') +
                  item.code +
                  ', ' +
                  progress.name
                }
                onPress={() => {
                  setCurrent(item.season)
                  const change = () => {
                    setMenu(undefined)
                    void history.change(item.episode)
                  }
                  if (undo || count <= 1) change()
                  else
                    ask({
                      title: 'Vi até aqui',
                      text: confirmEpisodes(progress.name, count),
                      answers: [{ text: 'Confirmar', onPress: change }],
                    })
                }}
              >
                <Text className={label}>
                  {undo ? 'Desfazer' : 'Vi até aqui'}
                </Text>
              </Choice>
            ))
          return (
            <PhoneEpisode
              key={item.episode}
              targetRef={item === target ? targetRef : undefined}
              preferred={focus.episode && item === target}
              item={details?.get(item.episode) ?? item}
              seriesImage={seriesImage}
              watched={watched}
              resumed={resumed}
              next={next}
              mark={mark}
              position={resumed ? resume?.position : undefined}
              play={() => play(item, attendees)}
              download={
                <>
                  {paired?.(item.season, item.episode)}
                  {download(item)}
                </>
              }
            />
          )
        }}
      />
    </>
  )
}

/** Her pages, one for each kind of screen (#2755). */
type Views = {
  [K in Screen['kind']]: (
    screen: Extract<Screen, { kind: K }>,
    frame: PageFrame,
  ) => ReactNode
}

type ScreenLoader = (isCurrent: () => boolean) => Promise<Screen>

type OpenOptions = Parameters<typeof opening>[1]

/** The screen and the shelf screen whose header and tabs stay on her other
 * pages (#2148). */
function useScreen() {
  const [{ screen, shell }, setState] = useState<{
    screen: Screen
    shell?: Screen
  }>({ screen: opening({ kind: 'start' }, { shape: 'home' }) })
  const setScreen = useCallback((next: SetStateAction<Screen>) => {
    setState((state) => {
      const screen = typeof next === 'function' ? next(state.screen) : next
      return {
        screen,
        shell:
          screen.kind === 'you' && !screen.back
            ? undefined
            : shellAfter(state.shell, screen),
      }
    })
  }, [])
  const [navigation] = useState(screenNavigation)
  const shown = useRef<{ load: ScreenLoader; isCurrent: () => boolean }>(
    undefined,
  )
  const open = useCallback(
    async (load: ScreenLoader, options: OpenOptions = {}) => {
      const { shelves = false } = options
      const isCurrent = navigation.begin()
      shown.current = { load, isCurrent }
      setScreen((current) => opening(current, options))
      try {
        const result = await load(isCurrent)
        if (isCurrent()) setScreen(result)
      } catch (error) {
        if (!isCurrent()) return
        const code =
          error instanceof Object && 'code' in error ? error.code : undefined
        if (shelves && code === 'pair') {
          setScreen({ kind: 'login' })
          return
        }
        setScreen((current) => ({
          kind: 'error',
          retry: load,
          options,
          timeout: code === 'timeout',
          tab: screenTab(current),
        }))
      }
    },
    [navigation, setScreen],
  )
  /** Leaves the page on its way for one she tapped in the shell; what she
   * sees now stays current until she goes elsewhere. */
  const interrupt = useCallback(() => navigation.begin(), [navigation])
  /** A kept page came newer (#2152): the page she is on reads it again,
   * without the skeleton. */
  const reread = useCallback(async () => {
    const last = shown.current
    if (!last?.isCurrent()) return
    const next = await last.load(last.isCurrent).catch(() => undefined)
    if (next && last.isCurrent())
      setScreen((current) => freshScreen(current, next))
  }, [setScreen])
  return {
    screen,
    shelfShell: shell?.kind === 'shelf' ? shell : undefined,
    setScreen,
    open,
    interrupt,
    reread,
    afterDownload: navigation.afterDownload,
  }
}

/** Which page a screen shows, for its frame and its chrome. */
function pageOf(screen: Screen) {
  if (screen.kind !== 'shelf') return screen.kind
  if (screen.film) return 'film'
  if (screen.search?.editing && screen.search.filters) return 'filters'
  return screen.search ? 'search' : 'shelf'
}

/** The width a page takes: one on its way takes that of the page it stands
 * for. */
function layoutOf(screen: Screen) {
  if (screen.kind !== 'start') return pageOf(screen)
  if (screen.shape === 'film') return 'film'
  return screen.shape === 'home' || screen.shape === 'grid' ? 'search' : 'start'
}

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

function Finder({ children }: { children: ReactNode }) {
  useEditSync(account, device.television)
  const invitation = useInvitation()
  const guest = invitation.start !== null
  useEffect(
    () =>
      receiveFailures(
        appFailures(
          (action, body) => device.call(action, body),
          () => guest,
        ),
      ),
    [guest],
  )
  const {
    screen,
    shelfShell,
    setScreen,
    open,
    interrupt,
    reread,
    afterDownload,
  } = useScreen()
  // The Casa was refused while she saw kept pages: start over, as a launch.
  const [lastShelf] = useState(lastShelfMemory)
  const restart = useCallback(() => {
    lastShelf.keep(undefined)
    void open(home, { shelves: true })
  }, [open, lastShelf])
  const { offline, shelves, clearShelves } = useKeptPages(reread, restart)
  useEffect(
    () =>
      pages.listen((event) => {
        if (device.television && event.kind === 'profiles')
          lastShelf.keep(undefined)
      }),
    [lastShelf],
  )
  const playbackTerms = usePlaybackTerms(openPlayer, client.acceptPlaybackTerms)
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
  const recovery = screen.kind === 'shelf' ? screen.recovery : undefined
  useEffect(() => {
    if (!recovery) return
    void recovery.then((result) =>
      setScreen((current) => {
        if (current.kind !== 'shelf' || current.recovery !== recovery)
          return current
        if (result.kind === 'refused') return { kind: 'login' }
        return result.kind === 'ready'
          ? { ...current, recovery: undefined, shelf: result.shelf }
          : { ...current, recovery: undefined, failedShelves: true }
      }),
    )
  }, [recovery, setScreen])
  const [viewingRevision, setViewingRevision] = useState(0)
  const [playback, setPlayback] = useState<PhonePlayback>()
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderDownload',
      (data: string) => {
        const entry: DownloadEvent = JSON.parse(data)
        setScreen((current) =>
          current.kind === 'library'
            ? {
                ...current,
                films: updateLibrary(current.person, current.films, entry),
              }
            : current,
        )
      },
    )
    return () => listener.remove()
  }, [setScreen])
  const [verifiedPerson, setVerifiedPerson] = useState<string>()
  const [household, setHousehold] = useState('')
  const [target, setTarget] = useState<ReturnType<typeof readHandoff>>(null)
  /** The link is spent or cancelled: a restart no longer brings it back. */
  const forgetTarget = useCallback(() => {
    setTarget(null)
    void pendingLink.spend()
  }, [])
  const [selected, setSelected] = useState<string>()
  const [selectedRow, setSelectedRow] = useState<string>()
  // A film resumed from a Home card plays at once, and Back from the player
  // goes back to that card, as on Netflix (#2103): only a film that started
  // elsewhere (a phone, the next film) opens its page to be rated.
  const [homeResume] = useState(homeResumeState)
  useEffect(() => {
    if (!device.television) return
    const listener = DeviceEventEmitter.addListener(
      'FinderPlaying',
      ({ id, title }: { id: string; title: string | null }) => {
        const fromHome = homeResume.consume(id)
        if (!fromHome)
          setScreen((current) =>
            current.kind === 'shelf'
              ? afterViewing(current, id, title)
              : current,
          )
        setSelected(id)
      },
    )
    return () => listener.remove()
  }, [setScreen, homeResume])
  const [shelfOffset, saveOffset] = useState({ x: 0, y: 0, index: 0 })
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
  // Her header and tabs stay on every page of the shell, a page on its way
  // included (#2148); the TV keeps its rail while a page opens.
  const tab = shelfShell && screenTab(screen)
  // The phone's bar and the TV's rail stay on every page (#2170).
  const { tabs, rail } = shellChrome({
    tab,
    television: device.television,
    catalog: page === 'shelf',
  })
  const { gutter, cardWidth, posterWidth, narrowPadding } = catalogLayout(
    pageWidth(width, rail),
    device.television,
  )
  /** A phone remembers only the chooser. Its group lives in the open shell. */
  const openViewers = useCallback(
    async function openViewers(
      home: ProfilesHome,
      viewers: Profile[],
      chooser: Profile,
    ): Promise<ShelfScreen> {
      void client
        .remember(
          home.household,
          device.television ? viewers : [chooser],
          chooser,
        )
        .catch(() => undefined)
      setHousehold(home.household)
      knownTerms(home.playbackTerms)
      setSelected(undefined)
      return {
        kind: 'shelf',
        household: home.household,
        ...(await recoveringShelves<ShelfData>(
          () => shelfFor(viewers, chooser),
          {
            title: '',
            films: [],
          },
        )),
        target: home.target,
        ...(home.playback === false && { playback: home.playback }),
        viewers,
        chooser,
        profiles: home.profiles,
      }
    },
    [knownTerms],
  )
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderPlayback',
      (data: string) => {
        const result = JSON.parse(data) as
          | PhonePlayback
          | { findShow: string; person: string; title: string; code: string }
        if (!('findShow' in result)) return setPlayback(result)
        void open(
          async () => {
            const fresh = await client.onlinePhone()
            if (fresh.kind !== 'profiles') return fresh
            const profile = fresh.profiles.find(
              (p) => p.person === result.person,
            )
            if (!profile || profile.locked) return fresh
            const page = await client.title(profile.person, result.findShow)
            if (page.kind !== 'show') return fresh
            const shelf = await openViewers(fresh, [profile], profile)
            return {
              ...shelf,
              film: {
                lookupCode: result.code,
                id: page.id,
                title: result.title,
                kind: page.kind,
              },
            }
          },
          { shelves: true },
        )
      },
    )
    return () => listener.remove()
  }, [open, openViewers])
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
      // A PIN prompt identifies the signed-in member, not the last shared chooser.
      const start =
        next.kind === 'profiles' && 'start' in next ? next.start : undefined
      if (isCurrent())
        setVerifiedPerson(
          'pinProfile' in next ? next.pinProfile.person : start?.chooser.person,
        )
      if (next.kind !== 'profiles') return next
      if (!start) return next
      const load = () => openViewers(next, start.viewers, start.chooser)
      const shell: ShelfScreen = {
        kind: 'shelf',
        household: next.household,
        shelf: { title: '', films: [] },
        target: next.target,
        viewers: start.viewers,
        chooser: start.chooser,
        profiles: next.profiles,
        pending: load,
      }
      if (isCurrent())
        setScreen((current) =>
          current.kind === 'start' ? { ...current, shell } : current,
        )
      return load()
    },
    [openViewers, setScreen, forgetTarget, watch],
  )
  useEffect(() => {
    device.updateScreen(
      ['device', 'login', 'error'].includes(screen.kind),
      screen.kind !== 'start',
    )
  }, [screen.kind])
  useEffect(() => {
    device.updates(false)
    if (device.television) {
      void open(() => deadline(client.startPhone(), START_TIMEOUT))
      return
    }
    return listenHandoff(
      Linking,
      (next) => {
        setTarget(next)
        let pending = next
        void open(
          (current) => {
            const link = pending
            pending = null
            return deadline(
              launchPhone(current, undefined, link),
              START_TIMEOUT,
            )
          },
          { shelves: true },
        )
      },
      pendingLink,
    )
  }, [open, launchPhone])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      if (screen.kind === 'profiles' && !device.television) void open(home)
      if (
        screen.kind === 'shelf' &&
        !screen.pending &&
        (!device.television || screen.viewers.length === 1)
      ) {
        // The player has just changed what she saw of a title: on the TV the
        // kept answers would bring the finished episode back (#2884).
        if (device.television && screen.film)
          void pages
            .forgetTitle(screen.chooser.person, screen.film.id)
            .then(() => setViewingRevision((revision) => revision + 1))
        void liveClient
          .refreshShelf(screen.shelf, screen.viewers, screen.chooser)
          .then((shelf) => {
            if (!device.television)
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
    return () => subscription.remove()
  }, [screen, open, setScreen])
  // The pairing screen asks every few seconds whether the Dono approved it,
  // and again when the phone comes back from the browser (#2099).
  const pairing = useRef<ReturnType<typeof pairingWatch>>(undefined)
  useEffect(() => {
    if (screen.kind !== 'pair') return
    const watch = pairingWatch(screen, client.resume, (next) => {
      if (!device.television && next.kind === 'profiles')
        void open((current) => launchPhone(current, next, target), {
          shelves: true,
        })
      else setScreen((current) => (current === screen ? next : current))
    })
    pairing.current = watch
    const timer = setInterval(() => void watch.check(), 5000)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void watch.check()
    })
    return () => {
      watch.stop()
      clearInterval(timer)
      subscription.remove()
    }
  }, [screen, setScreen, target, open, launchPhone])
  async function library(person: string, name: string) {
    await open(
      async () => ({
        kind: 'library',
        person,
        name,
        films: await client.library(person),
      }),
      { shape: 'list', tab: 'download' },
    )
  }
  function downloads() {
    void open(client.downloads, { shape: 'list', tab: 'download' })
  }
  /** `focus`: the row she comes back from. */
  function settings(from?: ShelfScreen, focus?: MenuRow) {
    const back = from ?? lastShelf.last()
    void open(
      async () => {
        const next = await home()
        return next.kind === 'profiles'
          ? { kind: 'menu', home: next, back, focus }
          : next
      },
      { shape: 'list', tab: 'you' },
    )
  }
  /** From the strip on Início, with Você behind it. */
  function seeReports(back: ShelfScreen) {
    void open(
      async () => {
        const next = await home()
        return next.kind === 'profiles'
          ? reportsOf(back.chooser.person, {
              kind: 'menu',
              home: next,
              back,
              focus: 'reports',
            })
          : next
      },
      { shape: 'list', tab: 'you' },
    )
  }
  // Opções › Você › Reprodução in the player (#2053): leaving it, the app
  // opens her settings, where the Perfil de reprodução is.
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderPlaybackSettings',
      (person: string) =>
        void open(async () => {
          const next = await home()
          if (next.kind !== 'profiles' || !next.id) return next
          if (!next.profiles.some((p) => p.person === person))
            return { kind: 'accounts', id: next.id, profiles: next.profiles }
          const { code } = await network('administrar', {
            action: 'start',
            personal: person,
          })
          return { kind: 'administration', id: next.id, personal: person, code }
        }),
    )
    return () => listener.remove()
  }, [open])
  // The next step of a failed play (#2171), as the web's link: "Abrir a
  // Casa" administers the Casa here, "Entrar de novo" reads the start again,
  // which asks for the login when this device left the account. "Ver os
  // termos" (#2611) asks the Termos de reprodução of the profiles that
  // played, here, over the title she was on.
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderPlaybackRecovery',
      (action: string) =>
        action.startsWith(TERMS_RECOVERY)
          ? void askTerms(action.slice(TERMS_RECOVERY.length))
          : void open(async () => {
              const next = await home()
              if (action !== 'casa' || next.kind !== 'profiles' || !next.id)
                return next
              const { code, path } = await network('administrar', {
                action: 'start',
              })
              return { kind: 'administration', id: next.id, code, path }
            }),
    )
    return () => listener.remove()
  }, [open, askTerms])
  function administer(id: string, personal?: string, menu?: Menu) {
    void open(async () => {
      const { code, path } = await network('administrar', {
        action: 'start',
        ...(personal && { personal }),
      })
      return {
        kind: 'administration',
        id,
        personal,
        code,
        path,
        menu,
      }
    })
  }
  function shortcut(from: Menu, kind: Shortcut) {
    const person = from.back?.chooser.person
    if (!person) return
    const menu = { ...from, focus: kind }
    if (kind === 'preview' || kind === 'friends' || kind === 'taste')
      return setScreen({ kind: 'social', section: kind, person, menu })
    const shared: Screen = { kind: 'social', section: kind, person, menu }
    if (device.television) return setScreen(shared)
    void open(
      async () => {
        const profile = await liveAccount.profile().catch(() => null)
        return profile?.profile.handle === person
          ? { kind: 'you', back: menu, initial: { person, kind } }
          : shared
      },
      { shape: 'list', tab: 'you' },
    )
  }
  function profileSettings(menu: Menu) {
    const { id, profiles } = menu.home
    if (!id) return
    const own = menu.back?.chooser.person
    if (own && profiles.some((p) => p.person === own))
      return administer(id, own, menu)
    setScreen({ kind: 'accounts', id, profiles, menu })
  }
  // Leaving the site's settings returns to Você, not the picker (#2170).
  function leaveAdministration(row: MenuRow, menu?: Menu) {
    void network('administrar', { action: 'exit' }).catch(() => {})
    settings(menu?.back, row)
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
        .then((fresh) => setScreen((current) => freshScreen(current, fresh)))
        .catch(() => undefined)
  }
  function goHome() {
    // Her Início is already on its way.
    if (!shelfShell || (screen.kind === 'start' && screen.shelves)) return
    interrupt()
    setSelected(undefined)
    showShelf(returnToShelf(shelfShell))
  }
  function switchProfile() {
    // A failed roster refresh or Back must not restore the previous viewer.
    lastShelf.keep(undefined)
    setSelected(undefined)
    setSelectedRow(undefined)
    setPlayback(undefined)
    void open(home, { switching: true })
  }
  function accountChanged() {
    setVerifiedPerson(undefined)
    lastShelf.keep(undefined)
    setSavedThemes({})
    setPlayback(undefined)
    void open(launchPhone, { switching: true, shelves: true })
  }
  const [exit] = useState(exitGuard)
  useEffect(() => {
    if (screen.kind === 'shelf') lastShelf.keep(screen)
    else if (['profiles', 'login', 'pair'].includes(screen.kind))
      lastShelf.keep(undefined)
    if (screen.kind !== 'shelf' || screen.film || screen.search) exit.reset()
  }, [screen, exit, lastShelf])
  function leave() {
    const shelf = lastShelf.last()
    if (shelf) showShelf(shelf)
    return !!shelf
  }
  /** Início, never the login or the picker (#2170): the shelf she last
   * left, or her launch again. */
  function returnHome() {
    if (leave()) return
    void open(device.television ? home : launchPhone, {
      shelves: !device.television,
    })
  }
  // The router holds the path of the page she sees (#2755): her pages here
  // write it, a link's too (incoming-link.ts).
  const router = useRouter()
  const pathname = usePathname()
  const segments = useSegments()
  const people = JSON.stringify(
    shelfShell
      ? [shelfShell.chooser, ...shelfShell.viewers].map((v) => v.person)
      : [],
  )
  const route = routeOf(segments)
  const place = useMemo(
    () => ({
      route,
      film: /\/(tt\d{7,10})(?:\/|$)/.exec(pathname)?.[1],
      watchers: [...new Set(JSON.parse(people) as string[])],
      guest,
    }),
    [route, pathname, people, guest],
  )
  useEffect(() => lookAt(place), [place])
  /** "Relatar problema" (#2931) of the page she is on. */
  const report = (child?: boolean) =>
    reportPage((action, body) => device.call(action, body), place, {
      title: screen.kind === 'shelf' ? screen.film?.title : undefined,
      child,
    })
  const shownPath = screenPath(screen, device.television)
  const written = useRef<string>(undefined)
  // The paths she came through, as the router's stack holds them: a page
  // she goes back to is still there, as she left it.
  const history = useRef<string[]>(undefined)
  /** Takes the router to the page she sees. */
  function follow(path: string) {
    const { move, stack } = routeMove(history.current ?? [pathname], path)
    history.current = stack
    written.current = path
    if (move === 'push') router.push(path)
    else if (move === 'pop') router.dismissTo(path)
    else if (move === 'reset') router.replace(path)
  }
  const waitingPlace = useRef<Place>(undefined)
  /** Back at Início: a second one soon after closes the app (#2149). */
  function atHome() {
    if (exit.press(Date.now()) === 'exit') return false
    ToastAndroid.show(EXIT_HINT, ToastAndroid.SHORT)
    return true
  }
  function back() {
    const step = backStep(screen, !!shelfShell)
    if ('clearSelection' in step) setSelected(undefined)
    switch (step.step) {
      case 'exit':
        return atHome()
      case 'system':
        return false
      case 'home':
        goHome()
        return true
      case 'return-home':
        returnHome()
        return true
      case 'leave':
        return leave()
      case 'launch':
        void open(launchPhone, { shelves: true })
        return true
      case 'downloads':
        downloads()
        return true
      case 'shelf':
        showShelf(step.to as ShelfScreen)
        return true
      case 'show':
        setScreen(step.to)
        return true
    }
  }
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', back)
    return () => listener.remove()
  })
  function button(text: string, action: () => void) {
    return (
      <Choice onPress={action}>
        <Text className={label}>{text}</Text>
      </Choice>
    )
  }
  function signOut(person?: string) {
    function disconnect() {
      void open(async () => {
        await request('sair')
        lastShelf.keep(undefined)
        setPlayback(undefined)
        return home()
      })
    }
    return (
      <Disconnect
        person={person}
        network={network}
        television={device.television}
        disconnect={disconnect}
      />
    )
  }
  /** Sua Conta (#2102): only a phone signs in as a person; a TV stays the Casa's. */
  function yourAccount() {
    if (device.television || verifiedPerson) return null
    return button('Sua Conta', () => setScreen({ kind: 'you', back: screen }))
  }
  const beginSearch = (
    screen: Extract<Screen, { kind: 'shelf' }>,
    input: Search,
  ) => {
    setSnapshot(undefined)
    const { pending, slowed, finish: complete } = searchRequest(screen, input)
    setScreen(pending)
    const finish = (result: Search) =>
      setScreen((current) => complete(current, result))
    return (read: Promise<Search>) => {
      const load = phoneRead(read, () => setScreen(slowed))
      void load.then(finish, () => finish({ ...input, status: 'failed' }))
    }
  }
  function liveSearch(screen: ShelfScreen, query: string) {
    setSelected(undefined)
    const live =
      screen.search?.live ??
      tvTitleSearch(screen.viewers[0].person, client, screen.viewers.slice(1))
    const input = {
      query,
      live,
      back: screen.search?.filters
        ? { ...screen.search, back: undefined }
        : screen.search?.back,
    }
    const finish = beginSearch(screen, input)
    finish(live(query).then((films) => ({ ...input, films })))
  }
  function openSearch(screen: ShelfScreen) {
    if (device.television) {
      const viewers = screen.search?.filters
        ? discoveryViewers(
            screen.viewers[0],
            screen.profiles,
            screen.search.filters,
          )
        : screen.viewers
      return liveSearch({ ...screen, viewers }, screen.search?.query ?? '')
    }
    setSelected(undefined)
    if (!screen.search?.filters)
      return discoverFilms(screen, viewerFilters(screen.viewers), true)
    setScreen({ ...screen, search: { ...screen.search, focusSearch: true } })
  }
  function changeGroup(screen: ShelfScreen, viewers: Profile[]): ShelfScreen {
    if (
      viewers.length === screen.viewers.length &&
      viewers.every((p, i) => p.person === screen.viewers[i].person) &&
      screen.chooser.person === viewers[0].person
    )
      return screen
    interrupt()
    const home: ProfilesHome = {
      kind: 'profiles',
      household,
      profiles: screen.profiles,
      target: screen.target,
      ...(screen.playback === false && { playback: screen.playback }),
    }
    const updated = {
      ...screen,
      fromSession: undefined,
      from: undefined,
      ...groupShelf(viewers, (group, chooser) =>
        openViewers(home, group, chooser),
      ),
    }
    lastShelf.keep(updated)
    return updated
  }
  const discoverFilms = (
    screen: Extract<Screen, { kind: 'shelf' }>,
    filters: Filters,
    focusSearch = false,
    save = false,
    { text, highlight }: { text?: string; highlight?: string } = {},
  ) => {
    setSelected(undefined)
    const current = device.television
      ? screen
      : changeGroup(
          screen,
          discoveryViewers(screen.viewers[0], screen.profiles, filters),
        )
    const input = galleryVisit(current.search, filters, text)
    const finish = beginSearch(current, {
      ...input,
      memory: current.search?.memory,
      focusSearch,
    })
    async function loadCatalog() {
      const page = await catalogPage(
        network,
        screen.household,
        current.chooser.person,
        current.search,
        filters,
        save,
      )
      const visit = galleryVisit(current.search, page.filters, text)
      // A switch of kind restores the device's slot of that kind (#2714).
      const otherFilters =
        visit.otherFilters?.grupo === page.filters.grupo
          ? visit.otherFilters
          : undefined
      const loaded = {
        ...visit,
        memory: page.memory,
        otherFilters,
        focusSearch,
        highlight,
      }
      try {
        const results = await client.explore(
          current.viewers[0].person,
          page.filters,
        )
        return { ...loaded, films: results.films, results }
      } catch {
        return { ...loaded, status: 'failed' as const }
      }
    }
    finish(loadCatalog())
  }
  const [skipped, skip] = useState<readonly string[]>([])
  const marks = useCardMarks(
    liveClient,
    shelfShell?.viewers.find((v) => v.person === shelfShell.chooser.person),
  )
  const personalArea = (
    screen: Extract<Screen, { kind: 'you' | 'friends' }>,
  ) => {
    return (
      <PersonalArea
        initial={screen.kind === 'you' ? screen.initial : undefined}
        key={screen.kind}
        friendsOnly={screen.kind === 'friends'}
        viewer={
          screen.kind === 'friends'
            ? screen.back.chooser.person
            : screen.back?.kind === 'menu'
              ? screen.back.back?.chooser.person
              : undefined
        }
        account={account}
        listen={device.television ? undefined : pages.listen}
        back={back}
        accountChanged={accountChanged}
        openTitle={titleFrom(screen)}
        openUrl={(url) =>
          void Linking.openURL(url).catch(() =>
            toast('Não foi possível abrir o navegador.'),
          )
        }
      />
    )
  }
  /** Her pages (#2755), one for each kind of screen: the route she is on draws
   * the one it keeps. */
  const views: Views = {
    start: (screen) => {
      return <PageSkeleton shape={screen.shape} poster={cardWidth} />
    },
    login: (screen) => {
      return (
        <>
          <Login
            editing={device.editingForm}
            television={device.television}
            signIn={(identifier, password) =>
              void open(async (current) => {
                const next = await client.signIn(identifier, password)
                return !device.television && next.kind === 'profiles'
                  ? launchPhone(current, next, target)
                  : next
              })
            }
            refused={screen.refused}
            pair={() => void open(client.challenge)}
            returned={screen.from === 'pair'}
          />
          <Choice onPress={invitation.enter}>
            <Text className={label}>Tenho um código de Sessão</Text>
          </Choice>
          <Choice onPress={downloads}>
            <Text className={label}>Downloads neste aparelho</Text>
          </Choice>
          {yourAccount()}
        </>
      )
    },
    you: personalArea,
    friends: personalArea,
    error: (screen) => {
      const shelves = screen.options?.shelves
      return (
        <>
          <PageTitle alert>
            {shelves
              ? 'Não foi possível abrir as prateleiras'
              : shelfShell
                ? 'Não foi possível abrir esta página'
                : 'Não foi possível abrir o Finder'}
          </PageTitle>
          <Text className={body}>
            {shelves
              ? screen.timeout
                ? 'O servidor demorou para responder. Tente de novo com a mesma seleção.'
                : 'Tente de novo ou volte para escolher outro perfil.'
              : 'Confira sua conexão e tente de novo.'}
          </Text>
          <Choice
            primary
            preferred
            onPress={() =>
              screen.retry
                ? void open(screen.retry, screen.options)
                : returnHome()
            }
          >
            <Text className={primaryLabel}>Tentar novamente</Text>
          </Choice>
          {lastShelf.last()
            ? button('Voltar ao Início', shelfShell ? goHome : returnHome)
            : shelves &&
              device.television &&
              button('Voltar aos perfis', () => void open(home))}
          {button('Downloads', downloads)}
        </>
      )
    },
    unlock: (screen) => {
      return (
        <PinPrompt
          profile={screen}
          unlock={client.unlockDownloads}
          television={device.television}
          done={() => library(screen.person, screen.name)}
          cancel={downloads}
        />
      )
    },
    downloads: (screen) => {
      return (
        <>
          {shelfShell && !device.television && <BackLink onPress={back} />}
          <PageTitle>Downloads</PageTitle>
          <DownloadDestination client={client} />
          <DownloadAction
            client={client}
            mode="edit"
            title="Preferências de download"
            preferred={!screen.profiles.length}
          />
          {!!screen.profiles.length && (
            <Text className={body}>
              Escolha um perfil para assistir sem internet.
            </Text>
          )}
          {screen.profiles.map(({ person, name, locked }, index) => (
            <Choice
              key={person}
              preferred={index === 0}
              onPress={() =>
                locked
                  ? setScreen({ kind: 'unlock', name, person })
                  : void library(person, name)
              }
            >
              <Text className={label}>
                {name}
                {locked ? ' · PIN' : ''}
              </Text>
            </Choice>
          ))}
          {!screen.profiles.length && (
            <Text className={label}>
              Seus filmes e episódios vão aparecer aqui quando você baixar um
              título.
            </Text>
          )}
          {screen.revoked && (
            <Text className={label}>
              Este aparelho foi desconectado. Você ainda pode assistir aos
              downloads. Para entrar de novo, saia deste aparelho.
            </Text>
          )}
          {button(
            'Abrir catálogo online',
            () =>
              void open(device.television ? home : launchPhone, {
                shelves: true,
              }),
          )}
          {signOut(shelfShell?.chooser.person)}
        </>
      )
    },
    library: (screen) => {
      return (
        <>
          <BackLink label="Downloads" onPress={downloads} />
          {!device.television && household && (
            <PhoneInbox
              receiver={receiver}
              key={screen.person}
              household={household}
              person={screen.person}
              name={screen.name}
              films={screen.films}
            />
          )}
          <Library
            name={screen.name}
            films={screen.films}
            continuing={(id) =>
              shelfShell?.chooser.person === screen.person &&
              halfWatched(shelfShell.shelf.unfinished, id)
            }
            discard={(id, saved) =>
              client.discardDownload(screen.person, id, saved)
            }
            retry={(id) =>
              afterDownload(
                () => client.retry(screen.person, id),
                () => library(screen.person, screen.name),
              )
            }
            play={(film) =>
              device.view(
                JSON.stringify({
                  offline: true,
                  person: screen.person,
                  film,
                }),
              )
            }
          >
            <DownloadDestination
              client={client}
              key={screen.films.filter((film) => !film.progress).length}
            />
          </Library>
        </>
      )
    },
    pair: (screen) => {
      return (
        <PairScreen
          pairing={screen}
          television={device.television}
          check={() => void pairing.current?.check()}
          openUrl={(url) =>
            void Linking.openURL(url).catch(() =>
              toast('Não foi possível abrir o navegador.'),
            )
          }
          back={back}
        />
      )
    },
    accounts: (screen) => {
      return (
        <>
          <BackLink
            label={screen.menu ? 'Você' : undefined}
            preferred={!screen.profiles.length}
            onPress={back}
          />
          <PageTitle>Perfil</PageTitle>
          <Text className={body}>
            Escolha seu perfil para mudar áudio, legendas, PIN e quem vê seu
            histórico. Só você pode autorizar essas mudanças.
          </Text>
          <View className="gap-2">
            {screen.profiles.map(({ person, name }, index) => (
              <ListRow
                key={person}
                title={name}
                detail={'@' + person}
                preferred={index === 0}
                onPress={() => administer(screen.id, person, screen.menu)}
              />
            ))}
          </View>
        </>
      )
    },
    administration: (screen) => {
      return (
        <Manage
          account={account}
          id={screen.id}
          code={screen.code}
          personal={screen.personal}
          path={screen.path}
          television={device.television}
          origin={device.origin}
          send={client.administer}
          onTheme={(person, value) =>
            setSavedThemes((saved) => ({ ...saved, [person]: value }))
          }
          serviceStatus={client.serviceStatus}
          exit={() =>
            leaveAdministration(
              screen.personal ? 'profile' : 'household',
              screen.menu,
            )
          }
          signedOut={(login) => {
            setPlayback(undefined)
            void open(async () => login)
          }}
        />
      )
    },
    profiles: (screen, frame) => {
      return (
        <>
          {target && (
            <>
              <Text className={label}>
                Para continuar a reprodução do navegador, escolha seu perfil.
              </Text>
              <Choice onPress={forgetTarget}>
                <Text className={label}>Cancelar reprodução</Text>
              </Choice>
            </>
          )}
          <Viewers
            unlock={client.unlock}
            television={device.television}
            origin={device.origin}
            profiles={screen.profiles}
            last={screen.last}
            pinProfile={'pinProfile' in screen ? screen.pinProfile : undefined}
            reveal={() => frame.end()}
            choose={(viewers, chooser) => {
              const people = viewers.map((v) => v.person)
              const saved =
                !device.television &&
                !target &&
                lastShelves.recall(people, chooser.person)
              if (saved) {
                // Her last shelves at once, the new ones when they come.
                interrupt()
                setScreen({
                  kind: 'shelf',
                  household: screen.household,
                  shelf: saved,
                  target: screen.target,
                  viewers,
                  chooser,
                  profiles: screen.profiles,
                })
                void openViewers(screen, viewers, chooser).then(
                  ({ shelf, recovery }) =>
                    setScreen((current) =>
                      current.kind === 'shelf' && current.viewers === viewers
                        ? {
                            ...current,
                            shelf: recovery ? current.shelf : shelf,
                            recovery,
                          }
                        : current,
                    ),
                  () => undefined,
                )
                return
              }
              void open(
                async (isCurrent) => {
                  if (!target) return openViewers(screen, viewers, chooser)
                  void client
                    .remember(
                      screen.household,
                      device.television ? viewers : [chooser],
                      chooser,
                    )
                    .catch(() => undefined)
                  setHousehold(screen.household)
                  setSelected(undefined)
                  const opened = await targetViewing(
                    target,
                    screen.household,
                    viewers,
                    client,
                    chooser,
                  )
                  if (!isCurrent()) return screen
                  showViewing(opened, forgetTarget, watch)
                  return screen
                },
                { shelves: !target },
              )
            }}
          />
          <Choice onPress={invitation.enter}>
            <Text className={label}>Tenho um código de Sessão</Text>
          </Choice>
          {screen.id && (
            <Choice
              quiet
              onPress={() =>
                setScreen({
                  kind: 'accounts',
                  id: screen.id ?? '',
                  profiles: screen.profiles,
                })
              }
            >
              <Text className={label}>Gerenciar perfis</Text>
            </Choice>
          )}
          {yourAccount()}
          {!screen.id && signOut()}
        </>
      )
    },
    import: (screen) => {
      return (
        <ImportScreen
          key={screen.profile.person}
          name={screen.profile.name}
          send={(input) =>
            network('importar', { ...input, person: screen.profile.person })
          }
          back={() => setScreen(screen.menu)}
          history={() =>
            setScreen({
              kind: 'social',
              section: 'history',
              person: screen.profile.person,
              menu: screen.menu,
            })
          }
          web={() => setScreen({ kind: 'site', menu: screen.menu })}
        />
      )
    },
    site: (screen) => {
      return (
        <SiteQrScreen
          target={screen.target}
          qr={siteQr}
          back={() => setScreen(screen.menu)}
        />
      )
    },
    social: (screen) => {
      if (screen.section === 'taste')
        return (
          <TasteScreen
            key={screen.person}
            person={screen.person}
            name={screen.menu.back?.chooser.name ?? screen.person}
            client={liveClient}
            back={() => setScreen(screen.menu)}
          />
        )
      if (screen.section === 'friends')
        return (
          <PairedFriends
            key={screen.person}
            person={screen.person}
            client={client}
            back={() => setScreen(screen.menu)}
            openTitle={titleFrom(screen)}
          />
        )
      if (screen.section === 'stats' || screen.section === 'review')
        return (
          <PersonalStatsArea
            key={screen.person}
            shortcut={screen.section === 'review'}
            tv={{
              person: screen.person,
              read: liveClient.socialStats,
              review: liveClient.socialReview,
              householdStats: liveClient.socialHouseholdStats,
            }}
            back={() => setScreen(screen.menu)}
          />
        )
      return (
        <TvSocial
          origin={device.origin}
          section={screen.section}
          key={screen.person}
          client={client}
          person={screen.person}
          back={() => setScreen(screen.menu)}
          openTitle={titleFrom(screen)}
        />
      )
    },
    menu: (screen) => {
      const { back: shelf, home } = screen
      const from = (focus: MenuRow) => ({ ...screen, focus })
      const to = (kind: Shortcut) => () => shortcut(screen, kind)
      const ownAccount =
        shelf &&
        !device.television &&
        (!verifiedPerson || verifiedPerson === shelf.chooser.person)
      return (
        <SettingsMenu
          name={shelf?.chooser.name}
          avatar={
            shelf && (
              <ProfileAvatar
                profile={shelf.chooser}
                size={72}
                origin={device.origin}
              />
            )
          }
          focus={screen.focus}
          back={back}
          rows={{
            ...(shelf && {
              taste: to('taste'),
              history: to('history'),
              lists: to('lists'),
              stats: to('stats'),
              review: to('review'),
              preview: to('preview'),
              friends: to('friends'),
            }),
            ...(shelf &&
              device.television && {
                import: () =>
                  setScreen({
                    kind: 'import',
                    menu: from('import'),
                    profile: shelf.chooser,
                  }),
              }),
            profile: () => profileSettings(from('profile')),
            device: () =>
              setScreen({ kind: 'device', home, menu: from('device') }),
            ...(shelf && {
              reports: () =>
                setScreen(reportsOf(shelf.chooser.person, from('reports'))),
            }),
            report: () => report(),
            ...(home.id && {
              household: () =>
                administer(home.id!, undefined, from('household')),
            }),
            ...(ownAccount && {
              account: () => setScreen({ kind: 'you', back: from('account') }),
            }),
            ...(device.television && {
              site: () => setScreen({ kind: 'site', menu: from('site') }),
            }),
          }}
        >
          {shelf && button('Trocar perfil', switchProfile)}
          {shelf &&
            !device.television &&
            button('Sair do perfil', () => {
              void client.forget(home.household).catch(() => {})
              // The next person on a shared phone sees none of it (#2170).
              void pages.forgetPerson(shelf.chooser.person)
              switchProfile()
            })}
        </SettingsMenu>
      )
    },
    device: (screen) => {
      const { id, deviceName } = screen.home
      return (
        <>
          <BackLink label="Você" onPress={back} />
          <PageTitle>{SETTINGS.device.title}</PageTitle>
          <Text className={body}>{SETTINGS.device.lead}</Text>
          {id && (
            <DeviceName
              key={id}
              id={id}
              name={deviceName}
              refresh={() => settings(screen.menu.back, 'device')}
            />
          )}
          <DeviceQuality />
          <StorageSettings television={device.television} />
          {button('Downloads', downloads)}
          {signOut(screen.menu.back?.chooser.person)}
        </>
      )
    },
    reports: (screen) => {
      const { profile } = screen
      // Você reads the profiles again, which locks the ones with a PIN.
      return profile.locked ? (
        <PinPrompt
          profile={profile}
          television={device.television}
          unlock={client.unlock}
          cancel={back}
          done={() =>
            setScreen({ ...screen, profile: { ...profile, locked: false } })
          }
        />
      ) : (
        <FailureReportsScreen
          person={profile.person}
          request={network}
          policy={device.television ? undefined : () => openWeb('/privacidade')}
          back={back}
        />
      )
    },
    session: (screen) => {
      return (
        <SessionScreen
          practiced={practiced}
          finishPractice={finishPractice}
          id={screen.id}
          tv={device.television}
          access={screen.access}
          back={back}
          backLabel={
            screen.list ? 'Voltar às Sessões' : 'Voltar às Prateleiras'
          }
          posterWidth={cardWidth}
          originCard={screen.originCard}
          open={(card) =>
            setScreen({
              ...screen.back,
              film: card,
              fromSession: { ...screen, originCard: card.id },
            })
          }
        />
      )
    },
    sessions: (screen) => {
      return (
        <SessionsScreen
          enter={invitation.enter}
          tv={device.television}
          access={screen.access}
          profiles={screen.back.profiles.filter((p) => !p.locked)}
          viewers={screen.back.viewers.map((v) => v.person)}
          chosen={screen.back.chooser.person}
          back={back}
          open={(id) =>
            setScreen({
              kind: 'session',
              id,
              access: screen.access,
              back: screen.back,
              list: screen,
            })
          }
        />
      )
    },
    shelf: (screen, frame) => {
      const { shelf, film, search, profiles } = screen
      const plays = screen.playback !== false
      const status =
        search?.results &&
        discoveryStatus(
          search.offered
            ? { ...search.results, computing: false }
            : search.results,
        )
      const [primary] = screen.viewers
      const viewers =
        device.television && search?.filters
          ? discoveryViewers(primary, profiles, search.filters)
          : screen.viewers
      const attendees = viewers.map((v) => v.person)
      const chooser = playbackChooser(attendees, screen.chooser, primary)
      const films = search
        ? (search.films ?? []).map((film) => marks?.film(film) ?? film)
        : [
            ...shelf.films,
            ...(shelf.rows ?? []).flatMap((row) => row.films),
            ...(shelf.series ?? []),
          ]
      const explore = (filters: Filters) => discoverFilms(screen, filters)
      const initialFilters = viewerFilters(viewers)
      const applied = search?.filters ?? initialFilters
      // The filters' two screens (#2770), each on a route of its own.
      if (search?.editing && search.filters && search.results) {
        const applied = titleFilters(search.filters, search.query)
        const draft = search.draft ?? { filters: applied, found: [] }
        const withDraft = (next: Partial<typeof search>) =>
          setScreen({ ...screen, search: { ...search, draft, ...next } })
        return (
          <FilterRoute
            profiles={profiles}
            person={primary.person}
            page={search.results}
            applied={applied}
            groups={search.results.groups}
            draft={draft}
            facet={search.facet}
            context={{
              memory: search.memory,
              otherFilters:
                draft.filters.tipo === applied.tipo
                  ? search.otherFilters
                  : applied,
            }}
            change={(filters, found) =>
              withDraft({
                draft: { ...draft, filters, found: found ?? draft.found },
              })
            }
            open={(facet) =>
              withDraft({ facet, draft: { ...draft, last: facet } })
            }
            back={back}
            apply={() => discoverFilms(screen, draft.filters, false, true)}
          />
        )
      }
      function submit(query: string) {
        if (screen.kind !== 'shelf') return
        if (search?.live) {
          if (search.status === 'failed' || query !== search.query.trim())
            liveSearch(screen, query)
          return
        }
        setSelected(undefined)
        if (query && query.replace(/[^\p{L}\p{N}]/gu, '').length < 2) {
          setScreen({
            ...screen,
            search: { ...search, filters: applied, query, status: 'short' },
          })
          return
        }
        explore(titleFilters(applied, query))
      }
      const unfinished = search ? [] : (shelf.unfinished ?? [])
      const first =
        unfinished[0] ?? restoreCard(films, selected, selected ? column : 0)
      const playBody = (
        id?: string,
        episode?: Episode,
        participants = attendees,
        viewing = film,
      ) => {
        const selection = viewingSelection(
          viewers,
          screen.chooser,
          episode,
          device.television ? participants : undefined,
        )
        return JSON.stringify({
          household,
          target: screen.target,
          ...selection,
          downloadName: device.television ? undefined : primary.name,
          film: id,
          title: viewing?.id === id ? viewing?.title : undefined,
          details:
            viewing && viewing.id === id ? playbackDetails(viewing) : undefined,
          resolution:
            playback &&
            playback.person === selection.chooser &&
            playback.film === id &&
            playback.episodeId === episode?.episode &&
            playback.position > 0
              ? playback.resolution
              : undefined,
          films: device.television
            ? [
                ...unfinished.filter(
                  (f) => !films.some((item) => item.id === f.id),
                ),
                ...films,
              ]
                .filter((item) => item.kind !== 'show')
                .map(playbackDetails)
            : [],
        })
      }
      const view = (...play: Parameters<typeof playBody>) =>
        watch(playBody(...play))
      const resume = shelf.unfinished?.find((item) => item.id === film?.id)
      const sendToPhone = phoneDestination(
        household,
        primary.person,
        (words, run, landing) => (
          <Choice preferred={landing} onPress={run}>
            <Text className={label}>{words}</Text>
          </Choice>
        ),
        network,
        (content, open) => <ActionCell open={open}>{content}</ActionCell>,
      )
      // A season's stands beside its button, and under it once it opens.
      const sendSeason = phoneDestination(
        household,
        primary.person,
        (words, run, landing) => (
          <Choice preferred={landing} onPress={run}>
            <Text className={label}>{words}</Text>
          </Choice>
        ),
        network,
        (content, open) => (
          <View className={open ? 'w-full gap-2' : undefined}>{content}</View>
        ),
      )
      // On an episode's row, words alone: its picture plays it.
      const sendEpisode = phoneDestination(
        household,
        primary.person,
        (words, run, landing) => (
          <Choice quiet preferred={landing} onPress={run}>
            <Text className={label}>{words}</Text>
          </Choice>
        ),
        network,
      )
      if (film)
        return (
          <>
            {!device.television && (
              <BackLink
                label={
                  screen.fromSession
                    ? 'Sessão'
                    : screen.from
                      ? 'Voltar'
                      : search
                        ? 'Resultados'
                        : 'Catálogo'
                }
                onPress={back}
              />
            )}
            <TitleSections
              title={film.title}
              group={viewers.length > 1}
              downloads={
                film.kind !== 'show' &&
                plays && (
                  <>
                    <ActionCell>
                      <DownloadAction
                        client={client}
                        mode="single"
                        title={device.television ? 'Baixar nesta TV' : 'Baixar'}
                        description={film.title + ' · ' + viewers[0].name}
                        key={film.id}
                        save={({ quality, cellular }) =>
                          afterDownload(
                            () =>
                              client.download(
                                {
                                  quality,
                                  household,
                                  id: film.id,
                                  title: film.title,
                                },
                                viewers,
                                cellular,
                              ),
                            () => library(viewers[0].person, viewers[0].name),
                          )
                        }
                      />
                    </ActionCell>
                    {device.television && sendToPhone(film.id)}
                  </>
                )
              }
              registration={
                film.kind !== 'show' && (
                  <Ratings
                    key={[film.id, ...attendees].join('/')}
                    viewers={viewers}
                    frame={(content, open) => (
                      <ActionCell open={open}>{content}</ActionCell>
                    )}
                    save={(ratings) =>
                      client
                        .watched(film.id, attendees, ratings, film.title)
                        .finally(() => setViewingRevision((r) => r + 1))
                    }
                  />
                )
              }
              account={account}
              key={JSON.stringify([chooser.person, film.id])}
              revision={viewingRevision}
              name={chooser.name}
              listen={pages.listen}
              person={chooser.person}
              film={film.id}
              client={client}
              television={device.television}
              open={(card) => setScreen({ ...screen, film: card })}
            >
              {(page, actions, tabs) => {
                const header = (play?: ReactNode) => (
                  <>
                    <TitleHeader
                      film={film}
                      card={withProgress(film, shelf.unfinished ?? [])}
                      page={page}
                      posterWidth={posterWidth}
                      television={device.television}
                      play={play}
                    />
                    {!plays && <Text className={label}>{PLAYBACK_OFF}</Text>}
                    {afterFilm(playback, chooser.person, film.id) && (
                      <PlaybackResponse
                        key={film.id + chooser.person}
                        shelf={screen}
                        film={film.id}
                      />
                    )}
                    {viewers.length > 1 && (
                      <View className="flex-row items-center gap-2">
                        <ProfileAvatar
                          profile={chooser}
                          size={32}
                          origin={device.origin}
                        />
                        <Text className={label}>
                          Quem escolhe · {chooser.name}
                        </Text>
                      </View>
                    )}
                  </>
                )
                // A series offers it once, over its episodes: the file or the
                // link is hers and is tied to no Episode.
                const supplied = !device.television && plays && (
                  <SuppliedChoice key={film.id} />
                )
                const choices = screen.viewers.length === 1 &&
                  viewers.length === 1 &&
                  primary.person === chooser.person && (
                    <ViewingChoices
                      key={primary.person + viewingRevision}
                      person={primary.person}
                      request={network}
                    />
                  )
                return (
                  <>
                    {film.kind === 'show' ? (
                      <ShowEpisodes
                        paired={
                          device.television && plays
                            ? (season, id) =>
                                (id ? sendEpisode : sendSeason)(
                                  film.id,
                                  season,
                                  id,
                                )
                            : undefined
                        }
                        lookupCode={screen.film?.lookupCode}
                        reveal={frame.reveal}
                        key={film.id}
                        show={film.id}
                        seriesImage={film.backdrop || film.poster}
                        resume={resume}
                        // A Casa that does not play (#2610) offers no
                        // download: the notice stands in for it.
                        download={(target) =>
                          plays && (
                            <DownloadAction
                              key={
                                'episodes' in target
                                  ? target.number
                                  : target.episode
                              }
                              client={client}
                              description={[
                                film.title,
                                viewers[0].name,
                                ...('episodes' in target
                                  ? target.episodes
                                  : [target]
                                ).map((item) => item.code),
                              ].join(' · ')}
                              mode={'episodes' in target ? 'season' : 'single'}
                              title={
                                'episodes' in target
                                  ? 'Baixar temporada ' + target.number
                                  : 'Baixar ' + target.code
                              }
                              short={
                                'episodes' in target
                                  ? 'Baixar temporada inteira'
                                  : undefined
                              }
                              icon={!('episodes' in target)}
                              save={async ({ quality, cellular }) => {
                                const { person, name } = viewers[0]
                                await afterDownload(
                                  () =>
                                    client.downloadEpisodes(
                                      viewers,
                                      { ...film, household },
                                      'episodes' in target
                                        ? target.episodes
                                        : [target],
                                      quality,
                                      cellular,
                                    ),
                                  () => library(person, name),
                                )
                              }}
                            />
                          )
                        }
                        profiles={profiles}
                        viewerProgress={page?.viewerProgress}
                        chooser={chooser}
                        header={(play) => (
                          <>
                            {header(play)}
                            {supplied}
                            {choices}
                          </>
                        )}
                        actions={
                          <>
                            {actions}
                            {tabs}
                          </>
                        }
                        initialAttendees={attendees}
                        play={(episode, attendees) =>
                          view(film.id, episode, attendees)
                        }
                        getReady={(episode, attendees) =>
                          plays && (
                            <GetReady
                              body={playBody(film.id, episode, attendees)}
                            />
                          )
                        }
                      />
                    ) : (
                      <>
                        {plays && <GetReady body={playBody(film.id)} />}
                        {header(
                          plays && (
                            <Choice
                              primary
                              preferred
                              onPress={() => view(film.id)}
                            >
                              <PlayLabel>
                                {!device.television
                                  ? phoneAction(
                                      playback,
                                      chooser.person,
                                      film.id,
                                      shelf.unfinished,
                                    )
                                  : resume?.position
                                    ? 'Continuar de ' +
                                      clockText(resume.position)
                                    : 'Assistir nesta TV'}
                              </PlayLabel>
                            </Choice>
                          ),
                        )}
                        {actions}
                        {supplied}
                        {!device.television && film.synopsis && (
                          <Text
                            numberOfLines={6}
                            className="text-body-l text-fg"
                          >
                            {film.synopsis}
                          </Text>
                        )}
                        {choices}
                        {tabs}
                      </>
                    )}
                    {resume && cardInfo(resume).continuing && (
                      <Choice
                        quiet
                        onPress={() => {
                          request('remover', {
                            person: chooser.person,
                            film: film.id,
                          }).then(
                            () =>
                              setScreen({
                                ...screen,
                                film: undefined,
                                shelf: {
                                  ...shelf,
                                  unfinished: shelf.unfinished?.map((p) =>
                                    p.id === film.id
                                      ? { ...p, dismissed: true }
                                      : p,
                                  ),
                                },
                              }),
                            () =>
                              toast(
                                'Não foi possível remover. Tente novamente.',
                              ),
                          )
                        }}
                      >
                        <Text className={label}>
                          Remover de Continuar assistindo
                        </Text>
                      </Choice>
                    )}
                    {film.kind === 'show' && film.synopsis && (
                      <Text
                        numberOfLines={device.television ? 4 : 6}
                        className="text-body-l text-fg"
                      >
                        {film.synopsis}
                      </Text>
                    )}
                  </>
                )
              }}
            </TitleSections>
          </>
        )
      const find = () => openSearch(screen)
      if (!search) {
        const shelfKey = pageKey(
          'prateleiras',
          screen.viewers.length === 1
            ? { person: primary.person }
            : { person: screen.chooser.person, attendees },
        )
        const groupKey =
          screen.viewers.length > 1
            ? pageKey('sessao', { attendees })
            : undefined
        const kept = shelves.filter(
          (item) => item.key === shelfKey || item.key === groupKey,
        )
        return (
          <>
            {!device.television && screen.viewers.length === 1 && (
              <PhoneInbox
                receiver={receiver}
                key={primary.person}
                household={household}
                person={primary.person}
                name={primary.name}
                open={() => library(primary.person, primary.name)}
              />
            )}
            <Catalog
              key={screen.chooser.person}
              frame={frame}
              notice={
                <>
                  <FailureNotice
                    person={screen.chooser.person}
                    request={network}
                    see={() => seeReports(screen)}
                  />
                  {kept.length > 0 && (
                    <Text className={label}>
                      Salvo em {savedOn(kept[0].savedAt)}
                    </Text>
                  )}
                  {kept.some((item) => item.changed) &&
                    button('Atualizar Prateleiras', () => {
                      clearShelves()
                      setScreen({
                        ...screen,
                        recovery: shelfRecovery(
                          shelfFor(screen.viewers, screen.chooser),
                        ),
                      })
                    })}
                  {screen.viewers.length === 1 && (
                    <ViewingChoices
                      key={primary.person}
                      person={primary.person}
                      request={network}
                    />
                  )}
                </>
              }
              personalSessions={
                verifiedPerson === screen.chooser.person &&
                screen.viewers.length === 1
                  ? keptSessions(screen.chooser.person)
                  : undefined
              }
              chooser={screen.chooser.name}
              attendees={screen.viewers.map((v) => v.name)}
              openSession={(id) => {
                void open(
                  async () => ({
                    kind: 'session',
                    id,
                    access: await sessionAccess(screen),
                    back: screen,
                  }),
                  pageOpening('session', 'list'),
                )
              }}
              dismissInvitation={
                shelf.home?.invite && !skipped.includes(screen.chooser.person)
                  ? () => skip((current) => [...current, screen.chooser.person])
                  : undefined
              }
              recovery={
                screen.recovery
                  ? 'pending'
                  : screen.failedShelves
                    ? 'failed'
                    : undefined
              }
              retry={() => {
                const next = shelfFor(screen.viewers, screen.chooser)
                setScreen({
                  ...screen,
                  failedShelves: false,
                  recovery: shelfRecovery(next),
                })
              }}
              offset={shelfOffset}
              saveOffset={saveOffset}
              selectedRow={selected ? selectedRow : undefined}
              resume={(item, row) => {
                setSelectedRow(row)
                homeResume.mark(item.id)
                view(
                  item.id,
                  shelf.unfinished?.find((f) => f.id === item.id)?.episode,
                  attendees,
                  item,
                )
              }}
              shelf={shelf}
              selected={selected}
              tv={device.television}
              marks={marks}
              select={(item, row) => {
                setSelectedRow(row)
                setSelected(item.id)
                setScreen({ ...screen, film: item })
              }}
              menu={navigation(screen)}
            />
          </>
        )
      }
      const person = screen.viewers[0].person
      const savedKey = search.filters
        ? pageKey('explorar', { person, filters: search.filters })
        : pageKey('buscar', { person, query: search.query.trim() })
      const kept =
        search.films && snapshot?.key === savedKey ? snapshot : undefined
      const retry = () =>
        search.filters ? explore(search.filters) : submit(search.query)
      // The TV's closed field stays a button when a title comes back (#2884).
      const asked = searchEntry(search, device.television)
      const entry = selected && asked !== 'shortcut' ? 'field' : asked
      const highlight = preferredHighlight(
        search.results?.chrome,
        selected ? undefined : search.highlight,
        device.television,
      )
      const filters = search.filters
      const rater = screen.viewers.find(
        (v) => v.person === chooser.person && !v.locked,
      )
      const rating =
        rater && search.rating?.person === rater.person
          ? search.rating
          : undefined
      const rate = (film?: Film) => {
        if (!rater || !search) return
        setScreen({
          ...screen,
          search: { ...search, rating: { person: rater.person, film } },
        })
      }
      const type = (query: string) => {
        discoverFilms(screen, galleryText(applied, query), false, false, {
          text: query,
        })
      }
      const messages = (
        <>
          {search.status === 'pending' && (
            <ResultsSkeleton poster={cardWidth} />
          )}
          {search.status === 'short' && (
            <Text className={label}>
              Digite pelo menos duas letras ou números.
            </Text>
          )}
          {search.status === 'failed' && (
            <Text className={label}>Não foi possível buscar agora.</Text>
          )}
          {!status && search.films?.length === 0 && (
            <Text className={label}>Nenhum filme ou série encontrado.</Text>
          )}
        </>
      )
      const rememberResult = (item: Film) => {
        const index = films.indexOf(item)
        rememberColumn(index < 0 ? undefined : index)
        setSelected(item.id)
      }
      const openResult = (item: Film) => {
        rememberResult(item)
        if (rating) return rate(item)
        setScreen({
          ...screen,
          film: item,
          search: {
            ...search,
            focusSearch: false,
            query: search.query || applied.q || '',
          },
        })
      }
      const playResult = (item: Film) => {
        rememberResult(item)
        view(
          item.id,
          shelf.unfinished?.find((f) => f.id === item.id)?.episode,
          attendees,
          item,
        )
      }
      const resultMenu = (item: Film) => (
        <CardMenu
          film={withProgress(item, shelf.unfinished ?? [])}
          row="explore"
          marks={marks}
          tv={device.television}
          select={() => openResult(item)}
          resume={() => playResult(item)}
        />
      )
      const change = (query: string) =>
        search.live
          ? liveSearch(screen, query)
          : setScreen({ ...screen, search: { query } })
      if (device.television && !search.filters) {
        const gallery = keyboardGallery(search)
        return (
          <TitleSearch value={search.query} change={change} submit={submit}>
            {(field) => (
              <TvSearch
                field={field}
                selected={selected}
                films={films.map((item) =>
                  withProgress(item, shelf.unfinished ?? []),
                )}
                open={openResult}
                menu={resultMenu}
              >
                {kept && (
                  <Text className={label}>
                    Salvo em {savedOn(kept.savedAt)}
                  </Text>
                )}
                {kept?.changed && button('Ver nova ordem', retry)}
                {search.status === 'slow' && button('Tentar novamente', retry)}
                <Text className={label}>{searchScope(search.query)}</Text>
                {gallery &&
                  button(gallery.label, () => explore(gallery.filters))}
                {messages}
              </TvSearch>
            )}
          </TitleSearch>
        )
      }
      /** Filtros, or a chip of the row straight into its facet (#2770). */
      const editFilters = (facet?: string) =>
        setScreen({
          ...screen,
          search: {
            ...search,
            editing: true,
            facet,
            straight: facet !== undefined || undefined,
            draft: undefined,
          },
        })
      // Explorar's two rows (#2716, spec #2709 D5): the search with Filtros
      // and the quiet Dar notas, then the chip row. No Voltar (Back and the
      // tabs leave), no big heading and no count line over the cards.
      return (
        <>
          {kept && (device.television || offline) && (
            <Text className={label}>Salvo em {savedOn(kept.savedAt)}</Text>
          )}
          {search.offered
            ? button('Ver nova ordem', () => {
                const results = search.offered
                if (results)
                  setScreen({
                    ...screen,
                    search: {
                      ...search,
                      results,
                      films: results.films,
                      offered: undefined,
                    },
                  })
              })
            : kept?.changed && button('Ver nova ordem', retry)}
          {search.status === 'slow' && button('Tentar novamente', retry)}
          <View
            accessibilityLabel={filters ? EXPLORE_WORDS.title : undefined}
            style={{
              flexDirection: 'row',
              gap: 8,
              alignItems: 'center',
              maxWidth: device.television ? 960 : undefined,
            }}
          >
            {entry === 'shortcut' ? (
              <Choice onPress={find}>
                <Text className={label}>Buscar filmes e séries</Text>
              </Choice>
            ) : (
              <TitleSearch value={search.query} change={type} submit={type}>
                {(field) => (
                  <>
                    <View style={{ flex: 1 }}>
                      <SearchField
                        // The phone's row leaves the long words no room
                        // beside Filtros (#2885).
                        field={
                          device.television
                            ? field
                            : { ...field, placeholder: 'Buscar' }
                        }
                        television={device.television}
                        start={entry === 'focus'}
                      />
                    </View>
                    {device.television && (
                      <Choice
                        preferred={!highlight && !films.length && !!field.value}
                        onPress={() => field.search()}
                      >
                        <Text className={label}>Buscar</Text>
                      </Choice>
                    )}
                  </>
                )}
              </TitleSearch>
            )}
            {filters && status && (
              <FiltersChip
                filters={filters}
                preferred={!search.results?.chrome && !films.length}
                onPress={() => editFilters()}
              />
            )}
            {filters && rater && !search.status && !filters.destaque && (
              <Choice
                quiet
                compact={!device.television}
                selected={!!rating}
                accessibilityLabel={
                  (rating ? 'Concluir' : EXPLORE_WORDS.rate) + ', ' + rater.name
                }
                onPress={() => (rating ? back() : rate())}
              >
                <Text className={rating ? label : link}>
                  {rating ? 'Concluir' : EXPLORE_WORDS.rate}
                </Text>
              </Choice>
            )}
          </View>
          {search.filters && (
            <>
              {rater && rating?.film && (
                <GridRating
                  key={JSON.stringify([rater.person, rating.film.id])}
                  profile={rater}
                  film={rating.film}
                  client={liveClient}
                  close={(value) => {
                    const id = rating.film?.id
                    const update = (item: Film) =>
                      item.id === id && value !== undefined
                        ? { ...item, seen: value }
                        : item
                    setScreen((current) =>
                      current !== screen
                        ? current
                        : {
                            ...screen,
                            search: {
                              ...search,
                              rating: { person: rater.person },
                              films: search.films?.map(update),
                              results: search.results && {
                                ...search.results,
                                films: search.results.films.map(update),
                              },
                            },
                          },
                    )
                  }}
                />
              )}
              {status && search.results?.chrome && (
                <ExploreChips
                  chrome={search.results.chrome}
                  filters={search.filters}
                  facet={editFilters}
                  highlight={highlight}
                  apply={(next, key) =>
                    discoverFilms(
                      screen,
                      titleFilters(
                        chipVisit(
                          applied,
                          next,
                          { memory: search.memory, left: search.otherFilters },
                          key,
                        ),
                        search.query,
                      ),
                      false,
                      true,
                      { highlight: key },
                    )
                  }
                  open={(next) =>
                    discoverFilms(
                      screen,
                      highlightVisit(search.memory ?? {}, next),
                      false,
                      true,
                    )
                  }
                  television={device.television}
                  preferred={!highlight && !films.length}
                />
              )}
              {status?.notice && <Text className={label}>{status.notice}</Text>}
              {status && !films.length && (
                <Text className={label}>{status.title}</Text>
              )}
              {search.status === 'failed' && (
                <Choice preferred onPress={() => explore(search.filters ?? {})}>
                  <Text className={label}>Tentar novamente</Text>
                </Choice>
              )}
            </>
          )}
          {search.results &&
            !search.status &&
            search.query === applied.q &&
            canExpand(applied, search.results) && (
              <Choice onPress={() => explore(catalogSearch(applied))}>
                <Text className={label}>Buscar em todo o catálogo</Text>
              </Choice>
            )}
          {messages}
          <Shelf
            films={films}
            grid={(items, render) => items.map(render)}
            card={(item) => (
              // The ⋯ stands on one line across a row, whatever the titles.
              <View key={item.id} className="justify-between">
                <Choice
                  accessibilityLabel={cardLabel(
                    withProgress(item, shelf.unfinished ?? []),
                  )}
                  card
                  width={cardWidth}
                  preferred={
                    device.television &&
                    !highlight &&
                    item.id === first?.id &&
                    !unfinished.some((film) => film.id === item.id)
                  }
                  onPress={() => openResult(item)}
                >
                  <TitleCard
                    film={withProgress(item, shelf.unfinished ?? [])}
                  />
                  {!filters && (
                    <Text className={body}>{titleDetail(item)}</Text>
                  )}
                </Choice>
                {resultMenu(item)}
              </View>
            )}
          />
          {search?.results?.next && (
            <Choice
              onPress={() =>
                explore({
                  ...search.filters,
                  cursor: search.results?.next ?? '',
                })
              }
            >
              <Text className={label}>Mais resultados</Text>
            </Choice>
          )}
        </>
      )
    },
  }
  const [savedThemes, setSavedThemes] = useState<
    Record<string, ThemePreference>
  >({})
  const system = useColorScheme()
  const viewer = shelfShell?.chooser
  useEffect(
    () =>
      pages.listen((event) => {
        if (
          (event.kind === 'refused' && event.personal) ||
          (event.kind === 'revoked' && event.key.startsWith('conta:'))
        )
          setVerifiedPerson(undefined)
      }),
    [],
  )
  const preference =
    viewer && (savedThemes[viewer.person] ?? viewer.playbackProfile?.theme)
  const phone = !!tab && !device.television
  /** What each tab opens (#2755); the router follows to its path. */
  function tabActions(shell: ShelfScreen) {
    return {
      today: goHome,
      explore: () => {
        interrupt()
        const others = shell.viewers.slice(1)
        discoverFilms(
          returnToShelf(shell),
          others.length ? { grupo: others.map((v) => v.person).join(',') } : {},
        )
      },
      sessions: () => {
        void open(
          async () => ({
            kind: 'sessions',
            access: await sessionAccess(shell),
            back: shell,
          }),
          pageOpening('sessions', 'list'),
        )
      },
      friends: () => {
        interrupt()
        setScreen({ kind: 'friends', back: shell })
      },
      you: () => settings(shell),
      search: () => {
        interrupt()
        openSearch(returnToShelf(shell))
      },
    }
  }
  /** A title with no card to bring its name: the page itself says it. `from`:
   * the page Back returns to. */
  function openTitle(
    shell: ShelfScreen,
    id: string,
    from?: ShelfScreen['from'],
  ) {
    void open(
      async () => {
        const page = await client.title(shell.chooser.person, id)
        return {
          ...returnToShelf(shell),
          from,
          film: {
            id: page.id,
            title: page.title ?? '',
            year: page.year,
            kind: page.kind ?? 'film',
          },
        }
      },
      { shape: 'film' },
    )
  }
  /** A row of a Histórico opens its title once her shelves are behind it. */
  function titleFrom(from: ShelfScreen['from']) {
    const shell = shelfShell
    return shell && ((id: string) => openTitle(shell, id, from))
  }
  /** A page a link asks for (#2755), from the site or as `finder://`. One that needs her shelves waits for them. */
  function openPlace(place: Place) {
    if (place.page === 'site') {
      // In a browser, never in the app: the site's verified link would come
      // straight back here (#2788).
      openWeb(placePath(place))
      return
    }
    const filters = place.page === 'explore' ? place.filters : undefined
    if (!filters && placePath(place) === shownPath) return
    if (place.page === 'downloads') return downloads()
    const shell = shelfShell
    // Início is where her launch lands anyway.
    if (!shell) {
      if (place.page !== 'today') waitingPlace.current = place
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
        return openTitle(shell, place.id)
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
        if (device.television || verifiedPerson !== shell.chooser.person)
          return settings(shell)
        return tabActions(shell).friends()
      case 'search':
        return tabActions(shell)[device.television ? 'search' : 'explore']()
      default:
        return tabActions(shell)[place.page]()
    }
  }
  useEffect(() => {
    if (shownPath && shownPath !== written.current) follow(shownPath)
  })
  const openLink = useEffectEvent(openPlace)
  useEffect(() => listenLinks((place) => openLink(place)), [])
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
  function navigation(shell: ShelfScreen) {
    const { chooser } = shell
    const go = tabActions(shell)
    const entries = deviceDestinations({
      television: device.television,
      person: chooser.person,
      account: verifiedPerson,
    }).map(({ id, label, icon }) => ({
      id,
      name: label,
      icon,
      // Her tab opens its page, and the page its path; her tab again starts
      // it over.
      go: () => {
        go[id]()
        if (!device.television && id === tab) toTop()
      },
      image:
        id === 'you'
          ? avatarImage(chooser.avatar?.id, 'png', device.origin)
          : undefined,
    }))
    if (!device.television) return entries
    const problem = {
      name: optionRowLabel('report'),
      icon: 'flag',
      go: () => report(),
    }
    if (!shell.target) return [...entries, problem]
    return [
      ...entries,
      {
        name: 'Receber do celular',
        icon: 'receiver',
        go: () => {
          const { viewers, chooser, target, shelf } = shell
          const attendees = viewers.map((v) => v.person)
          const selected = playbackChooser(attendees, chooser, viewers[0])
          const films = [
            ...shelf.films,
            ...(shelf.rows ?? []).flatMap((row) => row.films),
          ]
          watch(
            JSON.stringify({
              household,
              attendees,
              target,
              chooser: selected.person,
              playbackProfile: selected.playbackProfile,
              films: [
                ...(shelf.unfinished ?? []).filter(
                  (f) => !films.some((item) => item.id === f.id),
                ),
                ...films,
              ]
                .filter((item) => item.kind !== 'show')
                .map(playbackDetails),
            }),
          )
        },
      },
      problem,
    ]
  }
  const tvSearch =
    device.television &&
    screen.kind === 'shelf' &&
    !!screen.search &&
    !screen.search.filters &&
    (page === 'search' || !!screen.film)
  const shellTabs = tab && shelfShell && (
    <Navigation
      vertical={rail}
      labels={rail}
      current={tvSearch ? 'search' : tab}
      items={navigation(shelfShell)}
    />
  )
  const remote = phone && shelfShell && (
    <PhoneRemote
      onHome={goHome}
      downloads={downloads}
      inDownloads={tab === 'download'}
      film={
        screen.kind === 'shelf' && screen.film?.kind !== 'show'
          ? screen.film
          : undefined
      }
      household={household}
      closed={shelfShell.playback === false}
      beforeCast={(cast) =>
        playbackTerms.ask(household, [shelfShell.chooser.person], cast)
      }
      key={shelfShell.chooser.person}
      person={shelfShell.chooser.person}
      viewer={shelfShell.chooser.name}
    />
  )
  const show = (screen: Screen, frame: PageFrame) =>
    (views[screen.kind] as (screen: Screen, frame: PageFrame) => ReactNode)(
      screen,
      frame,
    )
  /** A page in its frame (#2755), drawn by the route that keeps it: it
   * scrolls on its own, as Início and the TV's Buscar scroll their rows. */
  function framed(screen: Screen, frame: PageFrame) {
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
      return show(screen, frame)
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
            {show(screen, frame)}
          </PageFrameContext>
          {['device', 'login', 'pair', 'error'].includes(screen.kind) && (
            <Choice quiet onPress={() => device.updates(true)}>
              <Text className={body}>Versões e atualizações</Text>
            </Choice>
          )}
          {/* The TV's rail has it, and Você is a row of it (#2931). */}
          {!rail && screen.kind !== 'menu' && (
            <Choice quiet onPress={() => report()}>
              <Text className={body}>{optionRowLabel('report')}</Text>
            </Choice>
          )}
        </View>
      </ScrollView>
    )
  }
  // A page on its way or one that failed has no path of its own: it stands
  // over the page she is on, in the shell when she is in it (#2148).
  const [transientFrame] = useState(pageFrame)
  const transient = shownPath === undefined && framed(screen, transientFrame)
  const inShell = !!shelfShell && segments[0] === '(abas)'
  // The native stack takes a moment to draw her shell after Perfis: until
  // then Perfis' route shows what came last, not its page again (#2709).
  const [onItsWay, setOnItsWay] = useState<Screen>()
  if (shownPath === undefined && screen !== onItsWay) setOnItsWay(screen)
  else if (shownPath && !inShellPath(shownPath) && onItsWay)
    setOnItsWay(undefined)
  // A kept Início opens with no page on its way before it.
  const taken: Screen | undefined =
    shownPath && inShellPath(shownPath)
      ? (onItsWay ?? {
          kind: 'start',
          shape: shownPath === '/' ? 'home' : 'list',
          shelves: false,
        })
      : onItsWay
  const routes: FinderRoutes = {
    path: shownPath,
    screen,
    onItsWay: taken,
    framed,
    transient: transient || undefined,
    inShell,
    chrome: {
      rail: rail && shellTabs,
      tabs: tabs && shellTabs,
      offline: offline && tab ? offlineNote(offline) : undefined,
    },
  }
  return (
    <Palette
      dark={
        (viewerTheme(viewingScreen(device.television, screen), preference) ??
          system) === 'dark'
      }
      tabBar={!!shellTabs && tabs && inShell}
    >
      {invitation.start !== null && (
        <InvitationScreen
          key={invitation.start}
          initial={invitation.start}
          origin={device.origin}
          send={(data) =>
            device
              .call('convite', JSON.stringify(data))
              .then((raw) => JSON.parse(raw))
          }
          tv={device.television}
          posterWidth={cardWidth}
          report={report}
          exit={invitation.exit}
        />
      )}
      {playbackTerms.asking && (
        <PlaybackTermsScreen
          terms={playbackTerms.asking.terms}
          name={
            shelfShell?.profiles.find(
              (p) => p.person === playbackTerms.asking?.person,
            )?.name ?? playbackTerms.asking.person
          }
          tv={device.television}
          accept={playbackTerms.accept}
          decline={playbackTerms.decline}
        />
      )}
      {remote}
      {marks?.scale}
      {phone &&
        screen.kind === 'shelf' &&
        screen.profiles.length > 1 &&
        (screen.film || screen.viewers.length > 1) && (
          <WatchTogether
            unlock={client.unlock}
            viewers={[
              screen.chooser,
              ...screen.viewers.filter(
                (p) => p.person !== screen.chooser.person,
              ),
            ]}
            profiles={screen.profiles}
            apply={(viewers) => {
              const updated = changeGroup(screen, viewers)
              if (updated === screen) return
              if (screen.search?.filters)
                discoverFilms(
                  { ...updated, film: undefined },
                  {
                    ...screen.search.filters,
                    grupo: viewers
                      .slice(1)
                      .map((p) => p.person)
                      .join(','),
                  },
                )
              else if (screen.film) setScreen(updated)
              else {
                setScreen(updated)
                showShelf(updated)
              }
            }}
          />
        )}
      <Routes value={routes}>{children}</Routes>
      {transient && !inShell && <Transient>{transient}</Transient>}
      <Questions />
    </Palette>
  )
}
function PlaybackResponse({
  shelf,
  film,
}: {
  shelf: ShelfScreen
  film: string
}) {
  const [match, setMatch] = useState<{ access: SessionAccess; id: string }>()
  useEffect(() => {
    let active = true
    async function find() {
      const access = shelf.fromSession?.access ?? (await sessionAccess(shelf))
      const id =
        shelf.fromSession?.id ??
        (await access.sessions()).find((s) => !s.told && s.film === film)?.id
      if (active && id) setMatch({ access, id })
    }
    void find().catch(() => undefined)
    return () => {
      active = false
    }
  }, [shelf, film])
  return match ? (
    <TellSession access={match.access} session={match.id} film={film} />
  ) : null
}

/** Use the signed-in phone account or the selected Casa profile. */
async function sessionAccess(shelf: ShelfScreen): Promise<SessionAccess> {
  return viewerSessions(
    account,
    client,
    shelf.chooser.person,
    device.television ? undefined : liveAccount,
  )
}

/** When a kept page was saved, while the server does not answer; a newer
 * page reads the screen again, and a refused Casa starts over (#2152). */
function useKeptPages(reread: () => Promise<void>, refused: () => void) {
  const [offline, setOffline] = useState<string>()
  const [shelves, setShelves] = useState<
    { key: string; savedAt: string; changed?: boolean }[]
  >([])
  const clearShelves = useCallback(() => setShelves([]), [])
  useEffect(() => {
    return pages.listen((event) => {
      if (event.kind === 'offline') setOffline(event.savedAt)
      if (
        event.kind === 'refused' ||
        event.kind === 'revoked' ||
        event.kind === 'profiles'
      ) {
        setOffline(undefined)
        clearShelves()
      }
      if (
        device.television &&
        'key' in event &&
        /^(prateleiras|sessao):/.test(event.key)
      ) {
        if (event.kind === 'saved')
          setShelves((previous) =>
            [event, ...previous.filter((row) => row.key !== event.key)].slice(
              0,
              2,
            ),
          )
        if (event.kind === 'fresh')
          setShelves((previous) =>
            previous.map((row) =>
              row.key === event.key ? { ...row, changed: true } : row,
            ),
          )
        if (event.kind === 'current')
          setShelves((previous) =>
            previous.filter((row) => row.key !== event.key),
          )
      }
      if (event.kind === 'online') setOffline(undefined)
      if (event.kind === 'revoked' && !event.key.startsWith('conta:')) refused()
      if (
        event.kind === 'fresh' &&
        !event.key.startsWith('conta:') &&
        !device.television &&
        /^(prateleiras|sessao):/.test(event.key)
      )
        void reread()
      if (event.kind === 'refused' && !event.personal) refused()
    })
  }, [reread, refused, clearShelves])
  return { offline, shelves, clearShelves }
}

/** The shelves she last saw with these people, kept for this run (#2148). */
const lastShelves = shelfMemory<ShelfData>()

/** Her shelves, or the group's, remembered for the next time she picks them. */
async function shelfFor(viewers: Profile[], chooser: Profile) {
  const people = viewers.map((v) => v.person)
  const shelf = (viewers.length === 1
    ? await client.shelf(people[0])
    : await groupHome(people, chooser.person)) ?? {
    title: 'Sem filmes nas Prateleiras',
    films: [],
  }
  if (!device.television) lastShelves.remember(people, chooser.person, shelf)
  return shelf
}

/** The last shelf screen, kept outside render. */
function lastShelfMemory() {
  let last: ShelfScreen | undefined
  return {
    keep(screen: ShelfScreen | undefined) {
      last = screen
    },
    last: () => last,
  }
}

/** A group's home (#1953): its recommendation is Para você, and the other
 * rows and the progress are the chooser's, within the youngest child's
 * limit (#1957). */
async function groupHome(attendees: string[], chooser: string) {
  const [group, own] = await Promise.all([
    client.group(attendees, { chooser }),
    client.shelf(chooser, attendees).catch(() => null),
  ])
  if (!own) return { ...group, home: { shelves: [], group: group.films } }
  return {
    ...own,
    title: group.title,
    films: group.films,
    ...(group.session && { session: group.session }),
    home: { shelves: own.home?.shelves ?? [], group: group.films },
  }
}

function playbackDetails({
  id,
  title,
  year,
  synopsis,
  genres,
  runtimeMinutes,
  imdbRating,
  backdrop,
}: Film) {
  return {
    id,
    title,
    year,
    synopsis,
    genres,
    runtimeMinutes,
    imdbRating,
    backdrop,
  }
}

/** The app under Expo Router's root layout (#2755): her screen and what it
 * opens over the route tree in `children`, whose routes draw her pages. */
export function FinderApp({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  return (
    <ViewportRoot insets={insets}>
      <Finder>{children}</Finder>
    </ViewportRoot>
  )
}

/** How many titles the filters' draft leaves, counted a moment after she
 * stops choosing; a streaming service, counted by none, says "até". */
function useFilterTotal(
  person: string,
  filters: Filters,
  applied: Filters,
  page: Discovery,
) {
  const key = JSON.stringify(filters)
  const same = key === JSON.stringify(applied)
  const limited = !!(filters.servico || filters['sem-servico'])
  const [preview, setPreview] = useState<{
    key: string
    total: number | null
  }>()
  useEffect(() => {
    if (same || limited) return
    const run = { active: true }
    const timer = setTimeout(() => {
      void client.explore(person, JSON.parse(key) as Filters).then(
        (result) => {
          if (run.active) setPreview({ key, total: result.total })
        },
        () => {
          /* A failed count must still allow applying the filters. */
        },
      )
    }, 300)
    return () => {
      run.active = false
      clearTimeout(timer)
    }
  }, [person, key, same, limited])
  const total = same ? page.total : preview?.key === key ? preview.total : null
  return { total, upTo: limited && total !== null }
}

/** One of the filters' two screens (#2770), with the count of what they
 * leave and the PIN of a locked profile a group adds. */
function FilterRoute({
  profiles,
  person,
  page,
  applied,
  draft,
  ...props
}: Omit<FilterScreenProps, 'total' | 'upTo' | 'television' | 'find'> & {
  profiles: Profile[]
  person: string
  page: Discovery
  applied: Filters
}) {
  const [pending, setPending] = useState<{
    profile: Profile
    next: Filters
  }>()
  const { total, upTo } = useFilterTotal(person, draft.filters, applied, page)
  if (pending)
    return (
      <PinPrompt
        profile={pending.profile}
        television={device.television}
        unlock={client.unlock}
        cancel={() => setPending(undefined)}
        done={() => {
          props.change(pending.next)
          setPending(undefined)
        }}
      />
    )
  return (
    <FilterScreen
      {...props}
      draft={draft}
      television={device.television}
      total={total}
      upTo={upTo}
      find={(field, query) => client.options(person, field, query)}
      change={(next, found) => {
        const current = draft.filters.grupo?.split(',')
        const added = next.grupo
          ?.split(',')
          .find((id) => !current?.includes(id))
        const profile = profiles.find((p) => p.person === added)
        if (profile?.locked) setPending({ profile, next })
        else props.change(next, found)
      }}
    />
  )
}
