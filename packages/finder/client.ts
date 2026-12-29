import type { CalendarPage, CalendarSearch } from './episode-calendar'
import type { EpisodeDetails } from './episode-marks.ts'
import type { EpisodeCalendar } from './dates.ts'
import type { KindFields } from './kind-choices.ts'
import type { HouseholdHome } from './household-page.ts'
import { shelfRequest, shownSessions } from './home-sessions.ts'
import { personalClient, type SessionListed } from './personal.ts'
import {
  reviewOf,
  householdStatsOf,
  type ReviewTarget,
  statsOf,
} from './personal-stats.ts'
import { statsReads } from './stats-reads.ts'
import type { RequestGuide } from './request-guide'
import type { SeedTiles } from './seed-tiles'
import { nameBody, type NameAnswer, type NameAsked } from './name-page.ts'
import type { OutsideReviewView } from './outside-reviews.ts'
import type { OtherVideo } from './other-videos.ts'
import type { FilmRelease } from './release-dates.ts'
import type { OtherTitle } from './other-titles.ts'
import { showStateAction, type ShowState } from './show-state.ts'
import type { TitleCard } from './title-card.ts'
import type { NewsHeadline } from './news-headlines.ts'
import type { Part } from './show-parts.ts'
import type { CrewSection } from './full-crew.ts'
import type {
  SimilarThemeRow,
  TitleAction,
  TitleActionDone,
  TitlePage,
} from './title-page.ts'
import { toWatchView, type ToWatchFields } from './to-watch.ts'
import type { AccountPage, AdminPage, DeviceStatuses } from './administration'
import type { Filters, Discovery, Option } from './discovery'
import { exploreBody } from './release-list.ts'
import type { ReadTags, TagMenu } from './tag-menu'
import { clockText } from './live.ts'
import type { DiaryDone, DiaryPost } from './diary.ts'
import {
  choicesPage,
  favoriteSaves,
  type FavoritesSource,
} from './favorites.ts'
import { deadline, type Wait } from './page-read.ts'
import type { Film } from './screens'
import type { PlaybackPreferences } from './settings'
import {
  keepsFollowing,
  type SessionView,
  type BillboardChange,
  type RequestChange,
  type SharedVote,
  type SharedAction,
} from './session-view.ts'
import {
  launchViewers,
  readLastViewers,
  rememberedViewers,
  type LastViewers,
} from './last-viewers.ts'
import type { TASTE_GROUPS } from './taste-words.ts'
import type { HistoryView, ListView, ProfileView } from './social-views.ts'

/** How long a launch waits for her Conta to say who she is, or a TV for its
 * QR. */
const LAUNCH_PART_MS = 5000

/** Her Conta on this phone, as a launch asks it. */
export type LaunchAccount = {
  access(): Promise<{ signedIn: boolean; person?: string }>
  profile(): Promise<{ profile: { handle: string } }>
}

/** Who opens the phone: `live` when the site has just said so. Without an
 * answer, whose Conta the phone last read, while it may still open there
 * (#3199); a Conta the site refused is no longer signed in. */
async function launchPerson(account: LaunchAccount) {
  let open = false
  const live = await deadline(
    account.access().then(({ signedIn }) => {
      open = signedIn
      return signedIn ? account.profile() : undefined
    }),
    LAUNCH_PART_MS,
  ).catch(() => undefined)
  if (live) return { person: live.profile.handle, live: true }
  if (!open) return undefined
  // Asked again: the site may have refused her in between.
  const { signedIn, person } = await account.access()
  return signedIn && person ? { person, live: false } : undefined
}

export type Profile = {
  locked?: boolean
  /** She has a PIN, asked at each change to her, also when it is in. */
  pin?: boolean
  /** Her initial and colour, and the gallery's Avatar she chose (#1951),
   * by its id: `avatarImage` says where its picture is. */
  avatar?: { initial: string; color?: number; id?: string }
  person: string
  name: string
  /** A child today (#1957): "Infantil" on the picker, and the badge
   * ("Classificação até") the Finder keeps her to. */
  child?: { age: number; maxRating: string }
  playbackProfile: PlaybackPreferences
}
/** The title behind a face of the TV's "Quem vai assistir?" (#3971). */
export type TitleBehind = { title: string; backdrop: string }
/** What the Finder keeps a group to: the youngest child's badge among
 * `viewers`, or null with no child. */
export function childRating(viewers: readonly Pick<Profile, 'child'>[]) {
  let youngest: Profile['child']
  for (const { child } of viewers)
    if (child && (!youngest || child.age < youngest.age)) youngest = child
  return youngest?.maxRating ?? null
}

/** "livre" or "até 12 anos", as a sentence says the limit. */
export const ratingWords = (rating: string) =>
  rating === 'L' ? 'livre' : `até ${rating} anos`

/** The limit as the picker's screen reader says it. */
export const childDescription = (profile: Pick<Profile, 'child'>) =>
  profile.child
    ? `, perfil infantil, classificação ${ratingWords(profile.child.maxRating)}`
    : ''

export type DownloadOptions = { quality: number; cellular: boolean }
export type DownloadMode = 'single' | 'season' | 'edit'

export type Download = Pick<Film, 'id' | 'title'> & {
  quality: number
  show?: string
  season?: number
  number?: number
  progress?: string
  /** Where this device's player left the file, in ms: 0 once seen to the
   * end, none when it never played here (#2918). */
  position?: number
  /** The ids an Episódio went by before (#4137), which a request of the TV
   * may still say. */
  former?: readonly string[]
}
const goesBy = (film: Download, id: string) =>
  film.id === id || !!film.former?.includes(id)
export function libraryGroups(films: Download[]) {
  const groups = new Map<string, { heading?: string; items: Download[] }>()
  for (const film of films) {
    const season = film.show && film.season !== undefined
    const key = season ? film.show + '/' + film.season : film.id
    let group = groups.get(key)
    if (!group) {
      group = { items: [] }
      if (season) {
        const series = film.title.split(' · ')[0]
        group.heading = series + ' · Temporada ' + film.season
      }
      groups.set(key, group)
    }
    group.items.push(film)
  }
  return groups
}

/** The room left on the device, rounded down: "48 GB livres", "1,5 GB
 * livres", and MB under 1 GB. */
export function freeSpaceText(bytes: number) {
  const [size, unit, digits] =
    bytes < 1e9 ? [bytes / 1e6, 'MB', 0] : [bytes / 1e9, 'GB', 1]
  const step = 10 ** digits
  return (
    (Math.floor(size * step) / step).toLocaleString('pt-BR') + ` ${unit} livres`
  )
}

export type DownloadEvent =
  | { revoked: true }
  | { person: string; films: Download[] }
  /** One title's step; none in `progress` once it is ready. */
  | (Download & { person: string })

/** What the pages read of a download; the phone sends more. `former`, a new
 * array each time, changes only with the id. */
const DOWNLOAD_FIELDS = Object.keys({
  id: true,
  title: true,
  quality: true,
  show: true,
  season: true,
  number: true,
  progress: true,
  position: true,
} satisfies Record<
  Exclude<keyof Download, 'former'>,
  true
>) as (keyof Download)[]

const sameDownload = (a: Download, b: Download) =>
  DOWNLOAD_FIELDS.every((field) => a[field] === b[field])

/** Her films after an event; the same array when it changes none of them, so
 * that nothing is drawn again (#3470). */
export function updateLibrary(
  person: string,
  films: Download[],
  event: DownloadEvent,
) {
  const next = libraryAfter(person, films, event)
  return next.length === films.length &&
    next.every((film, index) => sameDownload(film, films[index]))
    ? films
    : next
}

function libraryAfter(
  person: string,
  films: Download[],
  event: DownloadEvent,
): Download[] {
  if ('revoked' in event) return films.filter((film) => !film.progress)
  if (event.person !== person) return films
  if ('films' in event) return event.films
  return films.map((film) => (film.id === event.id ? event : film))
}

/** Where a download stops until something changes: the Wi-Fi, the room on
 * the phone or her. */
const STOPPED = /^(wifi|offline|failed|unsupported|space:)/

/** The titles on their way to this device, for any profile, after an event
 * (#2955): each one by its profile and its id. The same array while they are
 * the same titles, whatever their percent (#3470). */
export function downloading(
  active: readonly string[],
  event: DownloadEvent,
): readonly string[] {
  if ('revoked' in event) return active.length ? [] : active
  const { person } = event
  const key = ({ id }: Pick<Download, 'id'>) => person + ' ' + id
  const films = 'films' in event ? event.films : [event]
  const others =
    'films' in event
      ? active.filter((item) => !item.startsWith(person + ' '))
      : active.filter((item) => item !== key(event))
  const next = [
    ...others,
    ...films
      .filter(({ progress }) => progress && !STOPPED.test(progress))
      .map(key),
  ]
  return next.length === active.length &&
    next.every((item) => active.includes(item))
    ? active
    : next
}

export type Episode = EpisodeCalendar &
  EpisodeDetails & {
    episodeKind?: 'mixed' | 'canon' | 'filler'
    skipFiller?: boolean
    hidden?: boolean
    successorCode?: string
    playable?: boolean
    still?: string
    /** In minutes; a page kept from before it came has none. */
    runtime?: number | null
    /** Its number in the whole show, on an anime alone (#4228). */
    absolute?: number
    episode: string
    season: number
    number: number
    code: string
    title: string
  }
export type Season = { number: number; episodes: readonly Episode[] }
export type ShelfData = {
  /** The home's rows as the server ordered them, with their slugs, and in
   * a group its recommendation (#1953). */
  home?: {
    invite?: boolean
    shelves: readonly { slug?: string; title: string; films: readonly Film[] }[]
    group?: readonly Film[]
  }
  rows?: readonly Pick<ShelfData, 'title' | 'films'>[]
  /** In a group, the Sessão the TV opened for it (#2156). */
  session?: string
  series?: readonly Film[]
  title: string
  films: readonly Film[]
  unfinished?: readonly (Film & {
    position: number
    episode?: Episode
    /** Where she stopped the series' other episodes (#3993), in ms, by their
     * ids. */
    places?: Readonly<Record<string, number>>
  })[]
}

/** The phone uses the chooser as the primary viewer for discovery and playback. */
export function chooseViewer(viewers: Profile[], chooser: Profile) {
  if (chooser.locked || !viewers.includes(chooser)) return viewers
  return [chooser, ...viewers.filter((p) => p.person !== chooser.person)]
}

export function discoveryViewers(
  primary: Profile,
  profiles: Profile[],
  filters: Filters,
) {
  const group = filters.grupo?.split(',')
  return [
    primary,
    ...profiles.filter(
      (p) => p.person !== primary.person && group?.includes(p.person),
    ),
  ]
}

/** `screen` on the page of the film the player played: as it is when that is
 * its film (#3709). None for a film it does not have and the player does not
 * name, as in a play from the copy on the device. */
export function afterViewing<
  T extends {
    film?: Film
    shelf: ShelfData
    search?: { films?: readonly Film[] }
  },
>(
  screen: T,
  id: string,
  title?: string | null,
): (T & { film?: Film }) | undefined {
  if (screen.film?.id === id) return screen
  const matches = (item: Film) => item.id === id
  const film =
    screen.search?.films?.find(matches) ??
    screen.shelf.films.find(matches) ??
    screen.shelf.rows?.flatMap((row) => row.films).find(matches) ??
    screen.shelf.unfinished?.find(matches) ??
    (title ? { id, title } : undefined)
  return film && { ...screen, film }
}

export type TasteChange =
  | 'favorite'
  | 'unfavorite'
  /** One place up among the Favoritos (#2984). */
  | 'raise'
  | 'veto'
  | 'unveto'
  | 'clear'
  | number
export type TasteItem = {
  target: string
  vetoOnly?: boolean
  title: string
  favorite: boolean
  veto?: string
  rating?: number
  derived?: boolean
  editable?: boolean
}
/** Meu gosto (#2985). A server from before it, or an answer to a change, brings only the items. */
export type TasteView = {
  items: TasteItem[]
  /** The posters of the first films, by film. */
  posters?: Readonly<Record<string, string | null>>
  /** The names she likes most, by kind. */
  likes?: Record<(typeof TASTE_GROUPS)[number], string[]>
  said?: {
    text: string
    /** What it is about, in the page's words: "gosta de Walter Salles". */
    about?: string
  }[]
  compatibility?: { name: string; shared: number; agreement: number }[]
}
type Request = (
  action:
    | 'administrar'
    | 'meu-perfil'
    | 'explorar'
    | 'para-ver'
    | 'sessao'
    | 'sessoes'
    | 'sessao-ler'
    | 'sessao-contar'
    | 'sessao-editar'
    | 'sessao-votar'
    | 'hoje'
    | 'assistida'
    | 'entrar'
    | 'desbloquear'
    | 'termos-reproducao'
    | 'episodios'
    | 'buscar'
    | 'perfis'
    | 'perfil-fundo'
    | 'ultimo'
    | 'prateleiras'
    | 'amigos'
    | 'estatisticas'
    | 'desmarcar-episodio'
    | 'diario'
    | 'perfil'
    | 'lista'
    | 'lista-criar'
    | 'lista-salvar'
    | 'codigo'
    | 'token'
    | 'downloads'
    | 'download'
    | 'download-options'
    | 'download-space'
    | 'gosto'
    | 'titulo'
    | 'acao'
    | 'retomar',
  body?: Record<string, unknown>,
  wait?: Wait,
) => Promise<unknown>

/** The place a Continuar no app took (#2571). */
export type HandoffPlace = {
  audio?: string
  position: number
  paused: boolean
  subtitles: string | null
}

function handoffPlace(taken: Record<string, unknown>): HandoffPlace {
  const { position, paused, subtitles, audio } = taken
  if (
    typeof position !== 'number' ||
    typeof paused !== 'boolean' ||
    (subtitles !== null && typeof subtitles !== 'string') ||
    (audio !== undefined && typeof audio !== 'string')
  )
    throw new Error('Invalid continuation')
  return { position, paused, subtitles, ...(audio && { audio }) }
}

/** Her Perfil and Histórico as the TV reads them (#2155). */
export type TvProfile = { profile: ProfileView; history: HistoryView }

export type Downloads = {
  kind: 'downloads'
  profiles: Pick<Profile, 'person' | 'name' | 'locked'>[]
  revoked?: boolean
}
export type Pairing = {
  kind: 'pair'
  code: string
  url: string
  qr?: string
  /** Where she came back from: the TV's focus is on the way there. */
  from?: 'password' | 'downloads'
}
export type LoginPage = {
  kind: 'login'
  refused?: boolean
  from?: 'pair' | 'downloads'
  /** The TV could not get its QR (#3039). */
  noQr?: true
  /** The TV's QR, which Back returns to. */
  back?: Pairing
}
export type Home =
  | LoginPage
  | Pairing
  | {
      kind: 'profiles'
      membershipUrl?: string
      deviceName?: string
      id?: string
      profiles: Profile[]
      household: string
      last?: LastViewers
      /** The Casa plays nothing: an admin has not let it (#2610). */
      playback?: false
      /** The Termos de reprodução (#2611), while a profile in `pending`
       * has yet to accept them: asked before its first play. */
      playbackTerms?: PlaybackTerms
    }

/** The Termos de reprodução in force, as the server words them, and the
 * profiles still to accept them. */
export type PlaybackTerms = {
  version: number
  title: string
  text: readonly string[]
  pending: readonly string[]
}

/** The terms the server sent, when they are whole. */
function readPlaybackTerms(value: unknown): PlaybackTerms | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { version, title, text, pending } = value as Record<string, unknown>
  const strings = (list: unknown): list is string[] =>
    Array.isArray(list) && list.every((item) => typeof item === 'string')
  return typeof version === 'number' &&
    typeof title === 'string' &&
    strings(text) &&
    strings(pending) &&
    pending.length > 0
    ? { version, title, text, pending }
    : undefined
}

/** Asks whether the pairing was approved, one question at a time (#2099):
 * the TV and the phone move on alone once the Dono confirms in the browser.
 * Two questions at once could spend the grant on one and lose it on the
 * other, so a check while one is out is dropped. `moved` gets the Casa, or a
 * fresh challenge when the code expired. `awake` keeps the screen on while
 * the code shows (#4635): a screensaver pauses the app, and a paused app
 * never collects the grant. It turns off once, when the screen changes. */
export function pairingWatch(
  pair: Pairing,
  resume: (pair: Pairing) => Promise<Home>,
  moved: (next: Home) => void,
  awake: (on: boolean) => void,
) {
  let asking = false
  let stopped = false
  awake(true)
  const stop = () => {
    if (stopped) return
    stopped = true
    awake(false)
  }
  return {
    async check() {
      if (asking || stopped) return
      asking = true
      try {
        const next = await resume(pair)
        if (!stopped && next !== pair) {
          stop()
          moved(next)
        }
      } catch {
        // Offline for now: the next check asks again.
      } finally {
        asking = false
      }
    },
    stop,
  }
}

/** Follows a Sessão on screen (#2156), one question at a time like
 * `pairingWatch`: `load` gets the view, or null while nothing changed, and
 * `show` gets each new one. It stops once the Votos cannot move any more
 * (tonight confirmed, or the Sessão told). */
export function sessionFollow(
  load: () => Promise<SessionView | null>,
  show: (view: SessionView) => void,
) {
  let asking = false
  let stopped = false
  return {
    async check() {
      if (asking || stopped) return
      asking = true
      try {
        const view = await load()
        if (view && !stopped) {
          show(view)
          if (!keepsFollowing(view)) stopped = true
        }
      } catch {
        // Offline for now: the next check asks again.
      } finally {
        asking = false
      }
    },
    following: () => !stopped,
    stop() {
      stopped = true
    },
  }
}

function needsPairing(error: unknown) {
  return error instanceof Object && 'code' in error && error.code === 'pair'
}

export type Incoming = Pick<
  Download,
  'id' | 'title' | 'season' | 'number' | 'show'
> & { operation: string; status: string }

function libraryStatus(local?: Download) {
  if (!local) return 'removed'
  const { progress } = local
  if (!progress) return 'ready'
  return (
    progress.match(/[0-9]+%/)?.[0] ??
    (['failed', 'wifi', 'offline'].includes(progress) ? progress : 'queued')
  )
}

export function downloadReceiver(
  call: (action: string, body: Record<string, unknown>) => Promise<unknown>,
) {
  const ask = async (
    household: string,
    person: string,
    operation?: string,
    status?: string,
  ) =>
    (await call('baixar', {
      household,
      person,
      inbox: true,
      operation,
      status,
    })) as { items: Incoming[] }
  return {
    async read(
      household: string,
      person: string,
      films?: Download[],
      current = () => true,
    ) {
      const result = await ask(household, person)
      if (!current() || !result.items.length) return []
      const library =
        films ?? ((await call('downloads', { person })) as Download[])
      const waiting: Incoming[] = []
      for (const item of result.items) {
        if (!current()) return []
        const local = library.find((f) => goesBy(f, item.id))
        const { operation } = item
        if (item.status === 'requested')
          await ask(household, person, operation, 'received')
        if (!local && ['requested', 'received'].includes(item.status)) {
          waiting.push(item)
          continue
        }
        const status = libraryStatus(local)
        if (status !== item.status)
          await ask(household, person, operation, status)
      }
      return waiting
    },
    async accept(
      household: string,
      { person, name }: Pick<Profile, 'person' | 'name'>,
      item: Incoming,
      cancel = false,
    ) {
      const { id, title, show, season, number, operation } = item
      await ask(household, person, operation, cancel ? 'removed' : 'received')
      if (cancel) return
      const library = (await call('downloads', { person })) as Download[]
      if (library.some((f) => goesBy(f, id))) return
      const target = show
        ? { show, episodes: [{ id, title, season, number }] }
        : { id, title }
      await call('download', {
        ...target,
        household,
        person,
        name,
        quality: 0,
        cellular: false,
      })
    },
  }
}

/** What asks for Início of `viewers` ahead, whoever chooses first. Nothing for
 * one alone, nor for a group whose PIN is due, which the server refuses. */
export function groupAhead(
  viewers: readonly Pick<Profile, 'person' | 'locked'>[],
) {
  if (viewers.length < 2 || viewers.some((p) => p.locked)) return undefined
  const attendees = viewers.map((p) => p.person)
  return { attendees, chooser: attendees[0] }
}

export function finderClient(request: Request) {
  /** The trailers asked for since the app opened, by profile and title. */
  const trailers = new Map<string, Promise<string | undefined>>()
  async function tasteView(
    person: string,
    change?: { target: string; action: TasteChange },
  ): Promise<TasteView> {
    const view = (await request('gosto', {
      person,
      ...change,
    })) as TasteView & { person: string }
    if (view.person !== person || !Array.isArray(view.items))
      throw new Error('Invalid taste response')
    return view
  }
  async function downloads(): Promise<Downloads> {
    return {
      kind: 'downloads',
      profiles: (await request('downloads')) as Downloads['profiles'],
    }
  }
  /** What still plays with no answer from the server: her downloads, listed
   * without asking it. */
  async function keptDownloads(this: void): Promise<Downloads | undefined> {
    const profiles = (await request('downloads', {
      kept: true,
    })) as Downloads['profiles']
    return profiles.length ? { kind: 'downloads', profiles } : undefined
  }
  async function onlinePhone(): Promise<Downloads | Home> {
    const screen = await home()
    if (screen.kind !== 'login') return screen
    const local = await downloads()
    return local.profiles.length ? { ...local, revoked: true } : screen
  }
  async function home(): Promise<Home> {
    try {
      const {
        profiles,
        household,
        id,
        deviceName,
        membershipUrl,
        last,
        playback,
        playbackTerms,
      } = (await request('perfis')) as {
        profiles: Profile[]
        household: string
        membershipUrl?: string
        deviceName?: string
        id?: string
        last?: unknown
        playback?: boolean
        playbackTerms?: unknown
      }
      const remembered = readLastViewers(last, household)
      const terms = readPlaybackTerms(playbackTerms)
      return {
        kind: 'profiles',
        profiles,
        household,
        ...(remembered && { last: remembered }),
        ...(id && { id }),
        ...(deviceName && { deviceName }),
        ...(membershipUrl && { membershipUrl }),
        ...(playback === false && { playback }),
        ...(terms && { playbackTerms: terms }),
      }
    } catch (error) {
      if (!needsPairing(error)) throw error
      return { kind: 'login' }
    }
  }
  // The site keeps few pending pairings per address (#3039), so coming back
  // to the pairing shows the one she had: only its end asks for another.
  let pairing: Promise<Pairing> | undefined
  function challenge(): Promise<Pairing> {
    if (pairing) return pairing
    const asked = request('codigo').then((answer) => {
      const { code, url, qr } = answer as Pairing
      return { kind: 'pair' as const, code, url, qr }
    })
    pairing = asked
    asked.catch(() => {
      if (pairing === asked) pairing = undefined
    })
    return asked
  }
  /** Where a TV without a Casa starts (#3039): its QR, or the password with
   * the reason when there is none, or none in time for the page's limit
   * (#3170). A refused password stays on its form. */
  async function entrance(login: LoginPage): Promise<Home> {
    if (login.refused) return login
    try {
      const pair = await deadline(challenge(), LAUNCH_PART_MS)
      return login.from === 'downloads' ? { ...pair, from: login.from } : pair
    } catch {
      return { ...login, from: login.from ?? 'pair', noQr: true }
    }
  }
  /** Each profile's saves, for its Perfil to wait for the last. */
  const saves = new Map<string, ReturnType<typeof favoriteSaves>>()
  /** Where her Favoritos are read and saved, as the chosen profile (#3197). */
  function favorites(person: string): FavoritesSource {
    const own =
      saves.get(person) ??
      favoriteSaves((films) => request('gosto', { person, favorites: films }))
    saves.set(person, own)
    return {
      choices: async (ask) =>
        choicesPage(await request('gosto', { person, titles: ask })),
      save: own.save,
    }
  }
  return {
    favorites,
    home,
    challenge,
    entrance,
    async administer(this: void, body: Record<string, unknown>) {
      const result = (await request('administrar', body)) as
        | AccountPage
        | AdminPage
        | { saved: true; signedOut: true }
      return 'signedOut' in result ? { kind: 'login' as const } : result
    },
    /** Editar perfil and Reprodução of a profile this device opens (#3671):
     * what takes no approval of hers. */
    async openedProfile(
      this: void,
      person: string,
      command: Record<string, unknown>,
    ) {
      return (await request('meu-perfil', {
        ...command,
        person,
      })) as AccountPage
    },
    /** The Casa's page (#2988): what anyone on the device may see. */
    household: async () =>
      (await request('administrar', { action: 'home' })) as HouseholdHome,
    /** The live status of the Casa's services (#2132), asked after the
     * administration page opens; it changes nothing. */
    async serviceStatus(this: void) {
      const result = (await request('administrar', { action: 'status' })) as {
        status: DeviceStatuses
      }
      return result.status
    },
    async unlockDownloads(this: void, person: string, pin: string) {
      await request('downloads', { person, pin })
    },
    /** The title behind `person`'s face, asked also before the PIN: null when
     * she has none (#3971). */
    async titleBehind(this: void, person: string): Promise<TitleBehind | null> {
      const { title, backdrop } = (await request('perfil-fundo', {
        person,
      })) as Partial<TitleBehind>
      return title && backdrop ? { title, backdrop } : null
    },
    /** This device's choice, for the next time it opens the picker. */
    async remember(
      this: void,
      household: string,
      viewers: readonly Pick<Profile, 'person'>[],
      chooser: Pick<Profile, 'person'>,
    ) {
      await request('ultimo', rememberedViewers(household, viewers, chooser))
    },
    /** Continuar no app (#2571): the place a browser left, taken once for
     * her profile; a refusal names why (`expired`, `other_profile`...). */
    async takeHandoff(
      this: void,
      person: string,
      handoff: string,
    ): Promise<HandoffPlace | { refused: string }> {
      const taken = (await request('retomar', { person, handoff })) as Record<
        string,
        unknown
      >
      return typeof taken.error === 'string'
        ? { refused: taken.error }
        : handoffPlace(taken)
    },
    /** "Trocar perfil": the device is in nobody's profile until one opens,
     * and still remembers who watched last. */
    async leaveProfile(this: void) {
      await request('ultimo', { people: [], chooser: '', switching: true })
    },
    /** "Sair do perfil" (#2149): the next launch asks who is watching. */
    async forget(this: void, household: string) {
      await request('ultimo', { household, people: [], chooser: '' })
    },
    async unlock(this: void, person: string, pin: string) {
      await request('desbloquear', { person, pin })
    },
    /** Closes on the device every PIN but the one of `person`, who comes in
     * without a new reading of the profiles (#3672): what is behind the PIN
     * of who leaves, her downloads too, asks it again. */
    async closeOthers(
      this: void,
      profiles: readonly Pick<Profile, 'person' | 'locked'>[],
      person: string,
      pin?: string,
    ) {
      if (!profiles.some((p) => p.locked && p.person !== person)) return
      // Kept on the device: it waits for no server, and closes them all.
      await request('downloads', { kept: true })
      if (pin) await request('desbloquear', { person, pin })
    },
    /** The profile accepts the Termos de reprodução of `version` (#2611). */
    async acceptPlaybackTerms(
      this: void,
      household: string,
      person: string,
      version: number,
    ) {
      await request('termos-reproducao', { household, person, version })
    },
    async signIn(identifier: string, password: string): Promise<Home> {
      try {
        await request('entrar', { identifier, password })
      } catch (error) {
        if (!needsPairing(error)) throw error
        return { kind: 'login', refused: true }
      }
      pairing = undefined
      return home()
    },
    downloads,
    keptDownloads,
    onlinePhone,
    async downloadSpace(): Promise<number | 'unsupported' | 'full'> {
      const { available } = (await request('download-space')) as {
        available: number
      }
      if (!Number.isFinite(available) || available < 0) return 'unsupported'
      return available <= 1048576 ? 'full' : available
    },
    async prepareDownload(
      mode: DownloadMode,
      start: (options: DownloadOptions) => Promise<void>,
    ) {
      const saved = (await request(
        'download-options',
      )) as DownloadOptions | null
      if (!saved || mode !== 'single')
        return {
          options: saved ?? { quality: 0, cellular: false },
          editing: !saved || mode === 'edit',
        }
      await start(saved)
      return undefined
    },
    async saveDownloadOptions(options: DownloadOptions) {
      await request('download-options', options)
    },
    download(
      film: Download & { household: string },
      viewers: readonly Pick<Profile, 'person' | 'name'>[],
      cellular = false,
    ) {
      const { person, name } = viewers[0]
      const body = { ...film, person, name, cellular }
      return request('download', body)
    },
    downloadEpisodes(
      viewers: readonly Pick<Profile, 'person' | 'name'>[],
      show: Film & { household: string },
      episodes: readonly Episode[],
      quality: number,
      cellular = false,
    ) {
      const { person, name } = viewers[0]
      const body = {
        person,
        name,
        household: show.household,
        show: show.id,
        quality,
        cellular,
        episodes: episodes.map(
          ({
            episode,
            season,
            number,
            code,
            title,
            successorCode,
            airDate,
          }) => ({
            ...(airDate && { airDate }),
            ...(successorCode && { successorCode }),
            id: episode,
            season,
            number,
            title: [show.title, code, title].filter(Boolean).join(' · '),
          }),
        ),
      }
      return request('download', body)
    },
    discardDownload(person: string, discard: string, saved: boolean) {
      return request('download', { person, discard, saved })
    },
    retry(person: string, retry: string) {
      const body = { person, retry }
      return request('download', body)
    },
    async library(this: void, person: string) {
      return (await request('downloads', { person })) as Download[]
    },
    /** Where the phone starts (#2149): its Casa online; offline, what it
     * downloaded. */
    async startPhone(
      account?: LaunchAccount,
      paired?: Extract<Home, { kind: 'profiles' }>,
    ) {
      try {
        const screen = paired ?? (await onlinePhone())
        if (screen.kind !== 'profiles') return screen
        if (!account) return screen
        // A Conta that says nothing leaves her on the picker, with time left
        // in the page's limit for it to open (#2885, #3170).
        const self = await launchPerson(account)
        const here = (person?: string) =>
          screen.profiles.some((profile) => profile.person === person)
        if (!self || !here(self.person)) return screen
        const verified = self.live ? self.person : undefined
        // Whoever was in last, the Conta's own or not (#3680). It never says who
        // the Conta is, and with a PIN there everyone is asked again.
        const left = screen.last?.chooser
        const person = left !== undefined && here(left) ? left : self.person
        const last = { people: [person], chooser: person }
        return {
          ...screen,
          verified,
          last,
          start: launchViewers(screen.profiles, last),
        }
      } catch (error) {
        const local = await keptDownloads().catch(() => undefined)
        if (local) return local
        throw error
      }
    },
    async resume(this: void, pair: Pairing): Promise<Home> {
      try {
        const { status } = (await request('token')) as { status?: string }
        if (status === 'pending') return pair
      } catch (error) {
        if (!needsPairing(error)) throw error
        pairing = undefined
        return challenge()
      }
      pairing = undefined
      return home()
    },
    async profiles() {
      const { profiles } = (await request('perfis')) as { profiles: Profile[] }
      return profiles
    },
    friends(person: string) {
      return personalClient((_, body) => request('amigos', { ...body, person }))
    },
    async socialReview(this: void, person: string, target: ReviewTarget) {
      return reviewOf(
        await request('estatisticas', {
          person,
          people: ['person' in target ? target.person : person],
          year: target.year,
          review: true,
          ...('household' in target
            ? { household: target.household }
            : target.kind && { kind: target.kind }),
        }),
        target,
      )
    },
    async socialHouseholdStats(
      this: void,
      person: string,
      household: string,
      year: number | null,
    ) {
      return householdStatsOf(
        await request('estatisticas', {
          person,
          people: [person],
          household,
          year,
        }),
        household,
        year,
      )
    },
    /** The whole Estatísticas of the Casa's profile `person` (#3195). */
    socialStatsPages(this: void, person: string) {
      return statsReads((query, asked = person) =>
        request('estatisticas', { person, people: [asked], query }),
      )
    },
    async socialStats(
      this: void,
      person: string,
      year: number | null,
      people?: string[],
    ) {
      return statsOf(
        await request('estatisticas', {
          person,
          people: people ?? [person],
          year,
        }),
      )
    },
    /** Her Perfil and Histórico on the Casa's TV, in the public preview or her own view. */
    async removeEpisode(person: string, episode: string) {
      const result = (await request('desmarcar-episodio', {
        person,
        episode,
      })) as { ok: boolean }
      if (!result?.ok) throw new Error('Episode correction failed')
    },
    async socialProfile(person: string, personal = false) {
      await saves.get(person)?.settled()
      const page = (await request('perfil', {
        person,
        ...(personal && { personal }),
      })) as TvProfile
      if (!page?.profile?.profile || !Array.isArray(page.history?.items))
        throw new Error('Invalid profile response')
      return page
    },
    /** The page of her Diário after `before`; the first without it. */
    async diary(
      person: string,
      before?: string | null,
      personal = true,
      kinds?: KindFields,
    ) {
      const page = (await request('diario', {
        person,
        ...(personal && { personal }),
        ...(before && { before }),
        ...kinds,
      })) as HistoryView
      if (!Array.isArray(page?.items)) throw new Error('Invalid diary response')
      return page
    },
    /** Edits or removes an entry of her Diário. */
    async editDiary(person: string, entry: DiaryPost) {
      const done = (await request('diario', { person, entry })) as DiaryDone
      if (!done?.ok) throw new Error('Invalid diary response')
      return done
    },
    async createList(person: string, title: string, film?: string) {
      const result = (await request('lista-criar', {
        person,
        title,
        film,
      })) as {
        id: string
      }
      if (!result.id) throw new Error('Invalid list')
      return result.id
    },
    async saveList(
      person: string,
      list: import('./social-views').SocialActions['lista-salvar'],
    ) {
      await request('lista-salvar', { person, list })
    },
    async sharedList(person: string, link: string) {
      // Only extract the public path. The device always talks to its paired server.
      const match = /\/u\/([\w.-]{1,64})\/lista\/([a-f0-9]{10})\/?$/.exec(
        link.trim(),
      )
      if (!match) throw new Error('Invalid list link')
      const page = (await request('lista', {
        person,
        owner: match[1],
        id: match[2],
        personal: true,
      })) as ListView
      if (!Array.isArray(page?.list?.items))
        throw new Error('Invalid list response')
      return page
    },
    /** One of her Listas in the same view as the page that opened it. */
    async socialList(person: string, id: string, personal = false) {
      const page = (await request('lista', {
        person,
        id,
        ...(personal && { personal }),
      })) as ListView
      if (!Array.isArray(page?.list?.items))
        throw new Error('Invalid list response')
      return page
    },
    async calendar(person: string, calendar: CalendarSearch) {
      const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone
      const page = (await request('explorar', {
        person,
        calendar,
        timeZone,
      })) as CalendarPage
      if (!Array.isArray(page?.items))
        throw new Error('Invalid calendar response')
      return page
    },
    async explore(person: string, filters: Filters) {
      const page = (await request(
        'explorar',
        exploreBody(person, filters),
      )) as Discovery
      if (!Array.isArray(page.films) || !Array.isArray(page.groups))
        throw new Error('Invalid discovery response')
      return page
    },
    /** A page of Para ver [to watch] on the TV, in its Casa (#3684); in a
     * group, `attendees` keeps it to the youngest child among them. */
    async toWatch(
      this: void,
      person: string,
      fields: ToWatchFields,
      cursor?: string,
      attendees?: readonly string[],
    ) {
      return toWatchView(
        await request('para-ver', {
          person,
          ...(attendees && { attendees }),
          ...fields,
          ...(cursor && { cursor }),
        }),
      )
    },
    async options(
      this: void,
      person: string,
      field: string,
      query: string,
      filters?: Filters,
      attendees?: string[],
    ) {
      const { options } = (await request('explorar', {
        person,
        field,
        query,
        ...(filters && { filters }),
        ...(attendees && { attendees }),
      })) as { options: Option[] }
      return options
    },
    /** Every tag with a title under `filters`, in its group (#3371). */
    async tags(
      this: void,
      person: string,
      filters: Filters,
      asked: Parameters<ReadTags>[1],
    ) {
      const { tags } = (await request('explorar', {
        person,
        field: 'tag',
        filters,
        ...asked,
      })) as { tags: TagMenu | null }
      if (!tags) throw new Error('No tags')
      return tags
    },
    async search(
      this: void,
      person: string,
      query: string,
      attendees?: string[],
    ) {
      const { films } = (await request('buscar', {
        ...(attendees && { attendees }),
        person,
        query: query.trim(),
      })) as ShelfData
      if (!Array.isArray(films)) throw new Error('Invalid search response')
      return films
    },
    async guide(this: void) {
      return (await request('sessao', { guide: true })) as RequestGuide
    },
    /** The tiles that suggest a Parecido com for who is watching (#3192);
     * with `film`, the titles like it that are not `shown`. An older server
     * refuses it. */
    async seeds(
      this: void,
      asked: {
        attendees: readonly string[]
        kind?: 'show'
        anime?: true
        film?: string
        shown?: readonly string[]
      },
    ) {
      const seeds = (await request('sessao', { seeds: asked })) as SeedTiles
      if (!Array.isArray(seeds?.tiles)) throw new Error('Invalid seeds')
      return seeds
    },
    async group(
      attendees: string[],
      fields?: object,
    ): Promise<ShelfData & { refused?: string }> {
      const { films, session, refused } = (await request('sessao', {
        ...fields,
        attendees,
      })) as ShelfData & { refused?: string }
      return {
        title: 'Para você',
        films,
        ...(session && { session }),
        ...(refused && { refused }),
      }
    },
    /** Has the server make Início of `viewers`, whoever chooses first, while
     * she still looks at who is in (#4869). It opens no Sessão, and `group`
     * finds the list made. */
    async prepareGroup(
      this: void,
      viewers: readonly Pick<Profile, 'person' | 'locked'>[],
    ) {
      const prepare = groupAhead(viewers)
      if (prepare) await request('sessao', { prepare })
    },
    /** The Casa asks again as its Sessão `session` was asked (#2944); the
     * new Sessão's id. */
    async repeat(this: void, session: string) {
      const opened = (await request('sessao', {
        repeat: session,
      })) as ShelfData
      if (!opened.session) throw new Error('No session opened')
      return opened.session
    },
    /** Tonight's Sessão of the Casa and the last one `person` was in. */
    async homeSessions(this: void, person: string) {
      return shownSessions(await request('sessoes', { home: person }))
    },
    /** Recent open and told Sessões of the Casa. */
    async sessions(this: void) {
      const { sessions } = (await request('sessoes', {
        includeTold: true,
      })) as { sessions: SessionListed[] }
      return sessions
    },
    /** The Sessão as its view model; null while it is still `revision`.
     * With `person`, the profile chosen here: her Votos (#2172). */
    async session(
      this: void,
      id: string,
      revision?: string,
      person?: string,
      shared = false,
    ): Promise<SessionView | null> {
      const read = (await request('sessao-ler', {
        ...(shared && { shared }),
        session: id,
        ...(revision && { revision }),
        ...(person && { person }),
      })) as SessionView | { same: true }
      return 'same' in read ? null : read
    },
    async tell(person: string, body: object) {
      return request('sessao-contar', { ...body, person })
    },
    async editBillboard(
      person: string,
      change: BillboardChange | RequestChange,
    ) {
      const done = (await request('sessao-editar', { ...change, person })) as
        | { error?: string }
        | undefined
      if (done?.error) throw new Error(done.error)
    },
    /** The current request of the Sessão (#2980), as the server gives it. */
    askedRequest(person: string, session: string) {
      return request('sessao-editar', { session, person, form: true })
    },
    /** A Voto for `person`, a Presente, the moment she taps it (#2172). */
    async vote(
      this: void,
      session: string,
      person: string,
      film: string,
      vote: SharedVote,
      shared?: SharedAction,
    ) {
      await request('sessao-votar', {
        session,
        person,
        film,
        vote,
        ...(shared === 'answer' && { rated: true }),
        ...(shared && { shared }),
      })
    },
    /** Hoje é este, in the Sessão this TV opened (ADR 0014). */
    async confirmTonight(this: void, session: string, film: string) {
      await request('hoje', { session, film })
    },
    async watched(
      film: string,
      attendees: string[],
      ratings: Record<string, number>,
      title?: string,
    ) {
      const viewers = attendees.map((person) =>
        ratings[person] ? { person, rating: ratings[person] } : { person },
      )
      const saved = await request('assistida', {
        film,
        viewers,
        ...(title && { title }),
      })
      return saved instanceof Object &&
        'pending' in saved &&
        saved.pending === true
        ? ('pending' as const)
        : undefined
    },
    tasteView,
    /** Her title page (#2153), the view model the web's `/filme` reads. */
    async title(person: string, film: string, attendees?: readonly string[]) {
      // The chooser can leave the playback group while her profile still owns the page.
      const viewers = attendees && [...new Set([person, ...attendees])]
      const page = (await request('titulo', {
        person,
        film,
        ...(viewers && viewers.length > 1 && { attendees: viewers }),
      })) as TitlePage
      if (page.id !== film) throw new Error('Invalid title response')
      return page
    },
    /** The titles most like it (#2978), the site's Parecidos: under
     * `titulo`, an action every APK out there may send. A server from before
     * them answers with the page, which has none. */
    async similarTitles(person: string, film: string) {
      const body = { person, film, part: 'similar' }
      const { titles = [] } = (await request('titulo', body)) as {
        titles?: TitleCard[]
      }
      return titles
    },
    /** The trailer of the card she rests on (#4004), asked once while the app
     * is open; none also when the server refuses it or does not answer. */
    cardTrailer(person: string, film: string) {
      const key = person + ' ' + film
      const known = trailers.get(key)
      if (known) return known
      const body = { person, film, part: 'trailer' }
      const asked = request('titulo', body).then(
        (answer) =>
          (answer as { trailer?: string | null }).trailer ?? undefined,
        // The still stays. Why it failed is the server's to log, and a
        // connection that is out shows in the pages she asks for.
        () => undefined,
      )
      trailers.set(key, asked)
      return asked
    },
    /** The reviews from Trakt (#3833), read when their rail is near the screen. */
    async outsideReviews(person: string, film: string) {
      const body = { person, film, part: 'outside' }
      const { reviews } = (await request('titulo', body)) as {
        reviews?: OutsideReviewView[]
      }
      if (!reviews) throw new Error('Invalid reviews response')
      return reviews
    },
    /** A film's Notícias (#3850), as she comes near them. A server from before
     * them answers with the page, which has none. */
    async titleNews(person: string, film: string) {
      const body = { person, film, part: 'news' }
      const { news = [] } = (await request('titulo', body)) as {
        news?: readonly NewsHeadline[]
      }
      return news
    },
    /** The page of a person (#4518), and what follows its `cursor`. Under
     * `titulo`, an action every APK out there may send. */
    async namePage({ cursor, ...asked }: NameAsked & { cursor?: string }) {
      const body = nameBody(asked)
      return (await request('titulo', {
        ...body,
        ...(cursor && { cursor }),
      })) as NameAnswer
    },
    /** The whole biography, once she asks for it. */
    async nameBiography({ person, name, attendees }: NameAsked) {
      const whose = nameBody({ person, name, attendees })
      const body = { ...whose, part: 'biography' }
      const { biography } = (await request('titulo', body)) as {
        biography?: { paragraphs: readonly string[] } | null
      }
      if (!biography) throw new Error('No biography')
      return biography.paragraphs
    },
    /** Everyone who worked on it (#3814), read once she opens the list:
     * under `titulo`, as the Parecidos. */
    async fullCrew(person: string, film: string) {
      const body = { person, film, part: 'crew' }
      const { crew } = (await request('titulo', body)) as {
        crew?: CrewSection[]
      }
      if (!crew) throw new Error('Invalid crew response')
      return crew
    },
    /** The same Parecidos in rows by theme (#3842); none from a server from
     * before them. */
    async similarThemes(person: string, film: string) {
      const body = { person, film, part: 'themes' }
      const { themes = [] } = (await request('titulo', body)) as {
        themes?: SimilarThemeRow[]
      }
      return themes
    },
    /** Its videos besides the trailer (#3838), read as the releases are. */
    async otherVideos(person: string, film: string) {
      const body = { person, film, part: 'videos' }
      const { videos } = (await request('titulo', body)) as {
        videos?: OtherVideo[]
      }
      if (!videos) throw new Error('Invalid videos response')
      return videos
    },
    /** When it opens in every country (#3812), Brazil too (#4516), read once
     * its section comes near: under `titulo`, as the Parecidos. */
    async filmReleases(person: string, film: string) {
      const body = { person, film, part: 'dates' }
      const { releases } = (await request('titulo', body)) as {
        releases?: FilmRelease[]
      }
      if (!releases) throw new Error('Invalid releases response')
      return releases
    },
    /** Its names in other countries (#3815), read as the releases are. */
    async otherTitles(person: string, film: string) {
      const body = { person, film, part: 'titles' }
      const { titles } = (await request('titulo', body)) as {
        titles?: OtherTitle[]
      }
      if (!titles) throw new Error('Invalid titles response')
      return titles
    },
    /** The parts of a show with her Notas of them (#4228), read once its page
     * is there. A server from before them answers with the page, which has
     * none. */
    async showParts(person: string, film: string) {
      const body = { person, film, part: 'parts' }
      const { parts = [] } = (await request('titulo', body)) as {
        parts?: Part[]
      }
      return parts
    },
    /** Her Nota of a part, 1 to 10; null takes it out. Answers with the parts
     * as they are now. */
    async ratePart(
      person: string,
      film: string,
      episodes: readonly string[],
      rating: number | null,
    ) {
      const acao = 'nota-da-parte'
      const body = { person, film, acao, episodes, rating }
      const { parts } = (await request('acao', body)) as { parts?: Part[] }
      if (!parts) throw new Error('Invalid parts response')
      return parts
    },
    /** An action of the title page as her; answers with the page again. */
    async titleAction(
      person: string,
      film: string,
      action: TitleAction,
    ): Promise<TitleActionDone> {
      const fields = {
        skipFiller: { acao: 'pular-fillers' },
        includeFiller: { acao: 'incluir-fillers' },
        want: { acao: 'quero-ver' },
        unwant: { acao: 'tirar-da-lista' },
        veto: { acao: 'vetar' },
        unveto: { acao: 'remover-veto', id: 'id' in action ? action.id : '' },
      }[action.kind]
      return (await request('acao', {
        person,
        film,
        ...fields,
      })) as TitleActionDone
    },
    /** Pausado, Larguei, or neither any more (#4230). */
    async showState(person: string, film: string, state: ShowState | null) {
      return (await request('acao', {
        person,
        film,
        acao: showStateAction(state),
      })) as TitleActionDone
    },
    async rateTitle(person: string, film: string, rating: number) {
      return (await request('acao', {
        person,
        film,
        acao: 'nota',
        rating,
      })) as TitleActionDone
    },
    /** Seen, with no Nota and no date (#2841), as Dar notas' "Vi sem nota". */
    async seenTitle(person: string, film: string) {
      return (await request('acao', {
        person,
        film,
        acao: 'vi-sem-nota',
      })) as TitleActionDone
    },
    /** Não vi (#2853), as the site's page: her Já visto comes out, and for
     * `undoMs` its Desfazer (`undo`) brings it back as it was. */
    async unseeTitle(person: string, film: string, undo = false) {
      return (await request('acao', {
        person,
        film,
        acao: undo ? 'desfazer-nao-vi' : 'nao-vi',
      })) as TitleActionDone
    },
    async seasons(
      viewer: string | string[],
      show: string,
      season?: number,
      reveal?: string,
    ): Promise<Season[]> {
      const result = (await request('episodios', {
        ...(reveal && { reveal }),
        person: typeof viewer === 'string' ? viewer : viewer[0],
        show,
        ...(Array.isArray(viewer) &&
          viewer.length > 1 && { attendees: viewer }),
        ...(season !== undefined && { season }),
      })) as {
        show: string
        episodes: Episode[]
      }
      if (result.show !== show || !Array.isArray(result.episodes))
        throw new Error('Invalid episode response')
      // The resolver only receives season and number. Never guess between catalog IDs.
      const ordinals = new Map<string, Episode | null>()
      for (const listed of result.episodes) {
        // The name a hidden one has here is for an older app.
        const item = listed.hidden ? { ...listed, title: '' } : listed
        const key = item.season + '/' + item.number
        const previous = ordinals.get(key)
        if (previous === undefined) ordinals.set(key, item)
        else if (previous?.episode !== item.episode) ordinals.set(key, null)
      }
      const seasons = new Map<number, Episode[]>()
      const catalog = Array.from(ordinals.values())
      let next = 0
      for (const [index, item] of catalog.entries()) {
        if (!item) continue
        // Pass opted-in fillers but stop at an ambiguous catalog entry.
        next = Math.max(next, index + 1)
        while (catalog[next]?.skipFiller) next++
        const successorCode =
          season === undefined ? catalog[next]?.code : undefined
        const entries = seasons.get(item.season) ?? []
        entries.push(successorCode ? { ...item, successorCode } : item)
        seasons.set(item.season, entries)
      }
      return Array.from(seasons, ([number, episodes]) => ({ number, episodes }))
    },
    async refreshShelf(
      current: ShelfData,
      viewers: Profile[],
      chooser: Profile,
    ): Promise<ShelfData> {
      const group = viewers.length > 1
      const own = await this.shelf(
        chooser.person,
        group ? viewers.map((v) => v.person) : undefined,
      )
      if (group) return { ...current, unfinished: own?.unfinished ?? [] }
      return own ?? { title: 'Sem títulos nas Prateleiras', films: [] }
    },
    /** Her rows; in a group's home, `attendees` keeps them to the
     * youngest child among them (#1957). */
    async shelf(person: string, attendees?: readonly string[], wait?: Wait) {
      const { shelves, unfinished, invite } = (await request(
        'prateleiras',
        shelfRequest(person, attendees),
        wait,
      )) as {
        invite?: boolean
        shelves: ShelfData[]
        unfinished?: ShelfData['unfinished']
      }
      const shelf = shelves.find((row) => row.films.length > 0)
      const series = shelves.find((row) => row.films[0]?.kind === 'show')
      const rows = shelves.filter(
        (row) => row !== shelf && row !== series && row.films.length,
      )
      if (!shelf && !unfinished?.length && !invite) return null
      return {
        ...(rows.length && { rows }),
        title: shelf?.title ?? '',
        films: shelf?.films ?? [],
        ...(series && series !== shelf && { series: series.films }),
        ...(unfinished && { unfinished }),
        home: { shelves, ...(invite && { invite }) },
      }
    },
  }
}

export type PhonePlayback = {
  completed?: boolean
  episodeId?: string
  film: string
  person: string
  position: number
  resolution?: number
}

export function phoneAction(
  state: PhonePlayback | undefined,
  person: string,
  film: string,
  unfinished?: ShelfData['unfinished'],
) {
  const local =
    state?.person === person && state.film === film ? state : undefined
  const position = unfinished
    ? unfinished.find((item) => item.id === film)?.position
    : local?.position
  if (!position) return { label: 'Assistir neste celular', stopped: false }
  const quality = local?.resolution ? ' · ' + local.resolution + 'p' : ''
  return {
    label: 'Continuar de ' + clockText(position) + quality,
    stopped: true,
  }
}

/** Where a download goes on from, in ms, 0 from the start: what this device
 * played of the file, which her shelves may not have heard of yet, else what
 * they say (#2918). */
export function downloadPlace(
  film: Pick<Download, 'id' | 'position'>,
  unfinished: ShelfData['unfinished'],
) {
  return (
    film.position ??
    unfinished?.find((item) => (item.episode?.episode ?? item.id) === film.id)
      ?.position ??
    unfinished?.find(({ places }) => places?.[film.id])?.places?.[film.id] ??
    0
  )
}

export function screenNavigation() {
  let generation = 0
  function begin() {
    const current = ++generation
    return () => current === generation
  }
  async function afterDownload(
    request: () => Promise<unknown>,
    show: () => Promise<void>,
  ) {
    const current = generation
    await request()
    if (current === generation) await show()
  }
  return { begin, afterDownload }
}

// An unlock may finish after Back closed the prompt or the chooser changed.
export function pinAttempt(person: string) {
  const navigation = screenNavigation()
  return {
    cancel(this: void) {
      navigation.begin()
    },
    async submit(
      unlock: (person: string, pin: string) => Promise<void>,
      pin: string,
      done: () => void,
      failed: (error: unknown) => void,
    ) {
      const current = navigation.begin()
      try {
        await unlock(person, pin)
      } catch (error) {
        if (current()) failed(error)
        return
      }
      if (current()) done()
    },
  }
}

// Android can report Back, a state change and the deadline together.
export function administrationExit(exit: () => void, pending = false) {
  let picking = false
  let ended = false
  const leave = () => {
    if (!ended) {
      ended = true
      exit()
    }
    return true
  }
  return {
    active: () => !ended,
    opening() {
      pending = false
    },
    exit: leave,
    back: leave,
    timeout: leave,
    state(this: void, state: string) {
      if (state === 'active') picking = false
      else if (!pending && !picking) leave()
    },
    picker(this: void, open: boolean) {
      picking = open
    },
  }
}
