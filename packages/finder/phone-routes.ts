// The phone routes of the #4418 batch, one per Finder flow: what
// `phone-latency-run.ts screen-record <flow>` touches. Each fits in one
// recording, starts from a stopped app and names its targets by what the
// screen says, which a rehearsal turns into places. None votes, creates or
// deletes a Sessão, enters another profile or leaves this one.
import { MAIN, frontGuard, profileGuard } from './phone-latency.ts'
import {
  isPoint,
  listScreen,
  phoneScreenPlan,
  windowFor,
  type Act,
  type Find,
  type PhoneStep,
  type Point,
} from './phone-screen.ts'
import { PLAYBACK_LABELS } from './settings.ts'

type Route = {
  steps: (app: string) => PhoneStep[]
  /** The activity whose frames count, when it is not the main one. */
  activity?: string
}

const BACK: Act = { key: 4 }
const tap = (target: Find | Point): Act => ({ tap: target })
const words = (text: string, more: { nth?: number; under?: number } = {}) =>
  tap({ words: text, ...more })
const times = <T>(count: number, make: (at: number) => T[]) =>
  Array.from({ length: count }, (_, at) => make(at)).flat()

const coldStart = (app: string): PhoneStep[] => [
  { shell: `am force-stop ${app}; input keyevent HOME`, pause: 1500 },
  { shell: `am start -n ${app}/${MAIN}`, pause: 7000 },
]
/** From a stopped app to Início, its shelves in place. Not measured. */
const toHome = (app: string): PhoneStep[] => [
  ...coldStart(app),
  { guard: 'profile', pause: 1000 },
]
/** A tab starts over when it is tapped while lit (#3686). */
const toTab = (name: string): PhoneStep => ({ do: [words(name)], pause: 3500 })
/** What one turn of a mouse's wheel moves a page on the Redmi. */
const WHEEL_PX = 176
/** The page moved by a wheel, about `dy` px. It stops in the same place every
 * time; after a finger, even one held still, the page went on by 0 to 500 px,
 * and the rehearsed places were off. */
const scroll = (dy: number): PhoneStep => ({
  shell: `for i in $(seq ${Math.round(Math.abs(dy) / WHEEL_PX)}); do input mouse scroll 540 1500 --axis VSCROLL,${dy < 0 ? -1 : 1}; done`,
  pause: 1500,
})
const memory = (app: string): PhoneStep => ({
  shell: `dumpsys meminfo ${app} | grep -E "TOTAL PSS|Native Heap:|Graphics:"`,
  pause: 500,
})

/** From a stopped app to Entrar, on an install nobody is signed in on. */
const toLogin = (app: string): PhoneStep[] => [
  { shell: `am force-stop ${app}; input keyevent HOME`, pause: 1500 },
  { shell: `am start -n ${app}/${MAIN}`, pause: 5000 },
  // Only Entrar has it before anyone is in: with a profile open, the run ends.
  { guard: { words: 'Sobre o Finder' }, pause: 1000 },
]
const page = { response: 'top', ready: 'page', window: 2500 } as const
const motion = { response: 'page', ready: 'page', answer: 'change' } as const
/** A throw of the page: about half a screen in 100 ms. */
const fling = (kind: string, dy: number): PhoneStep => ({
  kind,
  do: [{ drag: { x: 540, y: dy < 0 ? 1700 : 700 }, by: [0, dy], ms: 100 }],
  ...motion,
  window: 2500,
})

/** A card of Explorar's grid, under its search and chips. */
const CARD: Find = { tall: 300, under: 400 }
const openCard = (kind: string, card: Find = CARD): PhoneStep[] => [
  { kind, do: [tap(card)], ...page },
  { kind: 'return', do: [BACK], ...page },
]
/** The same, telling where it was opened from. */
const opened = (from: string, card: Find): PhoneStep[] => [
  { kind: `open-${from}`, do: [tap(card)], ...page },
  { kind: `back-${from}`, do: [BACK], ...page },
]

const KEYCODE_A = 29
/** Explorar keeps its kinds on the phone from one opening to the next: a
 * route leaves none on, taking one from wanted to avoided to off. */
const clearKind = (name: string): PhoneStep[] => [
  { do: [BACK], pause: 2500 },
  { do: [words(name)], pause: 2000 },
  { do: [words(name)], pause: 2000 },
]
const DELETE: Act = { key: 67 }
const ENTER: Act = { key: 66 }
const letters = (text: string): Act[] =>
  text
    .split('')
    .map((letter) => ({ key: KEYCODE_A + letter.charCodeAt(0) - 97 }))
const typed = { response: 'field', ready: 'results' } as const
const typeOne = (text: string): PhoneStep[] =>
  letters(text).map((each) => ({ kind: 'type', do: [each], ...typed }))
const FIELD: Find = { words: 'Buscar no Catálogo' }

const TABS = ['Explorar', 'Sessões', 'Amigos', 'Você', 'Início']
const tab = (name: string, kind = 'tab'): PhoneStep => ({
  kind,
  do: [words(name)],
  response: 'tabs',
  ready: 'page',
  window: 2000,
})
const TITLE_TAB = { response: 'page', ready: 'page', window: 2000 } as const

const AUTOPLAY = words(PLAYBACK_LABELS.autoplay)
/** A change that is not saved sends the app back to Ajustes by itself, so
 * each touch looks first at where it lands. */
const toggle: PhoneStep[] = [
  { guard: { words: PLAYBACK_LABELS.autoplay }, pause: 1000 },
  { kind: 'toggle', do: [AUTOPLAY], response: 'middle', ready: 'page' },
]

/** The player on its side, 2400 x 1080: its controls sit where the native
 * view centres them (PlayerControls.kt), 84 dp of play between two of 60. */
const PLAY: Point = { x: 1200, y: 540 }
const AHEAD: Point = { x: 1497, y: 540 }
const BEHIND: Point = { x: 903, y: 540 }
const PICTURE: Point = { x: 1200, y: 230 }
/** The play button of the test film's page, upright. */
const START: Point = { x: 540, y: 1606 }

/** How `phoneRoute` cuts and paces the `pages` route. */
export type RouteChoice = {
  /** The kinds to measure; all of them without it. */
  kinds?: readonly string[] | undefined
  /** From one measured command to the next, in ms; about 3200 without it. */
  pause?: number | undefined
  /** Who to answer when the app asks who is watching at a cold start, as the
   * lab app does, which has no Conta to say who holds the phone. */
  asks?: string | undefined
  /** How far down Início the second shelf is, in px. */
  scroll?: number | undefined
}

/** What each page of the `pages` route has on the screen, in a dump. */
const SHOWS = {
  'open-shelf': /resource-id="title-header"/,
  'back-shelf': /resource-id="poster\/1\//,
  'open-list': /resource-id="title-header"/,
  'back-list': /(text|content-desc)="Buscar no Catálogo"/,
  // Told apart by their way back: Você, Ajustes and Reprodução show each
  // other's names.
  'open-settings': /content-desc="Voltar para Você"/,
  'back-settings':
    /^(?![^]*content-desc="Voltar para Você")[^]*(text|content-desc)="Ajustes"/,
  'open-playback': /content-desc="Voltar para Ajustes"/,
  'back-playback': /content-desc="Voltar para Você"/,
}
export type PageKind = keyof typeof SHOWS
/** The kinds of command of the `pages` route. */
export const PAGE_KINDS = Object.keys(SHOWS) as PageKind[]
export const PAGE_SHOWS: Record<string, RegExp> = SHOWS
/** The page a command of the `pages` route opens or leaves. */
const pageOf = (kind: string) => kind.replace(/^(open|back)-/, '')

/** The `pages` route in parts. A part with `pages` can be left out: the next
 * one starts from the tab bar. */
const pageParts = (
  app: string,
  { asks, scroll: down = 1760 }: RouteChoice = {},
): { pages?: string[]; steps: PhoneStep[] }[] => [
  {
    steps: asks
      ? [
          ...coldStart(app),
          { guard: { words: asks }, pause: 300 },
          { do: [words(asks)], pause: 6000 },
          { guard: 'profile', pause: 1000 },
        ]
      : toHome(app),
  },
  {
    pages: ['shelf'],
    steps: [
      // Further than the shelves route: the card "Para começar", which a new
      // account has, pushes the second shelf down.
      scroll(-down),
      ...times(4, () => opened('shelf', { id: 'poster/1/' })),
    ],
  },
  {
    pages: ['list'],
    steps: [toTab('Explorar'), ...times(4, () => opened('list', CARD))],
  },
  {
    pages: ['settings', 'playback'],
    steps: [
      toTab('Você'),
      // Ajustes ends Você, two screens down.
      scroll(-1100),
      scroll(-1100),
      ...times(3, (): PhoneStep[] => [
        { kind: 'open-settings', do: [words('Ajustes')], ...page },
        { kind: 'open-playback', do: [words('Reprodução')], ...page },
        { kind: 'back-playback', do: [BACK], ...page },
        { kind: 'back-settings', do: [BACK], ...page },
      ]),
    ],
  },
  { steps: [memory(app)] },
]

export const PHONE_ROUTES: Record<string, Route> = {
  shelves: {
    steps: (app) => [
      ...toHome(app),
      // Past the hero, to the shelves.
      scroll(-1100),
      ...times(5, (): PhoneStep[] => [
        {
          kind: 'row-drag',
          do: [
            { drag: { id: 'poster/1/' }, by: [-400, 0], ms: 250, rest: true },
          ],
          ...motion,
        },
        {
          kind: 'row-drag',
          do: [
            { drag: { id: 'poster/1/' }, by: [400, 0], ms: 250, rest: true },
          ],
          ...motion,
        },
      ]),
      ...times(5, () => openCard('open-title', { id: 'poster/1/' })),
      ...times(4, (at) => [
        fling('page-fling', -900),
        fling(at % 2 ? 'page-fling' : 'page-reversal', 900),
      ]),
      ...times(2, (): PhoneStep[] => [
        {
          kind: 'row-fling',
          do: [{ drag: { x: 900, y: 1300 }, by: [-700, 0], ms: 100 }],
          ...motion,
        },
        {
          kind: 'row-fling',
          do: [{ drag: { x: 200, y: 1300 }, by: [700, 0], ms: 100 }],
          ...motion,
        },
      ]),
    ],
  },
  // The kinds of page that open over another, and Back (#4871). A Sessão and
  // Conta are not among them: the test account has no Sessão, and only the
  // profile of the account's owner has Conta.
  pages: { steps: (app) => pageParts(app).flatMap((part) => part.steps) },
  // Signed out (#5054): Sobre o Finder names itself, and Back is Entrar.
  about: {
    steps: (app) => [
      ...toLogin(app),
      ...times(10, (): PhoneStep[] => [
        { kind: 'open-about', do: [words('Sobre o Finder')], ...page },
        { kind: 'back-login', do: [BACK], ...page },
      ]),
    ],
  },
  menu: {
    steps: (app) => [
      ...toHome(app),
      ...times(3, () => TABS.map((name) => tab(name))),
      // The second tab is asked for while the first page is on its way.
      ...times(5, (): PhoneStep[] => [
        {
          kind: 'redirect',
          do: [words('Explorar'), words('Sessões')],
          every: 120,
          response: 'tabs',
          ready: 'page',
          window: 2000,
        },
        tab('Início', 'tab'),
      ]),
      ...times(3, (): PhoneStep[] => [
        { do: [words('Explorar')], pause: 2000 },
        {
          kind: 'back-home',
          do: [BACK],
          response: 'tabs',
          ready: 'page',
          window: 2000,
        },
      ]),
    ],
  },
  search: {
    steps: (app) => [
      ...toHome(app),
      toTab('Explorar'),
      { kind: 'field', do: [tap(FIELD)], response: 'app', ready: 'app' },
      ...typeOne('matrix'),
      ...times(3, (): PhoneStep[] => [
        { kind: 'erase', do: [DELETE], ...typed },
      ]),
      { do: times(3, () => [DELETE]), pause: 700 },
      {
        kind: 'type-quick',
        do: letters('matrix'),
        every: 120,
        ...typed,
        window: 4000,
      },
      // Enter closes the keyboard: open, it would take the title's first Back.
      { do: [ENTER], pause: 1500 },
      ...times(3, () => openCard('open-result', { tall: 300, under: 300 })),
      { do: [tap(FIELD)], pause: 1500 },
      { do: times(6, () => [DELETE]), pause: 400 },
      // Nothing has this name.
      {
        kind: 'type-empty',
        do: letters('qxzkw'),
        every: 120,
        ...typed,
        window: 4000,
      },
      {
        kind: 'clear-quick',
        do: times(5, () => [DELETE]),
        every: 120,
        ...typed,
        window: 4000,
      },
      ...typeOne('duna'),
    ],
  },
  'title-film': {
    steps: (app) => [
      ...toHome(app),
      toTab('Explorar'),
      { do: [words('Filmes')], pause: 3500 },
      ...times(5, () => openCard('open-film')),
      { do: [tap(CARD)], pause: 3500 },
      // The page moved so the tabs are in sight.
      scroll(-1000),
      ...times(3, (): PhoneStep[] =>
        ['Elenco', 'Parecidos', 'Sobre'].map((name) => ({
          kind: 'title-tab',
          do: [words(name)],
          ...TITLE_TAB,
        })),
      ),
      ...times(4, (at): PhoneStep[] => [
        {
          kind: 'tab-reversal',
          do:
            at % 2
              ? [words('Parecidos'), words('Sobre')]
              : [words('Sobre'), words('Elenco')],
          every: 120,
          ...TITLE_TAB,
        },
      ]),
      ...clearKind('Filmes'),
    ],
  },
  'title-series': {
    steps: (app) => [
      ...toHome(app),
      toTab('Explorar'),
      { do: [words('Séries')], pause: 3500 },
      ...times(5, () => openCard('open-series')),
      { do: [tap(CARD)], pause: 3500 },
      scroll(-1000),
      ...times(3, (): PhoneStep[] =>
        ['Sobre', 'Elenco', 'Episódios'].map((name) => ({
          kind: 'title-tab',
          do: [words(name)],
          ...TITLE_TAB,
        })),
      ),
      ...clearKind('Séries'),
    ],
  },
  lists: {
    steps: (app) => [
      ...toHome(app),
      toTab('Explorar'),
      memory(app),
      ...times(5, () => [
        {
          kind: 'drag',
          do: [
            { drag: { x: 540, y: 1700 }, by: [0, -800], ms: 300, rest: true },
          ],
          ...motion,
        } as PhoneStep,
      ]),
      // From the top again, to a depth the rehearsal knows.
      toTab('Explorar'),
      scroll(-2640),
      ...times(4, () => openCard('open-title')),
      ...times(5, () => [
        {
          kind: 'drag',
          do: [{ drag: { x: 540, y: 800 }, by: [0, 800], ms: 300, rest: true }],
          ...motion,
        } as PhoneStep,
      ]),
      ...times(8, () => [fling('fling-down', -1000)]),
      memory(app),
      ...times(3, () => [
        fling('fling-reversal', 1000),
        fling('fling-down', -1000),
      ]),
      ...times(8, () => [fling('fling-up', 1000)]),
      memory(app),
    ],
  },
  settings: {
    steps: (app) => [
      ...toHome(app),
      toTab('Você'),
      // Ajustes ends Você, two screens down.
      scroll(-1100),
      scroll(-1100),
      { kind: 'open-settings', do: [words('Ajustes')], ...page },
      { kind: 'open-playback', do: [words('Reprodução')], ...page },
      // To Episódios, the last group.
      scroll(-1100),
      scroll(-1100),
      scroll(-1100),
      ...times(10, () => toggle),
      // Persisted: change it, leave, come back, look and put it back.
      ...toggle,
      { guard: { words: PLAYBACK_LABELS.autoplay }, pause: 1000 },
      { kind: 'back', do: [BACK], ...page },
      { guard: { words: 'Reprodução' }, pause: 1000 },
      { kind: 'open-playback', do: [words('Reprodução')], ...page },
      scroll(-1100),
      scroll(-1100),
      scroll(-1100),
      ...toggle,
      { guard: { words: PLAYBACK_LABELS.autoplay }, pause: 1000 },
      { kind: 'back', do: [BACK], ...page },
      { guard: { words: 'Este aparelho' }, pause: 1000 },
      ...times(4, (): PhoneStep[] => [
        { kind: 'open-device', do: [words('Este aparelho')], ...page },
        { kind: 'back', do: [BACK], ...page },
      ]),
    ],
  },
  account: {
    steps: (app) => [
      ...toHome(app),
      ...times(5, (): PhoneStep[] => [
        { ...tab('Você', 'open-you'), window: 2500 } as PhoneStep,
        // Ajustes ends Você, two screens down.
        scroll(-1100),
        scroll(-1100),
        { kind: 'open-settings', do: [words('Ajustes')], ...page },
        { kind: 'open-account', do: [words('Conta')], ...page },
        { kind: 'back', do: [BACK], ...page },
        { kind: 'back', do: [BACK], ...page },
        { do: [words('Início')], pause: 1500 },
      ]),
    ],
  },
  sessions: {
    steps: (app) => [
      ...toHome(app),
      ...times(5, (): PhoneStep[] => [
        { ...tab('Sessões', 'open-list'), window: 2500 } as PhoneStep,
        { do: [words('Início')], pause: 1500 },
      ]),
      toTab('Sessões'),
      ...times(5, () => openCard('open-session', { tall: 200, under: 450 })),
      ...times(4, () => [
        {
          kind: 'drag',
          do: [
            { drag: { x: 540, y: 1700 }, by: [0, -700], ms: 300, rest: true },
          ],
          ...motion,
        } as PhoneStep,
        {
          kind: 'drag',
          do: [{ drag: { x: 540, y: 900 }, by: [0, 700], ms: 300, rest: true }],
          ...motion,
        } as PhoneStep,
      ]),
      ...times(3, () => [fling('fling-down', -1000), fling('fling-up', 1000)]),
    ],
  },
  // From a film nobody in the profile has started, whose progress is taken out
  // of Continuar assistindo afterwards.
  player: {
    activity: 'ViewingActivity',
    steps: (app) => [
      ...toHome(app),
      toTab('Explorar'),
      { do: [tap(FIELD)], pause: 1500 },
      { do: letters('matrix'), pause: 3000 },
      { do: [ENTER], pause: 1500 },
      { do: [tap(CARD)], pause: 3500 },
      // Only this film's page. Its button says Assistir the first time and
      // Continuar de … after that, in the same place.
      { guard: { words: 'The Matrix' }, pause: 100 },
      { guard: { play: START }, pause: 1000 },
      { do: [tap(START)], pause: 25_000 },
      // Over a moving picture: its first change may be the film's own, so it is
      // no answer to count.
      {
        kind: 'show-over-film',
        do: [tap(PICTURE)],
        response: 'player-play',
        ready: 'player',
        answer: 'change',
      },
      ...times(5, (): PhoneStep[] => [
        {
          kind: 'pause',
          do: [tap(PLAY)],
          response: 'player-play',
          ready: 'player',
        },
        // Playing again moves the picture: its first change is the answer.
        {
          kind: 'resume',
          do: [tap(PLAY)],
          response: 'player-play',
          ready: 'player',
          answer: 'change',
        },
      ]),
      {
        kind: 'pause',
        do: [tap(PLAY)],
        response: 'player-play',
        ready: 'player',
      },
      ...times(5, (): PhoneStep[] => [
        {
          kind: 'hide',
          do: [tap(PICTURE)],
          response: 'player-play',
          ready: 'player',
        },
        {
          kind: 'show',
          do: [tap(PICTURE)],
          response: 'player-play',
          ready: 'player',
        },
      ]),
      ...times(5, (): PhoneStep[] => [
        {
          kind: 'seek',
          do: [tap(AHEAD)],
          response: 'player-bar',
          ready: 'player',
          answer: 'change',
          window: 3000,
        },
        {
          kind: 'seek',
          do: [tap(BEHIND)],
          response: 'player-bar',
          ready: 'player',
          answer: 'change',
          window: 3000,
        },
      ]),
      { do: [BACK], pause: 2000 },
    ],
  },
}

/** How many rehearsed places a step takes. */
const placesIn = (step: PhoneStep) => {
  if ('guard' in step)
    return step.guard !== 'profile' && 'words' in step.guard ? 1 : 0
  return 'do' in step
    ? step.do.filter((act) => {
        const target = 'tap' in act ? act.tap : 'drag' in act && act.drag
        return target && !isPoint(target)
      }).length
    : 0
}

/** Less would leave a trial no time to answer and come to rest. */
export const MIN_PAUSE_MS = 1000

/** A route as chosen, with its share of `places`, those a rehearsal of the
 * whole route found. Only `pages` takes a choice. A page on the way to one
 * asked for, and the other half of an opening and its return, are walked at
 * the same pace and not measured. `end`: what the page it ends on shows. */
export function phoneRoute(
  flow: string,
  app: string,
  choice: RouteChoice = {},
  places: readonly Point[] = [],
): {
  steps: PhoneStep[]
  points: Point[]
  activity?: string | undefined
  end?: RegExp | undefined
} {
  const route = PHONE_ROUTES[flow]
  if (!route)
    throw new Error(`no route ${flow}: ${Object.keys(PHONE_ROUTES).join(', ')}`)
  const { kinds = PAGE_KINDS, pause } = choice
  if (flow !== 'pages') {
    if (Object.values(choice).some((each) => each !== undefined))
      throw new Error(`only the pages route takes a choice, not ${flow}`)
    return {
      steps: route.steps(app),
      points: [...places],
      activity: route.activity,
    }
  }
  const unknown = kinds.filter((kind) => !Object.hasOwn(PAGE_SHOWS, kind))
  if (unknown.length || !kinds.length)
    throw new Error(
      `no kind ${unknown.join(', ')} in pages: ${PAGE_KINDS.join(', ')}`,
    )
  if (pause !== undefined && !(pause >= MIN_PAUSE_MS && pause < Infinity))
    throw new Error(`the pause is at least ${MIN_PAUSE_MS} ms`)
  if (
    choice.scroll !== undefined &&
    !(choice.scroll >= 0 && choice.scroll < Infinity)
  )
    throw new Error('the scroll is a distance in px')

  const visited = new Set(kinds.map(pageOf))
  // Reprodução opens from Ajustes.
  if (visited.has('playback')) visited.add('settings')
  const parts = pageParts(app, choice)
  const wanted = parts
    .flatMap((part) => part.steps)
    .reduce((sum, step) => sum + placesIn(step), 0)
  if (places.length && places.length !== wanted)
    throw new Error(
      `rehearse the route again: ${places.length} places for ${wanted} targets`,
    )
  const steps: PhoneStep[] = []
  const points: Point[] = []
  let next = 0
  let last = ''
  for (const part of parts) {
    const inRoute = !part.pages || part.pages.some((each) => visited.has(each))
    for (const step of part.steps) {
      const own = places.slice(next, (next += placesIn(step)))
      if (!inRoute || ('kind' in step && !visited.has(pageOf(step.kind))))
        continue
      points.push(...own)
      if (!('kind' in step)) {
        steps.push(step)
        continue
      }
      last = step.kind
      if (!kinds.includes(step.kind))
        steps.push({ do: step.do, pause: pause ?? 3000 })
      else
        steps.push(
          pause === undefined ? step : { ...step, window: windowFor(pause) },
        )
    }
  }
  return { steps, points, end: PAGE_SHOWS[last] }
}

// Unlike lists, page replacement needs live targets even during recording.
// Compare like endpoints: the footer and visible cards after Back on each page.
function walkLists(
  app: string,
  io: {
    run: (steps: PhoneStep[]) => string
    dump: (title?: boolean) => string
  },
) {
  const screen = () => listScreen(io.dump(), app)
  const bottom = () => {
    for (let batch = 0; batch <= 3; batch++) {
      const grid = screen().grid()
      if (grid) return grid
      if (batch < 3) io.run([scroll(-16 * WHEEL_PX)])
    }
    throw new Error('list footer beyond wheel limit')
  }
  io.run(coldStart(app))
  io.run([{ do: [tap(screen().explore())], pause: 3500 }])
  const seen = new Set<string>()
  for (let pageNumber = 1; pageNumber <= 3; pageNumber++) {
    const grid = bottom()
    for (const card of grid.cards) {
      if (seen.has(card.key))
        throw new Error('list page repeated or overlapped')
      seen.add(card.key)
    }
    io.run([{ kind: 'open-title', do: [tap(grid.cards[0]!.point)], ...page }])
    listScreen(io.dump(true), app).title()
    io.run([{ kind: 'return', do: [BACK], ...page, response: 'grid' }])
    const returned = screen().grid()
    if (JSON.stringify(returned) !== JSON.stringify(grid))
      throw new Error('list cards or position changed on return')
    const sample = io.run([memory(app)])
    for (const field of ['TOTAL PSS', 'Native Heap', 'Graphics'])
      if (!new RegExp(field + ':\\s*\\d+').test(sample))
        throw new Error('incomplete list memory reading')
    if (pageNumber < 3) {
      // Recheck the footer after the memory reading, immediately before tapping.
      const ready = screen().grid()
      if (!ready || JSON.stringify(ready) !== JSON.stringify(grid))
        throw new Error('list moved before paging')
      io.run([
        {
          kind: 'more',
          do: [tap(ready.more)],
          response: 'grid',
          ready: 'grid',
          window: 3500,
        },
      ])
    }
  }
}

/** Run one guarded segment at a time. No XML or profile goes into the log. */
export function listsMore(
  app: string,
  name: string | undefined,
  shell: (command: string, input?: string) => string,
  readScreen: string,
  play: string,
) {
  let pid = ''
  let index = 0
  let log = ''
  const check = () => {
    const current = shell(`pidof ${app}`).trim()
    if (!/^\d+$/.test(current) || (pid && pid !== current))
      throw new Error('list process changed')
    pid = current
  }
  const profilePattern = new RegExp(profileGuard(app, name).pattern)

  walkLists(app, {
    dump(title) {
      const xml = shell(readScreen)
      if (!title && !profilePattern.test(xml))
        throw new Error('list profile mismatch')
      return xml
    },
    run(steps) {
      const launch = !pid
      if (!launch) check()
      const plan = phoneScreenPlan(steps, [], app).replace(
        /^mark trial \d+/gm,
        () => `mark trial ${index++}`,
      )
      const guard = launch ? '' : `front ${app}\n${frontGuard(app)}\n`
      const script = guard + plan + `mark trial ${index++} setup - -\n`
      const part = shell(play, script)
      if (
        /^guard [1-9]/m.test(part) ||
        !part.includes(`mark trial ${index - 1} setup`)
      )
        throw new Error('list guard failed or script interrupted')
      check()
      log += part
      return part
    },
  })
  return log
}
