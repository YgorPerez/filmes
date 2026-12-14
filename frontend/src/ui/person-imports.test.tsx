// @vitest-environment happy-dom
// A Pessoa's imports page: what it shows, and what each form
// posts (`parseImport`, the same reader the route uses).
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import {
  IMPORT_NOTICES,
  IMPORT_REFUSALS,
  parseImport,
} from '#/content/import-action'
import { PERSON_IMPORTS, TRAKT_SYNC, IMPORT_EXPORT } from './import-status'
import { PersonExportScreen } from './imports'
import { PersonImportsScreen, type PersonImportsView } from './person-imports'

afterEach(cleanup)

const COPY = PERSON_IMPORTS
const NONE = { wikidata: 0, tmdb: 0, manual: 0 }
const TRAKT_FILE = 'imports/quim/trakt-b1.zip'
/** A site's films (#274): none. */
const NO_FILMS = { rated: 0, seen: 0, watchlist: 0 }
const FILMS = {
  trakt: NO_FILMS,
  imdb: NO_FILMS,
  simkl: NO_FILMS,
  tvtime: NO_FILMS,
  csv: NO_FILMS,
  netflix: NO_FILMS,
}
/** No site left a film out (#348). */
const NO_LEFT_OUT = {
  trakt: [],
  imdb: [],
  simkl: [],
  tvtime: [],
  csv: [],
  netflix: [],
}

const QUIM: PersonImportsView = {
  person: 'quim',
  own: false,
  name: 'Quim',
  imports: [
    {
      kind: 'letterboxd',
      file: 'imports/quim/letterboxd-a1.zip',
      date: '2026-11-20',
      original: 'letterboxd-quim.zip',
    },
    {
      kind: 'trakt',
      file: TRAKT_FILE,
      date: '2026-11-21',
      original: 'trakt.zip',
    },
  ],
  letterboxd: {
    person: 'quim',
    films: 10,
    resolved: { wikidata: 5, tmdb: 1, manual: 0 },
    discarded: { wikidata: 1, tmdb: 0, manual: 0 },
    queued: 1,
    queue: [
      {
        id: 'vento-norte-2020-e2bf439e1af6',
        name: 'Vento Norte',
        year: 2020,
        reason: 'o TMDB achou mais de um filme com esse título',
      },
    ],
    discardedItems: [],
  },
  trakt: { ratings: 2, seen: 1, watchlist: 0 },
  imdb: { ratings: 0, watchlist: 0 },
  simkl: { ratings: 0, seen: 0, watchlist: 0 },
  tvtime: { ratings: 0, seen: 0, stated: 0, watchlist: 0 },
  csv: { ratings: 0, seen: 0, stated: 0, watchlist: 0 },
  netflix: { ratings: 0, seen: 0, stated: 0, watchlist: 0, series: 0 },
  // The history's film has a Nota: no Já visto of its own (#274).
  films: { ...FILMS, trakt: { rated: 2, seen: 0, watchlist: 0 } },
  leftOut: NO_LEFT_OUT,
}

/** Quim with nothing imported yet. */
const EMPTY: PersonImportsView = {
  ...QUIM,
  imports: [],
  letterboxd: {
    ...QUIM.letterboxd,
    films: 0,
    resolved: NONE,
    discarded: NONE,
    queued: 0,
    queue: [],
  },
  trakt: { ratings: 0, seen: 0, watchlist: 0 },
  imdb: { ratings: 0, watchlist: 0 },
  simkl: { ratings: 0, seen: 0, watchlist: 0 },
  tvtime: { ratings: 0, seen: 0, stated: 0, watchlist: 0 },
  csv: { ratings: 0, seen: 0, stated: 0, watchlist: 0 },
  netflix: { ratings: 0, seen: 0, stated: 0, watchlist: 0, series: 0 },
  films: FILMS,
}

const show = (page: PersonImportsView = QUIM) =>
  render(<PersonImportsScreen slug={page.person} page={page} />)

const section = (name: string) => screen.getByRole('region', { name })

const posted = async (form: HTMLElement, own = false) => {
  expect(form).toBeInstanceOf(HTMLFormElement)
  const element = form as HTMLFormElement
  expect(element.method).toBe('post')
  expect(new URL(element.action).pathname).toBe('/importar/quim/acao')
  const data = new FormData(element)
  // The DOM's FormData reads its own file list, not the one user-event sets:
  // put the chosen files in by the input's name, as a browser sends them.
  for (const input of element.querySelectorAll<HTMLInputElement>(
    'input[type=file]',
  ))
    for (const file of input.files ?? []) data.set(input.name, file)
  return parseImport(data, own)
}

const LETTERBOXD = COPY.letterboxd.title
const OTHER = COPY.other.title

/** The guided Letterboxd upload, the other sites' and the profile's form. */
const form = (name: string) => screen.getByRole('form', { name })

describe('PersonImportsScreen', () => {
  it('puts what came in first, then asks where the Notas come from (#1421)', () => {
    show()
    const results = section(COPY.results.title)
    expect(results.textContent).toContain('Letterboxd: 10 filmes')
    // Found, left out and waiting in one sentence, no path jargon (#1363).
    expect(results.textContent).toContain(
      '6 filmes entraram e 1 ficou de fora. 1 filme a gente não achou sozinho: diga qual é.',
    )
    expect(results.textContent).not.toContain('Wikidata')
    expect(results.textContent).toContain('Vento Norte (2020)')
    expect(
      within(results)
        .getByRole('link', { name: COPY.results.toQueue })
        .getAttribute('href'),
    ).toBe('/meu-gosto/fila?de=quim')
    // By film, as the notice counts (#274), every count said (#932).
    expect(results.textContent).toContain(
      'Trakt: 2 Notas, nenhum Já visto sem Nota e nenhum filme na watchlist',
    )
    const files = section(COPY.files.title)
    expect(files.textContent).toContain('ZIP do Letterboxd · em 20 nov 2026')
    expect(files.textContent).toContain('ZIP do Trakt · em 21 nov 2026')
    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent)
    expect(headings.slice(0, 2)).toEqual([
      COPY.results.title,
      COPY.sources.title('Quim', false),
    ])
    // One row per source, each opening its own steps, one at a time.
    const sources = section(COPY.sources.title('Quim', false))
    const rows = [...sources.querySelectorAll('details')].filter(
      (fold) => fold.getAttribute('name') === 'fonte',
    )
    expect(
      rows.map((row) => row.querySelector('summary')?.textContent),
    ).toEqual([COPY.sources.letterboxd, COPY.sources.trakt, COPY.sources.other])
    expect(rows.every((row) => !row.open)).toBe(true)
    expect(
      within(rows[0]!).getByRole('form', { name: COPY.letterboxd.send.title }),
    ).toBeTruthy()
    // Levar daqui, linked once at the foot (#1421); Seus dados is in Dados.
    expect(
      screen
        .getByRole('link', { name: COPY.sources.toExport })
        .getAttribute('href'),
    ).toBe('/pessoas/quim/levar')
    expect(screen.queryByRole('region', { name: 'Seus dados' })).toBeNull()
    // Every file field has a label of its own (#932).
    for (const field of document.querySelectorAll('input[type=file]')) {
      const label = document.querySelector(`label[for="${field.id}"]`)
      expect(label?.textContent).toBeTruthy()
    }
    expect(
      screen.getByLabelText(COPY.trakt.file, { selector: 'input' }),
    ).toBeTruthy()
  })
})

describe('import source details and unmatched films', () => {
  it('folds the sources under “Importar mais” right after an import (#1421)', () => {
    render(
      <PersonImportsScreen
        slug="quim"
        page={QUIM}
        done={{ notice: 'trakt', facts: 2, ratings: 2, seen: 0 }}
      />,
    )
    expect(screen.getByRole('status')).toBeTruthy()
    expect(section(COPY.results.title)).toBeTruthy()
    const more = screen
      .getByText(COPY.sources.more)
      .closest('details') as HTMLDetailsElement
    expect(more.open).toBe(false)
    expect(
      within(more).getByRole('region', {
        name: COPY.sources.title('Quim', false),
      }),
    ).toBeTruthy()
  })

  it('lists the films left out, and why', async () => {
    show({
      ...QUIM,
      letterboxd: {
        ...QUIM.letterboxd,
        discardedItems: [
          {
            id: 'x',
            name: 'Filme Perdido',
            year: 2001,
            reason: 'nem o Wikidata nem o TMDB acharam o filme',
            resolvedBy: null,
          },
        ],
      },
    })
    const user = userEvent.setup()
    await user.click(screen.getByText(COPY.results.seeOutside(1)))
    expect(section(COPY.results.title).textContent).toContain(
      'Filme Perdido (2001) · nem o Wikidata nem o TMDB acharam o filme',
    )
  })
})

describe('PersonImportsScreen', () => {
  it('removes an import after a second click', async () => {
    show()
    const user = userEvent.setup()
    const files = section(COPY.files.title)
    await user.click(
      within(files).getByLabelText(COPY.files.removeLabel('trakt.zip')),
    )
    const button = within(files).getAllByRole('button', {
      name: COPY.files.removeConfirm,
    })[1]
    expect(await posted(button?.closest('form') as HTMLElement)).toEqual({
      kind: 'remove',
      file: TRAKT_FILE,
    })
  })
})

describe('PersonImportsScreen', () => {
  it('walks a first import through Letterboxd: page, export, ZIP, profile', async () => {
    const { container } = show(EMPTY)
    const user = userEvent.setup()
    expect(
      screen.queryByRole('region', { name: COPY.results.title }),
    ).toBeNull()
    expect(screen.queryByRole('region', { name: COPY.files.title })).toBeNull()
    const guide = section(LETTERBOXD)
    expect(
      within(guide)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual([
      COPY.letterboxd.open.title,
      COPY.letterboxd.export.title,
      COPY.letterboxd.send.title,
      COPY.letterboxd.profile.title,
    ])
    expect(
      within(guide)
        .getByRole('link', { name: COPY.letterboxd.open.link })
        .getAttribute('href'),
    ).toBe('https://letterboxd.com/settings/data/')
    const upload = form(COPY.letterboxd.send.title)
    expect(upload.getAttribute('enctype')).toBe('multipart/form-data')
    expect(new URL((upload as HTMLFormElement).action).search).toBe(
      '?de=letterboxd',
    )
    // One primary button on the screen (DESIGN.md), and only once there is
    // a ZIP to send (#1282).
    const velvet = () =>
      [...container.querySelectorAll('button.bg-brand, a.bg-brand')].map(
        (b) => b.textContent,
      )
    expect(velvet()).toEqual([])
    const input = within(upload).getByLabelText(COPY.letterboxd.send.file)
    expect(input.getAttribute('accept')).toBe('.zip,application/zip')
    const file = new File(['PK'], 'export.zip', { type: 'application/zip' })
    await user.upload(input, file)
    expect(velvet()).toEqual([COPY.letterboxd.send.submit])
    // The zone names the file picked.
    expect(upload.textContent).toContain('export.zip')
    expect(await posted(upload)).toEqual({
      kind: 'upload',
      original: 'export.zip',
      content: new Uint8Array([80, 75]),
    })
  })
})

describe('PersonImportsScreen', () => {
  it('catches a file of the wrong kind before the upload', async () => {
    show(EMPTY)
    const user = userEvent.setup({ applyAccept: false })
    const upload = form(COPY.letterboxd.send.title)
    const input = within(upload).getByLabelText(COPY.letterboxd.send.file)
    await user.upload(input, new File(['a,b'], 'ratings.csv'))
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(within(upload).getByRole('alert').textContent).toBe(
      COPY.letterboxd.send.wrongType,
    )
    expect((input as HTMLInputElement).validity.valid).toBe(false)
  })

  it('sends the other sites’ files through their own upload', async () => {
    show(EMPTY)
    const other = section(OTHER)
    expect(
      within(other)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      'https://www.imdb.com/list/ratings',
      'https://docs.simkl.org/how-to-use-simkl/advanced-usage/import-export-data/exporting-from-simkl/export-data-formats',
      'https://www.netflix.com/viewingactivity',
    ])
    expect(within(other).getByText(COPY.other.how('Netflix'))).toBeTruthy()
    const upload = form(OTHER)
    expect(new URL((upload as HTMLFormElement).action).search).toBe('?de=outro')
    expect(
      within(upload).getByLabelText(COPY.other.file).getAttribute('accept'),
    ).toBe('.zip,application/zip,.csv,text/csv,.json,application/json')
    // TV Time is closed: its steps name the backup, with no link.
    const tvtime = within(other)
      .getByText(COPY.other.how('TV Time'))
      .closest('details') as HTMLElement
    expect(tvtime.textContent).toContain(
      'O gdpr-data.zip que o TV Time mandou, o export do próprio app (os tvtime-*.csv ou .json, no ZIP ou um por vez) ou o tv-time-export.zip do TV Time Liberator.',
    )
    expect(within(tvtime).queryByRole('link')).toBeNull()
  })

  it('links her RSS only with her consent', async () => {
    show(EMPTY)
    const user = userEvent.setup()
    const rss = form(COPY.rss.title)
    await user.type(
      within(rss).getByLabelText(COPY.rss.user, { exact: false }),
      'https://letterboxd.com/olga_farol/',
    )
    expect(await posted(rss)).toBe('consentimento')
    await user.click(within(rss).getByLabelText(COPY.rss.consent('Quim')))
    expect(await posted(rss)).toEqual({ kind: 'rss', user: 'olga_farol' })
  })
})

describe('PersonImportsScreen', () => {
  it('reads the last profile again with one tap', async () => {
    show({
      ...QUIM,
      own: true,
      imports: [
        ...QUIM.imports,
        {
          kind: 'letterboxd-rss',
          file: 'imports/quim/letterboxd-rss-c1.xml',
          date: '2026-11-22',
          original: 'https://letterboxd.com/olga_farol/rss/',
        },
      ],
    })
    expect(section(COPY.files.title).textContent).toContain('@olga_farol')
    const update = form(COPY.rss.update('@olga_farol')) as HTMLFormElement
    // Her own page: no consent box, so the profile's name is all it sends.
    expect(await parseImport(new FormData(update), true)).toEqual({
      kind: 'rss',
      user: 'olga_farol',
    })
  })

  it('asks no consent on the Dono’s own page', () => {
    show({ ...EMPTY, own: true })
    const rss = form(COPY.rss.title)
    expect(within(rss).queryByRole('checkbox')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Importar e exportar',
    )
  })
})

describe('PersonImportsScreen', () => {
  it('shows a refusal under the form that was sent, its field marked', () => {
    render(
      <PersonImportsScreen
        slug="quim"
        page={EMPTY}
        refusal="usuario"
        refusedIn="perfil"
      />,
    )
    const rss = form(COPY.rss.title)
    const field = within(rss).getByLabelText(COPY.rss.user, { exact: false })
    expect(field.getAttribute('aria-invalid')).toBe('true')
    const why = document.getElementById(
      field.getAttribute('aria-describedby') ?? '',
    )
    expect(why?.textContent).toBe(COPY.refusals.usuario)
    cleanup()
    render(
      <PersonImportsScreen
        slug="quim"
        page={QUIM}
        refusal="origem"
        refusedIn="outro"
      />,
    )
    // Its source row opens, and the refused form shows its alert.
    const other = form(OTHER)
    expect(
      (other.closest('details[name="fonte"]') as HTMLDetailsElement).open,
    ).toBe(true)
    expect(within(other).getByRole('alert').textContent).toBe(
      COPY.refusals.origem,
    )
    expect(
      within(form(COPY.letterboxd.send.title)).queryByRole('alert'),
    ).toBeNull()
  })
})

describe('PersonImportsScreen', () => {
  it('reads her Trakt: one tap once linked, a public profile with her yes', async () => {
    show({
      ...QUIM,
      traktLink: { available: true, connected: false },
      imports: [
        ...QUIM.imports,
        {
          kind: 'trakt-api',
          file: 'imports/quim/trakt-api-c1.json',
          date: '2026-11-22',
          original: '@quim_t',
        },
      ],
    })
    const user = userEvent.setup()
    const trakt = section(TRAKT_SYNC.title)
    const sync = within(trakt).getByRole('form', { name: TRAKT_SYNC.sync })
    expect(within(sync).getByRole('button').textContent).toBe(
      TRAKT_SYNC.syncUser('@quim_t'),
    )
    expect(await posted(sync)).toEqual({ kind: 'trakt-sync', user: null })
    await user.click(within(trakt).getByText(TRAKT_SYNC.otherUser))
    const read = within(trakt).getByRole('form', { name: TRAKT_SYNC.readLabel })
    await user.type(
      within(read).getByLabelText(TRAKT_SYNC.user, { exact: false }),
      'https://trakt.tv/users/quim_t',
    )
    expect(await posted(read)).toBe('consentimento')
    await user.click(within(read).getByLabelText(TRAKT_SYNC.consent('Quim')))
    expect(await posted(read)).toEqual({ kind: 'trakt-sync', user: 'quim_t' })
  })

  it('says a Trakt refusal in the Trakt section that sent it', () => {
    render(
      <PersonImportsScreen
        slug="quim"
        page={{ ...QUIM, traktLink: { available: true, connected: false } }}
        refusal="trakt-privado"
        refusedIn="trakt"
      />,
    )
    expect(
      within(section(TRAKT_SYNC.title)).getByRole('alert').textContent,
    ).toBe(COPY.refusals['trakt-privado'])
  })

  it('shows no profile nor account on a server that does not read Trakt', () => {
    show({ ...QUIM, traktLink: { available: false, connected: false } })
    const trakt = section(TRAKT_SYNC.title)
    expect(
      within(trakt).queryByRole('form', { name: TRAKT_SYNC.readLabel }),
    ).toBeNull()
  })
})

describe('TV Time imports', () => {
  it('counts the TV Time backup, whose films share the Letterboxd resolution', () => {
    const tvtime = { ratings: 3, seen: 4, stated: 0, watchlist: 1 }
    const record = {
      kind: 'tvtime',
      file: 'imports/quim/tvtime-d1.zip',
      date: '2026-11-23',
      original: 'gdpr-data.zip',
    }
    const films = {
      ...QUIM.films,
      tvtime: { rated: 3, seen: 1, watchlist: 1 },
    }
    show({ ...QUIM, imports: [...QUIM.imports, record], tvtime, films })
    const results = section(COPY.results.title)
    expect(results.textContent).toContain('Letterboxd e TV Time: 10 filmes')
    expect(results.textContent).toContain(
      '1 filme a gente não achou sozinho: diga qual é.',
    )
    expect(results.textContent).toContain(
      'TV Time: 3 Notas, 1 Já visto sem Nota e 1 filme na watchlist',
    )
    expect(section(COPY.files.title).textContent).toContain(
      'Backup do TV Time · em 23 nov 2026',
    )
    cleanup()
    show({
      ...EMPTY,
      imports: [record],
      letterboxd: { ...QUIM.letterboxd, films: 4 },
      tvtime,
      films,
    })
    const alone = section(COPY.results.title)
    expect(alone.textContent).toContain('TV Time: 4 filmes')
    expect(alone.textContent).toContain('1 filme a gente não achou sozinho')
    expect(alone.textContent).not.toContain('Letterboxd')
  })
})

describe('CSV imports', () => {
  it('counts another CSV, whose titles go to the queue too (#645)', () => {
    show({
      ...EMPTY,
      imports: [
        {
          kind: 'csv',
          file: 'imports/quim/csv-e1.json',
          date: '2026-11-23',
          original: 'planilha.csv',
        },
      ],
      letterboxd: { ...QUIM.letterboxd, films: 1, queued: 1 },
      films: { ...QUIM.films, csv: { rated: 2, seen: 0, watchlist: 0 } },
      leftOut: {
        ...QUIM.leftOut,
        csv: [{ name: null, year: null, id: 'tt9099999' }],
      },
    })
    const results = section(COPY.results.title)
    expect(results.textContent).toContain('Outro CSV: 2 Notas')
    expect(results.textContent).toContain('1 filme a gente não achou sozinho')
    expect(results.textContent).not.toContain('Letterboxd')
    expect(section(COPY.files.title).textContent).toContain('Outro CSV')
  })

  it('has the CSV mapper only with a previewer', () => {
    show(EMPTY)
    expect(screen.queryByRole('form', { name: 'Outro CSV' })).toBeNull()
    cleanup()
    render(
      <PersonImportsScreen
        slug="quim"
        page={EMPTY}
        refusal="pedido"
        refusedIn="csv"
        previewCsv={async () => ({ ok: false, message: '' })}
      />,
    )
    expect(screen.getByRole('form', { name: 'Outro CSV' })).toBeTruthy()
  })

  it('says when no Pessoa has the name, or the engine cannot run', () => {
    render(<PersonImportsScreen slug="ninguem" page="unknown" />)
    expect(screen.getByRole('alert').textContent).toContain(COPY.unknown)
    cleanup()
    render(<PersonImportsScreen slug="quim" page={null} />)
    expect(screen.getByRole('alert').textContent).toContain(COPY.unavailable)
  })
})

describe('PersonImportsScreen', () => {
  it.each(IMPORT_NOTICES)('says what happened: %s', (notice) => {
    const done = { notice, facts: 3, ratings: 2, seen: 1, outside: 2 }
    render(<PersonImportsScreen slug="quim" page={QUIM} done={done} />)
    expect(screen.getByRole('status').textContent).toBe(
      COPY.notices[notice](done),
    )
  })

  it('counts the Netflix series episodes it left out (#644)', () => {
    expect(
      COPY.notices.netflix({ facts: 3, ratings: 0, seen: 2, series: 2 }),
    ).toBe(
      'O histórico da Netflix entrou: entraram 2 Já vistos novos. 2 episódios de série ficaram de fora.',
    )
    expect(COPY.notices.netflix({ facts: 1, ratings: 0, seen: 1 })).toBe(
      'O histórico da Netflix entrou: entraram 1 Já visto novo.',
    )
  })

  it('counts Notas and Já vistos in the notices', () => {
    const none = { facts: 0, ratings: 0, seen: 0 }
    expect(COPY.notices.letterboxd(none)).toBe(
      'O ZIP do Letterboxd entrou: nada novo, esses filmes já estavam aqui.',
    )
    expect(
      COPY.notices.trakt({ facts: 2, ratings: 1, seen: 1, outside: 2 }),
    ).toBe(
      'O ZIP do Trakt entrou: entraram 1 Nota nova e 1 Já visto novo. 2 filmes ficaram de fora: o Catálogo do filmes não tem.',
    )
    // Séries de TV and episodes count apart from the films (#514).
    expect(
      COPY.notices.trakt({
        facts: 1,
        ratings: 1,
        seen: 0,
        shows: 2,
        episodes: 5,
      }),
    ).toBe(
      'O ZIP do Trakt entrou: entraram 1 Nota nova. Séries de TV: entraram 2 séries e 5 episódios.',
    )
    expect(
      COPY.notices.trakt({ facts: 0, ratings: 0, seen: 0, episodes: 1 }),
    ).toBe(
      'O ZIP do Trakt entrou: nada novo, esses filmes já estavam aqui. Séries de TV: entraram 1 episódio.',
    )
    // The Trakt read by the API says the same of its shows (#515).
    expect(
      COPY.notices.sincronizado({
        facts: 0,
        ratings: 0,
        seen: 0,
        shows: 1,
        episodes: 2,
      }),
    ).toBe(
      'Trakt lido: nenhum filme novo. Séries de TV: entraram 1 série e 2 episódios.',
    )
    expect(
      COPY.notices.sincronizado({
        facts: 1,
        ratings: 1,
        seen: 0,
        showsMissing: true,
      }),
    ).toBe(
      'Trakt lido: entraram 1 Nota nova. As séries não vieram desta vez: ficou o que já estava.',
    )
    expect(COPY.notices.sincronizado({ facts: 0, ratings: 0, seen: 0 })).toBe(
      'Trakt lido: nada novo desde a última vez.',
    )
    expect(COPY.notices.rss({ facts: 5, ratings: 0, seen: 3 })).toBe(
      'Perfil do Letterboxd lido: entraram 3 Já vistos novos.',
    )
    expect(
      COPY.notices.tvtime({ facts: 6, ratings: 2, seen: 3, outside: 1 }),
    ).toBe(
      'O backup do TV Time entrou: entraram 2 Notas novas e 3 Já vistos novos. 1 filme ficou de fora: o Catálogo do filmes não tem.',
    )
    expect(COPY.notices.removido(none)).toContain('Nada saiu')
  })

  it('says which Notas an import replaced, apart from the new ones (#274)', () => {
    expect(
      COPY.notices.trakt({
        facts: 3,
        ratings: 1,
        seen: 0,
        changed: 1,
        changes: [{ title: 'Maré Baixa (2015)', from: 9, to: 1 }],
        repeated: 1,
      }),
    ).toBe(
      'O ZIP do Trakt entrou: entraram 1 Nota nova. 1 Nota mudou: Maré Baixa (2015), de 9 para 1. 1 filme ficou com a Nota que já tinha.',
    )
    expect(
      COPY.notices.letterboxd({
        facts: 9,
        ratings: 4,
        seen: 1,
        watchlist: 1,
        changed: 5,
        changes: [
          { title: 'A', from: 9, to: 1 },
          { title: 'B', from: 2, to: 8 },
        ],
        repeated: 3,
      }),
    ).toBe(
      'O ZIP do Letterboxd entrou: entraram 4 Notas novas, 1 Já visto novo e 1 filme na watchlist. 5 Notas mudaram: A, de 9 para 1; B, de 2 para 8 e mais 3 outras. 3 filmes ficaram com a Nota que já tinham.',
    )
    // A first sentence with a colon of its own: a full stop, never two
    // colons in a row.
    expect(
      COPY.notices.trakt({
        facts: 1,
        ratings: 0,
        seen: 0,
        changed: 1,
        changes: [{ title: 'Maré Baixa (2015)', from: 9, to: 1 }],
      }),
    ).toBe(
      'O ZIP do Trakt entrou. 1 Nota mudou: Maré Baixa (2015), de 9 para 1.',
    )
    // Only films that kept their Notas: nothing new.
    expect(
      COPY.notices.letterboxd({ facts: 4, ratings: 0, seen: 0, repeated: 4 }),
    ).toBe('O ZIP do Letterboxd entrou: nada novo, as 4 Notas já estavam aqui.')
    // The Fatos are no count of the notice (#932): new Fatos with nothing
    // new on her list say the same.
    expect(
      COPY.notices.trakt({ facts: 3, ratings: 0, seen: 0, repeated: 2 }),
    ).toBe('O ZIP do Trakt entrou: nada novo, as 2 Notas já estavam aqui.')
    const done = {
      notice: 'trakt' as const,
      facts: 3,
      ratings: 0,
      seen: 0,
      changed: 1,
      changes: [{ title: 'Maré Baixa (2015)', from: 9, to: 1 }],
    }
    render(<PersonImportsScreen slug="quim" page={QUIM} done={done} />)
    expect(
      within(screen.getByRole('status'))
        .getByRole('link', { name: COPY.changedLink })
        .getAttribute('href'),
    ).toBe('/pessoas/quim#notas')
  })

  it.each(IMPORT_REFUSALS)('says why not: %s', (refusal) => {
    render(<PersonImportsScreen slug="quim" page={EMPTY} refusal={refusal} />)
    expect(
      screen
        .getAllByRole('alert')
        .some((alert) => alert.textContent?.includes(COPY.refusals[refusal])),
    ).toBe(true)
  })
})

describe('the Trakt section on her own page', () => {
  it('syncs her connected account in one tap, with no profile to type', async () => {
    show({
      ...QUIM,
      own: true,
      traktLink: { available: true, connected: true },
    })
    const trakt = section(TRAKT_SYNC.title)
    expect(trakt.textContent).toContain(TRAKT_SYNC.connected)
    const sync = within(trakt).getByRole('form', { name: TRAKT_SYNC.sync })
    expect(within(sync).getByRole('button').textContent).toBe(TRAKT_SYNC.sync)
    expect(await posted(sync)).toEqual({ kind: 'trakt-sync', user: null })
    expect(
      within(trakt).getByRole('link', { name: TRAKT_SYNC.manage }),
    ).toBeTruthy()
    expect(
      within(trakt).queryByRole('form', { name: TRAKT_SYNC.readLabel }),
    ).toBeNull()
  })
})

describe('Trakt connection prompt', () => {
  it('asks her to connect, or to read her public profile, without a yes', () => {
    show({
      ...QUIM,
      own: true,
      traktLink: { available: true, connected: false },
    })
    const trakt = section(TRAKT_SYNC.title)
    expect(trakt.textContent).toContain(TRAKT_SYNC.connect)
    // It says what connecting does, not that it is the best of a page
    // that shows Letterboxd first (#348).
    expect(trakt.textContent).not.toContain('melhor caminho')
    expect(trakt.textContent).toContain('sozinho')
    expect(
      within(trakt)
        .getByRole('link', { name: TRAKT_SYNC.connectLink })
        .getAttribute('href'),
    ).toBe('/trakt')
    expect(
      within(trakt).queryByRole('form', { name: TRAKT_SYNC.sync }),
    ).toBeNull()
    // The profile and the ZIP fold under the recommended way (#274).
    const profile = within(trakt)
      .getByText(TRAKT_SYNC.ownUser)
      .closest('details') as HTMLDetailsElement
    expect(profile.open).toBe(false)
    const read = within(profile).getByRole('form', {
      name: TRAKT_SYNC.readLabel,
    })
    expect(within(read).queryByRole('checkbox')).toBeNull()
    const zip = within(trakt)
      .getByText(TRAKT_SYNC.zip)
      .closest('details') as HTMLDetailsElement
    expect(zip.open).toBe(false)
    expect(
      new URL(
        (
          within(zip).getByRole('form', {
            name: COPY.trakt.file,
          }) as HTMLFormElement
        ).action,
      ).search,
    ).toBe('?de=trakt-zip')
  })
})

describe('Trakt profile and ZIP imports', () => {
  it('reads another Pessoa’s public profile with her yes, with no way to /trakt', () => {
    show({ ...QUIM, traktLink: { available: true, connected: true } })
    const trakt = section(TRAKT_SYNC.title)
    expect(trakt.textContent).toContain(TRAKT_SYNC.other('Quim'))
    // Only she can connect hers (#274).
    expect(
      within(trakt)
        .queryAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['https://trakt.tv/settings/data'])
    const read = within(trakt).getByRole('form', { name: TRAKT_SYNC.readLabel })
    expect(within(read).getByRole('checkbox')).toBeTruthy()
  })

  it('opens the Trakt ZIP with its refusal, and has only the ZIP without a client id', () => {
    render(
      <PersonImportsScreen
        slug="quim"
        page={{ ...QUIM, traktLink: { available: true, connected: false } }}
        refusal="arquivo"
        refusedIn="trakt-zip"
      />,
    )
    const zip = within(section(TRAKT_SYNC.title))
      .getByText(TRAKT_SYNC.zip)
      .closest('details') as HTMLDetailsElement
    expect(zip.open).toBe(true)
    expect(within(zip).getByRole('alert').textContent).toBe(
      COPY.refusals.arquivo,
    )
    cleanup()
    show({ ...QUIM, traktLink: { available: false, connected: false } })
    const trakt = section(TRAKT_SYNC.title)
    expect(trakt.textContent).toContain(TRAKT_SYNC.zipOnly)
    expect(within(trakt).queryByText(TRAKT_SYNC.zip)).toBeNull()
    expect(
      within(trakt).getByRole('form', { name: COPY.trakt.file }),
    ).toBeTruthy()
  })
})

describe('what came in, site by site', () => {
  it('says when each source kept in sync was read, with the way to read it now (#274)', async () => {
    show({
      ...QUIM,
      own: true,
      traktLink: { available: true, connected: true },
      imports: [
        ...QUIM.imports,
        {
          kind: 'letterboxd-rss',
          file: 'imports/quim/rss-a1.xml',
          date: '2026-11-19',
          original: 'https://letterboxd.com/quim_lb/rss/',
        },
        {
          kind: 'trakt-api',
          file: 'imports/quim/trakt-api-c1.json',
          date: '2026-11-20',
          original: 'conta conectada',
        },
      ],
    })
    const results = section(COPY.results.title)
    expect(results.textContent).toContain(
      '@quim_lb · lido quando você pede · última leitura em 19 nov 2026',
    )
    expect(results.textContent).toContain(
      'conta conectada · lido a cada Sessão nova · última leitura em 20 nov 2026',
    )
    const trakt = within(results).getByRole('form', {
      name: COPY.results.sync.traktLabel,
    })
    expect(await posted(trakt)).toEqual({ kind: 'trakt-sync', user: null })
    const rss = within(results).getByRole('form', {
      name: COPY.results.sync.rssLabel('@quim_lb'),
    })
    // One verb on each profile row (#274).
    expect(
      within(results)
        .getAllByRole('button', { name: COPY.results.sync.now })
        .map((button) => button.closest('form')),
    ).toEqual([rss, trakt])
    // On her own page she answers for herself: no yes to ask.
    expect(await posted(rss, true)).toEqual({ kind: 'rss', user: 'quim_lb' })
  })
})

describe('import history by person', () => {
  it('reads another Pessoa’s profile again with the yes she gave (#274)', async () => {
    show({
      ...QUIM,
      imports: [
        ...QUIM.imports,
        {
          kind: 'letterboxd-rss',
          file: 'imports/quim/rss-a1.xml',
          date: '2026-11-19',
          original: 'https://letterboxd.com/quim_lb/rss/',
        },
      ],
    })
    const rss = within(section(COPY.results.title)).getByRole('form', {
      name: COPY.results.sync.rssLabel('@quim_lb'),
    })
    expect(await posted(rss)).toEqual({ kind: 'rss', user: 'quim_lb' })
    // The step of the guide reads it again the same way, with no box.
    const again = screen.getByRole('form', {
      name: COPY.rss.update('@quim_lb'),
    })
    expect(within(again).queryByRole('checkbox')).toBeNull()
    expect(await posted(again)).toEqual({ kind: 'rss', user: 'quim_lb' })
  })
})

describe('other import sources', () => {
  it('lists the other sites without Letterboxd, and a profile by its address', () => {
    show({
      ...EMPTY,
      imports: [
        {
          kind: 'letterboxd-rss',
          file: 'imports/quim/rss-a1.xml',
          date: '2026-11-22',
          original: 'perfil antigo',
        },
      ],
      imdb: { ratings: 3, watchlist: 0 },
      simkl: { ratings: 0, seen: 2, watchlist: 0 },
      films: {
        ...FILMS,
        imdb: { rated: 3, seen: 0, watchlist: 0 },
        simkl: { rated: 0, seen: 2, watchlist: 0 },
      },
    })
    const results = section(COPY.results.title)
    expect(
      within(results)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'IMDb: 3 Notas, nenhum Já visto sem Nota e nenhum filme na watchlist',
      'Simkl: nenhuma Nota, 2 Já vistos sem Nota e nenhum filme na watchlist',
    ])
    expect(within(results).queryByRole('definition')).toBeNull()
    expect(section(COPY.files.title).textContent).toContain('perfil antigo')
  })

  it('shows nothing in for files that gave nothing', () => {
    show({
      ...EMPTY,
      imports: [
        {
          kind: 'trakt',
          file: TRAKT_FILE,
          date: '2026-11-21',
          original: 'trakt.zip',
        },
      ],
    })
    expect(
      screen.queryByRole('region', { name: COPY.results.title }),
    ).toBeNull()
  })
})

describe('what came in, site by site', () => {
  it('names the films without a year by their name alone, with why left out', async () => {
    show({
      ...QUIM,
      letterboxd: {
        ...QUIM.letterboxd,
        queue: [{ id: 'sem-ano', name: 'Sem Ano', year: null, reason: '' }],
        discardedItems: [
          {
            id: 'fora',
            name: 'Fora',
            year: null,
            reason: 'curta',
            resolvedBy: null,
          },
          {
            id: 'outro',
            name: 'Outro',
            year: 1999,
            reason: '',
            resolvedBy: null,
          },
        ],
      },
    })
    const results = section(COPY.results.title)
    expect(results.textContent).toContain('Sem Ano')
    expect(results.textContent).not.toContain('Sem Ano (')
    await userEvent
      .setup()
      .click(within(results).getByText(COPY.results.seeOutside(2)))
    const outside = within(results)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
    expect(outside).toContain('Fora · curta')
    expect(outside).toContain('Outro (1999)')
  })
})

describe('pass 4 of the critique (#274)', () => {
  it('keeps the way to connect Trakt in what came in, on her own page only', () => {
    show({
      ...QUIM,
      own: true,
      traktLink: { available: true, connected: false },
    })
    const results = section(COPY.results.title)
    expect(results.textContent).toContain(COPY.results.traktOff)
    expect(
      within(results)
        .getByRole('link', { name: COPY.results.traktConnect })
        .getAttribute('href'),
    ).toBe('/trakt')
    cleanup()
    // Connected, without Trakt on the site, or another Pessoa's page:
    // nothing to connect here.
    for (const page of [
      { ...QUIM, own: true, traktLink: { available: true, connected: true } },
      { ...QUIM, own: true, traktLink: { available: false, connected: false } },
      { ...QUIM, traktLink: { available: true, connected: false } },
    ]) {
      show(page)
      expect(section(COPY.results.title).textContent).not.toContain(
        COPY.results.traktOff,
      )
      cleanup()
    }
  })

  it('names a Trakt read as the profile it read, or her account', () => {
    show({
      ...QUIM,
      imports: [
        ...QUIM.imports,
        {
          kind: 'trakt-api',
          file: 'imports/quim/trakt-api-c1.json',
          date: '2026-11-20',
          original: '@quim_trakt',
        },
        {
          kind: 'trakt-api',
          file: 'imports/quim/trakt-api-c2.json',
          date: '2026-11-21',
          original: 'conta conectada',
        },
      ],
    })
    const files = section(COPY.files.title).textContent
    expect(files).toContain('Perfil do Trakt · em 20 nov 2026')
    expect(files).toContain('Conta do Trakt · em 21 nov 2026')
  })
})

describe('import review and collapsed sources', () => {
  it('names in step 4 the button that is there: "Ler o perfil", then "Ler agora"', () => {
    show(EMPTY)
    const guide = section(COPY.letterboxd.title)
    expect(guide.textContent).toContain(COPY.letterboxd.profile.text(false))
    expect(guide.textContent).toContain('toque em “Ler o perfil”')
    expect(
      within(guide).getByRole('button', { name: COPY.rss.submit }),
    ).toBeTruthy()
    cleanup()
    show({
      ...EMPTY,
      imports: [
        {
          kind: 'letterboxd-rss',
          file: 'imports/quim/rss-a1.xml',
          date: '2026-11-19',
          original: 'https://letterboxd.com/quim_lb/rss/',
        },
      ],
    })
    expect(screen.getByText(COPY.letterboxd.profile.text(true))).toBeTruthy()
  })

  it('folds every other way as a + row, closed until asked', () => {
    show({
      ...QUIM,
      own: true,
      traktLink: { available: true, connected: false },
      letterboxd: {
        ...QUIM.letterboxd,
        discardedItems: [
          {
            id: 'fora',
            name: 'Fora',
            year: null,
            reason: '',
            resolvedBy: null,
          },
        ],
      },
    })
    for (const summary of [
      COPY.results.seeOutside(1),
      TRAKT_SYNC.zip,
      TRAKT_SYNC.ownUser,
    ]) {
      const fold = screen.getByText(summary).closest('details')
      expect(fold?.open).toBe(false)
      // The drawn +, not an underlined link nor a pill.
      expect(fold?.querySelector('summary svg')).toBeTruthy()
      expect(fold?.querySelector('summary')?.className).not.toContain(
        'underline',
      )
    }
  })
})

describe('pass 5 of the critique (#348)', () => {
  it('lets every site show the films it left out, not only Letterboxd', async () => {
    show({
      ...EMPTY,
      imports: [
        {
          kind: 'imdb',
          file: 'imports/quim/imdb-c1.csv',
          date: '2026-11-22',
          original: 'ratings.csv',
        },
        {
          kind: 'tvtime',
          file: 'imports/quim/tvtime-d1.zip',
          date: '2026-11-23',
          original: 'tv-time-export.zip',
        },
      ],
      imdb: { ratings: 3, watchlist: 0 },
      films: { ...FILMS, imdb: { rated: 3, seen: 0, watchlist: 0 } },
      leftOut: {
        ...NO_LEFT_OUT,
        imdb: [{ name: 'Cais, Episódio 1', year: null, id: 'tt9028501' }],
        // A site whose every film was left out still has its line.
        tvtime: [
          { name: 'Fora do Catálogo', year: 2019, id: 'tt9099999' },
          { name: null, year: null, id: 'tt9099998' },
        ],
      },
    })
    const results = section(COPY.results.title)
    expect(results.textContent).toContain('IMDb: 3 Notas')
    expect(results.textContent).toContain('TV Time: nenhum filme entrou')
    const imdb = within(results)
      .getByText('Ver o filme deixado de fora')
      .closest('details')
    expect(imdb?.open).toBe(false)
    await userEvent
      .setup()
      .click(within(results).getByText('Ver os 2 deixados de fora'))
    const items = within(results)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
    expect(items).toContain(
      'Fora do Catálogo (2019) · o Catálogo do filmes não tem',
    )
    // No title: the id it named.
    expect(items).toContain('tt9099998 · o Catálogo do filmes não tem')
  })
})

describe('pass 5 of the critique (#348)', () => {
  it('says under Tirar what leaves with the file, and how to get it back', async () => {
    show({
      ...EMPTY,
      imports: [
        {
          kind: 'imdb',
          file: 'imports/quim/imdb-c1.csv',
          date: '2026-11-22',
          original: 'ratings.csv',
        },
        {
          kind: 'letterboxd',
          file: 'imports/quim/letterboxd-a1.zip',
          date: '2026-11-20',
          original: 'letterboxd-quim.zip',
        },
      ],
      imdb: { ratings: 3, watchlist: 0 },
      films: { ...FILMS, imdb: { rated: 3, seen: 0, watchlist: 0 } },
    })
    const user = userEvent.setup()
    const files = section(COPY.files.title)
    await user.click(
      within(files).getByLabelText(COPY.files.removeLabel('ratings.csv')),
    )
    // Her one IMDb file: its count is the IMDb line's.
    const imdb = within(files)
      .getByLabelText(COPY.files.removeLabel('ratings.csv'))
      .closest('details')
    expect(imdb?.textContent).toContain(
      'Saem do gosto 3 Notas que vieram deste arquivo.',
    )
    expect(imdb?.textContent).toContain(
      'Para voltar atrás, importe o arquivo de novo.',
    )
    // Letterboxd's films go by the resolution: no count to give.
    const letterboxd = within(files)
      .getByLabelText(COPY.files.removeLabel('letterboxd-quim.zip'))
      .closest('details')
    expect(letterboxd?.textContent).toContain(
      'O que só este arquivo trazia sai do gosto.',
    )
    expect(letterboxd?.textContent).toContain(
      'Para voltar atrás, importe o arquivo de novo.',
    )
  })
})

describe('pass 5 of the critique (#348), a file another one covers', () => {
  it('gives no count when another file of the site has the same films', async () => {
    show({
      ...EMPTY,
      imports: [
        {
          kind: 'trakt',
          file: TRAKT_FILE,
          date: '2026-11-21',
          original: 'trakt.zip',
        },
        {
          kind: 'trakt-api',
          file: 'imports/quim/trakt-api-c1.json',
          date: '2026-11-22',
          original: '@quim_trakt',
        },
      ],
      films: { ...FILMS, trakt: { rated: 2, seen: 0, watchlist: 0 } },
    })
    const fold = within(section(COPY.files.title))
      .getByLabelText(COPY.files.removeLabel('trakt.zip'))
      .closest('details')
    expect(fold?.textContent).toContain(
      'O que só este arquivo trazia sai do gosto.',
    )
    expect(fold?.textContent).not.toContain('Saem do gosto')
  })
})

describe('Levar daqui (#1301, #1421)', () => {
  const showExport = (page: PersonImportsView) =>
    render(<PersonExportScreen slug={page.person} page={page} />)

  it('gives her own Letterboxd files, Listas too, and sends all to her Trakt', async () => {
    const own = {
      ...QUIM,
      own: true,
      traktLink: { available: true, connected: true },
      lists: [{ id: 'abc0123456', title: 'Faróis', films: 3 }],
    }
    showExport(own)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      IMPORT_EXPORT.screen.title('Quim', true),
    )
    const letterboxd = section(IMPORT_EXPORT.title('Letterboxd'))
    expect(
      within(letterboxd)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '/exportar/letterboxd.csv?pessoa=quim',
      IMPORT_EXPORT.letterboxd.diary.href,
      '/exportar/letterboxd-watchlist.csv?pessoa=quim',
      '/exportar/letterboxd-lista.csv?lista=abc0123456',
      IMPORT_EXPORT.letterboxd.list.href,
    ])
    expect(
      within(letterboxd).getByRole('link', {
        name: IMPORT_EXPORT.letterboxd.list.download('Faróis'),
      }),
    ).toBeTruthy()
    expect(
      within(section(IMPORT_EXPORT.title(IMPORT_EXPORT.imdb.app)))
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/exportar/imdb.csv?pessoa=quim'])
    const send = form(IMPORT_EXPORT.trakt.submit)
    expect(new URL((send as HTMLFormElement).action).search).toBe('?de=trakt')
    expect(await posted(send, true)).toEqual({ kind: 'trakt-send' })
    // Not from another Pessoa's page.
    expect(await posted(send, false)).toBe('pedido')
    // None of it on the import page, nor Seus dados, which is in Dados.
    cleanup()
    show(own)
    expect(
      screen.queryByRole('region', { name: IMPORT_EXPORT.title('Letterboxd') }),
    ).toBeNull()
    expect(screen.queryByRole('link', { name: 'Baixar meus dados' })).toBeNull()
    expect(
      screen
        .getByRole('link', { name: COPY.sources.toExport })
        .getAttribute('href'),
    ).toBe('/meu-gosto/levar')
  })

  it('asks to connect before a send, and keeps Listas and the send to her own page', () => {
    showExport({
      ...QUIM,
      own: true,
      traktLink: { available: true, connected: false },
    })
    expect(section(IMPORT_EXPORT.title('Trakt')).textContent).toContain(
      IMPORT_EXPORT.trakt.connect,
    )
    cleanup()
    showExport({
      ...QUIM,
      traktLink: { available: true, connected: true },
      lists: [{ id: 'abc0123456', title: 'Faróis', films: 3 }],
    })
    expect(
      screen.queryByRole('region', { name: IMPORT_EXPORT.title('Trakt') }),
    ).toBeNull()
    expect(screen.queryByText(/Faróis/)).toBeNull()
  })

  it('says what the send did, back on Levar daqui', () => {
    render(
      <PersonExportScreen
        slug="quim"
        page={{ ...QUIM, own: true }}
        done={{ notice: 'enviado', facts: 0, ratings: 2, seen: 3 }}
      />,
    )
    expect(screen.getByRole('status').textContent).toBe(
      'Enviado ao Trakt: 3 filmes no histórico e 2 Notas.',
    )
  })

  it('says what a send did', () => {
    const done = { facts: 0, ratings: 2, seen: 3 }
    expect(COPY.notices.enviado(done)).toBe(
      'Enviado ao Trakt: 3 filmes no histórico e 2 Notas.',
    )
    expect(
      COPY.notices.enviado({ facts: 0, ratings: 0, seen: 0, outside: 1 }),
    ).toBe(
      'O Trakt já tinha tudo: nada novo foi enviado. 1 filme ficou de fora: o Trakt não conhece.',
    )
  })
})
