import { useState, type ComponentProps } from 'react'
import { ListRow } from './page-parts'
import { PROFILE_MENU } from './profile-menu-words'
import { secretShown } from './secret-on-screen'
import { APP_SERVICES_WORDS, SERVICES_WORDS } from './service-connections'
import type {
  AppServices,
  AppServiceView,
  ServiceAct,
  TvServices,
} from './service-connections'
import { ServicesScreen } from './services-screen'
import {
  ServicesTvScreen,
  type TvPin,
  type TvSteps,
} from './services-tv-screen'
import { QR } from './story-qr'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { ORIGIN } from './story-you'

// Serviços conectados on the phone and the TV (#4231), beside the site's `/servicos` (`Screens/Servicos`): the same states, and
// what is the TV's alone, its code.

export default {
  title: 'Screens/Servicos no app',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const NONE: Omit<AppServiceView, 'service'> = {
  way: 'both',
  login: 'page',
  connected: false,
  remains: false,
  titles: 0,
  own: 0,
  counted: 0,
  waiting: [],
  syncing: false,
  syncedAt: null,
  failed: false,
  waitUntil: null,
  slow: false,
  endsAt: null,
  endsSoon: false,
  stopped: null,
  undo: null,
}
const TRAKT: AppServiceView = { ...NONE, service: 'trakt' }
const KITSU: AppServiceView = { ...NONE, service: 'kitsu', login: 'password' }
const FILE: AppServiceView = { ...NONE, service: 'myanimelist', way: 'file' }
const SIMKL: AppServiceView = {
  ...NONE,
  service: 'simkl',
  connected: true,
  titles: 1284,
  own: 3,
  syncedAt: Date.UTC(2026, 10, 20, 21, 30),
}
const LATER = Date.UTC(2026, 11, 20, 21, 30)
const UNDO = {
  until: LATER,
  changes: 87,
  checks: true,
  running: false,
  stayed: 0,
}
const WAITING: AppServiceView['waiting'] = [
  {
    key: 'simkl:501',
    kind: 'show',
    name: 'Vila Serena',
    year: 2019,
    number: '501',
    page: 'https://simkl.com/tv/501/vila-serena',
    reason: 'no_episode',
    title: 'tt9050701',
    episodes: 2,
  },
  {
    key: 'simkl:702',
    kind: 'show',
    name: 'Cidade de Papel: Especiais',
    year: 2019,
    number: '702',
    page: 'https://simkl.com/anime/702/cidade-de-papel-especiais',
    reason: 'special',
    title: null,
    episodes: 0,
  },
  {
    key: 'simkl:602',
    kind: 'film',
    name: null,
    year: 2001,
    number: '602',
    page: null,
    reason: 'not_in_catalog',
    title: 'tt9000999',
    episodes: 0,
  },
]

type Play = {
  canvas: {
    getByText: (text: string) => HTMLElement
    getByLabelText: (text: string) => HTMLElement
    findByText: (text: string | RegExp) => Promise<HTMLElement>
    findAllByText: (text: string) => Promise<HTMLElement[]>
    queryByText: (text: string) => HTMLElement | null
    queryByDisplayValue: (text: string) => HTMLElement | null
  }
  userEvent: {
    click: (element: HTMLElement) => Promise<void>
    type: (element: HTMLElement, text: string) => Promise<void>
  }
}

const refuse = (code: string, message = '') =>
  Object.assign(new Error(message), { code })

const onPhone = (
  services: readonly AppServiceView[],
  {
    child = false,
    act = async () => ({ notice: null, page: { child, services } }),
    read = async (): Promise<AppServices> => ({ child, services }),
    signedIn = true,
  }: {
    child?: boolean
    act?: ComponentProps<typeof ServicesScreen>['account']['serviceAct']
    read?: () => Promise<AppServices>
    signedIn?: boolean
  } = {},
) => ({
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="you">
      <ServicesScreen
        account={{
          access: async () => ({ signedIn, alone: false, person: 'ana' }),
          services: read,
          serviceAct: act,
        }}
        person="ana"
        back={press}
        toAccount={press}
        openSite={async () => undefined}
        importList={press}
        openUrl={press}
        openTitle={press}
        find={press}
      />
    </ScreenFrame>
  ),
})

export const Phone = onPhone([
  TRAKT,
  { ...SIMKL, undo: UNDO, waiting: WAITING },
  FILE,
  KITSU,
])

/** What she says yes to, before the site opens to ask her. */
export const PhoneConsent = {
  ...onPhone([TRAKT]),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(
      await canvas.findByText(SERVICES_WORDS.connect('Trakt')),
    )
    await canvas.findByText('O Finder lê do seu Trakt')
  },
}

/** Kitsu, whose password is typed here: the notice comes before the fields. */
export const PhonePassword = {
  ...onPhone([KITSU]),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(
      await canvas.findByText(SERVICES_WORDS.connect('Kitsu')),
    )
    await canvas.findByText(SERVICES_WORDS.password.warning('Kitsu'))
  },
}

/** Kitsu did not take it: the password is gone from the field already. */
export const PhoneWrongPassword = {
  ...onPhone([KITSU], {
    act: async () => {
      throw refuse('refused', 'senha')
    },
  }),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(
      await canvas.findByText(SERVICES_WORDS.connect('Kitsu')),
    )
    const words = SERVICES_WORDS.password
    await userEvent.type(
      canvas.getByLabelText(words.username('Kitsu')),
      'ana@example.org',
    )
    await userEvent.type(
      canvas.getByLabelText(words.secret('Kitsu')),
      'errada-42',
    )
    await userEvent.click(canvas.getByText(SERVICES_WORDS.consent))
    const [, button] = await canvas.findAllByText(
      SERVICES_WORDS.connect('Kitsu'),
    )
    await userEvent.click(button!)
    const told = await canvas.findByText(SERVICES_WORDS.errors.senha('Kitsu'))
    // By the button she pressed: the top of the panel is off the screen.
    const { bottom } = canvas
      .getByLabelText(words.secret('Kitsu'))
      .getBoundingClientRect()
    if (told.getBoundingClientRect().top < bottom)
      throw new Error('The refusal is far from the form')
    if (canvas.queryByDisplayValue('errada-42'))
      throw new Error('The password is still in the field')
    if (!secretShown()) throw new Error('A screenshot may take the password')
  },
}

function Covered() {
  const [front, setFront] = useState(true)
  return (
    <ScreenFrame television={false} tab="you">
      <ListRow title="Cobrir" onPress={() => setFront(!front)} />
      <ServicesScreen
        account={{
          services: async () => ({ child: false, services: [KITSU] }),
          access: async () => ({ signedIn: true, alone: false, person: 'ana' }),
          serviceAct: async () => {
            throw refuse('offline')
          },
        }}
        person="ana"
        front={front}
        back={press}
        toAccount={press}
        openSite={async () => undefined}
        importList={press}
        openUrl={press}
        openTitle={press}
        find={press}
      />
    </ScreenFrame>
  )
}
/** A page opened over this one, which stays mounted: the password she typed is
 * gone, and pictures of the screen are allowed again. */
export const PhoneCovered = {
  ...onPhone([KITSU]),
  render: () => <Covered />,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(
      await canvas.findByText(SERVICES_WORDS.connect('Kitsu')),
    )
    const field = SERVICES_WORDS.password.secret('Kitsu')
    await userEvent.type(canvas.getByLabelText(field), 'digitada-42')
    await userEvent.click(canvas.getByText('Cobrir'))
    if (secretShown()) throw new Error('It still counts as on the screen')
    await userEvent.click(canvas.getByText('Cobrir'))
    canvas.getByLabelText(field)
    if (canvas.queryByDisplayValue('digitada-42'))
      throw new Error('The password outlived her visit')
  },
}

export const PhoneSyncing = onPhone([
  { ...SIMKL, syncing: true, syncedAt: null, titles: 0, own: 0 },
])
export const PhoneStopped = onPhone([
  { ...SIMKL, stopped: { id: 'a', titles: 412, of: 1284 } },
])
export const PhoneFailed = onPhone([{ ...SIMKL, failed: true }])
export const PhoneWaits = onPhone([{ ...SIMKL, waitUntil: LATER }])
export const PhoneSlow = onPhone([{ ...SIMKL, waitUntil: LATER, slow: true }])
export const PhoneEnds = onPhone([{ ...SIMKL, endsAt: LATER, counted: 2 }])
const ANILIST: AppServiceView = {
  ...SIMKL,
  service: 'anilist',
  titles: 214,
  own: 0,
  endsAt: Date.UTC(2027, 10, 20, 21, 30),
}
/** AniList's access is not renewed, and it cannot say all that the Finder
 * does: she reads both, and what an undo left there. */
export const PhoneAniList = onPhone([
  { ...ANILIST, undo: { ...UNDO, stayed: 4 } },
])
/** What her yes to AniList is to. */
export const PhoneConsentAniList = {
  ...onPhone([{ ...NONE, service: 'anilist' }]),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(
      await canvas.findByText(SERVICES_WORDS.connect('AniList')),
    )
    await canvas.findByText('O Finder envia ao seu AniList')
  },
}
/** Its last 30 days: she connects again over the one that still works. */
export const PhoneEndsSoon = {
  ...onPhone([{ ...ANILIST, endsAt: LATER, endsSoon: true }]),
  play: async ({ canvas, userEvent }: Play) => {
    await canvas.findByText(/^A autorização do AniList acaba em/)
    await canvas.findByText(SERVICES_WORDS.now.both)
    await userEvent.click(
      await canvas.findByText(SERVICES_WORDS.again('AniList')),
    )
    await canvas.findByText('O Finder lê do seu AniList')
    await canvas.findByText(APP_SERVICES_WORDS.page.after('AniList'))
  },
}
export const PhoneUndoing = onPhone([
  { ...SIMKL, undo: { ...UNDO, running: true } },
])
export const PhoneUndone = onPhone([
  { ...SIMKL, undo: { ...UNDO, changes: 0, stayed: 4 } },
])
/** The connection ended, and what came is still here. */
export const PhoneRemains = onPhone([
  { ...SIMKL, connected: false, remains: true },
])
/** A service the Finder only sends to, as MyAnimeList (#4199). */
const MAL: AppServiceView = {
  ...SIMKL,
  service: 'myanimelist',
  way: 'write',
  own: 0,
  titles: 0,
  undo: { ...UNDO, checks: false },
  sends: { needsFile: false, left: 0, asks: [] },
}
export const PhoneOneWay = onPhone([MAL])
export const PhoneOneWayOffer = onPhone([
  { ...NONE, service: 'myanimelist', way: 'write' },
])
export const PhoneConsentOneWay = {
  ...onPhone([{ ...NONE, service: 'myanimelist', way: 'write' }]),
  play: async ({ canvas, userEvent }: Play) => {
    await canvas.findByText(SERVICES_WORDS.leadWrite)
    // The file waits for the connection (#5146).
    if (canvas.queryByText(SERVICES_WORDS.file.link))
      throw new Error('It offers the file before she connects')
    await userEvent.click(
      await canvas.findByText(SERVICES_WORDS.connect('MyAnimeList')),
    )
    const words = 'O Finder lê só o arquivo que você importa'
    await canvas.findByText(words)
    // The button left: the focus is on what took its place.
    if (document.activeElement?.textContent !== words)
      throw new Error('The focus did not go to the form')
  },
}
/** Connected, and nothing goes before a file of her list. */
export const PhoneNeedsFile = {
  ...onPhone([
    {
      ...MAL,
      syncedAt: null,
      undo: null,
      sends: { needsFile: true, left: 0, asks: [] },
    },
  ]),
  play: async ({ canvas }: Play) => {
    await canvas.findByText(SERVICES_WORDS.sends.needsFile('MyAnimeList'))
    if (canvas.queryByText(SERVICES_WORDS.now.write))
      throw new Error('It offers to send with no file')
  },
}
/** Its authorization ended, with the record of what was sent. */
export const PhoneOneWayRemains = onPhone([
  { ...MAL, connected: false, remains: true, undo: null, sends: null },
])
/** Titles her last file did not have: one answer for all, or for each. */
const answers: ServiceAct[] = []
export const PhoneAsks = {
  ...onPhone(
    [
      {
        ...MAL,
        sends: {
          needsFile: false,
          left: 40,
          asks: [
            { id: 9001, name: 'Cidade de Vidro', year: 2001 },
            { id: 9002, name: 'Vila Serena', year: 2019 },
            { id: 9003, name: 'Vila Serena', year: 2019 },
          ],
        },
      },
    ],
    {
      act: async (_, step) => {
        answers.push(step)
        return {
          notice: 'respondido',
          page: { child: false, services: [MAL] },
        }
      },
    },
  ),
  play: async ({ canvas, userEvent }: Play) => {
    answers.length = 0
    const { sends, notices } = SERVICES_WORDS
    await userEvent.click(await canvas.findByText(sends.list))
    const line = sends.line({ id: 9003, name: 'Vila Serena', year: 2019 })
    await userEvent.click(canvas.getByLabelText(sends.label(sends.leave, line)))
    await canvas.findByText(notices.respondido)
    if (
      JSON.stringify(answers) !==
      '[{"action":"criar","answer":"deixar","ids":[9003]}]'
    )
      throw new Error('It answered for another title')
  },
}
/** The same, as it waits for her, beside a service that is read too. */
export const PhoneAsksFolded = onPhone([
  SIMKL,
  {
    ...MAL,
    sends: {
      needsFile: false,
      left: 40,
      asks: [{ id: 9001, name: 'Cidade de Vidro', year: 2001 }],
    },
  },
])

/** The titles with no place, unfolded. */
export const PhoneWithoutPlace = {
  ...onPhone([{ ...SIMKL, waiting: WAITING }]),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(
      await canvas.findByText(SERVICES_WORDS.waiting.title(3)),
    )
    await canvas.findByText('Vila Serena (2019) · 2 episódios')
  },
}

/** A child's connects nothing, and may leave what she had. */
export const PhoneChild = onPhone([SIMKL], { child: true })

/** On this phone, nobody is signed in with her own Conta. */
export const PhoneSignedOut = onPhone([], { signedIn: false })

/** The site has a service this version of the app came before. */
export const PhoneNewer = onPhone([
  SIMKL,
  { ...NONE, service: 'novo' as 'simkl' },
])

/** An older site, which has no such page for the app. */
export const PhoneNotOpened = onPhone([], {
  read: async () => {
    throw refuse('missing')
  },
})

const ON_TV: TvServices = {
  child: false,
  services: [
    {
      service: 'trakt',
      way: 'both',
      connected: true,
      syncing: false,
      code: false,
    },
    {
      service: 'simkl',
      way: 'both',
      connected: false,
      syncing: false,
      code: true,
    },
    {
      service: 'myanimelist',
      way: 'file',
      connected: false,
      syncing: false,
      code: false,
    },
    {
      service: 'kitsu',
      way: 'both',
      connected: false,
      syncing: false,
      code: false,
    },
  ],
}
const CODE = {
  code: 'BDWP-HQPK',
  page: 'https://simkl.com/pin',
  link: 'https://simkl.com/pin?user_code=BDWP-HQPK',
  every: 5000,
  left: 900_000,
  qr: QR,
}
const APPROVAL = 'EU-0123ABCDEF'
const STEPS: TvSteps = {
  start: async () => ({
    code: APPROVAL,
    approval: {
      url: `${ORIGIN}/casas/casa-moreira?aparelho=3f2a9c0d1e4b7f3a&aprovar=${APPROVAL}&perfil=ana#tvs`,
      qr: QR,
    },
  }),
  services: async () => ON_TV,
  code: async () => ({ code: CODE }),
  ask: async () => ({ state: 'waiting', every: 5000 }),
  leave: press,
}

type Stage = NonNullable<ComponentProps<typeof ServicesTvScreen>['first']>
const onTv = (
  first?: Stage,
  steps: Partial<TvSteps> | null = {},
  pin?: TvPin,
) => ({
  ...tv,
  render: () => (
    <ScreenFrame television>
      <ServicesTvScreen
        id="3f2a9c0d1e4b7f3a"
        person="ana"
        qr={async () => ({ url: `${ORIGIN}/servicos`, qr: QR })}
        steps={steps ? { ...STEPS, ...steps } : undefined}
        pin={pin}
        back={press}
        first={first}
      />
    </ScreenFrame>
  ),
})

const { tv: TV_WORDS } = APP_SERVICES_WORDS

/** From Ajustes to the code: the phone first, then her approval, what she may
 * connect here, what her yes is to, and the code. */
export const TV = onTv()
export const TVApprove = {
  ...onTv(),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText(TV_WORDS.here))
    await canvas.findByText(TV_WORDS.approve('ana'))
  },
}
/** Você closed her profile, which has a PIN: it opens again before anything is
 * asked of the site. */
const started: string[] = []
export const TVPin = {
  ...onTv(
    undefined,
    {
      start: async () => {
        started.push('start')
        return STEPS.start()
      },
    },
    {
      name: 'Ana',
      locked: () => true,
      unlock: async (_, typed) => {
        started.push(typed)
      },
    },
  ),
  play: async ({ canvas, userEvent }: Play) => {
    started.length = 0
    await userEvent.click(await canvas.findByText(TV_WORDS.here))
    await canvas.findByText(PROFILE_MENU.pin('Ana'))
    await userEvent.type(canvas.getByLabelText('PIN de 4 dígitos'), '0123')
    await userEvent.click(canvas.getByText(PROFILE_MENU.open))
    await canvas.findByText(TV_WORDS.approve('ana'))
    if (started.join() !== '0123,start')
      throw new Error('The site was asked before her PIN')
  },
}
/** Já autorizei before she did. */
export const TVRefused = {
  ...onTv(undefined, {
    services: async () => {
      throw refuse('refused')
    },
  }),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText(TV_WORDS.here))
    await userEvent.click(await canvas.findByText('Já autorizei'))
    await canvas.findByText(TV_WORDS.refused)
  },
}
/** Já autorizei, and no answer. */
export const TVApproveOffline = {
  ...onTv(undefined, {
    services: async () => {
      throw refuse('offline')
    },
  }),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText(TV_WORDS.here))
    await userEvent.click(await canvas.findByText('Já autorizei'))
    await canvas.findByText(APP_SERVICES_WORDS.errors.offline)
  },
}
/** The proof of her PIN on the TV, which she types to go on. */
const opened: string[] = []
const LAPSED: TvPin = {
  name: 'Ana',
  // The page does not know: only the site says it ran out.
  locked: () => false,
  unlock: async (_, typed) => {
    opened.push(typed)
  },
}
/** What the site answers until she types her PIN again. */
const proven = <A,>(answer: A) => {
  opened.length = 0
  return async () => {
    if (!opened.length) throw refuse('locked')
    return answer
  }
}
const typePin = async ({ canvas, userEvent }: Play) => {
  await canvas.findByText(PROFILE_MENU.pin('Ana'))
  await userEvent.type(canvas.getByLabelText('PIN de 4 dígitos'), '0123')
  await userEvent.click(canvas.getByText(PROFILE_MENU.open))
}
/** The proof of her PIN ran out while she approved: the PIN again, and the
 * same approval goes on. */
export const TVPinLapsed = {
  ...onTv(undefined, { services: proven(ON_TV) }, LAPSED),
  play: async (play: Play) => {
    opened.length = 0
    const { canvas, userEvent } = play
    await userEvent.click(await canvas.findByText(TV_WORDS.here))
    await userEvent.click(await canvas.findByText('Já autorizei'))
    await typePin(play)
    await canvas.findByText(TV_WORDS.connect('Simkl'))
  },
}
/** The same with a code on the screen, which waits on. */
export const TVPinLapsedCode = {
  ...onTv(
    {
      at: 'code',
      service: 'simkl',
      page: ON_TV,
      code: { ...CODE, every: 10 },
    },
    { ask: proven({ state: 'waiting', every: 5000 } as const) },
    LAPSED,
  ),
  play: async (play: Play) => {
    opened.length = 0
    await typePin(play)
    await play.canvas.findByText('BDWP-HQPK')
  },
}
/** An answer that comes after she went back changes nothing. */
let answer: (page: TvServices) => void = press
const late = (leave: (play: Play) => Promise<void>) => ({
  ...onTv(undefined, {
    services: () =>
      new Promise<TvServices>((resolve) => {
        answer = resolve
      }),
  }),
  play: async (play: Play) => {
    const { canvas, userEvent } = play
    await userEvent.click(await canvas.findByText(TV_WORDS.here))
    await userEvent.click(await canvas.findByText('Já autorizei'))
    await leave(play)
    await canvas.findByText(TV_WORDS.here)
    answer(ON_TV)
    await new Promise((resolve) => setTimeout(resolve, 50))
    if (canvas.queryByText(TV_WORDS.connect('Simkl')))
      throw new Error('A late answer took her off the page')
    // And nothing is left waiting for it.
    await userEvent.click(canvas.getByText(TV_WORDS.here))
    await canvas.findByText(TV_WORDS.approve('ana'))
  },
})
export const TVLate = late(async ({ canvas, userEvent }) =>
  userEvent.click(await canvas.findByText('‹ Voltar')),
)
/** The same after another app covered it. */
export const TVLateCovered = late(async () => {
  const seen = (value: 'hidden' | 'visible') => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value,
    })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  seen('hidden')
  seen('visible')
})
export const TVList = onTv({ at: 'list', page: ON_TV })
/** AniList, which gives no code: hers to connect, and hers to connect again. */
export const TVAniList = onTv({
  at: 'list',
  page: {
    child: false,
    services: [
      {
        service: 'anilist',
        way: 'both',
        connected: false,
        syncing: false,
        code: false,
      },
    ],
  },
})
export const TVEndsSoon = {
  ...onTv({
    at: 'list',
    page: {
      child: false,
      services: [
        {
          service: 'anilist',
          way: 'both',
          connected: true,
          syncing: false,
          code: false,
          endsAt: LATER,
        },
      ],
    },
  }),
  play: async ({ canvas, userEvent }: Play) => {
    await canvas.findByText(/^A autorização do AniList acaba em/)
    await userEvent.click(await canvas.findByText(TV_WORDS.onPhone))
    await canvas.findByText(TV_WORDS.onPhoneLead('AniList'))
  },
}
export const TVConsent = onTv({ at: 'consent', service: 'simkl', page: ON_TV })
export const TVCode = {
  ...onTv({ at: 'consent', service: 'simkl', page: ON_TV }),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText(TV_WORDS.agree))
    await canvas.findByText('BDWP-HQPK')
  },
}
const SIMKL_ON: TvServices = {
  ...ON_TV,
  services: ON_TV.services.map((view) =>
    view.service === 'simkl' ? { ...view, connected: true } : view,
  ),
}
/** She said yes on Simkl after her approval was over: the list comes with it,
 * and offers Simkl no more. */
export const TVConnected = {
  ...onTv(
    {
      at: 'code',
      service: 'simkl',
      page: ON_TV,
      code: { ...CODE, every: 10 },
    },
    {
      ask: async () => ({ state: 'connected', every: 10, page: SIMKL_ON }),
      services: async () => {
        throw refuse('refused')
      },
    },
  ),
  play: async ({ canvas }: Play) => {
    await canvas.findByText(TV_WORDS.connected('Simkl'))
    if (canvas.queryByText(TV_WORDS.connect('Simkl')))
      throw new Error('It still offers to connect Simkl')
  },
}
/** Pedir outro código once her approval is over: she approves again. */
export const TVEnded = {
  ...onTv(
    { at: 'over', service: 'simkl', page: ON_TV },
    {
      code: async () => {
        throw refuse('refused')
      },
    },
  ),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText(TV_WORDS.again))
    await canvas.findByText(TV_WORDS.ended)
    await canvas.findByText('Já autorizei')
  },
}
export const TVOver = onTv({ at: 'over', service: 'simkl', page: ON_TV })
export const TVLost = onTv({ at: 'lost', service: 'simkl', page: ON_TV })
/** Simkl did not answer with a code. */
export const TVNoCode = {
  ...onTv(
    { at: 'consent', service: 'simkl', page: ON_TV },
    { code: async () => ({ code: null }) },
  ),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText(TV_WORDS.agree))
    await canvas.findByText(TV_WORDS.noCode('Simkl'))
  },
}
/** One without a code: her phone. */
export const TVOnPhone = onTv({ at: 'onPhone', service: 'kitsu', page: ON_TV })
/** One with only a file: nothing to connect there either. */
export const TVFile = {
  ...onTv({ at: 'list', page: ON_TV }),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(
      canvas.getByLabelText(`MyAnimeList, ${TV_WORDS.onPhone}`),
    )
    await canvas.findByText(TV_WORDS.onPhoneFile('MyAnimeList'))
  },
}
/** A child's own Conta. */
export const TVChild = onTv({
  at: 'list',
  page: { child: true, services: [] },
})
/** In no Casa, there is only the phone. */
export const TVNoCasa = onTv(undefined, null)
