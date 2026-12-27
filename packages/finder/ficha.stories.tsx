import type { Facet } from './facet-page'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { useStorySimilar } from './story-similar'
import {
  account,
  ANA,
  FILM,
  FILM_PAGE,
  listen,
  titleClient,
  writtenReader,
} from './story-titles'
import type { TitlePage } from './title-page'
import { TitleSections } from './title-sections'
import { pageRoom, pageWidth } from './viewport'
import { useViewport } from './viewport-root'

// The Ficha técnica of a title (#3818): on the phone each country, language
// and studio opens its page, but for a studio only TMDB knows; on the TV the
// same rows are words. The whole page is Screens/Filme.

export default {
  title: 'Screens/Ficha técnica',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const country = (id: string): Facet => ({ kind: 'country', id })

const PAGE: TitlePage = {
  ...FILM_PAGE,
  about: {
    imdbUrl: FILM_PAGE.about.imdbUrl,
    ficha: [
      { label: 'Duração', value: '1h44' },
      {
        label: 'Países',
        value: 'Brasil, Portugal, França',
        links: [
          { name: 'Brasil', facet: country('Q155') },
          { name: 'Portugal', facet: country('Q45') },
          { name: 'França', facet: country('Q142') },
        ],
      },
      {
        label: 'Idioma original',
        value: 'português',
        links: [
          { name: 'português', facet: { kind: 'language', id: 'Q5146' } },
        ],
      },
      { label: 'Direção', value: 'Helena Prates' },
      {
        label: 'Estúdios',
        value: 'Maré Filmes, Estúdio Azul',
        links: [
          { name: 'Maré Filmes', facet: { kind: 'studio', id: 'Q1' } },
          { name: 'Estúdio Azul' },
        ],
      },
    ],
  },
}

const animeClient = titleClient({
  ...PAGE,
  anime: true,
  about: {
    ...PAGE.about,
    sourceWorks: ['Do mangá Luz, de Aya Mori'],
    ficha: [...(PAGE.about.ficha ?? []), { label: 'Público', value: 'Seinen' }],
    voices: [{ id: 'Q701', name: 'Yuki Mar', character: 'Ki, Lua' }],
    animeTags: [
      { tag: 'coming of age', label: 'amadurecimento', spoiler: false },
      { tag: 'shapeshifting', label: 'metamorfose', spoiler: true },
    ],
  },
})
const client = titleClient(PAGE)
const press = () => undefined

let opened: unknown[] = []

function Ficha({
  television,
  anime,
}: {
  television: boolean
  anime?: boolean
}) {
  const { width } = useViewport()
  const similarList = useStorySimilar({ television })
  return (
    <ScreenFrame television={television} tab="today" scrolls={false}>
      <TitleSections
        title={FILM.title}
        group={false}
        rare={() => []}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={FILM.id}
        client={anime ? animeClient : client}
        television={television}
        open={press}
        openWeb={press}
        explore={(filters, actor) =>
          void (opened = actor ? [filters, actor] : [filters])
        }
        openFacet={television ? undefined : (...facet) => void (opened = facet)}
        askSimilar={press}
        similarList={similarList}
        reader={writtenReader(television ? undefined : press)}
        room={pageRoom(pageWidth(width, television), television, 'film')}
      >
        {({ draw }) => draw(null)}
      </TitleSections>
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    findByText: (text: string) => Promise<HTMLElement>
    findByLabelText: (text: string) => Promise<HTMLElement>
    queryByText: (text: string) => HTMLElement | null
    queryByLabelText: (text: string) => HTMLElement | null
  }
  userEvent: {
    keyboard: (keys: string) => Promise<void>
    click: (element: Element) => Promise<void>
  }
}

export const Phone = {
  ...phone,
  render: () => <Ficha television={false} />,
  play: async ({ canvas, userEvent }: Play) => {
    const studio = await canvas.findByLabelText('Estúdios: Maré Filmes')
    if (studio.getBoundingClientRect().height < 44)
      throw new Error('A name is too small to tap')
    await userEvent.click(studio)
    const said = JSON.stringify(opened)
    if (said !== '[{"kind":"studio","id":"Q1"},"Maré Filmes"]')
      throw new Error('Opened ' + said)
    await canvas.findByText('Estúdio Azul')
    if (canvas.queryByLabelText('Estúdios: Estúdio Azul'))
      throw new Error('A studio only TMDB knows opens a page')
    studio.scrollIntoView({ block: 'end' })
  },
}

export const PhoneLargeText = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Ficha television={false} />,
}

export const TV = {
  ...tv,
  render: () => <Ficha television />,
  play: async ({ canvas }: Play) => {
    await canvas.findByText('Maré Filmes, Estúdio Azul')
  },
}

async function animeDiscovery(
  { canvas, userEvent }: Play,
  television: boolean,
) {
  await canvas.findByText('Do mangá Luz, de Aya Mori')
  await canvas.findByText('Seinen')
  const voice = await canvas.findByLabelText('Yuki Mar · Ki, Lua')
  if (television) {
    voice.focus()
    await userEvent.keyboard('{Enter}')
  } else await userEvent.click(voice)
  if (JSON.stringify(opened) !== '[{"com":"Q701","ordem":"ano"},"Yuki Mar"]')
    throw new Error('Did not open the voice actor’s newest titles')
  await canvas.findByText('amadurecimento')
  if (canvas.queryByText('metamorfose')) throw new Error('A spoiler is visible')
  const fold = await canvas.findByText('Tags com spoilers')
  await userEvent.click(fold)
  await userEvent.click(await canvas.findByText('metamorfose'))
  if (JSON.stringify(opened) !== '[{"tag-anime":"shapeshifting"}]')
    throw new Error('Did not open the anime tag')
  await userEvent.click(fold)
  fold.parentElement?.scrollIntoView({ block: 'end' })
}

export const AnimePhone = {
  ...phone,
  render: () => <Ficha television={false} anime />,
  play: (play: Play) => animeDiscovery(play, false),
}
export const AnimeTV = {
  ...tv,
  render: () => <Ficha television anime />,
  play: (play: Play) => animeDiscovery(play, true),
}
