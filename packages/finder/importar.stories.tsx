import { FileTransfer } from './file-transfer'
import { FinderDevice } from './device'
import { ImportScreen, type Report } from './import-screen'
import { SERVICES_WORDS } from './service-connections'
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
  if (input.original === 'SimklBackup.json')
    return {
      source: 'simkl',
      notice: 'simkl',
      facts: 0,
      matched: 0,
      shows: 2,
      episodes: 4,
      adult: 1,
      unresolvedShows: 0,
      unresolvedEpisodes: 0,
    }
  if (input.original === 'lista.xml')
    return {
      source: 'myanimelist',
      matched: 41,
      episodes: 512,
      rewatches: 2,
      rewatching: 0,
      manga: 0,
      adult: 0,
      outside: 1,
    }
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

function Importar({
  television,
  openMyAnimeList,
}: {
  television: boolean
  openMyAnimeList?: () => void
}) {
  return (
    <ScreenFrame television={television} {...(!television && { tab: 'you' })}>
      <ImportScreen
        name="Ana"
        television={television}
        send={send}
        back={press}
        history={press}
        web={press}
        openMyAnimeList={openMyAnimeList}
      />
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    queryByText: (text: string) => HTMLElement | null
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

/** She is getting MyAnimeList's file, and comes back to this (#5146). */
export const PhoneMyAnimeList = {
  ...phone,
  render: () => <Importar television={false} openMyAnimeList={press} />,
}
export const PhoneMyAnimeListDone = {
  ...PhoneMyAnimeList,
  async play({ canvas, userEvent }: Play) {
    const { pick, back } = SERVICES_WORDS.file.step
    FinderDevice.pickImport = async () =>
      JSON.stringify({ original: 'lista.xml', selection: 'arquivo-4' })
    await userEvent.click(canvas.getByText(pick))
    await userEvent.click(await canvas.findByText('Confirmar importação'))
    await canvas.findByText(back)
    await canvas.findByText(SERVICES_WORDS.file.step.done('MyAnimeList'))
  },
}
/** She picked another service's file there: it is in, and starts nothing. */
export const PhoneMyAnimeListOther = {
  ...PhoneMyAnimeList,
  async play({ canvas, userEvent }: Play) {
    const { pick, done, other } = SERVICES_WORDS.file.step
    FinderDevice.pickImport = async () =>
      JSON.stringify({ original: 'letterboxd.zip', selection: 'arquivo-5' })
    await userEvent.click(canvas.getByText(pick))
    await userEvent.click(await canvas.findByText('Confirmar importação'))
    await canvas.findByText(other('MyAnimeList', 'Letterboxd'))
    await canvas.findByText('Resolver títulos pendentes')
    if (canvas.queryByText(done('MyAnimeList')))
      throw new Error('It says the send begins, and nothing begins it')
  },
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

export const PhoneSimkl = {
  ...Phone,
  async play({ canvas, userEvent }: Play) {
    FinderDevice.pickImport = async () =>
      JSON.stringify({ original: 'SimklBackup.json', selection: 'arquivo-3' })
    await userEvent.click(canvas.getByText('Escolher arquivo'))
    await canvas.findByText('Confirmar importação')
  },
}

export const PhoneTitulo = { ...Phone, play: resolveTitle }

export const TVSimkl = {
  ...tv,
  render: () => (
    <ScreenFrame television>
      <FileTransfer person="ana" television picker={press} />
    </ScreenFrame>
  ),
  async play({ canvas, userEvent }: Play) {
    const prior = FinderDevice.call
    FinderDevice.call = async () =>
      JSON.stringify({
        operation: 'tv',
        kind: 'import',
        stage: 'preview',
        source: 'Celular',
        destination: 'TV',
        original: 'SimklBackup.json',
        report: await send({ original: 'SimklBackup.json' }),
      })
    try {
      await userEvent.click(
        canvas.getByText('Importar, exportar ou restaurar arquivos'),
      )
      await canvas.findByText('Confirmar importação')
    } finally {
      FinderDevice.call = prior
    }
  },
}

export const TVTitulo = { ...TV, play: resolveTitle }
