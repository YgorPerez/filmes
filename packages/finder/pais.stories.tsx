import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { Choice } from './access'
import { TitleCard } from './cinema'
import type { Filters } from './discovery'
import { facetChrome, facetGroups, facetQuery } from './facet-chrome'
import type { FacetAnswer, FacetTitles } from './facet-titles'
import { FacetView, type FacetViewProps } from './facet-view'
import { FULL_SHELF } from './story-films'
import { onTv, settles } from './story-press'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { posterGrid } from './viewport'
import { useViewport } from './viewport-root'

// The page of a studio, a country or an original language on the phone
// (#3818) and the TV (#4519), paths `/estudio/$id`, `/pais/$id` and
// `/idioma/$id`, over the title that opened it: the site's is Screens/Página de
// estúdio, país ou idioma.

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
  television = false,
  filters = { ordem: 'ano' },
  page,
  films,
  read,
  name,
  explore = does('explore'),
  ...others
}: {
  television?: boolean
  filters?: Filters
  page?: FacetAnswer['page']
  films?: typeof FULL_SHELF
  read?: Partial<FacetViewProps['read']>
  name?: string
  explore?: () => void
} & Partial<Pick<FacetViewProps, 'returned' | 'opened' | 'picked' | 'apply'>>) {
  const { width } = useViewport()
  const posters = posterGrid(width, television, 'medium')
  const first = answer(filters, page, films)
  return (
    <ScreenFrame television={television} tab="today" layout="wide">
      <FacetView
        television={television}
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
        card={(film, lands) => (
          <Choice
            key={film.id}
            card
            preferred={lands}
            width={posters.cardWidth}
            onPress={press}
          >
            <TitleCard caption lettering film={film} />
          </Choice>
        )}
        back={does('back')}
        share={does('share')}
        explore={explore}
        edit={does('edit')}
        apply={does('apply')}
        {...others}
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
  userEvent: {
    click: (element: Element) => Promise<void>
    keyboard: (keys: string) => Promise<void>
  }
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

/** A studio only TMDB has goes to Explorar as any other (#3820). */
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
    />
  ),
  play: async ({ canvas, userEvent }: Play) => {
    canvas.getByText('2 filmes, nenhum visto')
    await userEvent.click(canvas.getByText('Ver no Explorar'))
    asked('explore')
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

/** A filter whose titles did not come (#3808): the page stays, and she asks
 * again, changes the filters or takes them out. */
export const PhoneFilterNotOpened = {
  ...phone,
  render: () => (
    <Pais
      filters={{ genero: 'Drama', ordem: 'ano' }}
      read={{ titles: undefined, failed: true, retry: does('retry') }}
    />
  ),
  play: async ({ canvas, userEvent }: Play) => {
    canvas.getByText('Brasil')
    canvas.getByText('126 filmes, 12% vistos')
    if (canvas.queryByText('Ir para o início'))
      throw new Error('The failure of a filter took the page')
    await userEvent.click(canvas.getByLabelText('Filtros, 1 ligados'))
    asked('edit')
    await userEvent.click(canvas.getByText('Tentar de novo'))
    asked('retry')
    await userEvent.click(canvas.getByText('Limpar filtros'))
    asked('apply', { ordem: 'ano' })
    await userEvent.click(canvas.getByLabelText('Voltar'))
    asked('back')
  },
}

/** The same with only another order: there is no filter to take out. */
export const PhoneOrderNotOpened = {
  ...phone,
  render: () => (
    <Pais
      filters={{}}
      read={{ titles: undefined, failed: true, retry: does('retry') }}
    />
  ),
  play: async ({ canvas, userEvent }: Play) => {
    if (canvas.queryByText('Limpar filtros')) throw new Error('No filter is on')
    await userEvent.click(canvas.getByText('Tentar de novo'))
    asked('retry')
  },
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

const says = (piece: Element) =>
  piece.getAttribute('aria-label') ?? piece.textContent

/** Where the remote is. */
const focused = (words: string) => () => {
  // With no focus the body has it, and it says every word of the page.
  const at = document.activeElement?.closest('[role=button]')
  if (!at || !says(at)?.includes(words))
    throw new Error(`The focus is on ${at && says(at)}`)
}

/** Mounts the page again: a browser is no TV until the play says so. */
let mount: () => void = press

function OnTv({ children }: { children: ReactNode }) {
  const [times, again] = useState(0)
  useEffect(() => {
    mount = () => again((n) => n + 1)
  }, [])
  return <Fragment key={times}>{children}</Fragment>
}

/** Where the remote starts as the page opens: on one piece alone. */
async function starts(words: string) {
  mount()
  await settles(() => {
    focused(words)()
    const asking = document.querySelectorAll('[data-tv-focus]').length
    if (asking !== 1) throw new Error(`${asking} pieces ask for the focus`)
  })
}

const [FIRST, , THIRD] = FULL_SHELF

/** The page as the app holds it: a press reads its titles, and the last answer
 * stays until they come. */
function Reading(props: Pick<Parameters<typeof Pais>[0], 'filters'>) {
  const [filters, setFilters] = useState(props.filters ?? {})
  const [picked, pick] = useState<string>()
  const [last, setLast] = useState(() => answer(filters))
  const [read, setRead] = useState(filters)
  useEffect(() => {
    if (read === filters) return
    const timer = setTimeout(() => {
      setLast(answer(filters))
      setRead(filters)
    }, 100)
    return () => clearTimeout(timer)
  }, [filters, read])
  return (
    <Pais
      television
      filters={filters}
      picked={picked}
      read={{ last, ...(read !== filters && { titles: undefined }) }}
      apply={(next, key) => {
        setFilters(next)
        pick(key)
      }}
    />
  )
}

/** The remote lands on the first title, with Explorar beside the filters and
 * nothing to share. */
export const TV = {
  ...tv,
  render: () => (
    <OnTv>
      <Pais television />
    </OnTv>
  ),
  play: ({ canvas, userEvent }: Play) =>
    onTv(async () => {
      canvas.getByText('126 filmes, 12% vistos')
      await starts(FIRST!.title)
      if (canvas.queryByText('Compartilhar') ?? canvas.queryByText('Voltar'))
        throw new Error('The TV shares the page, or repeats the remote’s Back')
      const ok = async (words: string) => {
        canvas.getByLabelText(words).focus()
        await userEvent.keyboard('{Enter}')
      }
      await ok('Filtros')
      asked('edit')
      await ok('Ordenar e exibir: Mais novos')
      asked('edit', 'ordem')
      canvas
        .getByText('Ver no Explorar')
        .closest<HTMLElement>('[role=button]')!
        .focus()
      await userEvent.keyboard('{Enter}')
      asked('explore')
    }),
}

/** A chip keeps the focus while its titles are read; one that goes away with
 * its filter leaves it to the first title. */
export const TVFiltered = {
  ...tv,
  render: () => (
    <OnTv>
      <Reading filters={{ genero: 'Drama', ordem: 'ano' }} />
    </OnTv>
  ),
  play: ({ canvas, userEvent }: Play) =>
    onTv(async () => {
      await starts(FIRST!.title)
      canvas.getByLabelText('Filmes').focus()
      await userEvent.keyboard('{Enter}')
      await settles(focused('Filmes, incluído'))
      canvas.getByLabelText('Tirar Drama').focus()
      await userEvent.keyboard('{Enter}')
      await settles(focused(FIRST!.title))
      if (canvas.queryByLabelText('Tirar Drama'))
        throw new Error('Drama is still on')
    }),
}

/** Back from a title of the page, the remote is on its poster. */
export const TVReturned = {
  ...tv,
  render: () => (
    <OnTv>
      <Pais television opened={THIRD!.id} />
    </OnTv>
  ),
  play: () => onTv(() => starts(THIRD!.title)),
}

/** Back from Filtros, from a chip's page and from Explorar, it is on what
 * opened each. */
export const TVBackFromFilters = {
  ...tv,
  render: () => (
    <OnTv>
      <Pais television returned="filters" />
    </OnTv>
  ),
  play: () => onTv(() => starts('Filtros')),
}
export const TVBackFromChip = {
  ...tv,
  render: () => (
    <OnTv>
      <Pais television returned="genero" />
    </OnTv>
  ),
  play: () => onTv(() => starts('Gênero')),
}
export const TVBackFromExplore = {
  ...tv,
  render: () => (
    <OnTv>
      <Pais television returned="explore" />
    </OnTv>
  ),
  play: () => onTv(() => starts('Ver no Explorar')),
}

/** Filters that leave nothing: OK takes them out. */
export const TVNothingLeft = {
  ...tv,
  render: () => (
    <OnTv>
      <Pais television filters={{ genero: 'Drama', ordem: 'ano' }} films={[]} />
    </OnTv>
  ),
  play: ({ userEvent }: Play) =>
    onTv(async () => {
      await starts('Limpar filtros')
      await userEvent.keyboard('{Enter}')
      asked('apply', { ordem: 'ano' })
    }),
}

export const TVFilterNotOpened = {
  ...tv,
  render: () => (
    <OnTv>
      <Pais
        television
        filters={{ genero: 'Drama', ordem: 'ano' }}
        read={{ titles: undefined, failed: true, retry: does('retry') }}
      />
    </OnTv>
  ),
  play: ({ userEvent }: Play) =>
    onTv(async () => {
      await starts('Tentar de novo')
      await userEvent.keyboard('{Enter}')
      asked('retry')
    }),
}

export const TVEmpty = {
  ...tv,
  render: () => (
    <OnTv>
      <Pais television page={{ ...BRASIL, total: 0, seen: 0 }} films={[]} />
    </OnTv>
  ),
  play: () => onTv(() => starts('Ver no Explorar')),
}

export const TVOpening = {
  ...tv,
  render: () => (
    <OnTv>
      <Pais
        television
        name="Brasil"
        read={{ titles: undefined, last: undefined }}
      />
    </OnTv>
  ),
}

export const TVUnknown = {
  ...tv,
  render: () => (
    <OnTv>
      <Pais television page={null} films={[]} />
    </OnTv>
  ),
}

export const TVLargeText = {
  ...tv,
  decorators: [framedLargeText],
  render: () => (
    <OnTv>
      <Pais television filters={{ genero: 'Drama', ordem: 'ano' }} />
    </OnTv>
  ),
}
