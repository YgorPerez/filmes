// The Fire Stick routes of the #4418 batch, one per Finder flow on TV: what
// `tv-latency-run.ts screen-record <flow>` presses. Each fits in one
// recording (the recorder stops at 180 s). The procedure and what each
// trial counts as its visible outcome are in
// docs/research/2026-12-28-tv-firestick-flows-baseline.md.
import type { KeyName, Step } from './tv-screen.ts'

const APP = 'cloud.temestudo.finder.debug'
const ACTIVITY = `${APP}/cloud.temestudo.finder.MainActivity`

/** From a stopped app to Início with the first card focused. Fire OS can
 * pause the app right after a launch from adb; the quick menu over it and a
 * second start bring it back (#4409). Not measured. */
const toPicker: Step[] = [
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
  { kind: 'first-home', key: 'left', response: 'rail', ready: 'rail' },
  { setup: ['right', 'home'], pause: 4000 },
  {
    kind: 'warm',
    exec: `am start -n ${ACTIVITY}`,
    window: 4000,
    response: 'home',
    ready: 'home',
  },
  { kind: 'first-warm', key: 'left', response: 'rail', ready: 'rail' },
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

export const ROUTES: Record<string, Step[]> = {
  launch: [...launchCycle, ...launchCycle, ...launchCycle],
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
    { kind: 'back', key: 'back', ...page },
  ],
  title: [
    ...toPage(1),
    ...titleOpen('open-film'),
    { setup: ['right'] },
    ...titleOpen('open-film'),
    { setup: ['left'] },
    { kind: 'open-film', key: 'select', ...page },
    ...taps('button-move', 'down', 3),
    ...taps('tab', 'right', 1, { window: 2500 }),
    ...taps('tab', 'left', 1, { window: 2500 }),
    ...taps('tab', 'right', 1, { window: 2500 }),
    ...taps('tab', 'left', 1, { window: 2500 }),
    { kind: 'tab-reversal', keys: ['right', 'left'], window: 2500 },
    { kind: 'tab-reversal', keys: ['right', 'left'], window: 2500 },
    { kind: 'back', key: 'back', ...page },
    { setup: ['right', 'right', 'right'] },
    { kind: 'open-series', key: 'select', ...page },
    ...taps('button-move', 'down', 4),
    ...taps('tab', 'right', 2, { window: 2500 }),
    ...taps('tab', 'left', 2, { window: 2500 }),
    { kind: 'back', key: 'back', ...page },
  ],
  lists: [
    ...toPage(1),
    ...taps('scroll-down', 'down', 10, { window: 1500 }),
    ...taps('grid-move', 'right', 3),
    ...taps('grid-move', 'left', 3),
    { kind: 'rapid', keys: ['down', 'down', 'down'] },
    { kind: 'hold-down', hold: 'down', ms: 3000, window: 2500 },
    { kind: 'return', key: 'select', ...page },
    { kind: 'back', key: 'back', ...page },
    ...taps('scroll-up', 'up', 10, { window: 1500 }),
    { kind: 'hold-up', hold: 'up', ms: 3000, window: 2500 },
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
    { setup: ['down', 'down', 'down', 'down'], pause: 900 },
    { kind: 'choose', key: 'select', window: 2500 },
  ],
  profile: [
    ...toPicker,
    ...Array.from({ length: 2 }, (): Step[] => [
      ...taps('picker-move', 'right', 3),
      ...taps('picker-move', 'left', 3),
    ]).flat(),
    ...Array.from({ length: 3 }, (): Step[] => [
      {
        kind: 'enter-profile',
        key: 'select',
        window: 9000,
        response: 'home',
        ready: 'home',
      },
      { kind: 'open-menu', key: 'left', ...rail },
      { kind: 'menu-step', key: 'up', ...rail },
      { kind: 'switch', key: 'select', window: 3500 },
    ]).flat(),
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
}
