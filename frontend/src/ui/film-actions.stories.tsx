// The film page's actions (#473), redesigned for the phone (#990): the
// first button by what she did with the film (#970: "Quero ver" on one she
// has not met, a new Sessão on one she wants, the Diário on one she saw),
// the one-tap actions two by two, and the Nota in one tap. A show's (#930)
// in a series' words. Then what takes typing, and the film elsewhere.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import {
  FilmActions,
  FilmActionStatus,
  FilmLinks,
  FilmTaste,
  FILM_VETO_ID,
} from './film-actions'
import { FILM_ACTIONS } from './film-actions.copy'
import { RATING_SCALE } from './rating-scale.copy'
import { dark, light } from './ds/theme-decorators'
import {
  FILM_PAGE_ON_MY_LIST,
  FILM_PAGE_RATED,
  FILM_PAGE_SAMPLE,
  FILM_PAGE_UNSEEN,
  FILM_PAGE_VETOED,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'

const meta = {
  component: FilmActions,
  args: { film: FILM_PAGE_UNSEEN.id, viewer: FILM_PAGE_UNSEEN.viewer! },
  // Each number of the scale, each button and link a finger can hit.
  parameters: { tapTargets: true, axe: true },
  decorators: [light],
} satisfies Meta<typeof FilmActions>

export default meta

type Story = StoryObj<typeof meta>

/** A film with nothing yet: one tap rates (#970), each number its form's
 * submit, beside Já vi, Reveria, the quiet Nunca mais and a Sessão like
 * it. */
const everyOffer = async (canvasElement: HTMLElement) => {
  const part = within(canvasElement)
  const seven = part.getByRole('button', { name: RATING_SCALE.option(7) })
  await expect(seven.getAttribute('name')).toBe('nota')
  await expect(seven.getAttribute('value')).toBe('7')
  await expect(seven.closest('form')?.getAttribute('action')).toBe(
    '/filme/tt9016502/acao',
  )
  await expect(
    seven.closest('form')?.querySelector('[name=substitui]'),
  ).toBeNull()
  await expect(part.getByText(FILM_ACTIONS.rateHint)).toBeTruthy()
  await expect(
    part.queryByRole('button', { name: FILM_ACTIONS.unwant }),
  ).toBeNull()
  await expect(
    part.getByRole('button', { name: FILM_ACTIONS.seen }),
  ).toBeTruthy()
  await expect(
    part.getByRole('button', { name: FILM_ACTIONS.rewatch }),
  ).toBeTruthy()
  await expect(
    part
      .getByRole('link', { name: FILM_ACTIONS.similar.film })
      .getAttribute('href'),
  ).toBe('/sessoes/nova?parecido=tt9016502')
}

/** Her own list gives the film back (#970). */
const offHerList = async (canvasElement: HTMLElement) => {
  const off = within(canvasElement).getByRole('button', {
    name: FILM_ACTIONS.unwant,
  })
  await expect(
    off.closest('form')?.querySelector<HTMLInputElement>('[name=acao]')?.value,
  ).toBe('tirar-da-lista')
}

/** A Nota changes in place, and Já vi is out once seen; her Veto is on a
 * genre, taken out on Meu gosto, so the quiet Nunca mais stays, a link to
 * the Veto with its reason (#1454). */
const ratedInPlace = async (canvasElement: HTMLElement) => {
  const part = within(canvasElement)
  const ten = part.getByRole('button', { name: RATING_SCALE.option(10) })
  await expect(
    part
      .getByRole('button', { name: RATING_SCALE.option(6) })
      .getAttribute('aria-pressed'),
  ).toBe('false')
  await expect(
    ten.closest('form')!.querySelector<HTMLInputElement>('[name=substitui]')
      ?.value,
  ).toBe('vistos:4a1c9e2b7d30')
  await expect(part.getByText(FILM_ACTIONS.rateHint)).toBeTruthy()
  await expect(
    part.queryByRole('button', { name: FILM_ACTIONS.seen }),
  ).toBeNull()
  await expect(
    part.getByRole('link', { name: FILM_ACTIONS.veto }),
  ).toHaveAttribute('href', `#${FILM_VETO_ID}`)
  // No danger button at the top: the Veto's one path is its form (#1454).
  await expect(
    part.queryByRole('button', { name: FILM_ACTIONS.veto }),
  ).toBeNull()
}

/** A Veto on the film itself comes out here, and Reveria is out once
 * marked. */
const vetoOnTheFilm = async (canvasElement: HTMLElement) => {
  const part = within(canvasElement)
  const unveto = part.getByRole('button', {
    name: FILM_ACTIONS.unveto('nunca mais'),
  })
  await expect(
    unveto.closest('form')?.querySelector<HTMLInputElement>('[name=id]')?.value,
  ).toBe('vetos:c0ffee123456')
  await expect(part.queryByRole('link', { name: FILM_ACTIONS.veto })).toBeNull()
  await expect(
    part.queryByRole('button', { name: FILM_ACTIONS.rewatch }),
  ).toBeNull()
}

/** What she thinks takes typing: the Declarado and the Veto's text. */
const whatTakesTyping = async (canvasElement: HTMLElement) => {
  const part = within(canvasElement)
  await expect(
    part.getByRole('button', { name: FILM_ACTIONS.state }),
  ).toBeTruthy()
  await expect(part.getByLabelText(FILM_ACTIONS.vetoText)).toBeTruthy()
}

export const NothingYet: Story = {
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('button', { name: FILM_ACTIONS.want }),
    ).toBeVisible()
    await expect(part.getByRole('button', { name: 'Nota 7' })).toHaveAttribute(
      'type',
      'submit',
    )
    await expect(
      part.getByRole('link', { name: FILM_ACTIONS.veto }),
    ).toBeVisible()
    await everyOffer(canvasElement)
  },
}

export const NothingYetDark: Story = { decorators: [dark] }

export const OnHerList: Story = {
  args: { film: FILM_PAGE_ON_MY_LIST.id, viewer: FILM_PAGE_ON_MY_LIST.viewer! },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: FILM_ACTIONS.unwant }),
    ).toBeVisible()
    await offHerList(canvasElement)
  },
}

export const Rated: Story = {
  args: { film: FILM_PAGE_RATED.id, viewer: FILM_PAGE_RATED.viewer! },
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('link', { name: FILM_ACTIONS.logDiary }),
    ).toBeVisible()
    await expect(part.getByRole('button', { name: 'Nota 10' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Her Nota and its day once, the scale's name (#1087).
    await expect(
      part.getByRole('group', {
        name: FILM_ACTIONS.ratingNow('10', '1 jun 2025'),
      }),
    ).toBeVisible()
    await expect(part.getAllByText(/Sua nota/)).toHaveLength(1)
    await ratedInPlace(canvasElement)
  },
}

export const Vetoed: Story = {
  args: { film: FILM_PAGE_VETOED.id, viewer: FILM_PAGE_VETOED.viewer! },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: FILM_ACTIONS.unveto('nunca mais'),
      }),
    ).toBeVisible()
    await vetoOnTheFilm(canvasElement)
  },
}

export const Show: Story = {
  args: {
    film: SHOW_PAGE_SAMPLE.id,
    viewer: SHOW_PAGE_SAMPLE.viewer!,
    kind: 'show',
  },
}

/** What the last form did, under the buttons. */
export const AfterAnAction: Story = {
  args: {
    film: FILM_PAGE_SAMPLE.id,
    viewer: FILM_PAGE_SAMPLE.viewer!,
    status: <FilmActionStatus notice="nota" />,
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      FILM_ACTIONS.notices.nota,
    )
  },
}

export const Refused: Story = {
  args: {
    film: FILM_PAGE_SAMPLE.id,
    viewer: FILM_PAGE_SAMPLE.viewer!,
    status: <FilmActionStatus refusal="indisponivel" />,
  },
  decorators: [dark],
}

/** What takes typing, and the film elsewhere. */
export const Taste: Story = {
  render: (args) => (
    <div className="flex flex-col gap-8">
      <FilmTaste film={args.film} viewer={args.viewer} />
      <FilmLinks film={args.film} trailer={FILM_PAGE_SAMPLE.trailer} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('textbox', { name: /O que você acha deste filme/ }),
    ).toBeVisible()
    await expect(
      part.getByRole('radiogroup', { name: FILM_ACTIONS.side }),
    ).toBeVisible()
    await expect(
      part.getByRole('link', { name: /Abrir no Letterboxd/ }),
    ).toHaveAttribute('href', 'https://letterboxd.com/imdb/tt9016502/')
    await whatTakesTyping(canvasElement)
  },
}

export const TasteDark: Story = { ...Taste, decorators: [dark] }
