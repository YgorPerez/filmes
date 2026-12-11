// The name page (#474): a director who also wrote and acted, each film once
// with its roles (#1232), with the Dono's marks,
// elo weight and Declarado; the page with no viewer; the 404; and the engine
// that failed. "Nova Sessão com" the name (#930). Each role a shelf of its
// newest films over the folded list of them all (#1368). A guest of the
// Link da Sessão, with nobody logged in (#1633).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { NameScreen, UnknownName } from './name-page'
import { NAME_PAGE } from './name-page.copy'
import { NAME_PAGE_SAMPLE, NAME_PAGE_VISITOR } from './name-page.fixture'

const meta = {
  component: NameScreen,
  args: { page: NAME_PAGE_SAMPLE },
} satisfies Meta<typeof NameScreen>

export default meta

type Story = StoryObj<typeof meta>

/** Opens the fold of the whole list, under the shelves (#1368). */
const openAll = async (canvasElement: HTMLElement) => {
  const fold = canvasElement.querySelector('details')!
  if (!fold.open)
    await userEvent.click(
      within(canvasElement).getByText(/^Todos os \d+ filmes$/),
    )
}

const titles = (canvasElement: HTMLElement) =>
  within(within(canvasElement).getByRole('region', { name: NAME_PAGE.films }))
    .getAllByRole('link')
    .map((link) => link.textContent)

/** Lists every film once, newest first, with its roles, each linked to its
 * page (#1232). */
const filmsWithRoles = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await openAll(canvasElement)
  await expect(
    screen.getByRole('heading', { level: 1, name: 'Helena Prado' }),
  ).toBeTruthy()
  await expect(titles(canvasElement)).toEqual([
    'Sal e Ferrugem',
    'As Horas Lentas',
    'Voo Noturno',
    'Cidade de Vidro',
    'O Farol de Areia',
  ])
  await expect(screen.getAllByText('Direção e roteiro')).toHaveLength(2)
  await expect(screen.getByText('Direção e 3º no elenco')).toBeTruthy()
  await expect(
    screen.getByRole('link', { name: 'Voo Noturno' }),
  ).toHaveProperty('href', expect.stringMatching(/\/filme\/tt9001902$/))
  await expect(screen.getByText('The Slow Hours')).toBeTruthy()
  // #930: the IMDb as the film page and the Cartaz say it.
  await expect(screen.getByText('2º no elenco')).toBeTruthy()
  await expect(screen.getByText('2021 · IMDb · 8 mil votos')).toBeTruthy()
}

/** Sorts by votes with the switch, and back. */
const sortsByVotes = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await userEvent.click(screen.getByRole('radio', { name: NAME_PAGE.byVotes }))
  await expect(titles(canvasElement)).toEqual([
    'Cidade de Vidro',
    'O Farol de Areia',
    'As Horas Lentas',
    'Sal e Ferrugem',
    'Voo Noturno',
  ])
  await userEvent.click(screen.getByRole('radio', { name: NAME_PAGE.newest }))
  await expect(titles(canvasElement)[0]).toBe('Sal e Ferrugem')
}

/** Marks the Dono’s Nota and Já visto, shows her Declarado, and her elo
 * weights that change this name's films, with the way to change them
 * (#1232, #1598). */
const marksAndWhatSheSet = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await openAll(canvasElement)
  await expect(screen.getByText(/sua nota: 10 de 10$/)).toBeTruthy()
  await expect(screen.getByText(/· você já viu$/)).toBeTruthy()
  const you = within(screen.getByRole('list', { name: NAME_PAGE.you }))
  await expect(
    you.getAllByRole('listitem').map((li) => li.textContent),
  ).toEqual(['Você disse: “adoro os filmes dela”'])
  // Only the weights that change her films here, and how (#1598).
  await expect(
    screen.getByText(
      'Direção conta mais para você: sua nota em 1 filme dirigido por Helena Prado pesa mais na escolha dos outros.',
    ),
  ).toBeTruthy()
  await expect(
    screen.getByText(
      'Elenco não conta para você: sua nota em 1 filme com Helena Prado no elenco não pesa na escolha dos outros.',
    ),
  ).toBeTruthy()
  // The Roteiro shelf heading stays: look for the line only in her part.
  const yours = within(screen.getByRole('region', { name: NAME_PAGE.you }))
  await expect(yours.queryByText(/^Roteiro/u)).toBeNull()
  await expect(
    screen.getByRole('link', { name: NAME_PAGE.changeLinks }),
  ).toHaveAttribute('href', '/meu-gosto/como-escolhe')
}

/** Each role a shelf of its newest films, with posters; no "Ver todos"
 * when the shelf holds them all (#1368). */
const shelves = async (canvasElement: HTMLElement) => {
  const page = within(canvasElement)
  const direction = within(page.getByRole('region', { name: 'Direção' }))
  await expect(direction.getAllByRole('link')).toHaveLength(4)
  await expect(page.getByRole('region', { name: 'Elenco' })).toBeVisible()
  await expect(page.queryByRole('link', { name: /^Ver todos/ })).toBeNull()
}

export const WithViewer: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await shelves(canvasElement)
    await filmsWithRoles(canvasElement)
    await marksAndWhatSheSet(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Helena Prado' }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'O Farol de Areia' }),
    ).toHaveAttribute('href', '/filme/tt9000101')
    await expect(page.getByText(/sua nota: 10 de 10/)).toBeVisible()
    await expect(
      page.getByRole('link', { name: NAME_PAGE.changeLinks }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Nova Sessão com Helena Prado' }),
    ).toHaveAttribute('href', '/sessoes/nova?com=Q9000001')
  },
}

export const ByVotes: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await openAll(canvasElement)
    await userEvent.click(page.getByRole('radio', { name: 'Mais votados' }))
    await expect(titles(canvasElement)[0]).toBe('Cidade de Vidro')
    await userEvent.click(page.getByRole('radio', { name: NAME_PAGE.newest }))
    await sortsByVotes(canvasElement)
  },
}

const noViewerPart: Story['play'] = async ({ canvasElement }) => {
  await expect(
    within(canvasElement).queryByRole('region', { name: NAME_PAGE.you }),
  ).toBeNull()
}

export const WithoutViewer: Story = {
  args: { page: { ...NAME_PAGE_SAMPLE, viewer: null } },
  play: noViewerPart,
}

/** A guest of the Link da Sessão (#1633): the films, with no mark, no
 * part of hers, no "Nova Sessão com" and no way back into the app. */
export const Visitor: Story = {
  args: { page: NAME_PAGE_VISITOR, visitor: true },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement)
    await expect(
      screen.queryByRole('link', {
        name: NAME_PAGE.newSession(NAME_PAGE_SAMPLE.name),
      }),
    ).toBeNull()
    await expect(screen.queryByText(/sua nota|você já viu/u)).toBeNull()
    await expect(canvasElement.querySelector('[data-back]')).toBeNull()
  },
}

/** A weight on a role she rated no film of the name in changes nothing
 * here, so the page does not say it (#1598). */
export const WeightChangesNothing: Story = {
  args: {
    page: {
      ...NAME_PAGE_SAMPLE,
      viewer: {
        person: 'bruno',
        links: [{ role: 'writer', factor: 0.5 }],
        statements: [],
      },
    },
  },
  play: noViewerPart,
}

/** A name with one role: no roles line, the billing with the year. */
export const OneRole: Story = {
  args: {
    page: { ...NAME_PAGE_SAMPLE, roles: NAME_PAGE_SAMPLE.roles.slice(2) },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await openAll(canvasElement)
    await expect(titles(canvasElement)).toEqual([
      'Voo Noturno',
      'O Farol de Areia',
    ])
    await expect(
      page.getByText('2021 · IMDb · 8 mil votos · 2º no elenco'),
    ).toBeVisible()
    await expect(page.queryByText('Direção e 3º no elenco')).toBeNull()
  },
}

/** A viewer who set nothing about the name has no part of her own. */
export const NothingSet: Story = {
  args: {
    page: {
      ...NAME_PAGE_SAMPLE,
      viewer: { person: 'bruno', links: [], statements: [] },
    },
  },
  play: noViewerPart,
}

/** A role with more films than its shelf: the 6 newest, and "Ver todos"
 * opens the whole list (#1368). */
export const ManyFilms: Story = {
  args: {
    page: {
      ...NAME_PAGE_SAMPLE,
      roles: [
        {
          role: 'director',
          films: Array.from({ length: 8 }, (_, i) => ({
            ...NAME_PAGE_SAMPLE.roles[0]!.films[0]!,
            id: `tt90099${String(i).padStart(2, '0')}`,
            title: `Filme ${i + 1}`,
            year: 2024 - i,
          })),
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const shelf = within(page.getByRole('region', { name: 'Direção' }))
    await expect(shelf.getAllByRole('heading', { level: 3 })).toHaveLength(6)
    await userEvent.click(page.getByRole('link', { name: /^Ver todos/ }))
    await expect(canvasElement.querySelector('details')!.open).toBe(true)
    await expect(titles(canvasElement)).toHaveLength(8)
  },
}

export const Unavailable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      NAME_PAGE.unavailable,
    )
  },
}

/** The 404 in Portuguese, with a way home. */
export const Unknown: Story = {
  render: () => <UnknownName />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: NAME_PAGE.unknown.title }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: NAME_PAGE.unknown.home }),
    ).toBeVisible()
  },
}

const PHOTO =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'%3E%3Crect width='1' height='1' fill='%23476'/%3E%3C/svg%3E"

/** The person from TMDB (#1536): no photo, so her initials, beside the
 * birth line and the pt-BR biography. */
export const BirthAndBiography: Story = {
  play: async ({ canvasElement }) => {
    const about = within(
      within(canvasElement).getByRole('region', { name: NAME_PAGE.about }),
    )
    await expect(
      about.getByText(
        'Nasceu em 3 de novembro de 1971, em Ouro Preto, Minas Gerais, Brasil.',
      ),
    ).toBeVisible()
    await expect(
      about.getByText(/^Helena Prado é uma diretora/),
    ).toHaveAttribute('lang', 'pt')
    await expect(about.getByText('HP')).toBeVisible()
    await expect(about.queryByRole('img')).toBeNull()
  },
}

/** Her photo, and the English biography marked as English. */
export const PhotoAndEnglish: Story = {
  args: {
    page: {
      ...NAME_PAGE_SAMPLE,
      person: {
        photo: PHOTO,
        birthday: null,
        placeOfBirth: 'Recife, Pernambuco, Brasil',
        biography: {
          text: 'Helena Prado is a Brazilian director.',
          language: 'en',
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const about = within(
      within(canvasElement).getByRole('region', { name: NAME_PAGE.about }),
    )
    await expect(
      about.getByRole('img', { name: 'Foto de Helena Prado' }),
    ).toHaveAttribute('src', PHOTO)
    await expect(
      about.getByText('Nasceu em Recife, Pernambuco, Brasil.'),
    ).toBeVisible()
    await expect(
      about.getByText('Helena Prado is a Brazilian director.'),
    ).toHaveAttribute('lang', 'en')
  },
}

/** Nothing from TMDB: only her initials, no birth nor biography. */
export const WithoutPerson: Story = {
  args: { page: { ...NAME_PAGE_SAMPLE, person: null } },
  play: async ({ canvasElement }) => {
    const about = within(
      within(canvasElement).getByRole('region', { name: NAME_PAGE.about }),
    )
    await expect(about.getByText('HP')).toBeVisible()
    await expect(about.queryByText(/^Nasceu/)).toBeNull()
  },
}
