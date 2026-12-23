import type { AdminPage } from './administration'
import { managersLine } from './household-page'
import { Manage } from './manage'
import { FAROL, HOUSEHOLD, MILAGRES } from './story-casa'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ACCOUNT, ORIGIN } from './story-you'

// Administrar a Casa on the phone and the TV (#2723): the code a Dono types
// on the site, then, once she says Já autorizei, the Casa's settings folded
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
  devices: ['aparelho-7f3a', 'aparelho-c21e'],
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
        id="aparelho-7f3a"
        code="482913"
        path="/casas/casa-moreira#tvs"
        section={section}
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

/** The code a Dono types on the site, and who can. */
export const PhoneCode = {
  ...phone,
  render: () => <Administrar television={false} section="Coleção" />,
}

/** The part she tapped on the Casa opens alone (#2988). */
export const PhoneCollection = {
  ...PhoneCode,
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
