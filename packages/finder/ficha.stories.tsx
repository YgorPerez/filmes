import { line, noPlayback } from './story-title-list'
import { useState } from 'react'
import face from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import { Text } from 'react-native'
import { Choice } from './access'
import type { Facet } from './facet-page'
import { onTv, settles } from './story-press'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { useStorySimilar } from './story-similar'
import { STUDIO_LOGOS } from './story-studios'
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

// The Ficha técnica of a title (#3818, #4519, #4524): portraits, studio logos,
// flags, and the rest in words. Each name opens its page, on the phone and the
// TV, but for one with none.
// The whole page is Screens/Filme.

export default {
  title: 'Screens/Ficha técnica',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const country = (id: string): Facet => ({ kind: 'country', id })
const studio = (id: string): Facet => ({ kind: 'studio', id })
const WRITERS = ['Caio Vilela', 'Iara Souto', 'Dora Lins', 'Beto Maia']

const PAGE: TitlePage = {
  ...FILM_PAGE,
  about: {
    imdbUrl: FILM_PAGE.about.imdbUrl,
    // The service that brought it to her (#4231).
    services: [{ name: 'Simkl', page: 'https://simkl.com/movies/101' }],
    ficha: [
      { label: 'Duração', value: '1h44' },
      {
        label: 'Países',
        value: 'Brasil, Portugal, União Soviética, Alemanha Nazi',
        look: 'countries',
        links: [
          { name: 'Brasil', code: 'BR', facet: country('Q155') },
          { name: 'Portugal', code: 'PT', facet: country('Q45') },
          // Gone, with a code and no flag, and one with neither.
          { name: 'União Soviética', code: 'SUHH', facet: country('Q15180') },
          { name: 'Alemanha Nazi', facet: country('Q7318') },
        ],
      },
      {
        label: 'Idioma original',
        value: 'português',
        links: [
          { name: 'português', facet: { kind: 'language', id: 'Q5146' } },
        ],
      },
      {
        label: 'Direção',
        value: 'Helena Prates',
        look: 'faces',
        credits: [{ id: 'Q9000001', name: 'Helena Prates', photo: face }],
      },
      {
        label: 'Roteiro',
        value: ['Helena Prates', ...WRITERS].join(', '),
        look: 'faces',
        credits: [
          { id: 'Q9000001', name: 'Helena Prates', photo: face },
          ...WRITERS.map((name, n) => ({ id: `Q900002${n}`, name })),
        ],
      },
      {
        label: 'Montagem',
        value: 'Noemi Prado',
        credits: [{ id: 'Q9000030', name: 'Noemi Prado' }],
      },
      {
        label: 'Música',
        value: 'Fábio Nunes',
        look: 'faces',
        credits: [{ name: 'Fábio Nunes' }],
      },
      {
        label: 'Estúdios',
        value: 'Maré Filmes, Norte, Rubra, Estúdio Quebrado, Estúdio Azul',
        look: 'studios',
        links: [
          { name: 'Maré Filmes', logo: STUDIO_LOGOS.dark, facet: studio('Q1') },
          { name: 'Norte', logo: STUDIO_LOGOS.light, facet: studio('Q2') },
          { name: 'Rubra', logo: STUDIO_LOGOS.color, facet: studio('Q3') },
          {
            name: 'Estúdio Quebrado',
            logo: STUDIO_LOGOS.broken,
            facet: studio('Q4'),
          },
          { name: 'Estúdio Azul' },
        ],
      },
      { label: 'Distribuição', value: 'Vitral' },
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
const opens = (...facet: unknown[]) => void (opened = facet)
const opensName = (visit: CreditVisit) => void (opened = [visit])

function Ficha({
  television,
  anime,
  returned,
  openFacet = opens,
  openName = opensName,
}: {
  television: boolean
  anime?: boolean
  returned?: CreditVisit
  openName?: (visit: CreditVisit) => void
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
        client={anime ? animeClient : client}
        television={television}
        open={press}
        openName={openName}
        explore={(filters) => void (opened = [filters])}
        openFacet={openFacet}
        returned={returned}
        askSimilar={press}
        similarList={similarList}
        reader={writtenReader(television ? undefined : press)}
        room={pageRoom(pageWidth(width, television), television, 'film')}
      >
        {({ draw, list }) => draw(television && list(noPlayback))}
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
    queryByRole: (role: string, named: { name: string }) => HTMLElement | null
    getAllByTestId: (id: string) => HTMLElement[]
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
    if (canvas.queryByRole('button', { name: 'Estúdios: Estúdio Azul' }))
      throw new Error('A studio only TMDB knows opens a page')
    // One logo is dark and one is light: both stand on the plate.
    if (canvas.getAllByTestId('studio-logo').length !== 3)
      throw new Error('A logo that does not come stays')
    await canvas.findByText('Estúdio Quebrado')
    // Once, with both of her roles, and her page opens on the first.
    await userEvent.click(
      await canvas.findByLabelText('Helena Prates, Direção, Roteiro'),
    )
    const [visit] = opened as CreditVisit[]
    if (visit?.id !== 'Q9000001' || visit.role !== 'Direção')
      throw new Error('Opened ' + JSON.stringify(opened))
    // No photo and no page: her initials.
    await canvas.findByText('FN')
    if (canvas.queryByLabelText('Beto Maia, Roteiro'))
      throw new Error('More than three of a role')
    await userEvent.click(
      await canvas.findByLabelText('Equipe principal: mais 2'),
    )
    const last = await canvas.findByLabelText('Beto Maia, Roteiro')
    last.scrollIntoView({ block: 'center' })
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
      openName={(next) => {
        setVisit(next)
        setAway(true)
      }}
    />
  )
}

/** OK on a person, a studio, a country or a language opens its page, and Back
 * lands on the same name (#4519), whom the tap unfolded too. */
export const TV = {
  ...tv,
  render: () => <FacetTrip />,
  play: ({ canvas, userEvent }: Play) =>
    onTv(async () => {
      await settles(() => void line('Sobre'))
      await userEvent.click(line('Sobre'))
      const lands = (words: string) =>
        settles(() => {
          const at = document.activeElement?.getAttribute('aria-label')
          if (at !== words) throw new Error(`The focus is on ${at}`)
        })
      const visits = async (words: string, name: string) => {
        const piece = await canvas.findByLabelText(words)
        piece.focus()
        await userEvent.keyboard('{Enter}')
        await userEvent.click(await canvas.findByText('Voltar de ' + name))
        await lands(words)
      }
      const more = await canvas.findByLabelText('Equipe principal: mais 2')
      more.focus()
      await userEvent.keyboard('{Enter}')
      await lands('Dora Lins, Roteiro')
      await visits('Beto Maia, Roteiro', 'Beto Maia')
      await visits('Helena Prates, Direção, Roteiro', 'Helena Prates')
      await visits('Montagem: Noemi Prado', 'Noemi Prado')
      await visits('Estúdios: Maré Filmes', 'Maré Filmes')
      await visits('Países: Portugal', 'Portugal')
      await visits('Idioma original: português', 'português')
      await canvas.findByText('Estúdio Azul')
      if (canvas.queryByRole('button', { name: 'Estúdios: Estúdio Azul' }))
        throw new Error('A studio with no page opens one')
    }),
}

async function animeDiscovery(
  { canvas, userEvent }: Play,
  television: boolean,
) {
  if (television) {
    await settles(() => void line('Sobre'))
    await userEvent.click(line('Sobre'))
  }
  await canvas.findByText('Do mangá Luz, de Aya Mori')
  await canvas.findByText('Seinen')
  const voice = await canvas.findByLabelText('Yuki Mar · Ki, Lua')
  if (television) {
    voice.focus()
    await userEvent.keyboard('{Enter}')
  } else await userEvent.click(voice)
  if (
    JSON.stringify(opened) !==
    '[{"id":"Q701","name":"Yuki Mar","role":"Vozes"}]'
  )
    throw new Error('Did not open the voice actor’s page')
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
