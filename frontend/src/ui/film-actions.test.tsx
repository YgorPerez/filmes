// @vitest-environment jsdom
// The film page's actions (#473): what the Dono can do, by what she
// already did, and what the page says after a form. Since the redesign
// (#990) what takes typing and the film elsewhere sit further down the
// page, out of the one-tap actions' region.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { FilmScreen } from './film-page'
import { FILM_ACTIONS } from './film-actions.copy'
import { FILM_PAGE } from './film-page.copy'
import {
  FILM_PAGE_ON_MY_LIST,
  FILM_PAGE_RATED,
  FILM_PAGE_RATED_LOW,
  FILM_PAGE_SAMPLE,
  FILM_PAGE_UNSEEN,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'

afterEach(cleanup)

const actions = (kind: 'film' | 'show' = 'film') =>
  within(screen.getByRole('region', { name: FILM_ACTIONS.title[kind] }))

const you = () => within(screen.getByRole('region', { name: FILM_PAGE.you }))

/** The first button or link of her part. */
const leadButton = () =>
  screen
    .getByRole('region', { name: FILM_PAGE.you })
    .querySelector<HTMLElement>('a, button')!

describe('FilmLead', () => {
  it('opens with "Quero ver" on a film she has not met, "Registrar que vi" beside it', () => {
    render(<FilmScreen page={FILM_PAGE_UNSEEN} />)
    const want = leadButton()
    expect(want.textContent).toBe(FILM_ACTIONS.want)
    expect(
      want.closest('form')?.querySelector<HTMLInputElement>('[name=acao]')
        ?.value,
    ).toBe('quero-ver')
    expect(
      you().getByRole('link', { name: FILM_ACTIONS.logWatch }),
    ).toHaveProperty('href', expect.stringContaining('#sua-nota'))
  })

  it('opens with a new Sessão like it once it is on a list of hers', () => {
    render(<FilmScreen page={FILM_PAGE_SAMPLE} />)
    const similar = leadButton()
    expect(similar.textContent).toBe(FILM_ACTIONS.similar.film)
    expect(similar.getAttribute('href')).toBe(
      '/sessoes/nova?parecido=tt9016502',
    )
    expect(you().queryByRole('button', { name: FILM_ACTIONS.want })).toBeNull()
  })

  it('opens with "Registrar que vi" on a film she saw with no Nota', () => {
    render(
      <FilmScreen
        page={{
          ...FILM_PAGE_RATED,
          viewer: { ...FILM_PAGE_RATED.viewer!, rating: null },
        }}
      />,
    )
    expect(leadButton().textContent).toBe(FILM_ACTIONS.logWatch)
    expect(you().queryByRole('button', { name: FILM_ACTIONS.want })).toBeNull()
  })

  it('has no velvet first button once she rated: "Registrar que vi" is a compact one (#1592)', () => {
    render(<FilmScreen page={FILM_PAGE_RATED} />)
    const logged = you().getByRole('link', { name: FILM_ACTIONS.logWatch })
    expect(logged.className).not.toContain('w-full')
    expect(you().queryByRole('button', { name: FILM_ACTIONS.want })).toBeNull()
  })

  it('says the film is on her list after "Quero ver"', () => {
    render(<FilmScreen page={FILM_PAGE_ON_MY_LIST} notice="na-lista" />)
    expect(screen.getByRole('status').textContent).toBe(
      FILM_ACTIONS.notices['na-lista'],
    )
  })
})

describe('FilmActions', () => {
  it('leaves the new Sessão to the first button on a film on her list, and takes it off her own (#970)', () => {
    render(<FilmScreen page={FILM_PAGE_ON_MY_LIST} />)
    const part = actions()
    // The new Sessão is the first button, and only there.
    expect(
      part.getAllByRole('link', { name: FILM_ACTIONS.similar.film }),
    ).toHaveLength(1)
    expect(leadButton().textContent).toBe(FILM_ACTIONS.similar.film)
    const off = part.getByRole('button', { name: FILM_ACTIONS.unwant })
    expect(
      off.closest('form')?.querySelector<HTMLInputElement>('[name=acao]')
        ?.value,
    ).toBe('tirar-da-lista')
  })

  it('says seen with a Nota only: no Vi sem nota, no reveria, no Nunca mais (#1542)', () => {
    render(<FilmScreen page={FILM_PAGE_UNSEEN} />)
    const part = actions()
    expect(part.queryByRole('button', { name: /sem nota/ })).toBeNull()
    expect(part.queryByRole('button', { name: /reveria/ })).toBeNull()
    expect(part.queryByRole('link', { name: FILM_ACTIONS.veto })).toBeNull()
    expect(part.queryByRole('button', { name: FILM_ACTIONS.veto })).toBeNull()
    // Nothing to say why before a Nota.
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })
})

describe('FilmActions, second part', () => {
  it('after a low Nota asks why alone, "contra" first, and the Veto only after "Agora não" (#1542, #1592)', () => {
    render(<FilmScreen page={FILM_PAGE_RATED_LOW} notice="nota" />)
    const sheet = screen.getByRole('dialog', {
      name: FILM_ACTIONS.why,
      hidden: true,
    })
    expect(
      sheet.querySelector<HTMLInputElement>('[name=lado]:checked')?.value,
    ).toBe('contra')
    // One ask at a time: no Nunca mais beside the why, in the sheet or on
    // the page.
    expect(screen.queryByText(FILM_ACTIONS.vetoAsk.film)).toBeNull()
    expect(
      screen.queryByRole('button', { name: FILM_ACTIONS.veto, hidden: true }),
    ).toBeNull()
    fireEvent.click(
      within(sheet).getByRole('button', {
        name: FILM_ACTIONS.skip,
        hidden: true,
      }),
    )
    const next = screen.getByRole('dialog', {
      name: FILM_ACTIONS.vetoAsk.film,
      hidden: true,
    })
    const veto = within(next).getByRole('button', {
      name: FILM_ACTIONS.veto,
      hidden: true,
    })
    expect(
      veto.closest('form')?.querySelector<HTMLInputElement>('[name=acao]')
        ?.value,
    ).toBe('vetar')
    expect(
      screen.getAllByRole('button', { name: FILM_ACTIONS.veto, hidden: true }),
    ).toHaveLength(1)
  })

  it('on the page, asks why first and offers Nunca mais once she skips it (#1592)', () => {
    render(<FilmScreen page={FILM_PAGE_RATED_LOW} />)
    expect(screen.queryByText(FILM_ACTIONS.vetoAsk.film)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: FILM_ACTIONS.skip }))
    expect(screen.getByText(FILM_ACTIONS.vetoAsk.film)).toBeTruthy()
    expect(
      screen.queryByRole('textbox', { name: /O que você acha deste filme/ }),
    ).toBeNull()
  })
})

describe('FilmActions, third part', () => {
  it('offers Nunca mais under what she said, after a low Nota (#1592)', () => {
    render(
      <FilmScreen
        page={{
          ...FILM_PAGE_RATED,
          viewer: {
            ...FILM_PAGE_RATED.viewer!,
            rating: { ...FILM_PAGE_RATED.viewer!.rating!, value: 2 },
          },
        }}
      />,
    )
    expect(screen.getByText(FILM_ACTIONS.vetoAsk.film)).toBeTruthy()
  })

  it('with a Nota of 6 or more starts "a favor" and offers no Veto', () => {
    render(
      <FilmScreen
        page={{
          ...FILM_PAGE_RATED_LOW,
          viewer: {
            ...FILM_PAGE_RATED_LOW.viewer!,
            rating: { ...FILM_PAGE_RATED_LOW.viewer!.rating!, value: 7 },
          },
        }}
      />,
    )
    expect(
      document.querySelector<HTMLInputElement>('[name=lado]:checked')?.value,
    ).toBe('a-favor')
    expect(screen.queryByText(FILM_ACTIONS.vetoAsk.film)).toBeNull()
  })

  it('shows what she said under the Nota with Editar, not twice (#1542)', () => {
    render(<FilmScreen page={FILM_PAGE_RATED} />)
    expect(
      screen.getAllByText(/odiei o final/, {
        ignore: 'script, style, textarea',
      }),
    ).toHaveLength(1)
    expect(screen.getByText(FILM_ACTIONS.edit)).toBeTruthy()
  })

  it('does not take off a film only an import listed', () => {
    render(<FilmScreen page={FILM_PAGE_SAMPLE} />)
    expect(
      actions().queryByRole('button', { name: FILM_ACTIONS.unwant }),
    ).toBeNull()
  })
})

describe('FilmActions, fourth part', () => {
  it('speaks of a series on a show’s page, with no Letterboxd (#930)', () => {
    // Rated: what she says of it sits under her Nota (#1542).
    render(
      <FilmScreen
        page={{
          ...SHOW_PAGE_SAMPLE,
          viewer: {
            ...SHOW_PAGE_SAMPLE.viewer!,
            rating: FILM_PAGE_RATED_LOW.viewer!.rating,
            statements: [],
          },
        }}
        notice="vetado"
      />,
    )
    const part = actions('show')
    expect(
      part
        .getByRole('link', { name: FILM_ACTIONS.similar.show })
        .getAttribute('href'),
    ).toBe('/sessoes/nova?parecido=tt9050703&tipo=serie')
    expect(
      screen.getByRole('textbox', { name: /^O que você acha desta série\?/ }),
    ).toBeTruthy()
    expect(
      screen.queryByRole('link', { name: new RegExp(FILM_ACTIONS.letterboxd) }),
    ).toBeNull()
    expect(screen.getByRole('status').textContent).toBe(
      FILM_ACTIONS.showNotices.vetado,
    )
  })

  it('says what the last form did, or why not', () => {
    const { rerender } = render(
      <FilmScreen page={FILM_PAGE_SAMPLE} notice="nota" />,
    )
    expect(screen.getByRole('status').textContent).toBe(
      FILM_ACTIONS.notices.nota,
    )
    rerender(<FilmScreen page={FILM_PAGE_SAMPLE} refusal="item" />)
    expect(screen.getByRole('alert').textContent).toBe(
      FILM_ACTIONS.refusals.item,
    )
  })
})
