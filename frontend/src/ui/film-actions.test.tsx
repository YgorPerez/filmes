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
import {
  FILM_PAGE_ON_MY_LIST,
  FILM_PAGE_RATED,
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

  it('has one Veto path: the quiet Nunca mais leads to the form with its reason (#1454)', () => {
    render(<FilmScreen page={FILM_PAGE_RATED} />)
    expect(
      actions().queryByRole('button', { name: FILM_ACTIONS.veto }),
    ).toBeNull()
    const never = actions().getByRole('link', { name: FILM_ACTIONS.veto })
    const target = document.getElementById(never.getAttribute('href')!.slice(1))
    expect(target?.querySelector('button')?.textContent).toContain(
      FILM_ACTIONS.vetoWithReason,
    )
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
