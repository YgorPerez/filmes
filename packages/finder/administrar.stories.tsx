import type { AdminPage } from './administration'
import { ENTER_WORDS, managersLine } from './household-page'
import { Manage } from './manage'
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
export const PhoneEnter = technical(ENTER_WORDS.title)
export const TVEnter = technical(ENTER_WORDS.title, true)
export const PhoneDevices = technical('Aparelhos')
export const TVDevices = technical('Aparelhos', true)

/** Before anyone approves. */
export const PhoneAsking = { ...Phone, play: undefined }

export const PhoneCode = { ...Phone, play: reveal }

export const TVAsking = { ...TV, play: undefined }

export const TVCode = { ...TV, play: reveal }

export const PhoneRemoving = { ...Phone, play: removeDono }

export const TVRemoving = { ...TV, play: removeDono }
