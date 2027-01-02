import { useState } from 'react'
import {
  HOUSEHOLDS,
  SERVICE_SITES,
  type AdminPage,
  type DebridKey,
  type DeviceStatuses,
} from './administration'
import type { Approval } from './approval-qr'
import {
  debridSaved,
  ENTER_WORDS,
  managersLine,
  serviceTitle,
} from './household-page'
import { Manage } from './manage'
import { SIGN_IN_WORDS } from './screens'
import { FAROL, HOUSEHOLD, MILAGRES } from './story-casa'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ACCOUNT, ORIGIN } from './story-you'
import { find, press as pressing } from './story-press'
import { QR } from './story-qr'

// Administrar a Casa on the phone and the TV (#2723): the QR a Dono reads
// (#3039), then, once she says Já autorizei, the Casa's settings folded
// by area. Outside her shell, so no tabs.

export default {
  title: 'Screens/Administrar',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const CASA: AdminPage = {
  name: 'Casa Moreira',
  members: [
    { person: 'ana', name: 'Ana', owner: true },
    { person: 'iara', name: 'Iara', owner: true },
    { person: 'teo', name: 'Teo', owner: false },
  ],
  others: [{ person: 'vovo-lucia', name: 'Vó Lúcia', owner: false }],
  devices: ['3f2a9c0d1e4b7f3a', '8b1d0c2e4f6ac21e'],
  tvs: [
    {
      id: '3f2a9c0d1e4b7f3a',
      name: 'Pixel 8',
      usedOn: '2026-11-20',
    },
    { id: '8b1d0c2e4f6ac21e', target: true, usedOn: '2026-10-04' },
  ],
  chosen: [8, 337],
  offered: [
    { id: 8, name: 'Netflix' },
    { id: 337, name: 'Disney+' },
    { id: 119, name: 'Prime Video' },
  ],
  collection: [
    { ...FAROL, format: 'disc' },
    { ...MILAGRES, format: 'file' },
  ],
  wanted: [{ ...MILAGRES, addedByName: 'Iara', addedOn: '2026-11-18' }],
  service: 'real-debrid',
  debridKeys: [
    { service: 'real-debrid', configuredOn: '2026-11-12', plays: true },
  ],
  deepl: true,
  openSubtitles: false,
  access: { identifier: 'casa-moreira', configuredOn: '12/10/2026' },
  saved: true,
}

const CODE = 'ADM-0123ABCDEF'
const SUBTITLES = serviceTitle('opensubtitles')

/** Several keys, in the order the Casa chose; AllDebrid's is refused. */
const SEVERAL: readonly DebridKey[] = [
  { service: 'torbox', configuredOn: '2026-11-18', plays: true },
  { service: 'real-debrid', configuredOn: '2026-11-12', plays: true },
  { service: 'alldebrid', configuredOn: '2026-11-19', plays: false },
]

type Lent = {
  /** An admin lets the Casa use the Chave do Finder (#3451). */
  platformKey?: boolean
  /** It may ask for one (#4022). */
  mayAsk?: boolean
  /** The services that refuse the Casa's key. */
  refused?: readonly string[]
  /** No device is connected to the Casa. */
  noDevices?: boolean
}

/** The Casa as the server keeps it: what she changes comes back in the next
 * page, and what each key answers comes after it. */
function casa(
  keys: readonly DebridKey[],
  {
    platformKey,
    mayAsk = false,
    refused = ['alldebrid'],
    noDevices,
  }: Lent = {},
) {
  let saved = keys
  let requestedOn: string | null = null
  return {
    send: async (command: Record<string, unknown>) => {
      const { action, service, services } = command
      if (action === 'debrid-pedir') requestedOn = '2026-11-20'
      if (action === 'debrid-remover')
        saved = saved.filter((key) => key.service !== service)
      if (action === 'debrid-ordem')
        saved = (services as string[]).flatMap((one) =>
          saved.filter((key) => key.service === one),
        )
      if (action === 'debrid')
        saved = [
          ...saved,
          {
            service: service as DebridKey['service'],
            configuredOn: '2026-11-20',
            plays: true,
          },
        ]
      return {
        ...CASA,
        service: saved[0]?.service,
        debridKeys: saved,
        platformKey,
        keyRequest: mayAsk ? { requestedOn } : null,
        ...(noDevices && { devices: [], tvs: [] }),
      }
    },
    status: async (): Promise<DeviceStatuses> => ({
      subtitleProviders: {
        v3: 'answered',
        openSubtitles: 'unknown',
        anonymousSpent: true,
        subdl: 'missing',
        subsource: 'failed',
      },
      deepl: { state: 'active', detail: { used: 182_400, limit: 500_000 } },
      debridKeys: saved.map(({ service }) => ({
        service,
        status: refused.includes(service)
          ? { state: 'refused' }
          : {
              state: 'active',
              detail: { service, premiumUntil: '2027-02-20' },
            },
      })),
    }),
  }
}

const APPROVAL: Approval = {
  url: `${ORIGIN}/casas/casa-moreira?aparelho=3f2a9c0d1e4b7f3a&aprovar=${CODE}#tvs`,
  qr: QR,
}

function Administrar({
  television,
  section,
  keys = CASA.debridKeys!,
  lent,
  ask,
}: {
  television: boolean
  section?: string
  keys?: readonly DebridKey[]
  lent?: Lent
  /** The page opened without its QR, and asks for it. */
  ask?: () => Promise<Approval | undefined>
}) {
  const [server] = useState(() => casa(keys, lent))
  return (
    <ScreenFrame television={television}>
      <Manage
        account={ACCOUNT}
        id="3f2a9c0d1e4b7f3a"
        code={CODE}
        approval={ask ? undefined : APPROVAL}
        askApproval={ask}
        path="/casas/casa-moreira#tvs"
        part={section}
        managers={managersLine(HOUSEHOLD.members, 'ana')}
        search={async () => []}
        television={television}
        origin={ORIGIN}
        send={server.send}
        serviceStatus={server.status}
        onTheme={press}
        exit={press}
        signedOut={press}
        tvGuide={television ? undefined : press}
      />
    </ScreenFrame>
  )
}

type Play = {
  canvasElement: HTMLElement
  canvas: {
    getByText: (text: string) => HTMLElement
    findByText: (text: string | RegExp) => Promise<HTMLElement>
  }
  userEvent: {
    click: (element: Element) => Promise<void>
    keyboard: (keys: string) => Promise<void>
  }
}

/** Já autorizei opens the Casa, as the site's code does. */
async function authorize({ canvas, userEvent }: Play) {
  await userEvent.click(canvas.getByText('Já autorizei'))
  await canvas.findByText('Casa Moreira')
}

/** The code is nowhere on the page before it is asked for. */
async function reveal({ canvasElement, canvas, userEvent }: Play) {
  if (canvasElement.innerHTML.includes(CODE))
    throw new Error('The code is on the page before it is asked for.')
  await userEvent.click(canvas.getByText('Não consigo ler o QR'))
  await canvas.findByText(CODE)
}

/** Taking a Dono out says that the password and the link go on (#3205). */
async function removeDono(play: Play) {
  await authorize(play)
  const { canvas, canvasElement, userEvent } = play
  await userEvent.click(canvas.getByText('Quem está'))
  const remove = canvasElement.querySelector<HTMLElement>(
    '[aria-label="Tirar Iara da Casa"]',
  )
  if (!remove) throw new Error('Iara cannot be taken out.')
  await userEvent.click(remove)
  // The question is drawn over the page.
  if (!document.body.textContent.includes(ENTER_WORDS.goOn))
    throw new Error('The question does not say that the password goes on.')
}

/** The QR for the part she tapped, and who can approve. */
export const PhonePart = {
  ...phone,
  render: () => <Administrar television={false} section="Coleção" />,
}

let arrive: (approval: Approval) => void
const late = () =>
  new Promise<Approval>((resolve) => {
    arrive = resolve
  })

/** The phone opens the page before its QR comes (#4871): the code is behind
 * its link, and the QR takes its place. */
export const PhoneLateQr = {
  ...phone,
  render: () => <Administrar television={false} ask={late} />,
  play: async ({ canvas }: Play) => {
    canvas.getByText('Mostrar o código')
    canvas.getByText('Já autorizei')
    arrive(APPROVAL)
    await canvas.findByText('Autorizar neste celular')
    await canvas.findByText('Não consigo ler o QR')
  },
}

/** The part she tapped on the Casa opens alone (#2988). */
export const PhoneCollection = {
  ...PhonePart,
  play: async (play: Play) => {
    await authorize(play)
    await play.canvas.findByText('Outros ajustes da Casa')
  },
}

export const Phone = {
  ...phone,
  render: () => <Administrar television={false} />,
  play: authorize,
}

export const TV = {
  ...tv,
  render: () => <Administrar television />,
  play: authorize,
}

/** A part of Ajustes técnicos, open alone after the code (#3206). */
const technical = (section: string, television = false) => ({
  ...(television ? tv : phone),
  render: () => <Administrar television={television} section={section} />,
  play: authorize,
})
/** What is drawn of a button: its face, inside the room of the focus ring. */
function drawn(element: Element) {
  const face = element.firstElementChild
  const inside = face && getComputedStyle(face).position === 'absolute'
  return (inside ? face : element).getBoundingClientRect()
}

/** Each field under its own name, as wide as the part, 16 apart and 24 from
 * the button (DESIGN.md). */
async function named(play: Play) {
  await authorize(play)
  const { canvas, canvasElement } = play
  const button = (text: string) => {
    const found = canvas.getByText(text).closest('[role="button"], button')
    if (!found) throw new Error(`No button ${text}.`)
    return drawn(found)
  }
  const field = (name: string) => {
    const found = canvasElement.querySelector(`[aria-label="${name}"]`)
    if (!found) throw new Error(`No field ${name}.`)
    return {
      name: canvas.getByText(name).getBoundingClientRect(),
      box: drawn(found),
    }
  }
  const first = field(SIGN_IN_WORDS.identifier)
  const second = field(SIGN_IN_WORDS.newPassword)
  const save = button(SIGN_IN_WORDS.save)
  const apart = [
    second.name.top - first.box.bottom,
    save.top - second.box.bottom,
  ].map(Math.round)
  if (apart.join() !== '16,24') throw new Error(`Apart by ${apart.join()}.`)
  if (first.name.bottom > first.box.top || second.name.bottom > second.box.top)
    throw new Error('A name is not over its field.')
  const part = button(ENTER_WORDS.title)
  if (Math.abs(first.box.width - part.width) > 6)
    throw new Error('The field is narrower than its part.')
}
export const PhoneEnter = { ...technical(ENTER_WORDS.title), play: named }
export const TVEnter = { ...technical(ENTER_WORDS.title, true), play: named }
/** The other fields of Administrar look the same. */
export const PhoneSubtitles = technical(SUBTITLES)
export const TVSubtitles = technical(SUBTITLES, true)
export const PhoneDevices = technical('Aparelhos')
/** With none, the way to the guide that puts Finder on a TV (#4021). */
export const PhoneNoDevices = {
  ...PhoneDevices,
  render: () => (
    <Administrar
      television={false}
      section="Aparelhos"
      lent={{ noDevices: true }}
    />
  ),
}
export const TVDevices = technical('Aparelhos', true)

// The Casa's debrid keys (#3449): none, one and several, on the phone and by
// the TV's remote.

const page = HOUSEHOLDS.page

const debrid = (
  television: boolean,
  keys: readonly DebridKey[],
  play: (play: Play) => Promise<void>,
  lent?: Lent,
) => ({
  ...(television ? tv : phone),
  render: () => (
    <Administrar
      television={television}
      keys={keys}
      lent={lent}
      section={serviceTitle(
        'debrid',
        keys.map(({ service }) => service),
      )}
    />
  ),
  play: async (story: Play) => {
    await authorize(story)
    await play(story)
  },
})

const buttons = () =>
  [...document.querySelectorAll('[role=button]')].map(
    (node) => node.getAttribute('aria-label') ?? node.textContent,
  )
const says = (texts: readonly string[], there = true) => {
  for (const text of texts)
    if (document.body.textContent.includes(text) !== there)
      throw new Error(`${there ? 'Missing' : 'Unexpected'}: ${text}`)
}
/** The order the page shows, by its buttons to remove each key. */
const shownOrder = () =>
  buttons().flatMap((name) => name?.split(page.debridRemove + ' do ')[1] ?? [])
async function ordered(...names: string[]) {
  for (let i = 0; i < 60; i++) {
    if (shownOrder().join() === names.join()) return
    await new Promise(requestAnimationFrame)
  }
  throw new Error(`The order is ${shownOrder().join()}.`)
}

/** No key: the form alone. */
async function none({ canvas }: Play) {
  await canvas.findByText(page.debridSave)
  says([page.debridKeys, page.debridOrder, page.debridRemove], false)
  says([SERVICE_SITES.debrid('real-debrid').url])
}

/** One key: nothing to order, and the form offers the next service. */
async function one({ canvas }: Play) {
  await canvas.findByText(/^Real-Debrid ativo: conta da Casa, premium até/)
  says([debridSaved(CASA.debridKeys![0]!), page.debridChange])
  says([page.debridOrder, 'Subir', 'Descer', 'ainda não toca'], false)
  says([SERVICE_SITES.debrid('torbox').url])
}

/** Several: each with its state, and the way to order and remove it. */
async function several({ canvas }: Play) {
  await canvas.findByText(/recusou a chave salva/)
  says([page.debridOrder, page.debridWaiting(['AllDebrid'])])
  says([page.debridWaiting(['TorBox'])], false)
  await ordered('TorBox', 'Real-Debrid', 'AllDebrid')
  const moves = buttons().filter((name) => /^(Subir|Descer) /.test(name ?? ''))
  if (
    moves.join() !==
    'Descer TorBox,Subir Real-Debrid,Descer Real-Debrid,Subir AllDebrid'
  )
    throw new Error(`The moves are ${moves.join()}.`)
  // The refused one is the key to paste again.
  says([SERVICE_SITES.debrid('alldebrid').url])
}

/** Orders, removes and adds, each command by `press`. */
const changes =
  (press: (story: Play, name: string) => Promise<void>) =>
  async (story: Play) => {
    await several(story)
    await press(story, 'Subir AllDebrid')
    await ordered('TorBox', 'AllDebrid', 'Real-Debrid')
    await press(story, 'Subir AllDebrid')
    await ordered('AllDebrid', 'TorBox', 'Real-Debrid')
    await press(story, 'Descer AllDebrid')
    await ordered('TorBox', 'AllDebrid', 'Real-Debrid')
    await press(story, page.debridRemove + ' do AllDebrid')
    // Nothing goes before she confirms.
    await ordered('TorBox', 'AllDebrid', 'Real-Debrid')
    await press(story, 'Confirmar')
    await ordered('TorBox', 'Real-Debrid')
    await press(story, 'Premiumize')
    says([SERVICE_SITES.debrid('premiumize').url])
    const field = document.querySelector<HTMLElement>(
      `[aria-label="${page.debridKey}"]`,
    )
    if (!field) throw new Error('No field for the key.')
    await story.userEvent.click(field)
    await story.userEvent.keyboard('chave-de-teste')
    await press(story, page.debridSave)
    await press(story, 'Confirmar')
    await ordered('TorBox', 'Real-Debrid', 'Premiumize')
    says(['chave-de-teste'], false)
  }

const touch = changes(({ userEvent }, name) => pressing(userEvent)(name))
/** The remote's OK, on the button it stands on. */
const remote = changes(async ({ userEvent }, name) => {
  const button = (await find('[role=button]', name)) as HTMLElement
  button.focus()
  if (document.activeElement !== button)
    throw new Error(`The remote cannot stand on ${name}.`)
  await userEvent.keyboard('{Enter}')
})

export const PhoneNoDebridKey = debrid(false, [], none)
export const TVNoDebridKey = debrid(true, [], none)
export const PhoneOneDebridKey = debrid(false, CASA.debridKeys!, one)
export const TVOneDebridKey = debrid(true, CASA.debridKeys!, one)
export const PhoneSeveralDebridKeys = debrid(false, SEVERAL, several)
export const TVSeveralDebridKeys = debrid(true, SEVERAL, several)
export const PhoneChangingDebridKeys = debrid(false, SEVERAL, touch)
export const TVChangingDebridKeys = debrid(true, SEVERAL, remote)

/** An admin lets the Casa use the Chave do Finder (#3451): it has no key of
 * its own, its own key works, or its own needs fixing. */
async function lentAlone({ canvas }: Play) {
  await canvas.findByText(page.platformKeyMay)
  says([page.platformKeyCovers], false)
}
async function lentIdle({ canvas }: Play) {
  await canvas.findByText(/^Real-Debrid ativo: conta da Casa, premium até/)
  says([page.platformKeyMay])
  says([page.platformKeyCovers], false)
}
async function covers({ canvas }: Play) {
  await canvas.findByText(page.platformKeyCovers)
  says([page.platformKeyMay])
}
const LENT: Lent = { platformKey: true }
const COVERING: Lent = { platformKey: true, refused: ['real-debrid'] }
export const PhonePlatformKey = debrid(false, [], lentAlone, LENT)
export const TVPlatformKey = debrid(true, [], lentAlone, LENT)
export const PhonePlatformKeyIdle = debrid(
  false,
  CASA.debridKeys!,
  lentIdle,
  LENT,
)
export const PhonePlatformKeyCovers = debrid(
  false,
  CASA.debridKeys!,
  covers,
  COVERING,
)
export const TVPlatformKeyCovers = debrid(
  true,
  CASA.debridKeys!,
  covers,
  COVERING,
)

/** A Casa without a key asks for the Chave do Finder (#4022): the day it asked
 * takes the button's place. */
async function mayAsk({ canvas }: Play) {
  await canvas.findByText(page.keyRequest)
  says([page.keyRequestLead])
}
async function asks(story: Play) {
  await mayAsk(story)
  await story.userEvent.click(await story.canvas.findByText(page.keyRequest))
  await story.canvas.findByText(
    'Chave do Finder pedida em 20 nov 2026. Falta um admin responder.',
  )
  says([page.keyRequestLead], false)
}
export const PhoneKeyRequest = debrid(false, [], mayAsk, { mayAsk: true })
export const PhoneKeyRequested = debrid(false, [], asks, { mayAsk: true })
export const TVKeyRequest = debrid(true, [], mayAsk, { mayAsk: true })
export const TVKeyRequested = debrid(true, [], asks, { mayAsk: true })

/** Before anyone approves. */
export const PhoneAsking = { ...Phone, play: undefined }

export const PhoneCode = { ...Phone, play: reveal }

export const TVAsking = { ...TV, play: undefined }

export const TVCode = { ...TV, play: reveal }

export const PhoneRemoving = { ...Phone, play: removeDono }

export const TVRemoving = { ...TV, play: removeDono }
