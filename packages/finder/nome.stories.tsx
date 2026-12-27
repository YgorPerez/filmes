import { useState } from 'react'
import farol from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import { Choice } from './access'
import { TitleCard } from './cinema'
import type { PageTitles } from './facet-titles'
import type { NameAnswer, NameHeader } from './name-page'
import type { NameSearch } from './name-search'
import { NameView, type NameViewProps } from './name-view'
import { FULL_SHELF } from './story-films'
import { onTv, settles } from './story-press'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { posterGrid } from './viewport'
import { useViewport } from './viewport-root'

// The page of a person on the phone and the TV (#4518, path `/nome/$id`), over
// the title that opened it: the site's is Screens/Página de nome.

export default {
  title: 'Screens/Nome',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const FIRST =
  'Helena Prates nasceu no Recife e cresceu entre os sets do pai, eletricista de cinema. Dirigiu o primeiro curta aos 19 anos, com uma câmera emprestada, e nunca mais trabalhou em outra coisa. Os filmes dela voltam sempre ao litoral, às famílias que ficaram e às que foram embora.'
const REST =
  'Desde 2012 divide a direção com a escrita dos próprios roteiros. Também produz os primeiros filmes de diretoras da região.'

const HELENA: NameHeader = {
  id: 'Q9000001',
  name: 'Helena Prates',
  total: 26,
  shows: 2,
  seen: 3,
  photo: farol,
  born: 'Nasceu em 3 de novembro de 1971, em Recife.',
  biography: { text: FIRST, more: true, language: 'pt' },
  roles: [
    { key: 'direcao', label: 'Direção' },
    { key: 'roteiro', label: 'Roteiro' },
    { key: 'elenco', label: 'Elenco' },
  ],
  kinds: ['film', 'show'],
  yours: ['Você disse: “o mar dela me pega sempre”', 'Direção: conta mais'],
  withPeople: true,
  attributions: ['Foto e biografia do TMDB.'],
}

const press = () => undefined

/** What the last press asked for, for the plays below. */
let did: unknown[] = []
const does =
  (what: string) =>
  (...args: unknown[]) =>
    void (did = [what, ...args])

function Nome({
  television = false,
  page = HELENA,
  films: held = FULL_SHELF,
  filters: opened = {},
  read,
  ...others
}: {
  television?: boolean
  page?: NameHeader | null
  /** The titles, or the ones each filter leaves. */
  films?: typeof FULL_SHELF | ((filters: NameSearch) => typeof FULL_SHELF)
  filters?: NameSearch
  read?: Partial<NameViewProps['read']>
} & Partial<Pick<NameViewProps, 'name' | 'picked' | 'biography'>>) {
  const { width } = useViewport()
  const [filters, setFilters] = useState(opened)
  const films = typeof held === 'function' ? held(filters) : held
  const posters = posterGrid(width, television, 'medium')
  const first: NameAnswer = {
    page,
    films,
    total: films.length === FULL_SHELF.length ? 26 : films.length,
    next: null,
  }
  const titles: PageTitles<NameAnswer> = { first, films, next: null }
  return (
    <ScreenFrame television={television} tab="today" layout="wide">
      <NameView
        television={television}
        filters={filters}
        posters={posters}
        read={{
          titles,
          last: first,
          failed: false,
          reading: false,
          stopped: false,
          retry: does('retry'),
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
        ask={does('ask')}
        biography={async () => [FIRST, REST]}
        apply={(next) => {
          does('apply')(next)
          setFilters(next)
        }}
        {...others}
      />
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    getByText: (text: string | RegExp) => HTMLElement
    findByText: (text: string | RegExp) => Promise<HTMLElement>
    queryByText: (text: string | RegExp) => HTMLElement | null
    getByLabelText: (text: string | RegExp) => HTMLElement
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

/** Everything the site's page says of her, and the ways out. */
export const Phone = {
  ...phone,
  render: () => <Nome />,
  play: async ({ canvas, userEvent }: Play) => {
    canvas.getByText('Direção · Roteiro · Elenco')
    canvas.getByText('26 títulos, 12% vistos')
    canvas.getByText('Nasceu em 3 de novembro de 1971, em Recife.')
    canvas.getByText('Você e este nome')
    canvas.getByText('26 títulos')
    await userEvent.click(canvas.getByText('O que assistir com Helena Prates?'))
    asked('ask', 'Q9000001', 'Helena Prates')
    await userEvent.click(canvas.getByLabelText('Voltar'))
    asked('back')
  },
}

/** The biography opens whole in its place, and folds again. */
export const PhoneBiografia = {
  ...phone,
  render: () => <Nome />,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(canvas.getByText('Ler mais'))
    await canvas.findByText(REST)
    await userEvent.click(canvas.getByText('Ler menos'))
    if (canvas.queryByText(REST)) throw new Error('It stayed open')
    await userEvent.click(canvas.getByText('Ler mais'))
    await canvas.findByText(REST)
  },
}

/** Two roles add up, and the order keeps them. */
export const PhoneFiltered = {
  ...phone,
  render: () => (
    <Nome filters={{ papel: 'direcao' }} films={FULL_SHELF.slice(0, 3)} />
  ),
  play: async ({ canvas, userEvent }: Play) => {
    canvas.getByText('3 títulos')
    canvas.getByText('26 títulos, 12% vistos')
    await userEvent.click(canvas.getByLabelText('Roteiro'))
    asked('apply', { papel: 'direcao,roteiro' })
    await userEvent.click(canvas.getByLabelText('Mais votados'))
    asked('apply', { papel: 'direcao,roteiro', ordem: 'votos' })
    await userEvent.click(canvas.getByLabelText('Direção, ligado'))
    asked('apply', { ordem: 'votos', papel: 'roteiro' })
  },
}

/** Filters that leave nothing keep the chips to take out. */
export const PhoneNothingLeft = {
  ...phone,
  render: () => (
    <Nome
      filters={{ tipo: 'serie', papel: 'elenco' }}
      films={({ papel }) => (papel ? [] : FULL_SHELF.slice(3, 4))}
    />
  ),
  play: async ({ canvas, userEvent }: Play) => {
    const nothing = 'Nenhum título com esses filtros'
    canvas.getByText(nothing)
    await userEvent.click(canvas.getByLabelText('Elenco, ligado'))
    asked('apply', { tipo: 'serie' })
    await canvas.findByText('1 título')
    if (canvas.queryByText(nothing)) throw new Error('It says nothing is left')
    await userEvent.click(canvas.getByLabelText('Elenco'))
    await canvas.findByText(nothing)
  },
}

const LITTLE: NameHeader = {
  ...HELENA,
  id: 'tmdb-person-77002',
  name: 'Ivo Ramalho',
  photo: null,
  total: 1,
  shows: 0,
  seen: 0,
  born: null,
  biography: null,
  roles: [{ key: 'elenco', label: 'Elenco' }],
  kinds: [],
  yours: [],
  withPeople: false,
  attributions: [],
}

/** Someone only TMDB knows, with one role and one title: nothing to filter. */
export const PhoneOnlyOnTmdb = {
  ...phone,
  render: () => <Nome page={LITTLE} films={FULL_SHELF.slice(0, 1)} />,
  play: ({ canvas }: Play) => {
    canvas.getByText('1 filme, não visto')
    canvas.getByText('1 título')
    if (canvas.queryByText('Mais votados')) throw new Error('One to order')
  },
}

const unread = { titles: undefined, last: undefined }

/** From a title her name is there while the page is read. */
export const PhoneOpening = {
  ...phone,
  render: () => <Nome name="Helena Prates" read={unread} />,
}

/** From a link nothing is known yet. */
export const PhoneOpeningLink = {
  ...phone,
  render: () => <Nome read={unread} />,
}

export const PhoneNotOpened = {
  ...phone,
  render: () => <Nome read={{ ...unread, failed: true }} />,
}

/** A filter whose titles did not come: the page stays, and she asks again. */
export const PhoneFilterNotOpened = {
  ...phone,
  render: () => (
    <Nome
      filters={{ papel: 'direcao' }}
      read={{ titles: undefined, failed: true }}
    />
  ),
  play: async ({ canvas, userEvent }: Play) => {
    canvas.getByText('Helena Prates')
    await userEvent.click(canvas.getByText('Tentar de novo'))
    asked('retry')
  },
}

export const PhoneUnknown = {
  ...phone,
  render: () => <Nome page={null} films={[]} />,
  play: ({ canvas }: Play) => {
    canvas.getByText('Esse nome não está no Catálogo')
  },
}

/** The next titles did not come: she asks for them again. */
export const PhoneStopped = {
  ...phone,
  render: () => <Nome read={{ stopped: true, more: does('more') }} />,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(canvas.getByText('Mais resultados'))
    asked('more')
  },
}

export const PhoneLargeText = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Nome />,
}

const focused = (words: string) => () => {
  const at = document.activeElement
  const says = at?.getAttribute('aria-label') ?? at?.textContent
  if (!says?.includes(words)) throw new Error(`The focus is on ${says}`)
}

/** The remote lands on O que assistir, and a filter keeps it on its chip. */
export const TV = {
  ...tv,
  render: () => <Nome television />,
  play: ({ canvas, userEvent }: Play) =>
    onTv(async () => {
      await settles(focused('O que assistir com Helena Prates?'))
      canvas.getByLabelText('Roteiro').focus()
      await userEvent.keyboard('{Enter}')
      asked('apply', { papel: 'roteiro' })
      await settles(focused('Roteiro, ligado'))
      canvas
        .getByText('Ler mais')
        .closest<HTMLElement>('[role=button]')!
        .focus()
      await userEvent.keyboard('{Enter}')
      await canvas.findByText(REST)
      await settles(focused('Ler menos'))
    }),
}

/** Back from a title of hers, the remote is on its poster. */
export const TVReturned = {
  ...tv,
  render: () => <Nome television picked={FULL_SHELF[2]!.id} />,
  play: () => onTv(() => settles(focused(FULL_SHELF[2]!.title))),
}

/** With no Sessão to ask for, it lands on the first poster. */
export const TVOnlyOnTmdb = {
  ...tv,
  render: () => (
    <Nome television page={LITTLE} films={FULL_SHELF.slice(0, 1)} />
  ),
  play: () => onTv(() => settles(focused(FULL_SHELF[0]!.title))),
}

export const TVUnknown = {
  ...tv,
  render: () => <Nome television page={null} films={[]} />,
}

export const TVLargeText = {
  ...tv,
  decorators: [framedLargeText],
  render: () => <Nome television />,
}
