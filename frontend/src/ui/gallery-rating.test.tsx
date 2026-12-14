// @vitest-environment happy-dom
// The Galeria's rating mode as the Dono uses it (#569): whose taste, the
// strip a tap opens (and the digits), the draft Pronto posts, "Não vi"
// kept in this browser, and the question before leaving with a draft.
import { rateModeInput } from '#/content/taste-inputs'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { parseRatingMode } from '#/content/gallery-rating'
import type { RatingModeView } from '#/platform/gallery-rating'
import { GALLERY_PAGE } from './gallery.fixture'
import { GalleryRatingScreen } from './gallery-rating'
import { ratingBack } from './gallery-rating-back'
import { BACK_TO_EXPLORE } from './tab-landings.copy'

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

const TEO: RatingModeView = {
  kind: 'page',
  person: 'teo',
  name: 'Teo',
  self: false,
  rated: 8,
  needed: 20,
  imported: false,
  gallery: {
    films: GALLERY_PAGE.films,
    total: GALLERY_PAGE.total,
    next: 'cursor',
    options: GALLERY_PAGE.options,
  },
}

const poster = (name: string | RegExp) =>
  within(screen.getByRole('list', { name: 'Filmes' })).getByRole('button', {
    name,
  })

const strip = () => screen.getByRole('dialog', { name: /^Nota de / })

const pronto = () => screen.getByRole('button', { name: 'Pronto' })

/** Whether the browser would ask before the page goes away. */
const leave = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

const posted = () =>
  parseRatingMode(
    rateModeInput.read(
      new FormData(pronto().closest('form') as HTMLFormElement),
    ),
  )

describe('GalleryRatingScreen', () => {
  it('opens the strip as a dialog named by its heading, the film’s Nota (#1600)', async () => {
    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo' }}
      />,
    )
    const [first] = within(
      screen.getByRole('list', { name: 'Filmes' }),
    ).getAllByRole('button')
    await userEvent.click(first as HTMLElement)
    const dialog = strip()
    const heading = within(dialog).getByRole('heading', { name: /^Nota de / })
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id)
  })

  it('says whose taste and how many Notas of the ruler’s minimum she has', () => {
    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo' }}
      />,
    )

    expect(screen.getByText('Avaliando como Teo')).toBeTruthy()
    expect(
      screen.getByText('Mais 12 notas e a gente começa a acertar'),
    ).toBeTruthy()
    // No bar with nothing to save (#1558): no dead Pronto.
    expect(screen.queryByRole('button', { name: 'Pronto' })).toBeNull()
    // Explorar's bar (#1508): the quick chips, and the disclosure of the
    // filters' plain form.
    expect(
      screen.getByText('Mais filtros', { selector: 'summary' }),
    ).toBeTruthy()
  })
})

describe('GalleryRatingScreen, second part', () => {
  it('starts with the folded "Trazer de outro site" while she has no Nota nor import, and is a line after (#1538, #1596)', () => {
    const { rerender } = render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={{ ...TEO, rated: 0 }}
        search={{ pessoa: 'teo' }}
      />,
    )
    const fold = screen.getByText('Trazer de outro site', {
      selector: 'summary',
    })
    expect(fold.closest('details')?.open).toBe(false)
    expect(
      within(screen.getByRole('list', { name: 'De onde trazer' }))
        .getByRole('link', { name: /Trakt/ })
        .getAttribute('href'),
    ).toBe('/pessoas/teo/importar?fonte=trakt')

    for (const view of [TEO, { ...TEO, rated: 0, imported: true }]) {
      rerender(
        <GalleryRatingScreen
          gallery={GALLERY_PAGE}
          view={view}
          search={{ pessoa: 'teo' }}
        />,
      )
      expect(screen.queryByText('Trazer de outro site')).toBeNull()
      expect(
        screen.getByRole('link', { name: 'Importar' }).getAttribute('href'),
      ).toBe('/pessoas/teo/importar')
    }
  })

  it('counts the opened saga’s films in the Pronto bar (#1513)', () => {
    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo', sagas: 'sim' }}
        sagaPending={22}
      />,
    )

    expect(screen.getByText('22 filmes da saga a gravar')).toBeTruthy()
    expect(screen.queryByText('Nenhuma nota a gravar')).toBeNull()
  })
})

describe('GalleryRatingScreen, third part', () => {
  it('rates by tap and by the digits, and Pronto posts the draft with the page’s query', async () => {
    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo', genero: 'Drama' }}
      />,
    )

    await userEvent.click(poster('Pequenos Milagres (2019)'))
    await userEvent.click(
      within(strip()).getByRole('button', { name: 'Nota 8' }),
    )
    await userEvent.click(poster('Noite de Estreia (2022)'))
    await userEvent.keyboard('0')
    // Seen is said with a Nota (#1542): no "Vi, sem nota" in the strip.
    await userEvent.click(poster('A Ponte (2016)'))
    expect(
      within(strip()).queryByRole('button', { name: /sem nota/ }),
    ).toBeNull()
    await userEvent.keyboard('{Escape}')

    expect(poster('Pequenos Milagres (2019), Já vi · 8 de 10')).toBeTruthy()
    expect(poster('Noite de Estreia (2022), Já vi · 10 de 10')).toBeTruthy()
    expect(screen.getByText('2 notas a gravar')).toBeTruthy()
    // The goal counts the written Notas, and says the others wait (#968),
    // in the bar at the foot while something waits (#1558).
    expect(
      within(pronto().closest('form') as HTMLElement).getByText(
        'Mais 12 notas e a gente começa a acertar. 2 notas esperando o Pronto',
      ),
    ).toBeTruthy()
    expect(pronto().closest('form')?.getAttribute('action')).toBe(
      '/galeria/avaliar/enviar?genero=Drama&pessoa=teo',
    )
    expect(posted()).toEqual({
      ratings: [
        { film: 'tt9000601', rating: 8 },
        { film: 'tt9000701', rating: 10 },
      ],
      seen: [],
    })
  })
})

describe('GalleryRatingScreen: “Não vi” and leaving', () => {
  it('hides a “Não vi” film for that Pessoa in this browser, and Esc closes the strip', async () => {
    const { unmount } = render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo' }}
      />,
    )

    await userEvent.click(poster('Pequenos Milagres (2019)'))
    await userEvent.click(
      within(strip()).getByRole('button', { name: 'Não vi' }),
    )
    expect(
      screen.queryByRole('button', { name: /^Pequenos Milagres/ }),
    ).toBeNull()
    await userEvent.click(poster('A Ponte (2016)'))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: /^Nota de / })).toBeNull()
    // The focus goes back to the poster that opened it (#1558).
    expect(document.activeElement).toBe(poster('A Ponte (2016)'))
    unmount()

    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo' }}
      />,
    )
    expect(
      screen.queryByRole('button', { name: /^Pequenos Milagres/ }),
    ).toBeNull()
    cleanup()
    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={{ ...TEO, person: 'iara', name: 'Iara' }}
        search={{ pessoa: 'iara' }}
      />,
    )
    expect(poster('Pequenos Milagres (2019)')).toBeTruthy()
  })
})

describe('GalleryRatingScreen: “Não vi” and leaving, second part', () => {
  it('asks before the page goes away with a draft, and not once Pronto is on its way', async () => {
    const onUnsaved = vi.fn<(unsaved: boolean) => void>()
    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo' }}
        onUnsaved={onUnsaved}
      />,
    )

    expect(leave()).toBe(false)
    expect(onUnsaved).not.toHaveBeenCalled()
    await userEvent.click(poster('Pequenos Milagres (2019)'))
    await userEvent.keyboard('7')
    expect(leave()).toBe(true)
    expect(onUnsaved).toHaveBeenLastCalledWith(true)

    const form = pronto().closest('form') as HTMLFormElement
    form.addEventListener('submit', (event) => event.preventDefault())
    await userEvent.click(pronto())
    expect(leave()).toBe(false)
    expect(onUnsaved).toHaveBeenLastCalledWith(false)
  })

  it('asks too when her own Notas wait in the shared draft (#968)', async () => {
    const onUnsaved = vi.fn<(unsaved: boolean) => void>()
    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={{ ...TEO, person: 'bruno', name: 'Bruno', self: true, rated: 3 }}
        search={{}}
        onUnsaved={onUnsaved}
      />,
    )

    await userEvent.click(poster('Pequenos Milagres (2019)'))
    await userEvent.keyboard('9')
    expect(leave()).toBe(true)
    expect(onUnsaved).toHaveBeenLastCalledWith(true)
    expect(
      screen.getByText(
        'Mais 17 notas e a gente começa a acertar. 1 nota esperando o Pronto',
      ),
    ).toBeTruthy()
    expect(screen.getByText('1 nota a gravar')).toBeTruthy()
  })
})

describe('GalleryRatingScreen: answers and refusals', () => {
  it('says what Pronto came back with', () => {
    const { rerender } = render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo', feito: 6 }}
      />,
    )
    expect(screen.getByRole('status').textContent).toBe('6 notas salvas.')

    rerender(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo', feito: 0, vistos: 1 }}
      />,
    )
    expect(screen.getByRole('status').textContent).toBe(
      '1 filme visto sem nota salvo.',
    )

    rerender(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo', erro: 'alvo' }}
      />,
    )
    // A refusal is an alert, not a status (#1297).
    expect(screen.getByRole('alert').textContent).toBe(
      'Um dos filmes não está no Catálogo. Nada foi salvo.',
    )
  })
})

describe('GalleryRatingScreen: answers and refusals, second part', () => {
  it('rates for herself, and the filters stay on the rating mode', async () => {
    const more = vi.fn<() => void>()
    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={{ ...TEO, person: 'bruno', name: 'Bruno', self: true, rated: 23 }}
        more={{ more, loading: false, failed: false }}
        search={{}}
      />,
    )

    // Her own page is just "Dar notas" (#1558).
    expect(screen.queryByText(/^Avaliando/)).toBeNull()
    expect(
      screen.getByText('23 notas: já dá para acertar no seu gosto'),
    ).toBeTruthy()
    const form = screen.getByRole('search', { name: 'Filtros', hidden: true })
    expect(form.getAttribute('action')).toBe('/galeria/avaliar')
    expect(
      within(form).queryByRole('radio', { name: 'Não vi', hidden: true }),
    ).toBeNull()
    // Explorar's shelves are here (#1508), each a link to this page, with
    // the Sagas first; "Os 250 de maior nota" is one of them, not a filter.
    expect(
      within(form).queryByRole('checkbox', {
        name: /de maior nota$/,
        hidden: true,
      }),
    ).toBeNull()
    const shelves = within(
      screen.getByRole('navigation', { name: 'Destaques' }),
    )
    expect(
      shelves.getAllByRole('link').map((link) => link.getAttribute('href')),
    ).toContain('/galeria/avaliar?sagas=sim')
    expect(
      shelves
        .getAllByRole('link')
        .every((link) =>
          link.getAttribute('href')?.startsWith('/galeria/avaliar'),
        ),
    ).toBe(true)
    // The title search stays here too.
    const title = screen
      .getAllByRole('search')
      .find((f) => f.querySelector('input[name="q"]'))
    expect(title?.getAttribute('action')).toBe('/galeria/avaliar')
    // The next page comes as the grid scrolls, or by the button (#894).
    await userEvent.click(screen.getByRole('button', { name: 'Mais filmes' }))
    expect(more).toHaveBeenCalled()
  })
})

describe('GalleryRatingScreen: answers and refusals, third part', () => {
  it('opens the Sagas shelf in place of the grid (#1508)', () => {
    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={TEO}
        search={{ pessoa: 'teo', sagas: 'sim' }}
        sagas={<p>Já vi a saga inteira</p>}
      />,
    )
    expect(screen.getByText('Já vi a saga inteira')).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Filmes' })).toBeNull()
    const sagas = screen.getByRole('link', { name: /Sagas/ })
    expect(sagas.getAttribute('aria-current')).toBe('page')
    expect(sagas.getAttribute('href')).toBe(
      '/galeria/avaliar?pessoa=teo&sagas=sim',
    )
    // The title search and the filter rows read films, not sagas (#1595).
    expect(document.querySelector('input[name="q"]')).toBeNull()
    expect(
      screen.queryByRole('search', { name: 'Filtros', hidden: true }),
    ).toBeNull()
  })

  it('refuses another Dono, and says when the engine cannot run', () => {
    const { rerender } = render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={{ kind: 'refused', reason: 'dono' }}
        search={{ pessoa: 'vera' }}
      />,
    )
    expect(
      screen.getByText(
        'Esta Pessoa é Dono e avalia os filmes pela própria conta.',
      ),
    ).toBeTruthy()

    rerender(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={{ kind: 'unavailable' }}
        search={{}}
      />,
    )
    expect(screen.getByText('Não deu para abrir os filmes agora.')).toBeTruthy()
  })
})

describe('GalleryRatingScreen: the Import line (#1652)', () => {
  it('folds the Import line once she has the ruler’s minimum of Notas (#1652)', () => {
    render(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={{ ...TEO, rated: 20 }}
        search={{ pessoa: 'teo' }}
      />,
    )
    const fold = screen.getByText('Trazer de outro site', {
      selector: 'summary',
    })
    const details = fold.closest('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(
      within(details)
        .getByRole('link', { name: 'Importar', hidden: true })
        .getAttribute('href'),
    ).toBe('/pessoas/teo/importar')
  })
})

describe('ratingBack (#1102)', () => {
  it('goes back to her page when rating for another Pessoa, else to Explorar', () => {
    expect(ratingBack({ person: 'luna', name: 'Luna', self: false })).toEqual({
      href: '/pessoas/luna',
      label: 'Luna',
    })
    expect(ratingBack({ person: 'bruno', name: 'Bruno', self: true })).toBe(
      BACK_TO_EXPLORE,
    )
  })
})
