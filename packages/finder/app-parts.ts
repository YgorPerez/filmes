// What each page reads of the app's state (#3477, #3478). `useApp` holds all of
// it, and handed whole to a page it drew that page at every change. Each page
// takes its part here, and is drawn again only by a change of what is in it.

const PARTS = {
  home: [
    'askFilm',
    'cutOff',
    'downloads',
    'goTo',
    'homeResume',
    'household',
    'library',
    'marks',
    'open',
    'openPlace',
    'openStarted',
    'place',
    'playback',
    'setScreen',
    'setSelected',
    'setUnanswered',
    'skip',
    'skipped',
    'watch',
  ],
  /** A film or a series. */
  title: [
    'afterDownload',
    'askPlaybackTerms',
    'askSimilar',
    'back',
    'exploreFrom',
    'goHome',
    'household',
    'library',
    'marks',
    'phone',
    'playback',
    'posterWidth',
    'rail',
    'requestAndReread',
    'setScreen',
    'setViewingRevision',
    'verifiedPerson',
    'viewingRevision',
    'watch',
    'width',
  ],
  /** Explorar, and the TV's Buscar. */
  explore: [
    'back',
    'column',
    'discoverFilms',
    'household',
    'liveSearch',
    'marks',
    'offline',
    'openSearch',
    'playback',
    'posterSize',
    'rememberColumn',
    'selected',
    'setScreen',
    'setSelected',
    'snapshot',
    'watch',
    'width',
  ],
  filters: [
    'back',
    'choosePosters',
    'discoverFilms',
    'posterSize',
    'setScreen',
    'width',
  ],
  /** The page of a studio, a country or a language. */
  facet: [
    'back',
    'choosePosters',
    'exploreFrom',
    'household',
    'marks',
    'playback',
    'posterSize',
    'setScreen',
    'watch',
    'width',
  ],
  /** The page of a person. */
  name: [
    'askWith',
    'back',
    'household',
    'marks',
    'playback',
    'posterSize',
    'setScreen',
    'watch',
    'width',
  ],
  /** The open Sessões. */
  sessions: ['back', 'enterSession', 'setScreen'],
  /** O que assistir? */
  ask: ['back', 'report', 'setScreen'],
  /** One Sessão. */
  session: ['back', 'cardWidth', 'report', 'setScreen', 'setStage'],
  you: [
    'back',
    'changeTo',
    'downloadsFrom',
    'household',
    'notices',
    'openHousehold',
    'playback',
    'profileSettings',
    'report',
    'scanQr',
    'setScreen',
    'shortcut',
    'switchProfile',
    'verifiedPerson',
    'waiting',
    'watch',
    'watchTogether',
  ],
  /** Para ver [to watch]. */
  toWatch: [
    'back',
    'goTo',
    'household',
    'marks',
    'playback',
    'posterSize',
    'setScreen',
    'toWatch',
    'verifiedPerson',
    'watch',
    'width',
  ],
  /** Ajustes. */
  settings: ['back', 'profileSettings', 'setScreen', 'verifiedPerson'],
  /** Amigos and Sua Conta, on the phone. */
  personal: [
    'accountChanged',
    'back',
    'inShell',
    'open',
    'openPlace',
    'openTitleFrom',
    'posterSize',
    'verifiedPerson',
  ],
  /** Her Perfil, Diário, Listas and the rest, on the TV. */
  social: [
    'inShell',
    'openPlace',
    'openTitleFrom',
    'setScreen',
    'verifiedPerson',
  ],
  /** Importar histórico. */
  importing: ['setScreen'],
  /** The QR of a page of the site. */
  site: ['setScreen'],
  /** Whose profile to change. */
  accounts: ['administer', 'back'],
  /** The settings of the Casa or of a profile. */
  administration: [
    'leaveAdministration',
    'open',
    'profileChanged',
    'setPlayback',
    'setSavedThemes',
  ],
  /** The Casa's page, and its Ajustes técnicos. */
  house: ['administer', 'back', 'setScreen', 'verifiedPerson'],
  /** Este aparelho. */
  device: ['back', 'lastShelf', 'open', 'setPlayback', 'settings'],
  /** Downloads: whose they are. */
  saved: [
    'back',
    'lastShelf',
    'launchPhone',
    'library',
    'open',
    'setPlayback',
    'setScreen',
    'viewer',
  ],
  /** The PIN of a profile's downloads. */
  unlock: ['downloadsFrom', 'library'],
  /** A profile's downloads. */
  library: [
    'afterDownload',
    'downloadsFrom',
    'household',
    'library',
    'unfinished',
    'viewer',
  ],
  /** Quem vai assistir? */
  profiles: [
    'enterSession',
    'forgetTarget',
    'interrupt',
    'lastShelf',
    'open',
    'openViewers',
    'report',
    'setHousehold',
    'setPlayback',
    'setScreen',
    'setSelected',
    'target',
    'verifiedPerson',
    'watch',
    'width',
  ],
  /** The login of a Casa or of a person. */
  login: [
    'continueAccount',
    'downloads',
    'enterSession',
    'launchPhone',
    'open',
    'report',
    'setScreen',
    'target',
  ],
  /** The code the Dono approves. */
  pair: ['back', 'downloads', 'enterSession', 'setScreen'],
  /** Relatórios de falha. */
  reports: ['back', 'requestAndReread', 'setScreen'],
  /** Serviços conectados. */
  services: ['back', 'openPlace', 'setScreen'],
  /** A page that did not open. */
  error: ['open'],
  /** Sobre o Finder. */
  about: ['back', 'phone'],
  /** The TV's remote, on the phone. */
  remote: ['back', 'openTitleFrom', 'viewer', 'watchHere'],
  /** Conectar celular, on the TV. */
  connect: ['back'],
  /** A page on its way. */
  start: [
    'cardWidth',
    'group',
    'posterSize',
    'verifiedPerson',
    'viewer',
    'width',
  ],
  /** Who watches with her, over a page on the phone. */
  together: ['changeGroup', 'discoverFilms', 'setScreen', 'showShelf'],
  /** What stands around every page: its scroll, the logo and its foot. */
  around: [
    'goHome',
    'inShell',
    'phone',
    'rail',
    'report',
    'setScreen',
    'stage',
    'verifiedPerson',
    'width',
  ],
} as const

type Parts = typeof PARTS
type Name = Parts[keyof Parts][number]

/** Each page's part of `state`, where a value is the same one until it
 * changes. */
export const pageParts = <State extends Record<Name, unknown>>(state: State) =>
  Object.fromEntries(
    Object.entries(PARTS).map(([page, names]) => [
      page,
      Object.fromEntries(names.map((name) => [name, state[name]])),
    ]),
  ) as { [Page in keyof Parts]: Pick<State, Parts[Page][number]> }

/** Her ways from one page to another. */
export const ACTIONS = [
  'accountChanged',
  'administer',
  'askFilm',
  'askSimilar',
  'askWith',
  'back',
  'changeGroup',
  'changeTo',
  'continueAccount',
  'discoverFilms',
  'downloads',
  'downloadsFrom',
  'enterSession',
  'exploreFrom',
  'goHome',
  'goTo',
  'leaveAdministration',
  'library',
  'liveSearch',
  'openHousehold',
  'openPlace',
  'openSearch',
  'openStarted',
  'openTitleFrom',
  'profileChanged',
  'profileSettings',
  'report',
  'scanQr',
  'settings',
  'shortcut',
  'showShelf',
  'switchProfile',
  'watchHere',
  'watchTogether',
] as const

type Actions = Record<string, (...args: never[]) => unknown>

/** The actions the hook makes again at each drawing, as ones that never
 * change and do what the ones kept last do: for a press, never for what a page
 * draws with. */
export function latestActions<A extends Actions>(
  names: readonly (keyof A & string)[],
) {
  let last: A | undefined
  return {
    actions: Object.fromEntries(
      names.map((name) => [name, (...args: never[]) => last?.[name]!(...args)]),
    ) as A,
    keep(next: A) {
      last = next
    },
  }
}
