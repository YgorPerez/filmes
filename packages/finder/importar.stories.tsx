import { FinderDevice } from './device'
import { ImportScreen, type Report } from './import-screen'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'

// Importar histórico on the phone and the TV (#2723): a file from
// Letterboxd, Trakt, IMDb or another CSV, the titles still to resolve, and
// the site. The phone opens it from Sua Conta, in her Você tab; the TV, from
// the menu, a page of its own outside her shell. Previa is a file read and
// not saved yet; Titulo, a title of it to look for in the Catálogo.

export default {
  title: 'Screens/Importar',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const QUEUE = [{ id: 'fila-1', name: 'O Farol', year: 2012 }]

const REPORT: Report = {
  source: 'letterboxd',
  facts: 128,
  notice: 'novo',
  matched: 127,
  ratings: 96,
  seen: 31,
  queue: QUEUE,
}

async function send(input: Record<string, unknown>) {
  if (input.original === 'lista.json') {
    if (!input.scale) return { needsScale: true }
    return {
      source: 'anilist',
      matched: 3,
      episodes: 8,
      rewatches: 1,
      rewatching: 0,
      manga: 2,
      adult: 0,
      outside: 1,
    }
  }
  if (input.action === 'queue') return { queue: QUEUE }
  if (input.action === 'search')
    return {
      films: [{ id: 'tt9000101', title: 'O Farol de Areia', year: 2012 }],
    }
  return REPORT
}

function Importar({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} {...(!television && { tab: 'you' })}>
      <ImportScreen
        name="Ana"
        television={television}
        send={send}
        back={press}
        history={press}
        web={press}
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

/** The device's file picker gives a file, and its preview opens. */
async function pickFile({ canvas, userEvent }: Play) {
  FinderDevice.pickImport = async () =>
    JSON.stringify({ original: 'letterboxd.zip', selection: 'arquivo-1' })
  await userEvent.click(canvas.getByText('Escolher arquivo'))
  await canvas.findByText('Confirmar importação')
}

async function resolveTitle({ canvas, userEvent }: Play) {
  await userEvent.click(canvas.getByText('Resolver títulos pendentes'))
  await userEvent.click(await canvas.findByText('O Farol (2012)'))
  await canvas.findByText('Confirmar O Farol de Areia (2012)')
}

export const Phone = {
  ...phone,
  render: () => <Importar television={false} />,
}

export const TV = { ...tv, render: () => <Importar television /> }

export const PhonePrevia = { ...Phone, play: pickFile }

export const PhoneAniList = {
  ...Phone,
  async play({ canvas, userEvent }: Play) {
    FinderDevice.pickImport = async () =>
      JSON.stringify({ original: 'lista.json', selection: 'arquivo-2' })
    await userEvent.click(canvas.getByText('Escolher arquivo'))
    await canvas.findByText('5 pontos')
  },
}

export const PhoneTitulo = { ...Phone, play: resolveTitle }

export const TVTitulo = { ...TV, play: resolveTitle }
