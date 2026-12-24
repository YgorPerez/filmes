import type { AdminPage } from './administration'
import { ENTER_WORDS, managersLine, serviceTitle } from './household-page'
import { Manage } from './manage'
import { SIGN_IN_WORDS } from './screens'
import { FAROL, HOUSEHOLD, MILAGRES } from './story-casa'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ACCOUNT, ORIGIN } from './story-you'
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
  service: 'premiumize',
  deepl: true,
  openSubtitles: false,
  access: { identifier: 'casa-moreira', configuredOn: '12/10/2026' },
  saved: true,
}

const CODE = 'ADM-0123ABCDEF'
const SUBTITLES = serviceTitle('opensubtitles')

function Administrar({
  television,
  section,
}: {
  television: boolean
  section?: string
}) {
  return (
    <ScreenFrame television={television}>
      <Manage
        account={ACCOUNT}
        id="3f2a9c0d1e4b7f3a"
        code={CODE}
        approval={{
          url: `${ORIGIN}/casas/casa-moreira?aparelho=3f2a9c0d1e4b7f3a&aprovar=${CODE}#tvs`,
          qr: QR,
        }}
        path="/casas/casa-moreira#tvs"
        part={section}
        managers={managersLine(HOUSEHOLD.members, 'ana')}
        search={async () => []}
        television={television}
        origin={ORIGIN}
        send={async () => CASA}
        serviceStatus={async () => ({
          deepl: { state: 'active', detail: { used: 182_400, limit: 500_000 } },
        })}
        onTheme={press}
        exit={press}
        signedOut={press}
      />
    </ScreenFrame>
  )
}

type Play = {
  canvasElement: HTMLElement
  canvas: {
    getByText: (text: string) => HTMLElement
    findByText: (text: string) => Promise<HTMLElement>
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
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
export const TVDevices = technical('Aparelhos', true)

/** Before anyone approves. */
export const PhoneAsking = { ...Phone, play: undefined }

export const PhoneCode = { ...Phone, play: reveal }

export const TVAsking = { ...TV, play: undefined }

export const TVCode = { ...TV, play: reveal }

export const PhoneRemoving = { ...Phone, play: removeDono }

export const TVRemoving = { ...TV, play: removeDono }
