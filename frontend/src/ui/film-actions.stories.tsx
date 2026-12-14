// The film page's actions (#473), redesigned for the phone (#990): the
// first button by what she did with the film (#970: "Quero ver" on one she
// has not met, a new Sessão on one she wants, "Registrar que vi" on one she saw),
// the one-tap actions two by two, and the Nota in one tap. A show's (#930)
// in a series' words. Under a Nota, what she says of it (#1542), and the
// film elsewhere.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { FilmActions, FilmActionStatus, FilmLinks } from './film-actions'
import { FILM_ACTIONS } from './film-actions.copy'
import { FILM_PAGE } from './film-page.copy'
import { FILM_WATCH } from './film-watch.copy'
import { RATING_SCALE } from './rating-scale.copy'
import { dark, light } from './ds/theme-decorators'
import {
  FILM_PAGE_ON_MY_LIST,
  FILM_PAGE_RATED,
  FILM_PAGE_RATED_HERE,
  FILM_PAGE_RATED_LOW,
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
 * submit, beside a Sessão like it. Seen is said with a Nota (#1542): no
 * Vi sem nota, no Reveria, no Nunca mais, and nothing to say why yet. */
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
  await expect(part.queryByRole('button', { name: /sem nota/ })).toBeNull()
  await expect(part.queryByRole('button', { name: /reveria/ })).toBeNull()
  await expect(
    part.queryByRole('button', { name: FILM_ACTIONS.veto }),
  ).toBeNull()
  await expect(part.queryByText(FILM_ACTIONS.why)).toBeNull()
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

/** A Nota changes in place, and what she said of the film sits under it
 * with Editar, which opens the form with it, on its side (#1542). */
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
  await expect(
    part.getByText(FILM_ACTIONS.declared('odiei o final')),
  ).toBeVisible()
  await expect(part.getByText(FILM_ACTIONS.counts.contra)).toBeVisible()
  const edit = part.getByText(FILM_ACTIONS.edit)
  const form = edit.closest('details')!.querySelector('form')!
  await expect(
    form.querySelector<HTMLInputElement>('[name=substitui]')?.value,
  ).toBe('declarados:5e7a10c3d9f2')
  await expect(
    form.querySelector<HTMLInputElement>('[name=lado]:checked')?.value,
  ).toBe('contra')
}

/** A Veto on the film itself comes out here. */
const vetoOnTheFilm = async (canvasElement: HTMLElement) => {
  const part = within(canvasElement)
  const unveto = part.getByRole('button', {
    name: FILM_ACTIONS.unveto('nunca mais'),
  })
  await expect(
    unveto.closest('form')?.querySelector<HTMLInputElement>('[name=id]')?.value,
  ).toBe('vetos:c0ffee123456')
  await expect(
    part.queryByRole('button', { name: FILM_ACTIONS.veto }),
  ).toBeNull()
}

/** A low Nota and nothing said (#1542): the field is open under the Nota,
 * "contra" first, three sides; "Nunca mais quer ver?" comes only after
 * "Agora não", with its reason, in the why's place (#1592). */
const lowAndQuiet = async (canvasElement: HTMLElement) => {
  const part = within(canvasElement)
  const sides = part.getAllByRole('radiogroup', { name: FILM_ACTIONS.side })
  await expect(sides.length).toBeGreaterThan(0)
  const radios = sides[0]!.querySelectorAll<HTMLInputElement>('[name=lado]')
  await expect([...radios].map((r) => r.value)).toEqual([
    'a-favor',
    'misto',
    'contra',
  ])
  await expect(
    sides[0]!.querySelector<HTMLInputElement>('[name=lado]:checked')?.value,
  ).toBe('contra')
  await expect(part.queryByText(FILM_ACTIONS.vetoAsk.film)).toBeNull()
  await userEvent.click(part.getByRole('button', { name: FILM_ACTIONS.skip }))
  await expect(part.getByText(FILM_ACTIONS.vetoAsk.film)).toBeVisible()
  await expect(part.getAllByLabelText(FILM_ACTIONS.vetoText).length).toBe(1)
  await expect(part.queryByRole('radiogroup')).toBeNull()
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

/** Opened from a vote's card (#1648): the velvet leads back to the vote,
 * and the new Sessão, first on a film on her list, joins the row. */
export const FromTheVote: Story = {
  args: {
    film: FILM_PAGE_ON_MY_LIST.id,
    viewer: FILM_PAGE_ON_MY_LIST.viewer!,
    vote: '/participar/sessao?pessoa=bruno',
  },
  play: async ({ canvasElement }) => {
    const first = canvasElement.querySelector<HTMLElement>('a, button')!
    await expect(first.textContent).toBe(FILM_PAGE.backToVote)
    await expect(first.getAttribute('href')).toBe(
      '/participar/sessao?pessoa=bruno',
    )
    await expect(
      within(canvasElement).getAllByRole('link', {
        name: FILM_ACTIONS.similar.film,
      }),
    ).toHaveLength(1)
  },
}

/** Rated: no velvet first button, "Registrar que vi" a compact one (#1592). */
export const Rated: Story = {
  args: { film: FILM_PAGE_RATED.id, viewer: FILM_PAGE_RATED.viewer! },
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(
      part.getByRole('link', { name: FILM_ACTIONS.logWatch }),
    ).toBeVisible()
    await expect(
      part.getByRole('link', { name: FILM_ACTIONS.logWatch }).className,
    ).not.toContain('w-full')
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

/** A Nota of her own from an import has no watch to change; one given
 * here does (#1742): its day, what she thought, the spoiler and "só eu",
 * under the scale. */
export const RatedHere: Story = {
  args: {
    film: FILM_PAGE_RATED_HERE.id,
    viewer: FILM_PAGE_RATED_HERE.viewer!,
  },
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    const form = part.getByRole('form', { name: FILM_WATCH.title })
    const inForm = within(form)
    await expect(inForm.getByLabelText(new RegExp(FILM_WATCH.day))).toHaveValue(
      '15/11/2026',
    )
    await expect(
      inForm.getByLabelText(new RegExp(FILM_WATCH.text)),
    ).toHaveValue('O farol aceso no fim me pegou.')
    await expect(
      inForm.getByRole('checkbox', { name: FILM_WATCH.onlyMe }),
    ).toBeChecked()
    await expect(
      inForm.getByRole('checkbox', { name: FILM_WATCH.spoiler }),
    ).toBeChecked()
    await expect(
      inForm.getByRole('checkbox', { name: FILM_WATCH.forgot }),
    ).not.toBeChecked()
    await expect(form.querySelector('[name=id]')).toHaveValue(
      'vistos:4a1c9e2b7d30',
    )
  },
}

/** An import's Nota: nothing of the watch to change here. */
export const RatedFromAnImport: Story = {
  args: { film: FILM_PAGE_RATED.id, viewer: FILM_PAGE_RATED.viewer! },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('form', { name: FILM_WATCH.title }),
    ).toBeNull()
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

/** A Nota of 2 and nothing said: why, and the Veto (#1542). */
export const RatedLow: Story = {
  args: { film: FILM_PAGE_RATED_LOW.id, viewer: FILM_PAGE_RATED_LOW.viewer! },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('textbox', {
        name: /O que você acha deste filme/,
      }),
    ).toBeVisible()
    await lowAndQuiet(canvasElement)
  },
}

/** Right after the Nota: "Quer dizer por quê?" opens as a sheet, alone
 * (#1542); its "Agora não" gives the sheet to "Nunca mais quer ver?",
 * whose "Agora não" closes it (#1592). */
export const AskedWhy: Story = {
  args: {
    film: FILM_PAGE_RATED_LOW.id,
    viewer: FILM_PAGE_RATED_LOW.viewer!,
    notice: 'nota',
  },
  play: async ({ canvasElement }) => {
    const sheet = within(canvasElement.ownerDocument.body).getByRole('dialog', {
      name: FILM_ACTIONS.why,
    })
    await expect(sheet).toBeVisible()
    await expect(
      within(sheet).queryByRole('button', { name: FILM_ACTIONS.veto }),
    ).toBeNull()
    await userEvent.click(
      within(sheet).getByRole('button', { name: FILM_ACTIONS.skip }),
    )
    const body = within(canvasElement.ownerDocument.body)
    const veto = await body.findByRole('dialog', {
      name: FILM_ACTIONS.vetoAsk.film,
    })
    await expect(
      within(veto).getByRole('button', { name: FILM_ACTIONS.veto }),
    ).toBeVisible()
    await userEvent.click(
      within(veto).getByRole('button', { name: FILM_ACTIONS.skip }),
    )
    await waitFor(() =>
      expect(
        body.queryByRole('dialog', { name: FILM_ACTIONS.vetoAsk.film }),
      ).toBeNull(),
    )
  },
}

export const AskedWhyDark: Story = { ...AskedWhy, decorators: [dark] }

/** The film elsewhere. */
export const Elsewhere: Story = {
  render: (args) => (
    <FilmLinks film={args.film} trailer={FILM_PAGE_SAMPLE.trailer} />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: /Abrir no Letterboxd/ }),
    ).toHaveAttribute('href', 'https://letterboxd.com/imdb/tt9016502/')
  },
}
