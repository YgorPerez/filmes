// The Fire Stick routes of the #4418 batch, one per Finder flow on TV: what
// `tv-latency-run.ts screen-record <flow>` presses. Each fits in one
// recording (the recorder stops at 180 s). The procedure and what each
// trial counts as its visible outcome are in
// docs/research/2026-12-28-tv-firestick-flows-baseline.md.
import type { KeyName, Step } from './tv-screen.ts'

const APP = 'cloud.temestudo.finder.debug'
const ACTIVITY = `${APP}/cloud.temestudo.finder.MainActivity`

/** What the app holds in memory, into the run's log. */
const MEMORY = `dumpsys meminfo ${APP} | grep -E "TOTAL:|Native Heap:|Graphics:"`

/** From a stopped app to Início with the first card focused. Fire OS can
 * pause the app right after a launch from adb; the quick menu over it and a
 * second start bring it back (#4409). Not measured. */
const toPicker: Step[] = [
  { shell: 'input keyevent WAKEUP', pause: 1500 },
  { shell: `am force-stop ${APP}`, pause: 1500 },
  { shell: `am start -n ${ACTIVITY}`, pause: 7000 },
  { shell: 'input keyevent --longpress HOME', pause: 2000 },
  { shell: `am start -n ${ACTIVITY}`, pause: 4000 },
]
const toHome: Step[] = [...toPicker, { setup: ['select'], pause: 9000 }]
/** The side menu's items from Início down: Explorar 1, Para ver 2, Sessões
 * 3, Buscar 4, Você 5. */
const toPage = (item: number): Step[] => [
  ...toHome,
  { setup: ['left', ...Array<KeyName>(item).fill('down')], pause: 1200 },
  { setup: ['select'], pause: 3500 },
]

const taps = (kind: string, key: KeyName, count: number, more = {}) =>
  Array.from({ length: count }, () => ({ kind, key, ...more }))

const launchCycle: Step[] = [
  { shell: 'input keyevent WAKEUP', pause: 500 },
  { shell: `am force-stop ${APP}`, pause: 2000 },
  { kind: 'cold', exec: `am start -n ${ACTIVITY}`, window: 9000 },
  { kind: 'first-picker', key: 'right' },
  { kind: 'picker', key: 'left' },
  {
    kind: 'profile',
    key: 'select',
    window: 9000,
    response: 'home',
    ready: 'home',
  },
  {
    kind: 'first-home',
    key: 'left',
    window: 3000,
    response: 'rail',
    ready: 'rail',
  },
  { setup: ['right'], pause: 1500 },
  // The launcher takes HOME from the shell, not from the key presser.
  { shell: 'input keyevent HOME', pause: 8000 },
  {
    kind: 'warm',
    exec: `am start -n ${ACTIVITY}`,
    window: 8000,
    response: 'home',
    ready: 'home',
  },
  {
    kind: 'first-warm',
    key: 'left',
    window: 3000,
    response: 'rail',
    ready: 'rail',
  },
  { setup: ['right'], pause: 1500 },
]

const rail = { response: 'rail', ready: 'rail' }
const page = { response: 'page', ready: 'page', window: 3500 }

/** Open a menu item from the open menu, then go back to the menu. */
const visit = (key: 'down' | 'up'): Step[] => [
  { kind: 'menu-step', key, ...rail },
  { kind: 'page', key: 'select', ...page },
  { kind: 'open-menu', key: 'left', ...rail },
]

const searchReturn = {
  ...page,
  response: 'searchReturn',
  ready: 'searchReturn',
}
const letters = { response: 'letters', ready: 'letters' }
const type = {
  kind: 'type',
  key: 'select' as const,
  response: 'query',
  ready: 'results',
  window: 3500,
}
const moves = (keys: KeyName[]): Step[] =>
  keys.map((key) => ({ kind: 'key-move', key, ...letters }))

const titleOpen = (kind: string): Step[] => [
  { kind, key: 'select', ...page },
  { kind: 'back', key: 'back', ...page },
]

const toggle = { response: 'toggle', ready: 'toggle' }
// Paused, nothing but the controls moves, so the whole screen can be judged:
// it settles when the preview over the bar goes and the new picture is there.
const seek = { response: 'elapsed', window: 2500 }

/** Routes that start inside the player, with the film playing and the
 * controls away. The film is opened by hand, one she has not started
 * (#4444), so no key here can land on a card of hers. */
export const PLAYER_ROUTES = ['player-controls', 'player-seek']

export const ROUTES: Record<string, Step[]> = {
  // The longest shelf of Início, six down (#4408): held to its end and back,
  // turned around on the way, then the menu, a page and back.
  'shelf-edges': [
    ...toHome,
    { setup: Array<KeyName>(6).fill('down'), pause: 2500 },
    { kind: 'hold-right', hold: 'right', ms: 3500, ...page },
    { kind: 'at-end', key: 'right', ...page },
    ...taps('from-end', 'left', 2, page),
    { kind: 'hold-left', hold: 'left', ms: 1200, ...page },
    { kind: 'reversal', keys: ['right', 'right', 'left'], ...page },
    { kind: 'reversal', keys: ['left', 'left', 'right'], ...page },
    { kind: 'hold-right', hold: 'right', ms: 1000, ...page },
    { kind: 'hold-to-start', hold: 'left', ms: 4000, ...page },
    { kind: 'menu', key: 'left', ...page },
    { kind: 'from-menu', key: 'right', ...page },
    { kind: 'ok', key: 'select', ...page },
    { kind: 'back', key: 'back', ...page },
  ],
  // A second key 60 ms after an arrow, before the card opens (#5023): OK, an
  // arrow back, and one to another shelf. Then Ver todos by a tap and back.
  'shelf-moving': [
    ...toHome,
    { setup: Array<KeyName>(6).fill('down'), pause: 2500 },
    ...(['right', 'left'] as const).flatMap((key): Step[] => [
      { setup: [key], pause: 15 },
      { kind: 'ok-moving', key: 'select', ...page },
      { kind: 'back', key: 'back', ...page },
    ]),
    { setup: ['right'], pause: 15 },
    { kind: 'turn-moving', key: 'left' },
    { setup: ['right'], pause: 15 },
    { kind: 'down-moving', key: 'down', ...page },
    { kind: 'up', key: 'up', ...page },
    { kind: 'hold-right', hold: 'right', ms: 3500, ...page },
    { kind: 'from-end', key: 'left', ...page },
    { kind: 'to-end', key: 'right', ...page },
    { kind: 'from-end', key: 'left', ...page },
  ],
  launch: [...launchCycle, ...launchCycle],
  menu: [
    ...toHome,
    { kind: 'open-menu', key: 'left', ...rail },
    ...taps('menu-step', 'down', 5, rail),
    ...taps('menu-step', 'up', 5, rail),
    ...visit('down'),
    ...visit('down'),
    ...visit('down'),
    ...visit('down'),
    ...visit('down'),
    // A burst ends off where it began, or it could not be told from no answer.
    { kind: 'reversal', keys: ['up', 'up', 'down'], ...rail },
    { kind: 'reversal', keys: ['up', 'up', 'down'], ...rail },
    { kind: 'reversal', keys: ['up', 'up', 'down'], ...rail },
    // Change the destination while Explorar opens: Para ver must win.
    { setup: ['up'], pause: 1200 },
    { kind: 'redirect', keys: ['select', 'left', 'down', 'select'], ...page },
    { kind: 'back', key: 'back', ...page },
  ],
  // Changes her mind while a page opens: Explorar, then Para ver. Back returns
  // to Explorar. Never from Início: when its page is late, the last OK lands
  // on Continuar assistindo and plays it.
  'menu-redirect': [
    ...toHome,
    ...Array.from({ length: 3 }, (): Step[] => [
      { setup: ['left', 'down'], pause: 1500 },
      { kind: 'redirect', keys: ['select', 'left', 'down', 'select'], ...page },
      { kind: 'back', key: 'back', ...page },
      { setup: ['left', 'up'], pause: 1500 },
      { setup: ['select'], pause: 5000 },
    ]).flat(),
  ],
  'search-empty': [
    ...toPage(4),
    // Q X Z: no title. Then Limpar.
    ...moves(['down', 'down', 'right', 'right', 'right', 'right']),
    type,
    ...moves(['down', 'right']),
    type,
    ...moves(['down', 'left', 'left', 'left', 'left']),
    type,
    ...moves(['down', 'down', 'right', 'right']),
    { ...type, kind: 'clear' },
  ],
  search: [
    ...toPage(4),
    // M A T R I X, then Apagar twice, Limpar, a result and back.
    ...moves(['down', 'down']),
    type,
    ...moves(['up', 'up']),
    type,
    ...moves(['down', 'down', 'down', 'right']),
    type,
    ...moves(['up', 'right', 'right', 'right', 'right']),
    type,
    ...moves(['up', 'left', 'left', 'left']),
    type,
    ...moves(['down', 'down', 'right', 'right', 'right']),
    type,
    ...moves(['down', 'down', 'down', 'left']),
    { ...type, kind: 'erase' },
    { ...type, kind: 'erase' },
    ...moves(['right']),
    { ...type, kind: 'clear' },
    { kind: 'to-results', key: 'right', response: 'results', ready: 'results' },
    { kind: 'open-title', key: 'select', ...page },
    { kind: 'back', key: 'back', ...searchReturn },
  ],
  'search-rapid': [
    ...toPage(4),
    // A B C, C D E, E D C and C B A, the keys 150 ms apart: the results that
    // stay must be those of the whole query.
    ...(['right', 'right', 'left', 'left'] as const).map((side) => ({
      kind: 'rapid-type',
      keys: ['select', side, 'select', side, 'select'] as KeyName[],
      response: 'query',
      ready: 'results',
      window: 5000,
    })),
  ],
  // A A A A, Apagar four times, Limpar, then three visits to a result.
  'search-results': [
    ...toPage(4),
    { setup: ['select', 'select', 'select', 'select'], pause: 900 },
    { setup: ['down', 'down', 'down', 'down', 'down', 'down', 'right'] },
    ...Array.from({ length: 4 }, () => ({ ...type, kind: 'erase' })),
    { setup: ['select', 'left', 'up', 'select'], pause: 1500 },
    { setup: ['down', 'right', 'right'] },
    { ...type, kind: 'clear' },
    ...Array.from({ length: 3 }, (): Step[] => [
      {
        kind: 'to-results',
        key: 'right',
        response: 'results',
        ready: 'results',
      },
      { kind: 'open-title', key: 'select', ...page },
      { kind: 'back', key: 'back', ...searchReturn },
      { setup: ['left'] },
    ]).flat(),
  ],
  // OK over the stars would change a rating: each route goes past them to the
  // open section, whose right arrow comes back to the tabs, before any OK.
  'title-film': [
    ...toPage(1),
    ...titleOpen('open-film'),
    { setup: ['right'] },
    ...titleOpen('open-film'),
    { setup: ['left'] },
    { kind: 'open-film', key: 'select', ...page },
    ...taps('button-move', 'down', 3),
    { kind: 'button-move', key: 'right' },
    ...['right', 'right', 'left', 'left'].flatMap((key): Step[] => [
      {
        kind: 'tab-focus',
        key: key as KeyName,
        window: 2500,
        response: 'tabs',
        ready: 'tabs',
      },
      {
        kind: 'tab-open',
        key: 'select',
        window: 3500,
        response: 'tabs',
        ready: 'section',
      },
    ]),
    {
      kind: 'tab-reversal',
      keys: ['right', 'right', 'left'],
      window: 2500,
      response: 'tabs',
      ready: 'tabs',
    },
    { kind: 'back', key: 'back', ...page },
  ],
  'title-series': [
    ...toPage(1),
    { setup: ['right', 'right', 'right'] },
    { kind: 'open-series', key: 'select', ...page },
    { kind: 'back', key: 'back', ...page },
    { kind: 'open-series', key: 'select', ...page },
    { kind: 'back', key: 'back', ...page },
    { kind: 'open-series', key: 'select', ...page },
    ...taps('button-move', 'down', 4),
    { kind: 'back', key: 'back', ...page },
  ],
  lists: [
    ...toPage(1),
    { shell: MEMORY, pause: 500 },
    ...taps('grid-move', 'right', 3),
    ...taps('grid-move', 'left', 3),
    // Five rows, the fifth arrow on Mais resultados, and back to the first.
    ...taps('scroll-down', 'down', 5),
    ...taps('scroll-up', 'up', 5),
    { kind: 'rapid', keys: ['down', 'down', 'down'], window: 2500 },
    { kind: 'open-title', key: 'select', ...page },
    { kind: 'return', key: 'back', ...page },
    { kind: 'rapid', keys: ['up', 'up', 'up'], window: 2500 },
    { kind: 'hold-down', hold: 'down', ms: 3000, window: 2500 },
    { kind: 'more', key: 'select', ...page },
    { kind: 'hold-down', hold: 'down', ms: 3000, window: 2500 },
    { kind: 'hold-up', hold: 'up', ms: 3000, window: 2500 },
    { shell: MEMORY, pause: 500 },
  ],
  settings: [
    ...toPage(5),
    { setup: Array<KeyName>(8).fill('down'), pause: 900 },
    { setup: ['select'], pause: 3000 },
    { kind: 'settings-move', key: 'down' },
    { kind: 'open-setting', key: 'select', ...page },
    ...taps('settings-move', 'down', 4),
    // 720p, then 1080p again, five times: it ends as it began.
    ...Array.from({ length: 5 }, (): Step[] => [
      { kind: 'choose', key: 'select', window: 2500 },
      { kind: 'settings-move', key: 'up' },
      { kind: 'choose', key: 'select', window: 2500 },
      { kind: 'settings-move', key: 'down' },
    ]).flat(),
    // Persisted: choose 720p, leave, come back, then restore 1080p.
    { kind: 'choose', key: 'select', window: 2500 },
    { kind: 'back', key: 'back', ...page },
    { kind: 'open-setting', key: 'select', ...page },
    { setup: ['down', 'down', 'down'], pause: 900 },
    { kind: 'choose', key: 'select', window: 2500 },
  ],
  // Only the profile in use is entered: the others are people's own.
  profile: [
    ...toPicker,
    ...taps('picker-move', 'right', 3),
    ...taps('picker-move', 'left', 3),
    { kind: 'picker-rapid', keys: ['right', 'right', 'left'] },
    { setup: ['left'] },
    {
      kind: 'enter-profile',
      key: 'select',
      window: 9000,
      response: 'home',
      ready: 'home',
    },
    { kind: 'open-menu', key: 'left', window: 3000, ...rail },
    { kind: 'menu-step', key: 'up', ...rail },
    ...Array.from({ length: 3 }, (): Step[] => [
      { kind: 'switcher', key: 'select', window: 2500 },
      ...taps('switcher-move', 'right', 2),
      ...taps('switcher-move', 'left', 2),
      { kind: 'keep-profile', key: 'select', window: 2500 },
    ]).flat(),
    { setup: Array<KeyName>(6).fill('down'), pause: 700 },
    { kind: 'open-you', key: 'select', ...page },
    { setup: Array<KeyName>(8).fill('down'), pause: 900 },
    { kind: 'open-settings', key: 'select', ...page },
    { setup: ['down', 'down'], pause: 900 },
    { kind: 'open-account', key: 'select', ...page },
    { kind: 'back', key: 'back', ...page },
  ],
  sessions: [
    ...toPage(3),
    ...taps('session-move', 'down', 4),
    ...taps('session-move', 'up', 4),
    ...Array.from({ length: 3 }, (): Step[] => [
      { setup: ['down'] },
      { kind: 'open-session', key: 'select', ...page },
      { kind: 'back', key: 'back', ...page },
    ]).flat(),
  ],
  // The controls hide by themselves after
  // 5 s, and Back on a paused film leaves the player: tv-routes.test.ts
  // walks both routes against those rules.
  'player-controls': Array.from({ length: 5 }, (): Step[] => [
    { kind: 'show', key: 'select', ...toggle },
    // The button can change over a second after the key.
    { kind: 'pause', key: 'select', ...toggle, window: 2500 },
    { kind: 'resume', key: 'select', ...toggle, window: 2500 },
    { kind: 'hide', key: 'back', response: '!toggle', ready: 'toggle' },
  ]).flat(),
  'player-seek': [
    { setup: ['select', 'select'], pause: 1500 },
    // Paused, the controls go away; the first arrow brings the bar.
    { shell: 'true', pause: 6000 },
    ...taps('seek', 'right', 5, seek),
    ...taps('seek', 'left', 5, seek),
    { kind: 'seek-rapid', keys: ['right', 'right', 'right'], ...seek },
    { kind: 'seek-rapid', keys: ['left', 'left', 'left'], ...seek },
    { kind: 'seek-rapid', keys: ['right', 'right', 'left'], ...seek },
    { kind: 'seek-hold', hold: 'right', ms: 1500, ...seek },
    { kind: 'seek-hold', hold: 'left', ms: 1500, ...seek },
    // Let the controls go, then show them and play. They hide by themselves:
    // a Back here would leave the player if one key came late.
    { shell: 'true', pause: 6000 },
    { setup: ['select', 'select'], pause: 1500 },
    { shell: 'true', pause: 5000 },
  ],
}
