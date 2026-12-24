import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { homeRows } from '@filmes/finder/home'
import {
  FINDER_MENU_ITEM,
  FinderBarActions,
  FinderHome,
  type HomeFilm,
} from './finder-home'
import farolBackdrop from '../fixture-posters/tt9000101-backdrop.svg?url'
import { dark, SAMPLE_FILMS } from './theme-decorators'

const films: HomeFilm[] = SAMPLE_FILMS.map((film) => ({
  id: film.id,
  title: film.title,
  year: film.year,
  synopsis:
    'Uma história contada a partir de quem a viveu, numa cidade que muda mais rápido que as pessoas.',
  runtimeMinutes: 120,
  backdrop: farolBackdrop,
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

/** A device low on memory keeps the still and offers the trailer; a phone
 * only keeps the still (#2971). */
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
    if (innerWidth < 600) {
      await expect(
        page.queryByRole('button', { name: 'Ver trailer' }),
      ).toBeNull()
      return
    }
    const trailer = page.getByRole('button', { name: 'Ver trailer' })
    const request = page.getByRole('link', { name: 'O que assistir?' })
    await expect(trailer).toBeVisible()
    trailer.focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect(request).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect(trailer).toHaveFocus()
  },
}

export const Active: Story = {
  args: {
    attendees: ['Iara', 'Teo'],
    rows: homeRows({
      shelves,
      unfinished,
      chooser: 'Iara',
      group: films.slice(2),
    }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Sessão de hoje' }),
    ).toBeVisible()
    await expect(page.getByText('Iara e Teo')).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'O que assistir?' }),
    ).toBeVisible()
    await expect(
      page
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent)
        .slice(0, 3),
    ).toEqual(['Sessão de hoje', 'Continuar assistindo · Iara', 'Para vocês'])
  },
}

/** The group's recommendation without an active session. */
export const Group: Story = {
  args: {
    heading: 'Sugestões para Iara e Teo',
    rows: homeRows({ shelves, chooser: 'Iara', group: films.slice(2) }),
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
 * its bar on the others. Each card offers details in its menu. */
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
      name: /2h, Nota prevista para você: 4 de 5 estrelas, com 70% de confiança, IMDb 7,9, Já vi · 4 de 5 estrelas/,
    })
    const menu = row.getByRole('button', {
      name: /Opções: Uma noite/,
    })
    // One score, her Nota prevista, and the ⋯ clear of the poster and of what
    // is written on it (#2940).
    await expect(watched).not.toHaveTextContent('IMDb')
    const fallback = within(watched).getAllByText(/Uma noite muito longa/)[0]!
    await expect(fallback.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      menu.getBoundingClientRect().top,
    )
    await expect(
      row.getByRole('link', { name: /visto 38%, continuar assistindo$/ }),
    ).toBeVisible()
    await expect(
      row.getByRole('link', { name: /T2E5, visto 30%/ }),
    ).toBeVisible()
    await expect(row.getAllByRole('button', { name: /^Opções:/ })).toHaveLength(
      2,
    )
    await expect(
      row.queryByRole('link', { name: new RegExp('^' + films[0]!.title) }),
    ).toBeNull()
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
    const body = within(canvasElement.ownerDocument.body)
    await expect(body.queryByRole('link', { name: 'Perfil' })).toBeNull()
    await userEvent.click(page.getByLabelText('Menu do perfil'))
    const perfil = await body.findByRole('link', { name: 'Perfil' })
    await waitFor(() => expect(perfil).toBeVisible())
    await userEvent.keyboard('{Escape}')
    await waitFor(() =>
      expect(body.queryByRole('link', { name: 'Perfil' })).toBeNull(),
    )
  },
}

export const CardActions: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    for (const [name, title, resumes] of [
      ['Continuar assistindo', 'Central do Brasil', true],
      ['Para você', 'Cidade de Deus', false],
    ] as const) {
      const row = within(page.getByRole('region', { name }))
      const card = row.getByRole('link', { name: new RegExp('^' + title) })
      const more = row.getByRole('button', { name: 'Opções: ' + title })
      await expect(
        (card as HTMLAnchorElement).href.endsWith('&continuar=sim'),
      ).toBe(resumes)
      more.focus()
      const top = more.getBoundingClientRect().top
      await userEvent.keyboard('{Enter}')
      const body = within(canvasElement.ownerDocument.body)
      const actions = within(await body.findByRole('dialog', { name: title }))
      // The keyboard opens it with no press before: its choices load then.
      const details = await actions.findByRole('link', { name: 'Ver detalhes' })
      await expect((details as HTMLAnchorElement).href).not.toContain(
        'continuar=sim',
      )
      await expect(
        (
          actions.getByRole('link', {
            name: /Assistir|Continuar/,
          }) as HTMLAnchorElement
        ).href,
      ).toBe((details as HTMLAnchorElement).href + '&continuar=sim')
      actions.getByRole('button', { name: 'Fechar' }).focus()
      await userEvent.keyboard('{Enter}')
      await waitFor(() => expect(more).toHaveFocus())
      await waitFor(() => expect(body.queryByRole('dialog')).toBeNull())
      await expect(more.getBoundingClientRect().top).toBe(top)
    }
  },
}
