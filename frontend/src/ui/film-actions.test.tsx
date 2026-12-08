// @vitest-environment jsdom
// The film page's actions (#473): what the Dono can do, by what she
// already did, and what the page says after a form. Since the redesign
// (#990) what takes typing and the film elsewhere sit further down the
// page, out of the one-tap actions' region.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { FilmScreen } from './film-page'
import { FILM_ACTIONS } from './film-actions.copy'
import { FILM_PAGE } from './film-page.copy'
import { RATING_SCALE } from './rating-scale.copy'
import {
  FILM_PAGE_ON_MY_LIST,
  FILM_PAGE_RATED,
  FILM_PAGE_SAMPLE,
  FILM_PAGE_UNSEEN,
  FILM_PAGE_VETOED,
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
  it('opens with "Quero ver" on a film she has not met, the Diário beside it', () => {
    render(<FilmScreen page={FILM_PAGE_UNSEEN} />)
    const want = leadButton()
    expect(want.textContent).toBe(FILM_ACTIONS.want)
    expect(
      want.closest('form')?.querySelector<HTMLInputElement>('[name=acao]')
        ?.value,
    ).toBe('quero-ver')
    expect(
      you().getByRole('link', { name: FILM_ACTIONS.logDiary }),
    ).toHaveProperty('href', expect.stringContaining('/diario?filme='))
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

  it('opens with the Diário on a film she saw', () => {
    render(<FilmScreen page={FILM_PAGE_RATED} />)
    expect(leadButton().textContent).toBe(FILM_ACTIONS.logDiary)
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
  it('offers a Nota, Já vi, Nunca mais and a Declarado on a film with nothing yet', () => {
    render(<FilmScreen page={FILM_PAGE_UNSEEN} />)
    const part = actions()
    // #970: one tap rates, each number its form's submit.
    const seven = part.getByRole('button', { name: RATING_SCALE.option(7) })
    expect(seven.getAttribute('type')).toBe('submit')
    expect(seven.getAttribute('name')).toBe('nota')
    expect(seven.getAttribute('value')).toBe('7')
    expect(seven.closest('form')?.getAttribute('action')).toBe(
      '/filme/tt9016502/acao',
    )
    expect(seven.closest('form')?.querySelector('[name=substitui]')).toBeNull()
    expect(part.getByText(FILM_ACTIONS.rateHint)).toBeTruthy()
    expect(part.queryByRole('button', { name: FILM_ACTIONS.unwant })).toBeNull()
    expect(part.getByRole('button', { name: FILM_ACTIONS.seen })).toBeTruthy()
    expect(
      part.getByRole('button', { name: FILM_ACTIONS.rewatch }),
    ).toBeTruthy()
    expect(part.getByRole('button', { name: FILM_ACTIONS.veto })).toBeTruthy()
    expect(
      screen.getByRole('button', { name: FILM_ACTIONS.state }),
    ).toBeTruthy()
    expect(
      part
        .getByRole('link', { name: FILM_ACTIONS.similar.film })
        .getAttribute('href'),
    ).toBe('/sessoes/nova?parecido=tt9016502')
    expect(
      screen
        .getByRole('link', { name: new RegExp(`^${FILM_ACTIONS.letterboxd}`) })
        .getAttribute('href'),
    ).toBe('https://letterboxd.com/imdb/tt9016502/')
    // #930: what she thinks, labelled, and whether it counts for or against.
    expect(
      screen.getByRole('textbox', { name: /^O que você acha deste filme\?/ }),
    ).toBeTruthy()
    expect(
      screen.getByRole('radiogroup', { name: FILM_ACTIONS.side }),
    ).toBeTruthy()
    expect(screen.getByLabelText(FILM_ACTIONS.vetoText)).toBeTruthy()
  })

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

  it('does not take off a film only an import listed', () => {
    render(<FilmScreen page={FILM_PAGE_SAMPLE} />)
    expect(
      actions().queryByRole('button', { name: FILM_ACTIONS.unwant }),
    ).toBeNull()
  })

  it('speaks of a series on a show’s page, with no Letterboxd (#930)', () => {
    render(<FilmScreen page={SHOW_PAGE_SAMPLE} notice="vetado" />)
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

  it('changes a Nota in place, and leaves Já vi out once seen', () => {
    render(<FilmScreen page={FILM_PAGE_RATED} />)
    const part = actions()
    // The one scale of a Nota, her 10 pressed (#923), a tap away (#970).
    const ten = part.getByRole('button', { name: RATING_SCALE.option(10) })
    expect(ten.getAttribute('aria-pressed')).toBe('true')
    expect(
      part
        .getByRole('button', { name: RATING_SCALE.option(6) })
        .getAttribute('aria-pressed'),
    ).toBe('false')
    expect(
      ten.closest('form')!.querySelector<HTMLInputElement>('[name=substitui]')
        ?.value,
    ).toBe('vistos:4a1c9e2b7d30')
    // Her Nota and its day once, as the scale's name (#1087).
    const now = FILM_ACTIONS.ratingNow('10', '1 jun 2025')
    expect(part.getByRole('group', { name: now })).toBeTruthy()
    expect(part.getByText(FILM_ACTIONS.rateHint)).toBeTruthy()
    expect(screen.getAllByText(/Sua nota/)).toHaveLength(1)
    expect(part.queryByRole('button', { name: FILM_ACTIONS.seen })).toBeNull()
    // Her Veto is on a genre: it is taken out on Meu gosto, not here.
    expect(part.getByRole('button', { name: FILM_ACTIONS.veto })).toBeTruthy()
  })

  it('takes out a Veto on the film itself, and Reveria once marked', () => {
    render(<FilmScreen page={FILM_PAGE_VETOED} />)
    const part = actions()
    const unveto = part.getByRole('button', {
      name: FILM_ACTIONS.unveto('nunca mais'),
    })
    expect(
      unveto.closest('form')?.querySelector<HTMLInputElement>('[name=id]')
        ?.value,
    ).toBe('vetos:c0ffee123456')
    expect(part.queryByRole('button', { name: FILM_ACTIONS.veto })).toBeNull()
    expect(
      part.queryByRole('button', { name: FILM_ACTIONS.rewatch }),
    ).toBeNull()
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
