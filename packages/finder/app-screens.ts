// The screens she can be on, and the frame each one takes.
import { type client } from './app-device'
import {
  type Download,
  type Downloads,
  type Home,
  type Pairing,
  type Profile,
  type ShelfData,
} from './client'
import { type HouseholdHome } from './household-page'
import { type Filters } from './discovery'
import { type opening, type Opening, type Tab } from './loading'
import { type AskDraft } from './request-guide'
import { type Facet } from './facet-page'
import { type FacetTitles, type PageTitles } from './facet-titles'
import { type NameAnswer } from './name-page'
import { type NameSearch } from './name-search'
import { type CreditVisit } from './title-page'
import { similarOn } from './similar-list'
import { type Film } from './screens'
import { type SessionAccess } from './session-access'
import { type ProfileSection } from './profile-sections'
import { type MenuRow } from './settings-screens'
import { type SitePath } from './site-pages'
import { type Search } from './title-search'
import { type SocialSection } from './tv-social'
import { type SocialRoute } from './social-parts'

export type ProfilesHome = Extract<Home, { kind: 'profiles' }>
export type ShelfScreen = Extract<Screen, { kind: 'shelf' }>
type SessionsScreen = {
  kind: 'sessions'
  access: SessionAccess
  back: ShelfScreen
  /** Another each time she comes to the tab (#3416): the page she left there
   * reads its list again. */
  visit?: number
}

/** The pages of hers Você opens (#1952). */
export type Shortcut = 'history' | 'lists' | 'taste' | 'stats' | 'preview'
/** Você (#1952), and Ajustes under it (#2972); from the shelves it goes
 * back to them. */
export type Menu = {
  focus?: MenuRow
  kind: 'menu'
  settings?: true
  /** Another each time she is back on it (#3684): her row of Para ver is read
   * again. */
  visit?: number
  /** Her PIN is asked over Você, for what waits there (#3425). */
  unlock?: true
  home: ProfilesHome
  back?: ShelfScreen
}

/** Para ver [to watch] (#3684): over the phone's Você, which `menu` keeps, and
 * a destination of the TV's menu. `back`: her shelves behind it. */
export type ToWatchScreen = {
  kind: 'toWatch'
  back: ShelfScreen
  menu?: Menu
  /** Another each time she is back on it: it is read again. */
  visit?: number
}

let visits = 0
/** Tells one visit to Para ver, or to the row of it in Você, from another. */
export const nextVisit = () => ++visits

/** The Casa (#2988), back to Você, and its Ajustes técnicos, back to it. */
export type HouseholdScreen = {
  kind: 'household'
  /** This device, which the code is for. */
  id: string
  home: HouseholdHome
  menu: Menu
  technical?: true
  /** The part she came back from. */
  focus?: string
}

export type Screen =
  | Opening
  /** Sua Conta on a phone (#2102), back to where it opened. */
  | {
      kind: 'you'
      initial?: {
        person: string
        kind: 'stats' | 'history' | 'lists'
      }
      back?: Screen
      /** Her browser is open on the confirmation (#3198). */
      waiting?: true
      /** Why the browser's return did not sign her in. */
      notice?: string
    }
  /** `visit`: as the Sessões'. */
  | {
      kind: 'friends'
      back: ShelfScreen
      visit?: number
      /** What a Resenha on a title's page opened (#3832), back to the title. */
      route?: SocialRoute
    }
  | ToWatchScreen
  /** Conectar celular on the TV (#3035), back to its row of Você (#3424). */
  | { kind: 'connect'; back: Menu }
  /** The TV's remote on the phone (#3036), over the page she was on. */
  | { kind: 'remote'; back: Screen }
  /** The open Sessões (#2172), back to the home. */
  | SessionsScreen
  /** O que assistir? (#2956), back to the Sessões it opened from, or the home, or
   * the title it asks for more like (#2978). */
  | {
      kind: 'ask'
      access: SessionAccess
      back: ShelfScreen
      list?: SessionsScreen
      /** What it asks from the start (#2978). */
      start?: AskDraft
      /** The person's page that asks for her (#4518). */
      from?: NameScreen
    }
  /** A Sessão (#2156), back to the list it opened from, or the home. */
  | {
      kind: 'session'
      id: string
      access: SessionAccess
      back: ShelfScreen
      list?: SessionsScreen
      originCard?: string
    }
  /** `section`: what she came to change, Editar perfil or Reprodução (#2961). */
  | {
      kind: 'accounts'
      id: string
      profiles: Profile[]
      section?: ProfileSection
      menu?: Menu
    }
  | Menu
  | { kind: 'device'; home: ProfilesHome; menu: Menu }
  /** Relatórios de falha of the profile in use (#2930). */
  | { kind: 'reports'; profile: Profile; menu: Menu }
  /** Serviços conectados of `person` (#4231): on the phone by her own Conta, on
   * the TV by a code and her approval. `id`: this device in its Casa. */
  | { kind: 'services'; person: string; id?: string; menu: Menu }
  /** Sobre o Finder (#2945), back to Você or to the page before it. */
  | { kind: 'about'; back: Screen }
  /** Importar, back to Ajustes or to the Meu gosto that opened it (#2985).
   * `myAnimeList`: Serviços conectados did, for that file alone (#5146). */
  | {
      kind: 'import'
      menu: Menu
      profile: Pick<Profile, 'person' | 'name'>
      back?: Screen
      myAnimeList?: true
    }
  | { kind: 'site'; target?: SitePath; menu: Menu }
  /** Her Perfil and Listas on the TV (#2155), back to the menu. */
  | {
      kind: 'social'
      section: SocialSection | 'friends' | 'taste' | 'stats'
      person: string
      menu: Menu
      /** Her Perfil, which opened Amigos (#2972). */
      back?: Screen
    }
  | {
      kind: 'administration'
      id: string
      code: string
      /** The site's page with the code filled in, and its QR (#3039). */
      approval?: { url: string; qr: string }
      /** What that page and its QR are asked with, where they come only once
       * they are to show. */
      approvalFor?: {
        household: string
        device: string
        code: string
        person?: string
      }
      personal?: string
      section?: ProfileSection
      path?: string
      /** Her Você, when she came from it: leaving goes back to it. */
      menu?: Menu
      /** The Casa's page (#2988) and the part of it she opened: the code
       * leads to that part, and leaving goes back to the page. */
      household?: { from: HouseholdScreen; section: string }
      /** The TV asks it only to show the Link da Casa (#3206). */
      share?: true
    }
  | HouseholdScreen
  /** `tab`: the page that failed keeps her tabs (#2170). */
  | {
      kind: 'error'
      /** With no connection (#3170): what opens when it returns, with the
       * options she was opening it with (#2709). */
      waiting?: { load: ScreenLoader; options: OpenOptions }
      tab?: Tab
    }
  | Exclude<Awaited<ReturnType<typeof client.startPhone>>, Downloads | Pairing>
  /** Quem vai assistir? from Assistir em grupo in the menu (#3672). */
  | (ProfilesHome & { group: true })
  /** `back`: Sua Conta, which connects the phone to a Casa (#3199). */
  | (Pairing & { back?: Extract<Screen, { kind: 'you' }> })
  /** Downloads and its pages, back to Você when it opened them (#2955). */
  | (Downloads & { menu?: Menu })
  | { kind: 'unlock'; person: string; name: string; menu?: Menu }
  | {
      kind: 'library'
      person: string
      name: string
      films: Download[]
      menu?: Menu
    }
  | {
      kind: 'shelf'
      household: string
      shelf: ShelfData
      film?: Film & {
        lookupCode?: string
        credit?: CreditVisit
      }
      fromSession?: Extract<Screen, { kind: 'session' }>
      /** What opened this title: the Histórico with it in a row (#2885), or
       * the page of another (#2978), or Para ver or its row in Você (#3684),
       * or the TV's remote (#3766). */
      from?: Extract<
        Screen,
        {
          kind:
            | 'you'
            | 'friends'
            | 'social'
            | 'shelf'
            | 'facet'
            | 'name'
            | 'toWatch'
            | 'menu'
            | 'remote'
        }
      >
      /** The title whose theme opened this Explorar (#3842), or the page of a
       * studio, a country or a language (#3818): Back out of the search
       * returns to it. */
      exploredFrom?: Extract<Screen, { kind: 'shelf' | 'facet' }>
      /** The filters over the Parecidos of `film` (#3841). */
      similar?: SimilarSearch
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
  | FacetScreen
  | NameScreen

/** The filters over the Parecidos of the title `film` (#3841). */
export type SimilarSearch = Search & { film: string; filters: Filters }

/** The page of a studio, a country or a language (#3818, #4519), over the title
 * or the shelves that opened it. */
export type FacetScreen = {
  kind: 'facet'
  facet: Facet
  /** Its name, when what opened it says it: the header waits for nothing. */
  name?: string
  back: ShelfScreen
  search: Search & { filters: Filters }
  /** On the TV, which mounts the page again: the title she opened from it, and
   * the ones that were there. */
  picked?: string
  held?: FacetTitles
}

/** The page as it opens, the newest first unless `filters` says so. */
export const facetScreen = (
  back: ShelfScreen,
  facet: Facet,
  {
    name,
    filters = { ordem: 'ano' },
  }: { name?: string; filters?: Filters } = {},
): FacetScreen => ({
  kind: 'facet',
  facet,
  name,
  back,
  search: { query: '', filters },
})

/** The page of a person (#4518), over the title or the shelves that opened
 * it. */
export type NameScreen = {
  kind: 'name'
  id: string
  /** Hers, when what opened it says them: the header waits for nothing. */
  name?: string
  photo?: string
  back: ShelfScreen
  filters: NameSearch
  /** On the TV, which mounts the page again: the title she opened from it, and
   * the ones that were there. */
  picked?: string
  held?: PageTitles<NameAnswer>
}

export const nameScreen = (
  back: ShelfScreen,
  { id, name, photo }: Pick<CreditVisit, 'id' | 'photo'> & { name?: string },
  filters: NameSearch = {},
): NameScreen => ({ kind: 'name', id, name, photo, back, filters })

/** `wanted`: whether she still waits for what it opens, on this page or on
 * another; not once she left its error. */
export type ScreenLoader = (
  isCurrent: () => boolean,
  wanted?: () => boolean,
) => Promise<Screen>

export type OpenOptions = Parameters<typeof opening>[1] & {
  /** What opens when nothing answered: at a launch, her downloads. */
  instead?: () => Promise<Screen | undefined>
  /** A profile: an answer that comes after the limit still opens it, while she
   * is on the error (falha 102). */
  late?: true
}

/** Which page a screen shows, for its frame and its chrome. */
export function pageOf(screen: Screen) {
  if (screen.kind === 'facet' && screen.search.editing) return 'filters'
  if (screen.kind !== 'shelf') return screen.kind
  if (screen.film) return similarOn(screen)?.editing ? 'filters' : 'film'
  if (screen.search?.editing && screen.search.filters) return 'filters'
  return screen.search ? 'search' : 'shelf'
}

/** The width a page takes: one on its way takes that of the page it stands
 * for. */
export function layoutOf(screen: Screen) {
  // Explorar's grid.
  if (screen.kind === 'facet' || screen.kind === 'name') return 'search'
  if (screen.kind !== 'start') return pageOf(screen)
  if (screen.shape === 'film') return 'film'
  return screen.shape === 'home' || screen.shape === 'grid' ? 'search' : 'start'
}
