import { Choice } from './access'
import { TitleCard } from './cinema'
import type { Filters } from './discovery'
import { facetChrome, facetGroups, facetQuery } from './facet-chrome'
import type { FacetAnswer, FacetTitles } from './facet-titles'
import { FacetView, type FacetViewProps } from './facet-view'
import { FULL_SHELF } from './story-films'
import { framed, framedLargeText, phone } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { posterGrid } from './viewport'
import { useViewport } from './viewport-root'

// The page of a studio, a country or an original language on the phone
// (#3818, paths `/estudio/$id`, `/pais/$id` and `/idioma/$id`), over the
// title that opened it: the site's is Screens/Página de estúdio, país ou
// idioma. The TV has none of them, so there is no TV story.

export default {
  title: 'Screens/Estúdio, país e idioma',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const BRASIL = {
  kind: 'country',
  id: 'Q155',
  name: 'Brasil',
  total: 126,
  shows: 0,
  seen: 15,
} as const

const OPTIONS = {
  genres: [
    { id: 'Drama', label: 'Drama' },
    { id: 'Comedy', label: 'Comédia' },
  ],
  moods: [],
  countries: [],
  languages: [],
  services: [{ id: 8, name: 'Netflix' }],
  awards: [],
  curatedLists: [],
  tags: [],
  topRated: { size: 250 },
  serviceRow: [{ id: 8, name: 'Netflix', logo: null }],
}

const answer = (
  filters: Filters,
  page: FacetAnswer['page'] = BRASIL,
  films = FULL_SHELF,
): FacetAnswer => ({
  page,
  films,
  total: films.length,
  next: null,
  groups: facetGroups(OPTIONS, BRASIL),
  chrome: facetChrome(facetQuery(filters), OPTIONS),
})

const titlesOf = (first: FacetAnswer): FacetTitles => ({
  first,
  films: first.films,
  next: null,
})

const press = () => undefined

/** What the last press asked for, for the plays below. */
let did: unknown[] = []
const does =
  (what: string) =>
  (...args: unknown[]) =>
    void (did = [what, ...args])

function Pais({
  filters = { ordem: 'ano' },
  page,
  films,
  read,
  name,
  explore = does('explore'),
}: {
  filters?: Filters
  page?: FacetAnswer['page']
  films?: typeof FULL_SHELF
  read?: Partial<FacetViewProps['read']>
  name?: string
  explore?: (() => void) | null
}) {
  const { width } = useViewport()
  const posters = posterGrid(width, false, 'medium')
  const first = answer(filters, page, films)
  return (
    <ScreenFrame television={false} tab="today" layout="wide">
      <FacetView
        facet={BRASIL}
        name={name}
        filters={filters}
        posters={posters}
        read={{
          titles: titlesOf(first),
          last: first,
          failed: false,
          reading: false,
          stopped: false,
          retry: press,
          reorder: does('reorder'),
          ...read,
        }}
        card={(film) => (
          <Choice key={film.id} card width={posters.cardWidth} onPress={press}>
            <TitleCard caption lettering film={film} />
          </Choice>
        )}
        back={does('back')}
        share={does('share')}
        explore={explore ?? undefined}
        edit={does('edit')}
        apply={does('apply')}
      />
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    getByText: (text: string | RegExp) => HTMLElement
    queryByText: (text: string | RegExp) => HTMLElement | null
    getByLabelText: (text: string | RegExp) => HTMLElement
    queryByLabelText: (text: string | RegExp) => HTMLElement | null
  }
  userEvent: { click: (element: Element) => Promise<void> }
}

const asked = (...expected: unknown[]) => {
  const said = JSON.stringify(did.slice(0, expected.length))
  if (said !== JSON.stringify(expected))
    throw new Error(`Asked for ${said}, not ${JSON.stringify(expected)}`)
}

/** How much of it she has seen, Explorar's filters without a Destaque, and the
 * ways out. */
export const Phone = {
  ...phone,
  render: () => <Pais />,
  play: async ({ canvas, userEvent }: Play) => {
    canvas.getByText('126 filmes, 12% vistos')
    if (canvas.queryByLabelText('Lançamentos'))
      throw new Error('A Destaque of Explorar is on the page')
    await userEvent.click(canvas.getByText('Compartilhar'))
    asked('share')
    await userEvent.click(canvas.getByText('Ver no Explorar'))
    asked('explore')
    await userEvent.click(canvas.getByLabelText('Filtros'))
    asked('edit')
    await userEvent.click(canvas.getByLabelText('Ordenar e exibir: Mais novos'))
    asked('edit', 'ordem')
    await userEvent.click(canvas.getByLabelText('Voltar'))
    asked('back')
  },
}

/** A filter narrows the grid and never says another total, and its chip takes
 * it out and keeps the order. */
export const PhoneFiltered = {
  ...phone,
  render: () => (
    <Pais
      filters={{ genero: 'Drama', ordem: 'ano' }}
      films={FULL_SHELF.slice(0, 3)}
    />
  ),
  play: async ({ canvas, userEvent }: Play) => {
    canvas.getByText('126 filmes, 12% vistos')
    await userEvent.click(canvas.getByLabelText('Tirar Drama'))
    asked('apply', { ordem: 'ano' })
  },
}

/** Filters that leave nothing: the way back keeps the order. */
export const PhoneNothingLeft = {
  ...phone,
  render: () => <Pais filters={{ genero: 'Drama', ordem: 'ano' }} films={[]} />,
  play: async ({ canvas, userEvent }: Play) => {
    canvas.getByText('Tire um filtro, ou todos para ver a página inteira.')
    await userEvent.click(canvas.getByText('Limpar filtros'))
    asked('apply', { ordem: 'ano' })
  },
}

/** A country that is no title's main one: no filter to offer. */
export const PhoneEmpty = {
  ...phone,
  render: () => <Pais page={{ ...BRASIL, total: 0, seen: 0 }} films={[]} />,
  play: ({ canvas }: Play) => {
    canvas.getByText('Nenhum título aqui ainda')
    if (canvas.queryByLabelText('Filtros'))
      throw new Error('An empty page offers filters')
  },
}

/** A studio only TMDB has: Explorar has no filter for it yet (#3819). */
export const PhoneOnlyOnTmdb = {
  ...phone,
  render: () => (
    <Pais
      page={{
        kind: 'studio',
        id: 'tmdb-company-601',
        name: 'Northlight',
        total: 2,
        shows: 0,
        seen: 0,
      }}
      films={FULL_SHELF.slice(0, 2)}
      explore={null}
    />
  ),
  play: ({ canvas }: Play) => {
    canvas.getByText('2 filmes, nenhum visto')
    canvas.getByText('Compartilhar')
    if (canvas.queryByText('Ver no Explorar'))
      throw new Error('Explorar has no filter for this studio')
  },
}

/** From the Ficha the name is there while the titles are read. */
export const PhoneOpening = {
  ...phone,
  render: () => (
    <Pais name="Brasil" read={{ titles: undefined, last: undefined }} />
  ),
}

/** From a link nothing is known yet. */
export const PhoneOpeningLink = {
  ...phone,
  render: () => <Pais read={{ titles: undefined, last: undefined }} />,
}

export const PhoneNotOpened = {
  ...phone,
  render: () => (
    <Pais read={{ titles: undefined, last: undefined, failed: true }} />
  ),
}

export const PhoneUnknown = {
  ...phone,
  render: () => <Pais page={null} films={[]} />,
  play: ({ canvas }: Play) => {
    canvas.getByText('Esse país não está no Catálogo')
  },
}

/** The next titles did not come: she asks for them again. */
export const PhoneStopped = {
  ...phone,
  render: () => <Pais read={{ stopped: true, more: does('more') }} />,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(canvas.getByText('Mais resultados'))
    asked('more')
  },
}

export const PhoneLargeText = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Pais filters={{ genero: 'Drama', ordem: 'ano' }} />,
}
