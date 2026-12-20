import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { homeRows } from '@filmes/finder/home'
import {
  FINDER_MENU_ITEM,
  FinderBarActions,
  FinderHome,
  type HomeFilm,
} from './finder-home'
import { FinderCard } from './poster'
import { dark, SAMPLE_FILMS } from './theme-decorators'

const films: HomeFilm[] = SAMPLE_FILMS.map((film) => ({
  id: film.id,
  title: film.title,
  year: film.year,
  synopsis:
    'Uma história contada a partir de quem a viveu, numa cidade que muda mais rápido que as pessoas.',
  runtimeMinutes: 120,
}))
const shelves = [
  { slug: 'para-voce', title: 'Para você', films },
  { slug: 'leve', title: 'Leve', films: films.toReversed() },
  { slug: 'da-sua-lista', title: 'Da sua lista', films: films.slice(1) },
  { slug: 'lancamentos', title: 'Lançamentos', films: films.slice(2) },
  { slug: 'aposta', title: 'Aposta', films: films.slice(0, 2) },
]
const unfinished = [{ ...films[1]!, position: 45 * 60_000 }]

const meta = {
  title: 'Design system/Finder home',
  component: FinderHome,
  parameters: { axe: true, tapTargets: true, layout: 'fullscreen' },
  decorators: [dark],
  args: {
    rows: homeRows({ shelves, unfinished }),
    href: (id: string) => '#' + id,
    heading: 'Prateleiras de Iara',
    empty: <p>Ainda não há Prateleiras para este perfil.</p>,
    // A story never plays YouTube: the device says it cannot afford it.
    trailerDevice: { lowMemory: true },
  },
} satisfies Meta<typeof FinderHome>

export default meta
type Story = StoryObj<typeof meta>

/** The hero leads with the first of Para você, the rows follow the map's
 * order, and the arrows walk the cards as a D-pad does. */
export const Home: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 2, name: films[0]!.title }),
    ).toBeVisible()
    const titles = page
      .getAllByRole('heading', { level: 2 })
      .slice(1)
      .map((h) => h.textContent)
    await expect(titles).toEqual([
      'Continuar assistindo',
      'Para você',
      'Leve',
      'Da sua lista',
      'Lançamentos',
      'Aposta',
    ])
    const [first] = page.getAllByRole('link', { name: /Central do Brasil/ })
    first!.focus()
    await userEvent.keyboard('{ArrowDown}')
    await expect(
      page.getAllByRole('link', { name: /^Cidade de Deus/ })[0],
    ).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    await expect(
      page.getAllByRole('link', {
        name: /^Central do Brasil \(1998\), 2h, visto 38%$/,
      })[0],
    ).toHaveFocus()
  },
}

/** A device low on memory keeps the still and offers the trailer. */
export const TrailerOnRequest: Story = {
  args: {
    rows: homeRows({
      shelves: [
        {
          slug: 'para-voce',
          title: 'Para você',
          films: [
            {
              ...films[0]!,
              trailer: 'https://www.youtube.com/watch?v=abcDEF123',
            },
            ...films.slice(1),
          ],
        },
      ],
    }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByTitle(/Trailer de/)).toBeNull()
    await expect(
      page.getByRole('button', { name: 'Ver trailer' }),
    ).toBeVisible()
  },
}

/** A group: the group's recommendation is Para você. */
export const Group: Story = {
  args: {
    heading: 'Sugestões para Iara e Teo',
    rows: homeRows({ shelves, group: films.slice(2) }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 2, name: films[2]!.title }),
    ).toBeVisible()
  },
}

/** Continuar assistindo (#1973): a film at 37% with its bar, a series with
 * the episode tag, and a film past the credits that left the row but keeps
 * its bar on the others. Each card has the details and Remover button. */
export const ContinueWatching: Story = {
  args: {
    rows: homeRows({
      shelves,
      unfinished: [
        {
          ...films[1]!,
          title: 'Uma noite muito longa na cidade das janelas sem luz',
          position: 45 * 60_000,
          seen: 8,
          predicted: { value: 8.4, confidence: 0.7 },
          imdbRating: 7.9,
        },
        {
          ...films[2]!,
          kind: 'show',
          position: 12 * 60_000,
          lengthMs: 40 * 60_000,
          episode: { code: 'T2E5' },
        },
        { ...films[0]!, position: 118 * 60_000 },
      ],
    }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const row = within(
      page.getByRole('heading', { name: 'Continuar assistindo' })
        .parentElement!,
    )
    const watched = row.getByRole('link', {
      name: /2h, previsto 8,4, confiança 70%, IMDb 7,9, Já vi · 8 de 10/,
    })
    const menu = row.getByRole('link', {
      name: /Detalhes e remover: Uma noite/,
    })
    await expect(watched).toHaveTextContent('IMDb 7,9')
    const fallback = within(watched).getAllByText(/Uma noite muito longa/)[0]!
    await expect(fallback.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      menu.getBoundingClientRect().bottom,
    )
    const stamp = within(watched).getByText('8')
    await expect(stamp.getBoundingClientRect().right).toBeLessThanOrEqual(
      menu.getBoundingClientRect().left,
    )
    await expect(
      row.getByRole('link', { name: /visto 38%, continuar assistindo$/ }),
    ).toBeVisible()
    await expect(
      row.getByRole('link', { name: /T2E5, visto 30%/ }),
    ).toBeVisible()
    await expect(
      row.getAllByRole('link', { name: /^Detalhes e remover/ }),
    ).toHaveLength(2)
    await expect(
      row.queryByRole('link', { name: new RegExp('^' + films[0]!.title) }),
    ).toBeNull()
  },
}

/** The card alone, as Explorar, search and the film page use it. */
export const Card: StoryObj<typeof FinderCard> = {
  render: () => (
    <ul className="grid w-[320px] grid-cols-2 gap-3 p-4">
      <li>
        <FinderCard
          film={{
            ...films[0]!,
            predicted: { value: 8.4, confidence: 0.7 },
            imdbRating: 7.9,
          }}
        />
      </li>
      <li>
        <FinderCard
          film={{
            id: 'serie',
            title: 'A viagem extraordinária do pequeno viajante',
            kind: 'show',
            seasonCount: 3,
            imdbRating: 8.4,
          }}
        />
      </li>
    </ul>
  ),
  play: async ({ canvasElement }) => {
    const [movie, series] = within(canvasElement).getAllByRole('listitem')
    const root = canvasElement.ownerDocument.documentElement
    const size = root.style.fontSize
    try {
      for (const [scale, runtime, confidence, imdb] of [
        [16, true, true, true],
        [21, false, true, true],
        [25, false, false, true],
        [32, false, false, false],
      ] as const) {
        root.style.fontSize = scale + 'px'
        await expect(
          parseFloat(
            getComputedStyle(movie!.querySelector('[data-card-fact]')!)
              .fontSize,
          ),
        ).toBeCloseTo(scale * 0.78125)
        await expect(movie!.innerText.includes('2h')).toBe(runtime)
        await expect(movie!.innerText.includes('70%')).toBe(confidence)
        await expect(movie!.innerText.includes('IMDb 7,9')).toBe(imdb)
        await expect(movie!.innerText).toContain('previsto 8,4')
        await expect(series!.innerText.includes('3 temporadas')).toBe(runtime)
        await expect(series!.innerText).toContain('IMDb 8,4')
        if (!runtime) {
          const title = within(series!)
            .getAllByText(/A viagem extraordinária/)
            .at(-1)!
          await expect(title.scrollHeight).toBeLessThanOrEqual(
            title.clientHeight,
          )
        }
        await expect(series!.offsetTop).toBe(movie!.offsetTop)
        await expect(movie!.scrollWidth).toBeLessThanOrEqual(movie!.clientWidth)
      }
    } finally {
      root.style.fontSize = size
    }
  },
}

/** Nothing yet. */
export const Empty: Story = {
  args: { rows: [] },
}

/** The viewers' avatars, whose menu holds Trocar de perfil and the
 * settings: they show only once the avatars are tapped. */
export const BarActions: StoryObj<typeof FinderBarActions> = {
  render: () => (
    <div className="flex justify-end pb-48">
      <FinderBarActions
        viewers={[
          { name: 'Iara', avatar: { initial: 'I', color: 2 } },
          { name: 'Teo', avatar: { initial: 'T', color: 4 } },
        ]}
      >
        <p className="px-3 pt-1 pb-2 text-caption text-fg-2">Casa do Bruno</p>
        <a href="#perfis" className={FINDER_MENU_ITEM}>
          Trocar de perfil
        </a>
        <a href="#perfil" className={FINDER_MENU_ITEM}>
          Perfil
        </a>
      </FinderBarActions>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const perfil = page.getByRole('link', { name: 'Perfil', hidden: true })
    await expect(perfil).not.toBeVisible()
    await userEvent.click(page.getByLabelText('Menu do perfil'))
    await expect(perfil).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect(perfil).not.toBeVisible()
  },
}
