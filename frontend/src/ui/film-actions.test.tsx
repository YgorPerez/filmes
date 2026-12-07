// @vitest-environment jsdom
// The film page's actions (#473): what the Dono can do, by what she
// already did, and what the page says after a form.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { FilmScreen } from './film-page'
import { FILM_ACTIONS } from './film-actions.copy'
import { RATING_SCALE } from './rating-scale.copy'
import {
  FILM_PAGE_RATED,
  FILM_PAGE_SAMPLE,
  FILM_PAGE_VETOED,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'

afterEach(cleanup)

const actions = (kind: 'film' | 'show' = 'film') =>
  within(screen.getByRole('region', { name: FILM_ACTIONS.title[kind] }))

describe('FilmActions', () => {
  it('offers a Nota, Já vi, Nunca mais and a Declarado on a film with nothing yet', () => {
    render(<FilmScreen page={FILM_PAGE_SAMPLE} />)
    const part = actions()
    const rate = part.getByRole('button', { name: FILM_ACTIONS.rate })
    expect(rate.closest('form')?.getAttribute('action')).toBe(
      '/filme/tt9016502/acao',
    )
    expect(rate.closest('form')?.querySelector('[name=substitui]')).toBeNull()
    expect(part.getByRole('button', { name: FILM_ACTIONS.seen })).toBeTruthy()
    expect(
      part.getByRole('button', { name: FILM_ACTIONS.rewatch }),
    ).toBeTruthy()
    expect(part.getByRole('button', { name: FILM_ACTIONS.veto })).toBeTruthy()
    expect(part.getByRole('button', { name: FILM_ACTIONS.state })).toBeTruthy()
    expect(
      part
        .getByRole('link', { name: FILM_ACTIONS.similar.film })
        .getAttribute('href'),
    ).toBe('/sessoes/nova?parecido=tt9016502')
    expect(
      part
        .getByRole('link', { name: FILM_ACTIONS.letterboxd })
        .getAttribute('href'),
    ).toBe('https://letterboxd.com/imdb/tt9016502/')
    // #930: what she thinks, labelled, and whether it counts for or against.
    expect(
      part.getByRole('textbox', { name: /^O que você acha deste filme\?/ }),
    ).toBeTruthy()
    expect(
      part.getByRole('radiogroup', { name: FILM_ACTIONS.side }),
    ).toBeTruthy()
    expect(part.getByLabelText(FILM_ACTIONS.vetoText)).toBeTruthy()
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
      part.getByRole('textbox', { name: /^O que você acha desta série\?/ }),
    ).toBeTruthy()
    expect(
      part.queryByRole('link', { name: FILM_ACTIONS.letterboxd }),
    ).toBeNull()
    expect(screen.getByRole('status').textContent).toBe(
      FILM_ACTIONS.showNotices.vetado,
    )
  })

  it('changes a Nota in place, and leaves Já vi out once seen', () => {
    render(<FilmScreen page={FILM_PAGE_RATED} />)
    const part = actions()
    const change = part.getByRole('button', { name: FILM_ACTIONS.change })
    const form = change.closest('form')!
    expect(
      form.querySelector<HTMLInputElement>('[name=substitui]')?.value,
    ).toBe('vistos:4a1c9e2b7d30')
    // The one scale of a Nota, her 10 marked (#923).
    expect(
      within(form)
        .getByRole('group', { name: RATING_SCALE.label })
        .querySelector<HTMLInputElement>('[name=nota]:checked')?.value,
    ).toBe('10')
    expect(part.getByText(FILM_ACTIONS.ratingNow(10))).toBeTruthy()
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
