// The site's Tailwind classes on the phone and the TV (#2150).
import './global.css'
import { PhoneInbox } from './phone-inbox'
import { Disconnect } from './disconnect'
import { Palette, useColors } from './palette'
import { deviceDestinations } from './navigation'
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
import { titleFacts } from './title-facts'
import {
  Catalog,
  CardMenu,
  Brand,
  Navigation,
  TitleCard,
  heading,
  body,
  codeStyle,
  surface,
  canvas,
} from './cinema'
import { phoneDestination } from './send-to-phone'
import { useEditSync } from './use-edit-sync'
import { Casting } from './casting'
import { catalogPage, switchCatalog } from './catalog-memory'
import { viewerFilters } from './filter-fields'
import { Manage } from './manage'
import {
  DiscoveryFilters,
  discoveryStatus,
  resultCount,
  usePredictionRetry,
  type Filters,
  useDiscovery,
  type Discovery,
} from './discovery'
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
  useRef,
  useState,
} from 'react'
import {
  Alert,
  AppRegistry,
  useColorScheme,
  AppState,
  Linking,
  BackHandler,
  DeviceEventEmitter,
  Image,
  Modal,
  NativeModules,
  Platform,
  ScrollView,
  TextInput,
  Text,
  ToastAndroid,
  View,
} from 'react-native'
import { EXIT_HINT, exitGuard } from './last-viewers'
import { catalogLayout } from './viewport'
import { useViewport, ViewportRoot } from './viewport-root'
import { Library, DownloadAction, DownloadDestination } from './downloads'
import {
  Choice,
  Credential,
  label,
  onBrandLabel,
  Login,
  Viewers,
  WatchTogether,
  Ratings,
  PinPrompt,
  ProfileAvatar,
  link,
} from './access'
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
  switchGallery,
  galleryVisit,
  keyboardGallery,
  galleryLimit,
  clearGallery,
  otherKind,
  suggestionHeading,
  galleryHeading,
  suggestionDetail,
  TitleSearch,
  type Search,
  type TitleSearchField,
} from './title-search'
import { filtersOn, gallerySearch } from './filter-query'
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
import { EpisodePicker, Shelf, FilmIdentity, type Film } from './screens'
import { theme } from './theme'
import { SETTINGS } from './settings'
import { QualitySettings, SettingsMenu } from './settings-screens'
import { avatarImage } from './avatars'
import { confirmEpisodes, episodeCounts } from './episode-marks'
import { useShowProgress } from './show-progress'
import { personalClient } from './personal'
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
  type Opening,
  type Tab,
} from './loading'
import { PageSkeleton, ResultsSkeleton } from './page-skeleton'
import { GridRating } from './grid-rating'
import { ExploreChips } from './explore-chips'
import { ViewingChoices } from './viewing-choices'
import { SuppliedChoice } from './supplied-choice'
import { TellSession } from './tell-session'
import { SessionScreen } from './session-screen'
import { InvitationScreen, useInvitation } from './invitation-screen'
import { PlaybackTermsScreen, usePlaybackTerms } from './playback-terms-screen'
import { SessionsScreen } from './sessions-screen'
import { afterFilm, viewerSessions, type SessionAccess } from './session-access'
import { TitleSections } from './title-sections'
import {
  devicePageStore,
  offlineNote,
  authorizedPages,
  pageKey,
  phoneRead,
} from './page-cache'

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
} = NativeModules.FinderDevice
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
/** The native player, with the play's JSON. */
const openPlayer = (body: string) => device.view(body)
/** A title page she stays on gets the play of its main button ready (#2803). */
function GetReady({ body }: { body: string }) {
  useEffect(() => {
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
  }, [body])
  useEffect(
    () => () => {
      device.prepare(null)
    },
    [],
  )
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
  if (opened.notice) Alert.alert(opened.notice)
  if (opened.viewing) watch(JSON.stringify(opened.viewing))
  else if (!opened.notice)
    Alert.alert('Não foi possível encontrar esse episódio.')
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
type ShelfScreen = Extract<Screen, { kind: 'shelf' }>
type SessionsScreen = {
  kind: 'sessions'
  access: SessionAccess
  back: ShelfScreen
}
/** The avatar menu (#1952); from the shelves it goes back to them. */
const shortcuts = {
  friends: 'Amigos',
  history: 'Histórico',
  lists: 'Listas',
  taste: 'Meu gosto',
  stats: 'Estatísticas',
  review: 'Retrospectiva',
  preview: 'Como os outros me veem',
} as const
type Shortcut = keyof typeof shortcuts
type Menu = {
  focus?: Shortcut | 'device' | 'account'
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
    }
  /** `tab`: the page that failed keeps her tabs (#2170). */
  | { kind: 'error'; retry?: ScreenLoader; timeout?: boolean; tab?: Tab }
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

// Android TV skips EditText during directional navigation. Let the remote
// select a normal focus target before opening the system keyboard.
// `start`: an empty Buscar opens on the keyboard, as on Netflix (#2103).
function SearchField({
  field,
  start = false,
}: {
  field: TitleSearchField
  start?: boolean
}) {
  const [editing, setEditing] = useState(start)
  if (device.television && !editing)
    return (
      <Choice onPress={() => setEditing(true)}>
        <Text className={label}>{field.value || field.placeholder}</Text>
      </Choice>
    )
  return (
    <TextInput
      autoFocus={device.television || start}
      onBlur={() => setEditing(false)}
      accessibilityLabel={field.label}
      placeholder={field.placeholder}
      placeholderTextColor={theme.color.fg2}
      maxLength={120}
      returnKeyType="search"
      value={field.value}
      onChangeText={field.change}
      onSubmitEditing={(event) => field.search(event.nativeEvent.text)}
      className={label}
      style={{
        padding: 12,
        minHeight: 52,
        borderRadius: 12,
        borderColor: theme.color.lineStrong,
        borderWidth: 1,
        backgroundColor: surface,
      }}
    />
  )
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
          <View style={{ flexShrink: 1 }}>
            {frame && <Text className={label}>Controle desconectado.</Text>}
            {action('Controlar uma TV', () =>
              device.control(
                'open',
                JSON.stringify({ type: 'list', household, person }),
              ),
            )}
          </View>
        )}
      </View>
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
                  <TextInput
                    className={label}
                    style={{
                      minHeight: 52,
                      padding: 12,
                      backgroundColor: surface,
                      borderRadius: 12,
                    }}
                    accessibilityLabel="Buscar filme ou episódio"
                    placeholderTextColor={theme.color.fg2}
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
  actions,
}: {
  lookupCode?: string
  reveal: (target: View) => void
  chooser: Pick<Profile, 'person' | 'name'>
  viewerProgress?: ShowProgressView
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
  const [choosing, setChoosing] = useState(false)
  // Android scrolls to a new focus target only after the rows have a layout.
  const targetRef = useRef<View>(null)
  const viewer = progress?.person === chooser.person ? progress : viewerProgress
  const interrupted = resume?.position ? resume.episode?.episode : undefined
  const { play: primary, caughtUp } = showAction(
    seasons?.flatMap((s) => s.episodes.filter((e) => e.playable)) ?? [],
    attendees.includes(chooser.person) ? viewer : undefined,
    attendees.includes(chooser.person) ? interrupted : undefined,
  )
  useEffect(() => {
    let active = true
    if (seasons !== undefined) return
    const stop = pages.listen((event) => {
      if (
        device.television &&
        event.kind === 'saved' &&
        event.key === pageKey('episodios', { person, show })
      )
        setSavedAt(event.savedAt)
    })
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
      stop()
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
        <View style={{ height: 90, backgroundColor: theme.color.sunken }} />
        {actions}
      </>
    )
  if (seasons === null)
    return (
      <>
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
        {actions}
        <Text className={label}>Sem episódios numerados no Catálogo.</Text>
      </>
    )
  if (locked)
    return (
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
    )
  const counts = episodeCounts(seasons, new Set(progress?.watched))
  const chosen = selectedSeason
  const target =
    chosen.episodes.find((e) => e.code === lookupCode) ??
    chosen.episodes.find((e) => e.episode === interrupted) ??
    chosen.episodes.find((e) => e.code === viewer?.next) ??
    chosen.episodes[0]
  return (
    <>
      {primary && getReady(primary.item, attendees)}
      <View className="flex-row flex-wrap items-center gap-2">
        {primary && (
          <Choice
            primary
            preferred={!choosing}
            onPress={() => play(primary.item, attendees)}
          >
            <Text className={onBrandLabel}>{primary.label}</Text>
          </Choice>
        )}
        {caughtUp && <Text className={label}>{caughtUpLabel}</Text>}
        <Choice
          primary={!primary}
          preferred={!primary && !choosing}
          onPress={() => {
            if (targetRef.current) reveal(targetRef.current)
            setChoosing(true)
          }}
        >
          <Text className={primary ? label : onBrandLabel}>
            {chooseEpisode}
          </Text>
        </Choice>
      </View>
      {device.television && (
        <>
          {savedAt && (
            <Text className={label}>
              Episódios salvos em {new Date(savedAt).toLocaleString('pt-BR')}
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
                setChoosing(false)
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
                    Alert.alert(
                      'Vi até aqui',
                      confirmEpisodes(progress.name, count),
                      [
                        { text: 'Cancelar', style: 'cancel' },
                        { text: 'Confirmar', onPress: change },
                      ],
                    )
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
              preferred={choosing && item === target}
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
          retry: shelves ? load : undefined,
          timeout: code === 'timeout',
          tab: screenTab(current),
        }))
      }
    },
    [navigation, setScreen],
  )
  /** Leaves the page on its way for one she tapped in the shell. */
  const interrupt = useCallback(() => void navigation.begin(), [navigation])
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

function Finder() {
  useEditSync(account, device.television)
  const invitation = useInvitation()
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
  const scroll = useRef<ScrollView>(null)
  const filmOffset = useRef(0)
  const offset = useRef(0)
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
        if (event.kind === 'refused' || event.kind === 'profiles')
          setSnapshot(undefined)
      }),
    [],
  )
  const page =
    screen.kind !== 'shelf'
      ? screen.kind
      : screen.film
        ? 'film'
        : device.television && screen.search?.editing
          ? 'filters'
          : screen.search
            ? 'search'
            : 'shelf'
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
  const previous = useRef(page)
  useEffect(() => {
    if (!device.television) {
      if (previous.current !== 'film' && page !== 'film') offset.current = 0
      scroll.current?.scrollTo({
        y: page === 'film' ? 0 : offset.current,
        animated: false,
      })
    }
    previous.current = page
  }, [page])
  const { width } = useViewport()
  const { gutter, cardWidth, posterWidth, narrowPadding } = catalogLayout(
    width,
    Platform.isTV,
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
      void open(() => client.startPhone())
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
            return launchPhone(current, undefined, link)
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
        void (device.television ? client : liveClient)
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
  function settings(from?: ShelfScreen) {
    const back = from ?? lastShelf.last()
    void open(
      async () => {
        const next = await home()
        return next.kind === 'profiles'
          ? { kind: 'menu', home: next, back }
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
  function administer(id: string, personal?: string) {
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
      return administer(id, own)
    setScreen({ kind: 'accounts', id, profiles, menu })
  }
  // Leaving the site's settings returns to Você, not the picker (#2170).
  function leaveAdministration() {
    void network('administrar', { action: 'exit' }).catch(() => {})
    settings()
  }
  /** A shelf screen again; one still on its way opens (#2170). */
  function showShelf(shelf: ShelfScreen) {
    if (shelf.pending) void open(shelf.pending, { shelves: true, tab: 'today' })
    else setScreen(shelf)
  }
  function goHome() {
    // Her Início is already on its way.
    if (!shelfShell || (screen.kind === 'start' && screen.shelves)) return
    interrupt()
    offset.current = 0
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
  /** Back at Início: a second one soon after closes the app (#2149). */
  function atHome() {
    if (exit.press(Date.now()) === 'exit') return false
    ToastAndroid.show(EXIT_HINT, ToastAndroid.SHORT)
    return true
  }
  function back() {
    // Her Início on its way at a launch is Início.
    if (screen.kind === 'start' && screen.shelves) return atHome()
    // A page on its way in her shell: Back stays in the app, on Início.
    if (screen.kind === 'start' && shelfShell) {
      goHome()
      return true
    }
    if (screen.kind === 'profiles') return false // The PIN prompt handles Back.
    if (screen.kind === 'error' || screen.kind === 'downloads') return leave()
    if (screen.kind === 'menu' && screen.back) showShelf(screen.back)
    else if (screen.kind === 'accounts' && screen.menu) setScreen(screen.menu)
    else if (screen.kind === 'menu' || screen.kind === 'accounts') returnHome()
    if (screen.kind === 'menu' || screen.kind === 'accounts') return true
    if (
      screen.kind === 'import' ||
      screen.kind === 'device' ||
      screen.kind === 'social' ||
      screen.kind === 'site'
    ) {
      setScreen(screen.menu)
      return true
    }
    if (screen.kind === 'pair') {
      setScreen({ kind: 'login' })
      return true
    }
    if (
      screen.kind === 'you' ||
      screen.kind === 'friends' ||
      screen.kind === 'sessions'
    ) {
      if (screen.back) setScreen(screen.back)
      else void open(launchPhone, { shelves: true })
      return true
    }
    if (screen.kind === 'session') {
      setScreen(screen.list ?? screen.back)
      return true
    }
    if (screen.kind === 'library' || screen.kind === 'unlock') {
      downloads()
      return true
    }
    if (screen.kind !== 'shelf') return false
    if (screen.film) {
      if (screen.fromSession) setScreen(screen.fromSession)
      else if (screen.pending && !screen.search) goHome()
      else setScreen({ ...screen, film: undefined })
    } else if (screen.search?.editing) {
      setScreen({ ...screen, search: { ...screen.search, editing: false } })
    } else if (screen.search?.rating) {
      setScreen({ ...screen, search: { ...screen.search, rating: undefined } })
    } else if (screen.search) {
      setSelected(undefined)
      if (screen.pending && !screen.search.back) goHome()
      else setScreen({ ...screen, search: screen.search.back })
    } else return atHome()
    return true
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
    const { pending, slow, finish: complete } = searchRequest(screen, input)
    setScreen(pending)
    const finish = (result: Search) =>
      setScreen((current) => complete(current, result))
    return (read: Promise<Search>) => {
      const load = phoneRead(read, () =>
        setScreen((current) => (current === pending ? slow : current)),
      )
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
      fromHome: !current.search,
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
      const otherFilters =
        (visit.otherFilters?.grupo === page.filters.grupo
          ? visit.otherFilters
          : undefined) ??
        (page.filters.grupo
          ? undefined
          : switchCatalog(
              page.memory,
              page.filters,
              switchGallery(page.filters),
            ))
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
  function content() {
    switch (screen.kind) {
      case 'start':
        return <PageSkeleton shape={screen.shape} poster={cardWidth} />
      case 'login':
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
      case 'you':
      case 'friends':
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
            openUrl={(url) =>
              void Linking.openURL(url).catch(() =>
                Alert.alert('Não foi possível abrir o navegador.'),
              )
            }
          />
        )
      case 'error':
        return (
          <>
            <Text accessibilityRole="alert" className={heading}>
              {screen.retry
                ? 'Não foi possível abrir as prateleiras'
                : 'Não foi possível abrir o Finder'}
            </Text>
            <Text className={body}>
              {screen.retry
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
                  ? void open(screen.retry, { shelves: true })
                  : returnHome()
              }
            >
              <Text className={onBrandLabel}>Tentar novamente</Text>
            </Choice>
            {lastShelf.last()
              ? button('Voltar ao Início', returnHome)
              : screen.retry &&
                device.television &&
                button('Voltar aos perfis', () => void open(home))}
            {button('Downloads', downloads)}
          </>
        )
      case 'unlock':
        return (
          <PinPrompt
            profile={screen}
            unlock={client.unlockDownloads}
            television={device.television}
            done={() => library(screen.person, screen.name)}
            cancel={downloads}
          />
        )
      case 'downloads':
        return (
          <>
            <Text accessibilityRole="header" className={heading}>
              Downloads
            </Text>
            <DownloadDestination client={client} />
            <DownloadAction
              client={client}
              mode="edit"
              title="Preferências de download"
            />
            {!!screen.profiles.length && (
              <Text className={body}>
                Escolha um perfil para assistir sem internet.
              </Text>
            )}
            {screen.profiles.map(({ person, name, locked }) => (
              <Choice
                key={person}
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
      case 'library':
        return (
          <>
            {button('Voltar aos downloads', downloads)}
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
            <DownloadDestination
              client={client}
              key={screen.films.filter((film) => !film.progress).length}
            />
            <Library
              name={screen.name}
              films={screen.films}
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
            />
          </>
        )
      case 'pair':
        return device.television ? (
          // The TV fits on one screen: the QR, which takes the focus, beside
          // the address and the code (#2099). No "Já confirmei": the TV
          // moves on alone once the Dono approves.
          <>
            <Text accessibilityRole="header" className={heading}>
              Conectar à Casa
            </Text>
            <View style={{ flexDirection: 'row', gap: 32 }}>
              {screen.qr && (
                <Choice
                  card
                  preferred
                  accessibilityLabel={'QR para conectar: ' + screen.url}
                  onPress={() => void pairing.current?.check()}
                >
                  <Image
                    source={{ uri: screen.qr }}
                    accessible={false}
                    style={{ width: 200, height: 200 }}
                  />
                </Choice>
              )}
              <View style={{ flex: 1, gap: 14 }}>
                <Text className={body}>
                  {screen.qr ? 'Leia o QR com o celular ou abra ' : 'Abra '}
                  {screen.url}. Para controlar a TV pelo celular, deixe marcado
                  Android TV ou Fire TV Stick.
                </Text>
                <Text className={codeStyle} style={{ letterSpacing: 3 }}>
                  {screen.code}
                </Text>
                <Text className={body}>
                  A TV continua sozinha quando você confirmar.
                </Text>
                <Choice preferred={!screen.qr} onPress={back}>
                  <Text className={label}>Voltar à entrada</Text>
                </Choice>
              </View>
            </View>
          </>
        ) : (
          <>
            <Text accessibilityRole="header" className={heading}>
              Conectar à Casa
            </Text>
            <Text className={body}>
              Entre no navegador, confira o código e escolha sua Casa. O Finder
              continua sozinho quando você confirmar.
            </Text>
            {button('Entrar com Google', () => {
              void Linking.openURL(screen.url).catch(() =>
                Alert.alert('Não foi possível abrir o navegador.'),
              )
            })}
            <Text selectable className={codeStyle} style={{ letterSpacing: 3 }}>
              {screen.code}
            </Text>
            <Choice onPress={back}>
              <Text className={label}>Voltar à entrada</Text>
            </Choice>
          </>
        )
      case 'accounts':
        return (
          <>
            <Text accessibilityRole="header" className={heading}>
              Perfil
            </Text>
            <Text className={body}>
              Escolha seu perfil para mudar áudio, legendas, PIN e quem vê seu
              histórico. Só você pode autorizar essas mudanças.
            </Text>
            {screen.profiles.map(({ person, name }, index) => (
              <Choice
                key={person}
                preferred={index === 0}
                onPress={() => administer(screen.id, person)}
              >
                <Text className={label}>
                  {name} · @{person}
                </Text>
              </Choice>
            ))}
            <Choice onPress={back}>
              <Text className={label}>Voltar</Text>
            </Choice>
          </>
        )
      case 'administration':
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
            exit={leaveAdministration}
            signedOut={(login) => {
              setPlayback(undefined)
              void open(async () => login)
            }}
          />
        )
      case 'profiles': {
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
              pinProfile={
                'pinProfile' in screen ? screen.pinProfile : undefined
              }
              reveal={() => scroll.current?.scrollToEnd()}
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
      }
      case 'import':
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
      case 'site':
        return (
          <SiteQrScreen
            target={screen.target}
            qr={siteQr}
            back={() => setScreen(screen.menu)}
          />
        )
      case 'social':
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
          />
        )
      case 'menu':
        return (
          <SettingsMenu
            restore={
              screen.focus === 'device' || screen.focus === 'account'
                ? screen.focus
                : screen.focus
                  ? 'shortcut'
                  : undefined
            }
            name={screen.back?.chooser.name}
            avatar={
              screen.back && (
                <ProfileAvatar
                  profile={screen.back.chooser}
                  size={72}
                  origin={device.origin}
                />
              )
            }
            profile={() => profileSettings(screen)}
            household={
              screen.home.id ? () => administer(screen.home.id!) : undefined
            }
            account={
              screen.back &&
              !device.television &&
              (!verifiedPerson || verifiedPerson === screen.back.chooser.person)
                ? () =>
                    setScreen({
                      kind: 'you',
                      back: { ...screen, focus: 'account' },
                    })
                : undefined
            }
            device={() =>
              setScreen({
                kind: 'device',
                home: screen.home,
                menu: { ...screen, focus: 'device' },
              })
            }
          >
            {screen.back &&
              device.television &&
              button(
                'Importar histórico',
                () =>
                  screen.back &&
                  setScreen({
                    kind: 'import',
                    menu: screen,
                    profile: screen.back.chooser,
                  }),
              )}
            {screen.back &&
              (Object.keys(shortcuts) as Shortcut[]).map((kind) => (
                <Choice
                  key={kind}
                  preferred={screen.focus === kind}
                  onPress={() => shortcut(screen, kind)}
                >
                  <Text className={label}>{shortcuts[kind]}</Text>
                </Choice>
              ))}
            {device.television &&
              button('No celular', () =>
                setScreen({ kind: 'site', menu: screen }),
              )}
            {screen.back && button('Trocar perfil', switchProfile)}
            {screen.back &&
              !device.television &&
              button('Sair do perfil', () => {
                void client.forget(screen.home.household).catch(() => {})
                // The next person on a shared phone sees none of it (#2170).
                void pages.forgetPerson(screen.back?.chooser.person ?? '')
                switchProfile()
              })}
            <Choice quiet onPress={back}>
              <Text className={label}>Voltar</Text>
            </Choice>
          </SettingsMenu>
        )
      case 'device': {
        const { id, deviceName } = screen.home
        return (
          <>
            <Text accessibilityRole="header" className={heading}>
              {SETTINGS.device.title}
            </Text>
            <Text className={body}>{SETTINGS.device.lead}</Text>
            {id && (
              <DeviceName
                key={id}
                id={id}
                name={deviceName}
                refresh={() => settings(screen.menu.back)}
              />
            )}
            <DeviceQuality />
            <StorageSettings television={device.television} />
            {button('Downloads', downloads)}
            {signOut(screen.menu.back?.chooser.person)}
            <Choice quiet onPress={back}>
              <Text className={label}>Voltar</Text>
            </Choice>
          </>
        )
      }
      case 'session':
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
      case 'sessions':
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
      case 'shelf': {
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
          ? (search.films ?? [])
          : [
              ...shelf.films,
              ...(shelf.rows ?? []).flatMap((row) => row.films),
              ...(shelf.series ?? []),
            ]
        const explore = (filters: Filters) => discoverFilms(screen, filters)
        const initialFilters = viewerFilters(viewers)
        const applied = search?.filters ?? initialFilters
        if (
          device.television &&
          search?.editing &&
          search.filters &&
          search.results
        )
          return (
            <FiltersPanel
              profiles={profiles}
              person={primary.person}
              page={search.results}
              otherFilters={search.otherFilters}
              applied={titleFilters(search.filters, search.query)}
              apply={(filters) => discoverFilms(screen, filters, false, true)}
              cancel={back}
            />
          )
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
        const suggestionSelected =
          column === undefined &&
          !!selected &&
          search?.results?.suggestions?.some((item) => item.id === selected)
        const first = suggestionSelected
          ? undefined
          : (unfinished[0] ??
            restoreCard(films, selected, selected ? column : 0))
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
              viewing && viewing.id === id
                ? playbackDetails(viewing)
                : undefined,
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
          button,
          network,
        )
        if (film)
          return (
            <>
              {!device.television && (
                <Choice quiet onPress={back}>
                  <Text className={link}>
                    {screen.fromSession
                      ? 'Voltar à Sessão'
                      : search
                        ? 'Voltar aos resultados'
                        : 'Voltar ao catálogo'}
                  </Text>
                </Choice>
              )}
              <View style={{ flexDirection: 'row', gap: 16 }}>
                <View
                  style={{
                    width: posterWidth,
                  }}
                >
                  <TitleCard
                    film={withProgress(film, shelf.unfinished ?? [])}
                    tv={device.television}
                    caption={false}
                  />
                </View>
                <FilmIdentity
                  heading="h1"
                  film={{
                    ...film,
                    originalTitle:
                      film.originalTitle === film.title
                        ? null
                        : film.originalTitle,
                    facts: [titleFacts(film), film.genres?.join(', ')]
                      .filter(Boolean)
                      .join(' · '),
                  }}
                >
                  {film.synopsis &&
                    device.television &&
                    film.kind !== 'show' && (
                      <Text
                        numberOfLines={device.television ? 4 : 6}
                        className="my-2 max-w-[540px] font-regular text-body-l text-fg leading-[24px]"
                      >
                        {film.synopsis}
                      </Text>
                    )}
                  {device.television && film.kind !== 'show' && plays && (
                    <Choice primary preferred onPress={() => view(film.id)}>
                      <Text className={onBrandLabel}>
                        {resume?.position
                          ? 'Continuar de ' + clockText(resume.position)
                          : 'Assistir nesta TV'}
                      </Text>
                    </Choice>
                  )}
                </FilmIdentity>
              </View>
              {afterFilm(playback, chooser.person, film.id) && (
                <PlaybackResponse
                  key={film.id + chooser.person}
                  shelf={screen}
                  film={film.id}
                />
              )}
              <DownloadDestination client={client} viewer={viewers[0].name} />
              {!plays && <Text className={label}>{PLAYBACK_OFF}</Text>}
              {film.kind !== 'show' && plays && (
                <View className="gap-2">
                  <GetReady body={playBody(film.id)} />
                  <View className="flex-row flex-wrap gap-2">
                    {!device.television && (
                      <Choice primary onPress={() => view(film.id)}>
                        <Text className={onBrandLabel}>
                          {phoneAction(
                            playback,
                            chooser.person,
                            film.id,
                            shelf.unfinished,
                          )}
                        </Text>
                      </Choice>
                    )}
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
                  </View>
                </View>
              )}
              {/* A series offers it once, over its episodes: the file or the
                  link is hers and is tied to no Episode. */}
              {!device.television && plays && <SuppliedChoice key={film.id} />}
              {device.television &&
                film.kind !== 'show' &&
                plays &&
                sendToPhone(film.id)}
              {viewers.length > 1 && (
                <View className="flex-row items-center gap-2">
                  <ProfileAvatar
                    profile={chooser}
                    size={32}
                    origin={device.origin}
                  />
                  <Text className={label}>Quem escolhe · {chooser.name}</Text>
                </View>
              )}
              {device.television && film.kind !== 'show' && (
                <Ratings
                  key={[film.id, ...attendees].join('/')}
                  viewers={viewers}
                  save={(ratings) =>
                    client
                      .watched(film.id, attendees, ratings, film.title)
                      .finally(() => setViewingRevision((r) => r + 1))
                  }
                />
              )}
              {!device.television && film.kind !== 'show' && film.synopsis && (
                <Text numberOfLines={6} className="text-body-l text-fg">
                  {film.synopsis}
                </Text>
              )}
              {screen.viewers.length === 1 &&
                viewers.length === 1 &&
                primary.person === chooser.person && (
                  <ViewingChoices
                    key={primary.person + viewingRevision}
                    person={primary.person}
                    request={network}
                  />
                )}
              <TitleSections
                title={film.title}
                group={viewers.length > 1}
                registration={
                  !device.television &&
                  film.kind !== 'show' && (
                    <Ratings
                      key={JSON.stringify([film.id, ...attendees])}
                      viewers={viewers}
                      save={async (ratings) => {
                        const result = await client.watched(
                          film.id,
                          attendees,
                          ratings,
                          film.title,
                        )
                        setViewingRevision((revision) => revision + 1)
                        return result
                      }}
                    />
                  )
                }
                account={account}
                key={JSON.stringify([chooser.person, film.id, viewingRevision])}
                name={chooser.name}
                listen={pages.listen}
                person={chooser.person}
                film={film.id}
                client={client}
                television={device.television}
                open={(card) => setScreen({ ...screen, film: card })}
              >
                {(viewerProgress, actions) => (
                  <>
                    {film.kind === 'show' ? (
                      <ShowEpisodes
                        paired={
                          device.television && plays
                            ? (season, id) => sendToPhone(film.id, season, id)
                            : undefined
                        }
                        lookupCode={screen.film?.lookupCode}
                        reveal={(target) => {
                          const view = scroll.current
                          if (!view) return
                          target.measureInWindow((_, top) =>
                            view
                              .getNativeScrollRef()
                              ?.measureInWindow((_, origin) =>
                                view.scrollTo({
                                  y: Math.max(
                                    0,
                                    filmOffset.current + top - origin - 12,
                                  ),
                                }),
                              ),
                          )
                        }}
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
                                  : 'Baixar episódio'
                              }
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
                        viewerProgress={viewerProgress}
                        chooser={chooser}
                        actions={actions}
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
                      actions
                    )}
                    {resume && cardInfo(resume).continuing && (
                      <Choice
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
                              Alert.alert(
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
                )}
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
              {kept.length > 0 && (
                <Text className={label}>
                  Salvo em {new Date(kept[0].savedAt).toLocaleString('pt-BR')}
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
                personalSessions={
                  verifiedPerson === screen.chooser.person &&
                  screen.viewers.length === 1
                    ? liveAccount.sessions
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
                    { shape: 'list', tab: 'today' },
                  )
                }}
                dismissInvitation={
                  shelf.home?.invite && !skipped.includes(screen.chooser.person)
                    ? () =>
                        skip((current) => [...current, screen.chooser.person])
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
        const entry = selected
          ? 'field'
          : searchEntry(search, device.television)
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
        const suggestions = search.results?.suggestions
        const shortcut =
          suggestions && otherKind(suggestions, filters?.tipo === 'serie')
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
              fromHome: false,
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
                      Salvo em {new Date(kept.savedAt).toLocaleString('pt-BR')}
                    </Text>
                  )}
                  {kept?.changed && button('Ver nova ordem', retry)}
                  {search.status === 'slow' &&
                    button('Tentar novamente', retry)}
                  <Text className={label}>{searchScope(search.query)}</Text>
                  {gallery &&
                    button(gallery.label, () => explore(gallery.filters))}
                  {messages}
                  {!!films.length && (
                    <Text accessibilityRole="header" className={heading}>
                      {suggestionHeading}
                    </Text>
                  )}
                </TvSearch>
              )}
            </TitleSearch>
          )
        }
        return (
          <>
            <Choice quiet onPress={back}>
              <Text className={link}>
                {search.back ? 'Voltar à busca' : 'Voltar às Prateleiras'}
              </Text>
            </Choice>
            {kept && (
              <Text className={label}>
                Salvo em {new Date(kept.savedAt).toLocaleString('pt-BR')}
              </Text>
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
            {entry === 'shortcut' ? (
              <Choice onPress={find}>
                <Text className={label}>Buscar filmes e séries</Text>
              </Choice>
            ) : (
              <TitleSearch value={search.query} change={type} submit={type}>
                {(field) => (
                  <View
                    style={{
                      flexDirection: 'row',
                      gap: 10,
                      alignItems: 'center',
                      maxWidth: 760,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <SearchField field={field} start={entry === 'focus'} />
                    </View>
                    <Choice
                      preferred={
                        !highlight &&
                        !suggestionSelected &&
                        !films.length &&
                        !!field.value
                      }
                      primary
                      onPress={() => field.search()}
                    >
                      <Text className={onBrandLabel}>
                        {!search.filters && search.status === 'failed'
                          ? 'Tentar novamente'
                          : 'Buscar'}
                      </Text>
                    </Choice>
                  </View>
                )}
              </TitleSearch>
            )}
            {filters && !!suggestions?.length && (
              <>
                <Text accessibilityRole="header" className={heading}>
                  {suggestionHeading}
                </Text>
                <ScrollView horizontal keyboardShouldPersistTaps="handled">
                  {suggestions.map((item) => (
                    <View key={item.id}>
                      <Choice
                        accessibilityLabel={cardLabel(
                          withProgress(item, shelf.unfinished ?? []),
                        )}
                        card
                        width={cardWidth}
                        preferred={
                          device.television &&
                          suggestionSelected &&
                          selected === item.id
                        }
                        restore={
                          !device.television &&
                          suggestionSelected &&
                          selected === item.id
                        }
                        onPress={() => openResult(item)}
                      >
                        <TitleCard
                          film={item}
                          tv={device.television}
                          caption={false}
                        />
                        <Text className={label}>{item.title}</Text>
                        <Text className={body}>{suggestionDetail(item)}</Text>
                      </Choice>
                      {resultMenu(item)}
                    </View>
                  ))}
                </ScrollView>
                {shortcut &&
                  button(shortcut, () =>
                    explore(switchGallery(filters, search.otherFilters)),
                  )}
                <Text className={heading}>{galleryHeading(filters.tipo)}</Text>
                {filtersOn(gallerySearch(filters)) > 0 && (
                  <>
                    <Text className={body}>
                      {galleryLimit(
                        suggestions[0],
                        films,
                        filters.tipo === 'serie',
                      )}
                    </Text>
                    {button('Limpar filtros', () =>
                      explore(clearGallery(filters)),
                    )}
                  </>
                )}
              </>
            )}
            {!filters && films.length > 0 && (
              <Text accessibilityRole="header" className={heading}>
                {suggestionHeading}
              </Text>
            )}
            {search.filters && (
              <>
                <Text accessibilityRole="header" className={heading}>
                  Explorar
                </Text>
                {rater && !search.status && (
                  <Choice
                    selected={!!rating}
                    onPress={() => (rating ? back() : rate())}
                  >
                    <Text className={label}>
                      {rating ? 'Concluir' : 'Dar notas'} · {rater.name}
                    </Text>
                  </Choice>
                )}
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
                                  suggestions:
                                    search.results.suggestions?.map(update),
                                },
                              },
                            },
                      )
                    }}
                  />
                )}
                {status?.notice && (
                  <Text className={label}>{status.notice}</Text>
                )}
                {status && search.results?.chrome ? (
                  <>
                    <Text className={label}>{status.title}</Text>
                    <ExploreChips
                      chrome={search.results.chrome}
                      filters={search.filters}
                      highlight={highlight}
                      apply={(next, key) =>
                        discoverFilms(
                          screen,
                          titleFilters(
                            applied.tipo === next.tipo
                              ? next
                              : switchGallery(applied, search.otherFilters),
                            search.query,
                          ),
                          false,
                          true,
                          { highlight: key },
                        )
                      }
                      more={() =>
                        setScreen({
                          ...screen,
                          search: {
                            ...search,
                            editing: true,
                          },
                        })
                      }
                      television={device.television}
                      preferred={
                        !highlight && !suggestionSelected && !films.length
                      }
                    />
                  </>
                ) : (
                  status && (
                    <Choice
                      preferred={!films.length}
                      onPress={() =>
                        setScreen({
                          ...screen,
                          search: {
                            ...search,
                            editing: true,
                          },
                        })
                      }
                    >
                      <Text className={label}>Filtros · {status.title}</Text>
                    </Choice>
                  )
                )}
                {search.status === 'failed' && (
                  <Choice
                    preferred
                    onPress={() => explore(search.filters ?? {})}
                  >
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
                <View key={item.id}>
                  <Choice
                    accessibilityLabel={cardLabel(
                      withProgress(item, shelf.unfinished ?? []),
                    )}
                    card
                    width={cardWidth}
                    restore={
                      !device.television && !!selected && item.id === first?.id
                    }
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
                      tv={device.television}
                    />
                    {!filters && (
                      <Text className={body}>{suggestionDetail(item)}</Text>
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
      }
    }
  }
  // Her header and tabs stay on every page of the shell, a page on its way
  // included (#2148); the TV keeps its rail while a page opens.
  const tab = shelfShell && screenTab(screen)
  const catalog = page === 'shelf'
  // A page on its way takes the width of the page it stands for.
  const layout =
    screen.kind !== 'start'
      ? page
      : screen.shape === 'film'
        ? 'film'
        : screen.shape === 'home' || screen.shape === 'grid'
          ? 'search'
          : 'start'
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
  const compact = !['shelf', 'search', 'film', 'filters'].includes(layout)
  const phone = !!tab && !device.television
  // The phone's bar and the TV's rail stay on every page (#2170).
  const { tabs, rail } = shellChrome({
    tab,
    television: device.television,
    catalog,
  })
  function navigation(shell: ShelfScreen) {
    const { chooser } = shell
    const go = {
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
          { shape: 'list', tab: 'today' },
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
    const entries = deviceDestinations({
      television: device.television,
      person: chooser.person,
      account: verifiedPerson,
    }).map(({ id, label, icon }) => ({
      id,
      name: label,
      icon,
      go: () => go[id](),
      image:
        id === 'you'
          ? avatarImage(chooser.avatar?.id, 'png', device.origin)
          : undefined,
    }))
    if (!device.television || !shell.target) return entries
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
    ]
  }
  const tvSearch =
    device.television &&
    page === 'search' &&
    screen.kind === 'shelf' &&
    !screen.search?.filters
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
  const standalone = catalog || tvSearch
  const main = standalone ? (
    content()
  ) : (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      ref={scroll}
      onScroll={
        page === 'film'
          ? (event) => {
              filmOffset.current = event.nativeEvent.contentOffset.y
            }
          : page === 'search'
            ? (event) => {
                offset.current = event.nativeEvent.contentOffset.y
              }
            : undefined
      }
      key={device.television ? page : screen.kind}
      className="bg-canvas"
      contentContainerStyle={{
        paddingHorizontal:
          compact || layout === 'filters'
            ? narrowPadding(device.television ? 680 : 560)
            : layout === 'film'
              ? narrowPadding(device.television ? 940 : 680)
              : gutter,
        flexGrow: 1,
        justifyContent:
          compact &&
          !['profiles', 'library', 'administration', 'start'].includes(layout)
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
        {content()}
        {['device', 'login', 'pair', 'error'].includes(screen.kind) && (
          <Choice quiet onPress={() => device.updates(true)}>
            <Text className={body}>Versões e atualizações</Text>
          </Choice>
        )}
      </View>
    </ScrollView>
  )
  return (
    <Palette
      dark={
        (viewerTheme(viewingScreen(device.television, screen), preference) ??
          system) === 'dark'
      }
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
      {offline && tab && (
        <Text
          accessibilityRole="text"
          className="px-4 py-1 text-caption text-fg-2"
        >
          {offlineNote(offline)}
        </Text>
      )}
      {rail ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ width: 240, justifyContent: 'center' }}>
            {shellTabs}
          </View>
          <View style={{ flex: 1 }}>{main}</View>
        </View>
      ) : (
        main
      )}
      {tabs && shellTabs}
      {!device.television &&
        screen.kind === 'shelf' &&
        screen.search?.editing &&
        screen.search.filters &&
        screen.search.results && (
          <Modal transparent animationType="slide" onRequestClose={back}>
            <View
              style={{
                flex: 1,
                justifyContent: 'flex-end',
                backgroundColor: 'rgba(0,0,0,0.56)',
              }}
            >
              <View
                style={{
                  maxHeight: '84%',
                  backgroundColor: canvas,
                  borderTopLeftRadius: 24,
                  borderTopRightRadius: 24,
                  paddingHorizontal: 18,
                  paddingBottom: 16,
                }}
              >
                <FiltersPanel
                  profiles={screen.profiles}
                  person={screen.viewers[0].person}
                  page={screen.search.results}
                  otherFilters={screen.search.otherFilters}
                  applied={titleFilters(
                    screen.search.filters,
                    screen.search.query,
                  )}
                  apply={(filters) =>
                    discoverFilms(screen, filters, false, true)
                  }
                  cancel={back}
                />
              </View>
            </View>
          </Modal>
        )}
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
    client.group(attendees),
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

AppRegistry.registerComponent('Finder', () => () => (
  <ViewportRoot>
    <Finder />
  </ViewportRoot>
))

function useFilterLabel(
  person: string,
  filters: Filters,
  applied: Filters,
  page: Discovery,
) {
  const [preview, setPreview] = useState<{
    filters: Filters
    total: number | null
  }>()
  const limited = filters.servico || filters['sem-servico']
  useEffect(() => {
    if (limited || filters === applied) return
    let active = true
    const timer = setTimeout(() => {
      void client.explore(person, filters).then(
        (result) => {
          if (active) setPreview({ filters, total: result.total })
        },
        () => {
          /* A failed preview must still allow applying the filters. */
        },
      )
    }, 300)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [person, filters, applied, limited])
  const total =
    filters === applied
      ? page.total
      : preview?.filters === filters
        ? preview.total
        : null
  return limited || total == null
    ? 'Aplicar filtros'
    : 'Aplicar filtros · ' + resultCount(total)
}

function FiltersPanel({
  profiles,
  person,
  page,
  applied,
  otherFilters,
  apply,
  cancel,
}: {
  profiles: Profile[]
  person: string
  page: Discovery
  applied: Filters
  otherFilters?: Filters
  apply: (next: Filters) => void
  cancel: () => void
}) {
  const {
    filters,
    change,
    active,
    open,
    lookup,
    found,
    notice,
    term,
    setTerm,
    submit,
    excluding,
    setExcluding,
  } = useDiscovery(applied, page, (field, query) =>
    client.options(person, field, query),
  )
  const [pending, setPending] = useState<{ profile: Profile; next: Filters }>()
  const applyLabel = useFilterLabel(person, filters, applied, page)
  function select(next: Filters) {
    const current = filters.grupo?.split(',')
    const added = next.grupo?.split(',').find((id) => !current?.includes(id))
    const profile = profiles.find((p) => p.person === added)
    if (profile?.locked) setPending({ profile, next })
    else change(next)
  }
  if (pending)
    return (
      <PinPrompt
        profile={pending.profile}
        television={device.television}
        unlock={client.unlock}
        cancel={() => setPending(undefined)}
        done={() => {
          change(pending.next)
          setPending(undefined)
        }}
      />
    )
  const controls = (
    <>
      {!filters.grupo && (
        <SearchField
          field={{
            label: 'Buscar um título',
            placeholder: 'Buscar um título',
            value: filters.q ?? '',
            change: (q) => change({ ...filters, q, cursor: '' }),
            search: (text) =>
              apply({ ...filters, q: text ?? filters.q ?? '', cursor: '' }),
          }}
        />
      )}
      <Text className="text-body-m text-fg-2">
        {device.television ? 'Use OK' : 'Toque'} de novo para desmarcar. Ative
        Excluir para deixar opções de fora.
      </Text>
      <DiscoveryFilters
        groups={page.groups}
        otherFilters={filters.tipo === applied.tipo ? otherFilters : applied}
        excluding={excluding}
        setExcluding={setExcluding}
        active={active}
        filters={filters}
        change={select}
        found={found}
        open={open}
        button={(key, text, action, on, state) => (
          <View key={key} style={{ gap: 8 }}>
            <Choice
              compact={!device.television}
              onPress={action}
              selected={on}
              excluded={state === 'exclude'}
              accessibilityLabel={
                state === 'exclude'
                  ? text + ', excluído'
                  : state === 'include'
                    ? text + ', incluído'
                    : text
              }
            >
              <Text
                className={
                  state === 'exclude'
                    ? 'text-title-s text-on-excluded line-through'
                    : on
                      ? link
                      : label
                }
              >
                {state === 'exclude' ? '⊘ ' : on ? '✓ ' : ''}
                {text}
              </Text>
            </Choice>
            {key === lookup?.key && (
              <>
                <SearchField
                  field={{
                    value: term,
                    label: lookup.title,
                    placeholder: 'Buscar opções',
                    change: setTerm,
                    search: submit,
                  }}
                />
                <Choice onPress={() => submit()}>
                  <Text className={label}>Buscar opções</Text>
                </Choice>
                {notice && <Text className={label}>{notice}</Text>}
              </>
            )}
          </View>
        )}
      />
    </>
  )
  const confirm = (
    <Choice
      primary
      preferred={device.television}
      onPress={() => apply(filters)}
    >
      <Text className={onBrandLabel}>{applyLabel}</Text>
    </Choice>
  )
  const title = (
    <View className="flex-row items-center justify-between py-2">
      <Text accessibilityRole="header" className={heading}>
        Filtros
      </Text>
      <Choice quiet onPress={cancel}>
        <Text className={link}>Cancelar</Text>
      </Choice>
    </View>
  )
  if (device.television)
    return (
      <>
        {title}
        {confirm}
        {controls}
        <Choice primary onPress={() => apply(filters)}>
          <Text className={onBrandLabel}>{applyLabel}</Text>
        </Choice>
      </>
    )
  return (
    <>
      {title}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flexShrink: 1 }}
        contentContainerStyle={{ gap: 8, paddingBottom: 16 }}
      >
        {controls}
      </ScrollView>
      <View className="pt-3">{confirm}</View>
    </>
  )
}
