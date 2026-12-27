import { useState } from 'react'
import { Text } from 'react-native'
import { Choice } from './access'
import type { Facet } from './facet-page'
import { onTv, settles } from './story-press'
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
import type { CreditVisit, TitlePage } from './title-page'
import { TitleSections } from './title-sections'
import { pageRoom, pageWidth } from './viewport'
import { useViewport } from './viewport-root'

// The Ficha técnica of a title (#3818, #4519): each country, language and
// studio opens its page, on the phone and the TV, but for a studio with none.
// The whole page is Screens/Filme.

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

const client = titleClient(PAGE)
const press = () => undefined

let opened: unknown[] = []
const opens = (...facet: unknown[]) => void (opened = facet)

function Ficha({
  television,
  returned,
  openFacet = opens,
}: {
  television: boolean
  returned?: CreditVisit
  openFacet?: (facet: Facet, name: string, role: string) => void
}) {
  const { width } = useViewport()
  const similarList = useStorySimilar({ television })
  return (
    <ScreenFrame television={television} tab="today" scrolls={false}>
      <TitleSections
        title={FILM.title}
        attendees={[ANA.person]}
        rare={() => []}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={FILM.id}
        client={client}
        television={television}
        open={press}
        openName={press}
        explore={press}
        openFacet={openFacet}
        returned={returned}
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
    queryByLabelText: (text: string) => HTMLElement | null
  }
  userEvent: {
    click: (element: Element) => Promise<void>
    keyboard: (keys: string) => Promise<void>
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
    if (said !== '[{"kind":"studio","id":"Q1"},"Maré Filmes","Estúdios"]')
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

/** The TV mounts the title again when she is back from a page of its Ficha. */
function FacetTrip() {
  const [visit, setVisit] = useState<CreditVisit>()
  const [away, setAway] = useState(false)
  return away ? (
    <Choice onPress={() => setAway(false)}>
      <Text>Voltar de {visit?.name}</Text>
    </Choice>
  ) : (
    <Ficha
      television
      returned={visit}
      openFacet={({ id }, name, role) => {
        setVisit({ id, name, role })
        setAway(true)
      }}
    />
  )
}

/** OK on a studio, a country or a language opens its page, and Back lands on
 * the same name (#4519). */
export const TV = {
  ...tv,
  render: () => <FacetTrip />,
  play: ({ canvas, userEvent }: Play) =>
    onTv(async () => {
      for (const words of [
        'Estúdios: Maré Filmes',
        'Países: Portugal',
        'Idioma original: português',
      ]) {
        const name = await canvas.findByLabelText(words)
        name.focus()
        await userEvent.keyboard('{Enter}')
        await userEvent.click(
          await canvas.findByText('Voltar de ' + words.split(': ')[1]),
        )
        await settles(() => {
          const at = document.activeElement?.getAttribute('aria-label')
          if (at !== words) throw new Error(`The focus is on ${at}`)
        })
      }
      await canvas.findByText('Estúdio Azul')
      if (canvas.queryByLabelText('Estúdios: Estúdio Azul'))
        throw new Error('A studio with no page opens one')
    }),
}
