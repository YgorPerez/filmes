import { HouseholdFirstPage, HouseholdTechnicalPage } from './household-screen'
import type { EnterSource } from './household-enter-source'
import { ENTER_WORDS, type HouseholdHome } from './household-page'
import { HOUSEHOLD, LINK } from './story-casa'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { ORIGIN } from './story-you'

// The Casa on the phone and the TV (#2988): who is in it and what it has,
// and its Ajustes técnicos, which say what is on and who may change it.

export default {
  title: 'Screens/Casa no app',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Casa({
  television,
  home = HOUSEHOLD,
}: {
  television: boolean
  home?: HouseholdHome
}) {
  return (
    <ScreenFrame television={television} tab="you">
      <HouseholdFirstPage
        home={home}
        origin={ORIGIN}
        posters={television ? 8 : 4}
        back={press}
        edit={press}
        technical={press}
      />
    </ScreenFrame>
  )
}

function Technical({
  television,
  viewer = 'teo',
  share,
  enter,
}: {
  television: boolean
  viewer?: string
  share?: () => void
  enter?: EnterSource
}) {
  return (
    <ScreenFrame television={television} tab="you">
      <HouseholdTechnicalPage
        home={HOUSEHOLD}
        viewer={viewer}
        back={press}
        edit={press}
        share={share}
        enter={enter}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Casa television={false} /> }

export const TV = { ...tv, render: () => <Casa television /> }

/** A new Casa, with nothing in it yet. */
export const PhoneEmpty = {
  ...phone,
  render: () => (
    <Casa
      television={false}
      home={{
        ...HOUSEHOLD,
        services: { chosen: [] },
        collection: [],
        wanted: [],
        technical: {
          access: false,
          devices: 1,
          debrid: null,
          deepl: false,
          openSubtitles: false,
        },
      }}
    />
  ),
}

/** Someone who is no Dono sees who can change it, never what is saved. */
export const PhoneTechnical = {
  ...phone,
  render: () => <Technical television={false} />,
}

export const TVTechnical = { ...tv, render: () => <Technical television /> }

/** A Dono's own profile on the TV may show the QR of the link (#3206). */
export const TVTechnicalDono = {
  ...tv,
  render: () => <Technical television viewer="ana" share={press} />,
}

const PASSWORD = 'pipoca na sala'
const ANA: EnterSource = {
  access: async () => ({
    identifier: 'casa-moreira',
    configuredOn: '12 out 2026',
    password: true,
    linkUntil: '26 nov 2026',
  }),
  password: async () => ({ identifier: 'casa-moreira', password: PASSWORD }),
  share: async () => LINK,
  cancel: async () => undefined,
  copy: async () => undefined,
}
const own = (change: Partial<EnterSource> = {}) => ({
  ...phone,
  render: () => (
    <Technical television={false} viewer="ana" enter={{ ...ANA, ...change }} />
  ),
})

type Play = {
  canvasElement: HTMLElement
  canvas: {
    getByText: (text: string) => HTMLElement
    findByText: (text: string) => Promise<HTMLElement>
    findByRole: (
      role: string,
      options: { name: RegExp },
    ) => Promise<HTMLElement>
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Entrar na Casa on a Dono's own Conta (#3206): the password only after
 * Mostrar. */
export const PhoneDono = {
  ...own(),
  play: async ({ canvas }: Play) => {
    await canvas.findByText(ENTER_WORDS.linkOn('26 nov 2026'))
  },
}

export const PhonePassword = {
  ...own(),
  play: async ({ canvasElement, canvas, userEvent }: Play) => {
    await canvas.findByText(ENTER_WORDS.show)
    if (canvasElement.innerHTML.includes(PASSWORD))
      throw new Error('The password is on the page before Mostrar.')
    await userEvent.click(canvas.getByText(ENTER_WORDS.show))
    await canvas.findByText(PASSWORD)
  },
}

export const PhoneLink = {
  ...own(),
  play: async ({ canvasElement, canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText(ENTER_WORDS.share))
    await canvas.findByText(ENTER_WORDS.linkLead(LINK.until))
    if (canvasElement.innerHTML.includes(LINK.url))
      throw new Error('The address of the link is on the page.')
  },
}

/** Another app over this one: the link is gone, and she may still end it. */
export const PhoneLinkAway = {
  ...own({
    access: async () => ({ identifier: 'casa-moreira', password: true }),
  }),
  play: async ({ canvasElement, canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText(ENTER_WORDS.share))
    await canvas.findByText(ENTER_WORDS.linkLead(LINK.until))
    const seen = Object.getOwnPropertyDescriptor(
      Document.prototype,
      'visibilityState',
    )
    if (!seen) throw new Error('This browser does not say what is on screen.')
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', {
      ...seen,
      configurable: true,
    })
    document.dispatchEvent(new Event('visibilitychange'))
    await canvas.findByText(ENTER_WORDS.linkOn(LINK.until))
    await canvas.findByText(ENTER_WORDS.cancel)
    if (canvasElement.textContent.includes(ENTER_WORDS.linkLead(LINK.until)))
      throw new Error('The link is still on the page.')
  },
}

export const PhoneCancelled = {
  ...own(),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText(ENTER_WORDS.cancel))
    await canvas.findByText(ENTER_WORDS.cancelled)
  },
}

/** No password in this Casa yet. */
export const PhoneNoPassword = {
  ...own({ access: async () => null }),
  play: async ({ canvas }: Play) => {
    await canvas.findByText(ENTER_WORDS.create)
  },
}

/** Saved before it could be shown. */
export const PhoneOldPassword = {
  ...own({ access: async () => ({ configuredOn: '3 mai 2026' }) }),
  play: async ({ canvas }: Play) => {
    await canvas.findByText(ENTER_WORDS.again)
  },
}

/** Her Conta does not open it: what anyone sees. */
export const PhoneRefused = {
  ...own({
    access: async () => {
      throw new Error('refused')
    },
  }),
  play: async ({ canvas }: Play) => {
    await canvas.findByRole('button', { name: /^Entrar na Casa.*Ligado/ })
  },
}
