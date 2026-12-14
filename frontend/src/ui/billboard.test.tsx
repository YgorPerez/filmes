// @vitest-environment happy-dom
// The Cartaz component (#114): what test_cartaz.py checked in the HTML
// (cards in order, the header, the shared Evidence lines, the dots, the
// top) and test_cartaz_guarda.py in the browser (the marks come back after
// a reload, and without storage the Cartaz still works, saying nothing),
// plus the text the marks make, the same `answerBillboard` reads.
import { renderToString } from 'react-dom/server'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { FormEvent } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { Billboard } from './billboard'
import { CHOSEN_OUTSIDE, CLOSED, MODEL } from './billboard.fixture'
import { parseMarks } from './billboard-marks'
import { BILLBOARD, CHOSEN as CHOSEN_COPY } from './billboard-lines'

const KEY = 'filmes-cartaz:2026-11-20-iara:v2'

/** The card whose film's sheet is open, if any. */
let sheetOf: number | null = null

beforeEach(() => {
  localStorage.clear()
  sheetOf = null
})
afterEach(cleanup)

const cards = () => screen.getAllByRole('article')
const card = (n: number) => within(cards()[n - 1]!)
const pressed = (button: HTMLElement) =>
  button.getAttribute('aria-pressed') === 'true'
/** The `n` on someone's 1 to 10 scale for a film. */
const rating = (who: string, film: number, n: string) =>
  within(
    screen.getByRole('group', {
      name: `nota de ${who} para o filme ${film}, de 1 a 10`,
    }),
  ).getByRole('button', { name: `Nota ${n}` })
/** Someone's option in film `n`'s Já vi sheet, opened first (#1409). */
async function seenAs(
  user: ReturnType<typeof userEvent.setup>,
  n: number,
  name: string,
) {
  if (card(n).queryByRole('dialog') === null)
    await user.click(card(n).getByRole('button', { name: /^Já vi( · \d+)?$/ }))
  return within(card(n).getByRole('dialog')).getByRole('button', { name })
}
/** Film `n`'s sheet (#1533), opened by its "Fatos de cada um" first; the
 * marks that left the card (Nunca mais, the stars, reveria, Comentar) are
 * on top of it. Another film's sheet closes first. */
async function sheet(user: ReturnType<typeof userEvent.setup>, n: number) {
  const open = () => screen.getByRole('dialog', { name: 'Filme' })
  if (sheetOf !== null && sheetOf !== n) {
    await user.click(within(open()).getByRole('button', { name: 'Fechar' }))
    sheetOf = null
  }
  if (sheetOf === null) {
    await user.click(
      card(n).getByRole('button', { name: /^Fatos de cada um sobre/ }),
    )
    sheetOf = n
  }
  return within(open())
}
/** An element's text as the eye reads it, without the hints' popovers. */
const visibleText = (element: HTMLElement) => {
  const copy = element.cloneNode(true) as HTMLElement
  for (const popover of copy.querySelectorAll('[popover]')) popover.remove()
  return copy.textContent
}
const text = () => {
  const value = new FormData(document.querySelector('form')!).get('texto')
  return typeof value === 'string' ? value : ''
}

describe('the Falta strip', () => {
  const shortfall =
    'Acabaram os parecidos com Esqueceram de Mim; entraram 3 de antes de 1990.'

  it('is absent once the Session closes', () => {
    render(<Billboard billboard={{ ...CLOSED, shortfall }} />)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('is an alert that says the relaxed cards are marked, each card with what puts it outside (#1229)', () => {
    const [first, second] = MODEL.films
    render(
      <Billboard
        billboard={{
          ...MODEL,
          shortfall,
          films: [first!, { ...second!, outsideRequest: 'de 1951' }],
        }}
      />,
    )
    expect(screen.getByRole('alert').textContent).toBe(
      `${shortfall} Cada um está marcado como fora do pedido.`,
    )
    const [hours, salt] = screen.getAllByRole('article')
    expect(within(salt!).getByText('Fora do pedido: de 1951')).toBeTruthy()
    expect(within(hours!).queryByText(/Fora do pedido/u)).toBeNull()
  })
})

describe('the Recomendação warnings', () => {
  const lifted =
    'Lopo tem o Veto "nunca vê romance", mas o pedido é romântico: o Veto não vale nesta Recomendação'
  const noKey =
    'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem capa, sem título em português e sem sinopse'

  it('appear in the strip, each on its own line, while open; the setup’s at the foot (#1407)', () => {
    render(<Billboard billboard={{ ...MODEL, warnings: [lifted, noKey] }} />)
    const [top, foot] = screen.getAllByRole('status')
    expect(top!.textContent).toBe(lifted)
    expect(foot!.textContent).toBe('Capas e sinopses voltam daqui a pouco.')
    // Under the films: they come first on a phone's screen.
    const film = screen.getAllByRole('heading', { level: 3 })[0]!
    expect(
      film.compareDocumentPosition(foot!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('never name an environment variable (#1036)', () => {
    const onlyOurs =
      'Só o que temos não vale nesta Recomendação: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.'
    const omdb =
      'OMDb sem chave de API (defina FILMES_OMDB_CHAVE); os filmes saem sem a nota da crítica'
    render(<Billboard billboard={{ ...MODEL, warnings: [onlyOurs, omdb] }} />)
    const lines = within(screen.getByRole('status')).getAllByText(/./)
    expect(lines.map((line) => line.textContent)).toEqual([
      'Só o que temos não vale nesta Recomendação: sem o TMDB agora, não há como saber onde cada filme está.',
      'Agora, os filmes saem sem a nota da crítica.',
    ])
    expect(screen.queryByText(/FILMES_/u)).toBeNull()
  })

  it('are absent once the Session closes', () => {
    render(<Billboard billboard={{ ...CLOSED, warnings: [lifted] }} />)
    expect(screen.queryByText(lifted)).toBeNull()
  })
})

describe('the Cartaz shows', () => {
  it('a Motivo that comes back after another says so', () => {
    const [first, second] = MODEL.films
    const helena = MODEL.sections[0]!
    render(
      <Billboard
        billboard={{
          ...MODEL,
          films: [first!, { ...second!, bet: false }],
          sections: [helena, { ...helena, again: true, films: [second!.id] }],
        }}
      />,
    )
    const [once, again] = screen.getAllByRole('region', {
      name: /Helena Prado/,
    })
    expect(within(once!).getByRole('heading', { level: 2 }).textContent).toBe(
      'Porque você e Iara gostam de Helena Prado',
    )
    // No title ends in "de novo" (#966).
    expect(within(again!).getByRole('heading', { level: 2 }).textContent).toBe(
      'Também porque você e Iara gostam de Helena Prado',
    )
    expect(within(again!).getAllByRole('article')).toEqual([cards()[1]])
  })
})

describe('Cartaz titles and other choices', () => {
  it("a title cut to its elo when every reason goes through it, and the engine's title otherwise (#1644)", () => {
    const [hours] = MODEL.films
    const line = {
      people: ['bruno'],
      strength: 'moderate' as const,
      text: 'dirigido por Helena Prado, como 2 filmes a que deu nota alta',
      source: 'Wikidata',
      against: false,
    }
    render(
      <Billboard
        billboard={{
          ...MODEL,
          films: [{ ...hours!, lines: [line] }],
          sections: [
            {
              kind: 'entity',
              title: 'Porque você e Iara gostam de Helena Prado',
              again: false,
              films: [hours!.id],
            },
          ],
        }}
      />,
    )
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'Por Helena Prado',
    )
    expect(BILLBOARD.section.short('Dirigido por Ana Ruiz', 'director')).toBe(
      'Por Ana Ruiz',
    )
    expect(BILLBOARD.section.short('Com Stephen Root, de Corra!', 'cast')).toBe(
      'Com Stephen Root',
    )
    expect(BILLBOARD.section.short('Parecidos com Cais', null)).toBe(
      'Parecidos com Cais',
    )
  })

  it('"Outras escolhas" that comes back is "Mais escolhas" (#966)', () => {
    expect(BILLBOARD.section.again('Outras escolhas', 'other')).toBe(
      'Mais escolhas',
    )
  })
})

describe('the Cartaz shows, the Aposta and the shelf label', () => {
  it('the request on the shelf label, the legend and, right after her send, what left', () => {
    const { unmount } = render(<Billboard billboard={MODEL} />)
    // Not sent from here: the line does not stay (#1092).
    expect(screen.queryByText(/^Saiu da prateleira:/)).toBeNull()
    unmount()
    render(<Billboard billboard={MODEL} justSent />)
    expect(
      screen.getByRole('img', { name: /^até 2h05/ }).getAttribute('aria-label'),
    ).toBe('até 2h05 · leve')
    // Who came is the head's, never the label's (#1589).
    expect(screen.queryByText('Vocês dois')).toBeNull()
    // Her note says only what the label does: said once (#1407).
    expect(screen.queryByText('algo leve pra hoje')).toBeNull()
    for (const level of ['forte', 'moderada', 'fraca'])
      expect(screen.getByText(level)).toBeTruthy()
  })

  it('right after her send, Refeito once: the toast, whose "por quê" opens the line (#1217)', () => {
    render(<Billboard billboard={MODEL} justSent />)
    const toast = screen.getByRole('status', { name: '' })
    expect(toast.textContent).toMatch(/^Refeito:/)
    expect(document.activeElement).toBe(toast)
    // The toast or the line, never both.
    expect(screen.getAllByText(/^Refeito:/)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'por quê' }))
    expect(screen.queryByRole('button', { name: 'Fechar aviso' })).toBeNull()
    expect(screen.getAllByText(/^Refeito:/)).toHaveLength(1)
    expect(screen.getByText(/^Saiu da prateleira:/).textContent).toBe(
      'Saiu da prateleira: Sessão Maldita (Iara já viu)',
    )
  })

  it('the toast goes with her next send, and the line stays (#1286)', () => {
    const post = { onSubmit: () => {}, busy: false, sending: false }
    const { rerender } = render(
      <Billboard billboard={MODEL} justSent post={post} />,
    )
    expect(screen.getByRole('button', { name: 'Fechar aviso' })).toBeTruthy()
    rerender(
      <Billboard billboard={MODEL} justSent post={{ ...post, busy: true }} />,
    )
    rerender(<Billboard billboard={MODEL} justSent post={post} />)
    expect(screen.queryByRole('button', { name: 'Fechar aviso' })).toBeNull()
    expect(screen.getAllByText(/^Refeito:/)).toHaveLength(1)
  })

  it('the toast that closes with the focus in it hands the focus to the Refeito line (#1286)', () => {
    render(<Billboard billboard={MODEL} justSent />)
    expect(document.activeElement?.getAttribute('role')).toBe('status')
    fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }))
    expect(screen.queryByRole('status', { name: '' })).toBeNull()
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement?.textContent).toMatch(/^Refeito:/)
  })
})

describe('the Cartaz shows, the Aposta and the shelf label, second part', () => {
  it('a send that made no new version says no Refeito (#1286)', () => {
    render(<Billboard billboard={MODEL} justSent since={MODEL.version} />)
    expect(screen.queryByText(/^Refeito:/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Fechar aviso' })).toBeNull()
  })

  it('before the script, the line says Refeito and no toast does (#1217)', () => {
    const html = renderToString(<Billboard billboard={MODEL} justSent />)
    expect(html.match(/Refeito:/g)).toHaveLength(1)
    expect(html).not.toContain('Fechar aviso')
  })
})

describe('the Cartaz shows, the header and the trailer', () => {
  // An open Session's card keeps the synopsis, the Ficha and the trailer
  // for the film's sheet (#1533): a told one shows them.
  const told = { ...MODEL, open: false }

  it('the header: the w500 poster, the IMDb chip, the synopsis', () => {
    render(<Billboard billboard={told} />)
    const horas = card(1)
    expect(
      horas
        .getByRole('img', { name: 'Capa de As Horas Lentas' })
        .getAttribute('src'),
    ).toBe('https://image.tmdb.org/t/p/w500/hOrAsLeNtAs9104.jpg')
    const imdb = horas.getByRole('link', { name: /IMDb/ })
    expect(imdb.textContent).toBe('7,4 IMDb · 28 mil votos')
    expect(imdb.getAttribute('href')).toBe(
      'https://www.imdb.com/title/tt9000104/',
    )
    expect(horas.getByText(/relojoeira/)).toBeTruthy()
    expect(horas.getByText('Mistério')).toBeTruthy()
    const sal = card(2)
    expect(sal.queryByRole('img', { name: /^Capa/ })).toBeNull()
    // No rating: the votes alone, never a chip that reads cut (#272), nor
    // "sem nota" on a Candidato, which needs one (#930).
    expect(sal.getByRole('link', { name: /IMDb/ }).textContent).toBe(
      'IMDb · 870 votos',
    )
  })

  it('in a Session with a child, the rating that let each film in and where it came from (#1094)', () => {
    const [horas, sal] = MODEL.films
    render(
      <Billboard
        billboard={{
          ...MODEL,
          films: [
            { ...horas!, childRating: { rating: 'L', from: 'ClassInd' } },
            {
              ...sal!,
              childRating: {
                rating: '10',
                from: 'convertida do FSK 6 (Alemanha)',
              },
            },
          ],
        }}
      />,
    )
    // The child's rating, not the Ficha's 12, holds the badge.
    expect(card(1).getByRole('img', { name: 'Livre' })).toBeTruthy()
    expect(card(1).getByText('ClassInd')).toBeTruthy()
    expect(
      card(2).getByRole('img', { name: 'Classificação indicativa: 10 anos' }),
    ).toBeTruthy()
    // The foreign rating by its country only (#1277).
    expect(card(2).getByText('classificação da Alemanha')).toBeTruthy()
  })

  it('a synopsis in English says so to the screen reader; one in Portuguese takes the page language', () => {
    const [horas, sal] = MODEL.films
    const english = 'On opening night, the power goes out in a theater.'
    render(
      <Billboard
        billboard={{
          ...told,
          films: [
            horas!,
            { ...sal!, synopsis: english, synopsisLanguage: 'en' },
          ],
        }}
      />,
    )
    expect(card(2).getByText(english).getAttribute('lang')).toBe('en')
    expect(
      card(1)
        .getByText(/relojoeira/)
        .hasAttribute('lang'),
    ).toBe(false)
  })

  it('the trailer: a button that plays it in place and a link to YouTube, only when the film has one (#636)', () => {
    render(<Billboard billboard={told} />)
    expect(card(1).queryByRole('link', { name: 'trailer' })).toBeNull()
    expect(
      card(1)
        .getByRole('link', { name: 'Abrir no YouTube' })
        .getAttribute('href'),
    ).toBe('https://www.youtube.com/watch?v=hOrAsPtBr01')
    expect(document.querySelector('iframe')).toBeNull()
    fireEvent.click(
      card(1).getByRole('button', { name: 'Ver o trailer de As Horas Lentas' }),
    )
    expect(document.querySelector('iframe')?.src).toBe(
      'https://www.youtube-nocookie.com/embed/hOrAsPtBr01?autoplay=1',
    )
    expect(card(2).queryByRole('button', { name: /Ver o trailer/u })).toBeNull()
    expect(card(2).queryByRole('link', { name: 'Abrir no YouTube' })).toBeNull()
  })
})

describe('the Cartaz shows, shared Evidence and the Nota prevista', () => {
  it('a film in a line is set apart, and a Sessão as a Fonte is its day (#1088)', () => {
    const model = {
      ...MODEL,
      films: MODEL.films.map((film, i) =>
        i === 1
          ? {
              ...film,
              lines: [
                {
                  people: ['bruno'],
                  strength: 'strong' as const,
                  text: 'deu 8,5 de 10 a 50% (2011), também com Anjelica Huston',
                  source: 'Feedback da Sessão 2026-11-22, repassado por você',
                  against: false,
                },
              ],
            }
          : film,
      ),
    }
    render(<Billboard billboard={model} />)
    const [line] = within(
      card(2).getByRole('list', { name: BILLBOARD.card.why }),
    ).getAllByRole('listitem')
    expect(line!.querySelector('cite')?.textContent).toBe('50%')
    expect(
      within(line!).getByText('Sessão de 22 nov, repassado por você'),
    ).toBeTruthy()
  })

  it('a shared Evidence on one line, opened by the names, and who has no Fato on hers, with no Força', () => {
    render(<Billboard billboard={MODEL} />)
    const why = (n: number) =>
      within(card(n).getByRole('list', { name: BILLBOARD.card.why }))
    const [shared] = why(1).getAllByRole('listitem')
    expect(shared!.textContent).toBe(
      'Você e Iara: dirigido por Helena Prado, como 2 filmes a que deram nota altaWikidata',
    )
    expect(within(shared!).getByLabelText('Força moderada').dataset.level).toBe(
      '2',
    )
    // No heading nor count over the lines (#1644).
    expect(card(1).queryByText(/^motivo para/)).toBeNull()
    expect(card(1).queryByText(BILLBOARD.card.why)).toBeNull()
    const [strong, without] = why(2).getAllByRole('listitem')
    expect(strong!.textContent).toBe('Você: deu 10 de 10 a Maré Baixa')
    expect(within(strong!).getByLabelText('Força forte').dataset.level).toBe(
      '3',
    )
    // An Aposta nobody has a Nota prevista for says it in one sentence
    // (#1349).
    expect(without!.textContent).toBe(
      'Ninguém de gosto parecido viu ainda: é uma Aposta.',
    )
    expect(within(without!).queryByLabelText(/Força/)).toBeNull()
  })
})

describe('the Cartaz shows, shared Evidence and the Nota prevista, second part', () => {
  it('the Nota prevista of each Presente who has one, in a line after the reasons, with the neighbours in the hint of her name', () => {
    const [hours] = MODEL.films
    const film = {
      ...hours!,
      predictedRatings: [
        { person: 'bruno', value: 8.31, text: '8,3', raters: 4 },
        { person: 'iara', value: 7.06, text: '7,1', raters: 1 },
      ],
    }
    render(<Billboard billboard={{ ...MODEL, films: [film] }} />)
    const line = card(1).getByText(/^previsto/)
    expect(visibleText(line)).toBe('previsto · Você 8,3 · Iara 7,1')
    const name = within(line).getByRole('button', {
      name: 'Você: pela nota de 4 pessoas de gosto parecido',
    })
    const popover = document.getElementById(
      name.getAttribute('popovertarget')!,
    )!
    expect(popover.getAttribute('popover')).toBe('auto')
    expect(popover.textContent).toBe('pela nota de 4 pessoas de gosto parecido')
    expect(
      within(line).getByRole('button', {
        name: 'Iara: pela nota de 1 pessoa de gosto parecido',
      }),
    ).toBeTruthy()
    // The line comes after the reasons (#1644).
    const why = card(1).getByRole('list', { name: BILLBOARD.card.why })
    expect(
      line.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy()
  })

  it('a Presente without a Nota prevista is left out, and with nobody to name there is no line (#263, #1349)', () => {
    render(<Billboard billboard={MODEL} />)
    expect(visibleText(card(1).getByText(/^previsto/))).toBe(
      'previsto · Você 8,3',
    )
    expect(card(2).queryByText(/^previsto/)).toBeNull()
    expect(
      screen.queryByText(/ninguém de gosto parecido viu ainda$/),
    ).toBeNull()
  })

  it('a Nota prevista stored without its neighbours, with no hint', () => {
    const [hours] = MODEL.films
    const film = {
      ...hours!,
      predictedRatings: [{ person: 'bruno', value: 8.31, text: '8,3' }],
    }
    render(<Billboard billboard={{ ...MODEL, films: [film] }} />)
    const line = card(1).getByText(/^previsto/)
    expect(line.textContent).toBe('previsto · Você 8,3')
    expect(within(line).queryByRole('button')).toBeNull()
  })
})

describe('the Cartaz shows, Evidence, dots and the cover', () => {
  it('an Evidence about no Presente of the Cartaz, without a name before it', () => {
    const [, salt] = MODEL.films
    const film = {
      ...salt!,
      lines: [{ ...salt!.lines[0]!, people: ['ninguem'] }],
      withoutFact: [],
    }
    render(<Billboard billboard={{ ...MODEL, films: [film] }} />)
    const why = within(card(1).getByRole('list', { name: BILLBOARD.card.why }))
    expect(why.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'deu 10 de 10 a Maré Baixa',
    ])
  })
})

describe('the Cartaz shows, the chosen film', () => {
  it('the chosen film’s card with each Reação, under a section or alone', () => {
    render(<Billboard billboard={CLOSED} />)
    const reactions = () =>
      card(1)
        .getByRole('list', { name: 'Filme escolhido' })
        .querySelectorAll('li')
    expect([...reactions()].map((li) => li.textContent)).toEqual([
      'BVocê: previsto 8,3 · deu 6 de 10',
      'IIara: gostou',
    ])
    expect(
      card(1).getByRole('heading', { level: 4, name: 'Filme escolhido' }),
    ).toBeTruthy()
    cleanup()
    render(<Billboard billboard={{ ...CLOSED, sections: [] }} />)
    expect(
      card(1).getByRole('heading', { level: 3, name: 'Filme escolhido' }),
    ).toBeTruthy()
  })
})

describe('the Cartaz shows, a Reação from outside', () => {
  it('a Reação of someone not on the Cartaz, by her slug, and who has none, muted', () => {
    render(
      <Billboard
        billboard={{
          ...CHOSEN_OUTSIDE,
          chosen: {
            ...CHOSEN_OUTSIDE.chosen!,
            reactions: [
              {
                person: 'teo',
                predicted: '7',
                rating: null,
                reaction: 'neutral',
                comment: null,
              },
            ],
          },
        }}
      />,
    )
    const block = within(
      screen.getByRole('region', { name: 'Filme escolhido' }),
    )
    expect(block.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'teo: previsto 7 · neutro',
      CHOSEN_COPY.noReaction('Você e Iara'),
    ])
  })
})

describe('the Cartaz shows, what was marked and the awards', () => {
  it('what the Dono marked before, the awards and curated lists, a cautious Aposta, and a film whose why is its section', () => {
    const [hours, salt] = MODEL.films
    render(
      <Billboard
        billboard={{
          ...MODEL,
          open: false,
          films: [
            {
              ...hours!,
              awards: ['Oscar de melhor filme'],
              curatedLists: ['na Criterion Collection'],
              notes: { stars: 3, comments: ['lindo'] },
            },
            {
              ...salt!,
              poster: 'https://image.tmdb.org/t/p/w500/sal.jpg',
              lines: [],
              withoutFact: ['teo'],
              notes: { stars: null, comments: ['curto'] },
            },
          ],
        }}
      />,
    )
    expect(card(1).getByText('Oscar de melhor filme')).toBeTruthy()
    expect(card(1).getByText('na Criterion Collection')).toBeTruthy()
    expect(card(1).getByRole('img', { name: '3 de 5 estrelas' })).toBeTruthy()
    expect(card(1).getByText('3 de 5')).toBeTruthy()
    expect(
      card(1).getByRole('list', { name: BILLBOARD.card.whyClosed }),
    ).toBeTruthy()
    expect(card(1).getByText('lindo')).toBeTruthy()
    expect(card(2).queryByRole('img', { name: /estrelas/u })).toBeNull()
    expect(card(2).getByText('curto')).toBeTruthy()
    // No line of its own and no Nota prevista: no "Por que" block (#272).
    expect(
      card(2).queryByRole('list', { name: BILLBOARD.card.whyClosed }),
    ).toBeNull()
    expect(card(2).queryByText(BILLBOARD.card.withoutFact('Teo'))).toBeNull()
    expect(
      card(2)
        .getByRole('img', { name: 'Capa de Sal & Ferrugem' })
        .getAttribute('loading'),
    ).toBe('lazy')
    cleanup()
    render(
      <Billboard
        billboard={{
          ...MODEL,
          films: [{ ...salt!, cautiousBetReason: 'Aposta mais exigente' }],
        }}
      />,
    )
    expect(
      within(card(1).getByRole('list', { name: BILLBOARD.card.why })).getByText(
        'Aposta mais exigente',
      ),
    ).toBeTruthy()
  })
})

describe('the Cartaz shows, section lines', () => {
  it('the lines every film of a section has, said once under its title', () => {
    const [hours, salt] = MODEL.films
    const shared = hours!.lines[0]!
    render(
      <Billboard
        billboard={{
          ...MODEL,
          films: [
            { ...hours!, reactions: [] },
            { ...salt!, lines: [...salt!.lines, shared] },
          ],
          sections: [
            {
              kind: 'entity',
              title: 'Porque gostam de Helena Prado',
              again: false,
              films: [hours!.id, salt!.id],
            },
          ],
        }}
      />,
    )
    const together = screen.getByRole('list', { name: BILLBOARD.shared })
    expect(together.textContent).toContain(shared.text)
    // Folded behind one line that opens it (#1589).
    expect(together.closest('details')?.open).toBe(false)
    expect(screen.getByText(BILLBOARD.sharedCount(1))).toBeTruthy()
    expect(screen.queryByText('Vale para todos desta seção')).toBeNull()
    expect(card(1).queryByText(shared.text)).toBeNull()
    // The section's title gives its reason: no "motivo para" block on a
    // card with none of its own (#1589).
    expect(card(1).queryByText(/^motivo para/)).toBeNull()
    expect(card(1).queryByText(BILLBOARD.card.why)).toBeNull()
    expect(card(2).getByText('deu 10 de 10 a Maré Baixa')).toBeTruthy()
    expect(card(1).queryByRole('list', { name: 'Filme escolhido' })).toBeNull()
  })
})

describe('the Cartaz shows, section lines, second part', () => {
  it('a card whose own line only weighs against repeats its Motivo’s reason (#346)', () => {
    const [hours, salt] = MODEL.films
    const shared = hours!.lines[0]!
    const glass = {
      ...hours!,
      id: 'tt9000106',
      title: 'Cidade de Vidro',
      position: 3,
      lines: [
        {
          people: ['bruno'],
          strength: 'strong' as const,
          text: 'já viu',
          source: null,
          against: true,
        },
      ],
    }
    const helena = {
      kind: 'entity' as const,
      title: 'Porque gostam de Helena Prado',
      again: false,
      films: [hours!.id, salt!.id],
    }
    render(
      <Billboard
        billboard={{
          ...MODEL,
          films: [hours!, { ...salt!, lines: [...salt!.lines, shared] }, glass],
          sections: [helena, { ...helena, again: true, films: [glass.id] }],
        }}
      />,
    )
    expect(card(3).getByText(shared.text)).toBeTruthy()
    expect(card(3).getByText('já viu')).toBeTruthy()
    // A card with a reason of its own keeps only it.
    expect(card(2).queryByText(shared.text)).toBeNull()
  })
})

describe('the Cartaz shows, a section’s reason once (#346), and no film', () => {
  it('a card in the section that says the reason does not repeat it (#346)', () => {
    const [hours] = MODEL.films
    const shared = hours!.lines[0]!
    const seen = {
      people: ['bruno'],
      strength: 'strong' as const,
      text: 'já viu',
      source: null,
      against: true,
    }
    const glass = {
      ...hours!,
      id: 'tt9000106',
      title: 'Cidade de Vidro',
      position: 2,
      lines: [shared, seen],
    }
    render(
      <Billboard
        billboard={{
          ...MODEL,
          films: [hours!, glass],
          sections: [
            {
              kind: 'entity',
              title: 'Porque gostam de Helena Prado',
              again: false,
              films: [hours!.id, glass.id],
            },
          ],
        }}
      />,
    )
    const together = screen.getByRole('list', { name: BILLBOARD.shared })
    expect(together.textContent).toContain(shared.text)
    expect(card(2).getByText('já viu')).toBeTruthy()
    expect(card(2).queryByText(shared.text)).toBeNull()
  })
})

describe('the marks', () => {
  it('make the text `answerBillboard` reads', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')

    await user.click(await seenAs(user, 1, 'Iara'))
    await user.click(rating('Iara', 1, '8'))
    await user.type(
      screen.getByLabelText('o que Iara achou do filme 1'),
      'lindo · demais',
    )
    await user.click(card(2).getByRole('button', { name: 'Trocar' }))
    const two = await sheet(user, 2)
    await user.click(two.getByRole('button', { name: '4 de 5' }))
    await user.click(two.getByRole('button', { name: 'Comentar' }))
    await user.type(two.getByLabelText('comentário sobre o filme 2'), 'longo')

    expect(text()).toBe(
      '#cartaz 2026-11-20-iara v2\n' +
        '1 tt9000104 · já vi: iara=8 · achou iara: lindo - demais\n' +
        '2 tt9000105 · trocar · estrelas: 4 · comentário: longo\n',
    )
    expect(
      screen.getByText(
        '1 trocado, 1 já visto, 1 filme com estrelas e 1 comentário',
      ),
    ).toBeTruthy()
    // Trocar stamps the poster.
    expect(card(2).getAllByText(BILLBOARD.card.swapStamp)).toHaveLength(2)
  })
})

describe('the marks, Trocar marked for them', () => {
  const unseen = { ...MODEL, request: { ...MODEL.request, unseen: true } }
  const swap = (n: number) => card(n).getByRole('button', { name: 'Trocar' })
  /** A star of film `n`, in its sheet. */
  const star = async (
    user: ReturnType<typeof userEvent.setup>,
    n: number,
    name: string,
  ) => (await sheet(user, n)).getByRole('button', { name })

  it('with "Só filmes que ninguém viu", a Já vi with its Nota marks the Trocar, says why, and the Dono can take it off', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={unseen} action="/x" />)
    await user.click(await seenAs(user, 1, 'Iara'))
    // Without a number nothing is marked (#1542).
    expect(pressed(swap(1))).toBe(false)
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
    await user.click(rating('Iara', 1, '6'))
    expect(pressed(swap(1))).toBe(true)
    expect(card(1).getByText('Trocar marcado: Iara já viu')).toBeTruthy()
    expect(text()).toContain('1 tt9000104 · já vi: iara=6 · trocar: já vi\n')

    await user.click(await seenAs(user, 1, 'Você'))
    await user.click(rating('você', 1, '8'))
    expect(
      card(1).getByText('Trocar marcado: você e Iara já viram'),
    ).toBeTruthy()

    await user.click(swap(1))
    expect(pressed(swap(1))).toBe(false)
    expect(card(1).queryByText(/^Trocar marcado/)).toBeNull()
    expect(text()).toContain('1 tt9000104 · já vi: bruno=8, iara=6\n')
  })

  it('without it, a Já vi leaves the Trocar alone', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    await user.click(await seenAs(user, 1, 'Iara'))
    expect(pressed(swap(1))).toBe(false)
    expect(card(1).queryByText(/^Trocar marcado/)).toBeNull()
  })

  it('taking every Já vi off takes its Trocar off', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={unseen} action="/x" />)
    await user.click(await seenAs(user, 1, 'Iara'))
    await user.click(await seenAs(user, 1, 'Iara'))
    expect(pressed(swap(1))).toBe(false)
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
  })

  it('1 to 3 stars mark the Trocar; 4 or more, or none, take it off again', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    await user.click(await star(user, 1, '2 de 5'))
    expect(pressed(swap(1))).toBe(true)
    expect(card(1).getByText('Trocar marcado: 2 estrelas')).toBeTruthy()
    expect(text()).toContain('1 tt9000104 · trocar · estrelas: 2\n')

    await user.click(await star(user, 1, '1 de 5'))
    expect(card(1).getByText('Trocar marcado: 1 estrela')).toBeTruthy()

    await user.click(await star(user, 1, '4 de 5'))
    expect(pressed(swap(1))).toBe(false)
    expect(card(1).queryByText(/^Trocar marcado/)).toBeNull()

    await user.click(await star(user, 1, '3 de 5'))
    await user.click(await star(user, 1, '3 de 5'))
    expect(pressed(swap(1))).toBe(false)
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
  })

  it('a Trocar marked by hand stays when the stars go up', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    await user.click(swap(1))
    await user.click(await star(user, 1, '2 de 5'))
    expect(card(1).queryByText(/^Trocar marcado/)).toBeNull()
    await user.click(await star(user, 1, '5 de 5'))
    expect(pressed(swap(1))).toBe(true)
  })

  it('a Trocar taken off by hand comes back with a new reason', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={unseen} action="/x" />)
    await user.click(await star(user, 1, '2 de 5'))
    await user.click(swap(1))
    await user.click(await star(user, 1, '3 de 5'))
    expect(pressed(swap(1))).toBe(false)
    await user.click(await seenAs(user, 1, 'Iara'))
    await user.click(rating('Iara', 1, '7'))
    expect(pressed(swap(1))).toBe(false)
    await user.click(await star(user, 1, '3 de 5'))
    expect(pressed(swap(1))).toBe(true)
    expect(card(1).getByText('Trocar marcado: Iara já viu')).toBeTruthy()
  })
})

describe('the Painel on the Cartaz (#495)', () => {
  const summary = () => screen.queryByRole('link', { name: /^Painel:/ })

  it('has no slider nor line: the Painel is in the page’s ⋯, and Editar o pedido changes it (#1533)', () => {
    render(
      <Billboard
        billboard={{ ...MODEL, panel: { popularity: 4 } }}
        action="/x"
      />,
    )
    expect(summary()).toBeNull()
    expect(screen.queryByRole('slider')).toBeNull()
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
  })

  it('a Painel saved before #1533 does not come back on a reload: nothing on the page would show it (#1542)', () => {
    localStorage.setItem(KEY, JSON.stringify({ panel: { era: 5, volume: 2 } }))
    render(<Billboard billboard={MODEL} action="/x" />)
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
  })

  it('a closed Session shows no Painel', () => {
    render(
      <Billboard
        billboard={{ ...CLOSED, panel: { popularity: 4 } }}
        action="/x"
      />,
    )
    expect(summary()).toBeNull()
    expect(screen.queryByRole('slider')).toBeNull()
  })
})

describe('the marks, Climas and Todos', () => {
  it('has no Responder box: no acrescentar, no Clima chips (#1533)', () => {
    render(<Billboard billboard={MODEL} action="/x" />)
    expect(screen.queryByRole('region', { name: 'Responder' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: /Acrescentar/ })).toBeNull()
    expect(screen.queryByRole('group', { name: /^Clima/ })).toBeNull()
    expect(screen.queryByText(/ficam salvas neste navegador/)).toBeNull()
  })

  it('Todos opens every Presente’s Nota; each Já vi counts with its Nota, and the same Nota again takes it off (#1542)', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    await user.click(await seenAs(user, 1, 'Todos'))
    expect(pressed(await seenAs(user, 1, 'Você'))).toBe(true)
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
    await user.click(rating('você', 1, '9'))
    expect(text()).toContain('1 tt9000104 · já vi: bruno=9\n')
    await user.click(rating('Iara', 1, '7'))
    expect(text()).toContain('1 tt9000104 · já vi: bruno=9, iara=7\n')
    // The stamp, once a Já vi has its Nota.
    expect(card(1).getAllByText(BILLBOARD.card.seenStamp)).toHaveLength(1)
    await user.click(rating('você', 1, '9'))
    expect(text()).toContain('1 tt9000104 · já vi: iara=7\n')
    await user.click(await seenAs(user, 1, 'Você'))
    expect(text()).toContain('1 tt9000104 · já vi: iara=7\n')
    expect(screen.queryByLabelText(/nota de você/)).toBeNull()
    await user.click(await seenAs(user, 1, 'Todos'))
    await user.click(await seenAs(user, 1, 'Todos'))
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
  })
})

describe('Enviar', () => {
  it('a poster that does not load gives way to the title', () => {
    render(<Billboard billboard={MODEL} action="/x" />)
    const poster = card(1).getByRole('img', { name: 'Capa de As Horas Lentas' })
    fireEvent.error(poster)
    expect(card(1).queryByRole('img', { name: /^Capa/ })).toBeNull()
    expect(card(1).getAllByText('As Horas Lentas').length).toBeGreaterThan(1)
  })

  it('a screen reader reads the number and the title once, in the heading (#1093)', () => {
    render(<Billboard billboard={MODEL} action="/x" />)
    const salt = cards()[1]!
    // Sal & Ferrugem has no poster: the case draws its title.
    // Read outside the heading, and not hidden from a screen reader.
    const read = (text: string) =>
      within(salt)
        .getAllByText(text)
        .filter(
          (el) =>
            el.closest('[aria-hidden="true"]') === null &&
            el.closest('h2, h3') === null,
        )
    expect(read('2')).toHaveLength(0)
    expect(read('Sal & Ferrugem')).toHaveLength(0)
    expect(
      within(salt).getByRole('heading', { name: '2 Sal & Ferrugem' }),
    ).toBeTruthy()
  })

  it('a poster that failed before the page came alive gives way to the title', () => {
    const complete = Object.getOwnPropertyDescriptor(
      HTMLImageElement.prototype,
      'complete',
    )
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => true,
    })
    try {
      render(<Billboard billboard={MODEL} action="/x" />)
      expect(card(1).queryByRole('img', { name: /^Capa/ })).toBeNull()
    } finally {
      if (complete)
        Object.defineProperty(HTMLImageElement.prototype, 'complete', complete)
    }
  })
})

describe('Enviar, the status and the bar', () => {
  it('an acrescentar the reading did not take is asked in the bar before anything goes', async () => {
    const user = userEvent.setup()
    const onEdit = vi.fn<() => void>()
    render(
      <Billboard
        billboard={MODEL}
        action="/x"
        unread={{ words: ['nada de terror'], onEdit }}
      />,
    )
    const bar = within(
      screen.getByRole('region', { name: BILLBOARD.reply.bar }),
    )
    expect(bar.getByRole('alert').textContent).toContain('“nada de terror”')
    const anyway = bar.getByRole('button', { name: BILLBOARD.reply.sendAnyway })
    expect(anyway.getAttribute('name')).toBe('confirmar')
    expect(anyway.getAttribute('value')).toBe('sim')
    await user.click(bar.getByRole('button', { name: BILLBOARD.reply.edit }))
    expect(onEdit).toHaveBeenCalled()
  })

  it('shows only once something is marked (#1533)', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn<(event: FormEvent<HTMLFormElement>) => void>()
    render(
      <Billboard
        billboard={MODEL}
        post={{ onSubmit, busy: false, sending: false }}
      />,
    )
    expect(
      screen.queryByRole('region', { name: BILLBOARD.reply.bar }),
    ).toBeNull()
    expect(
      screen.queryByRole('button', { name: BILLBOARD.reply.send }),
    ).toBeNull()
    const swap = card(1).getByRole('button', { name: 'Trocar' })
    await user.click(swap)
    expect(
      screen.getByRole('button', { name: BILLBOARD.reply.send }),
    ).toBeTruthy()
    await user.click(swap)
    expect(
      screen.queryByRole('region', { name: BILLBOARD.reply.bar }),
    ).toBeNull()
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('while the reply runs (#1084)', () => {
  const bar = () =>
    within(screen.getByRole('region', { name: BILLBOARD.reply.bar }))
  const post = (sending: boolean) => ({
    onSubmit: () => {},
    busy: sending,
    sending,
  })

  it('a reply that redoes the list says so, and the list stays', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <Billboard billboard={MODEL} post={post(false)} />,
    )
    await user.click(card(2).getByRole('button', { name: 'Trocar' }))
    rerender(<Billboard billboard={MODEL} post={post(true)} />)
    expect(bar().getByRole('status').textContent).toBe(BILLBOARD.reply.redoing)
    expect(cards()).toHaveLength(MODEL.films.length)
  })

  it('stars alone are only noted: no "Refazendo"', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <Billboard billboard={MODEL} post={post(false)} />,
    )
    await user.click(
      (await sheet(user, 2)).getByRole('button', { name: '5 de 5' }),
    )
    rerender(<Billboard billboard={MODEL} post={post(true)} />)
    expect(bar().queryByText(BILLBOARD.reply.redoing)).toBeNull()
  })
})

describe('the marks kept in the browser', () => {
  it('come back when the Cartaz loads again, under one key per Session and version', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    await user.click(await seenAs(user, 1, 'Iara'))
    await user.click(rating('Iara', 1, '8'))
    await user.click(card(2).getByRole('button', { name: 'Trocar' }))
    expect(Object.keys(localStorage)).toEqual([KEY])
    const before = text()
    cleanup()

    render(<Billboard billboard={MODEL} action="/x" />)
    expect(text()).toBe(before)
    expect(pressed(await seenAs(user, 1, 'Iara'))).toBe(true)
    cleanup()

    // Another version starts with none.
    render(<Billboard billboard={{ ...MODEL, version: 3 }} action="/x" />)
    expect(text()).toBe('#cartaz 2026-11-20-iara v3\n')
  })

  it('a Trocar the stars marked comes back with its reason', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    await user.click(
      (await sheet(user, 1)).getByRole('button', { name: '2 de 5' }),
    )
    cleanup()
    sheetOf = null

    render(<Billboard billboard={MODEL} action="/x" />)
    expect(card(1).getByText('Trocar marcado: 2 estrelas')).toBeTruthy()
    await user.click(
      (await sheet(user, 1)).getByRole('button', { name: '5 de 5' }),
    )
    expect(pressed(card(1).getByRole('button', { name: 'Trocar' }))).toBe(false)
  })

  it('are forgotten once sent', () => {
    localStorage.setItem(KEY, JSON.stringify({ addition: 'x', films: {} }))
    render(<Billboard billboard={MODEL} action="/x" sent />)
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(text()).toBe('#cartaz 2026-11-20-iara v2\n')
  })
})

describe('the marks kept in the browser, second part', () => {
  it('without storage, the Cartaz works and says nothing about keeping', async () => {
    const user = userEvent.setup()
    const blocked = vi
      .spyOn(window, 'localStorage', 'get')
      .mockImplementation(() => {
        throw new Error('bloqueado')
      })
    try {
      render(<Billboard billboard={MODEL} action="/x" />)
      await user.click(card(1).getByRole('button', { name: 'Trocar' }))
      expect(text()).toContain('1 tt9000104 · trocar')
    } finally {
      blocked.mockRestore()
    }
  })

  it('a full storage goes on without keeping', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={MODEL} action="/x" />)
    const full = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('cheio')
      })
    await user.click(card(1).getByRole('button', { name: 'Trocar' }))
    expect(text()).toContain('1 tt9000104 · trocar')
    full.mockRestore()
  })
})

const store = (value: string) => value

describe('parseMarks', () => {
  it('keeps only what reads, for the films and Presentes of the Cartaz', () => {
    const marks = parseMarks(
      store(
        JSON.stringify({
          addition: 7,
          films: {
            tt9000104: {
              seen: ['iara', 'zeca'],
              ratings: { iara: '8', zeca: 9 },
              thoughts: 'x',
              swap: 'sim',
              swapWhy: 'sim',
              never: 'sim',
              stars: 9,
              comment: 2,
            },
            tt9000105: 'x',
            tt1: { swap: true },
          },
        }),
      ),
      MODEL,
    )
    expect(marks).toEqual({
      addition: '',
      moods: null,
      panel: null,
      films: {
        tt9000104: {
          seen: ['iara'],
          rewatch: [],
          ratings: { iara: '8' },
          thoughts: {},
          swap: false,
          swapWhy: null,
          never: false,
          stars: 0,
          comment: '',
        },
        tt9000105: {
          seen: [],
          rewatch: [],
          ratings: {},
          thoughts: {},
          swap: false,
          swapWhy: null,
          never: false,
          stars: 0,
          comment: '',
        },
      },
    })
  })
})

describe('parseMarks, second part', () => {
  it('keeps the chosen Climas that are chips of the Cartaz, in their order', () => {
    const marks = (moods: unknown) =>
      parseMarks(store(JSON.stringify({ moods, films: {} })), MODEL).moods

    expect(marks(['tenso', 'épico', 'leve', 3])).toEqual(['leve', 'tenso'])
    expect(marks([])).toEqual([])
    expect(marks('leve')).toBeNull()
  })
})

describe('parseMarks, what does not read', () => {
  it('gives none for what does not read', () => {
    const none = { addition: '', moods: null, panel: null, films: {} }
    expect(parseMarks(store('{'), MODEL)).toEqual(none)
    expect(parseMarks(store('[]'), MODEL)).toEqual(none)
    expect(parseMarks(store('{"films": 1}'), MODEL)).toEqual(none)
    expect(parseMarks(null, MODEL)).toEqual(none)
  })
})

describe('the Cartaz, what weighs against a film (#272)', () => {
  const [hours, salt] = MODEL.films
  const seen: typeof MODEL = {
    ...MODEL,
    films: [
      {
        ...hours!,
        lines: [
          {
            people: ['bruno'],
            strength: 'strong',
            text: 'já viu',
            source: 'Letterboxd do Bruno',
            against: true,
          },
        ],
        seen: ['bruno'],
      },
      salt!,
    ],
  }

  it('a Já visto says it weighs against, and the legend says what that is', () => {
    render(<Billboard billboard={seen} action="/x" />)
    const [line] = within(
      card(1).getByRole('list', { name: BILLBOARD.card.why }),
    ).getAllByRole('listitem')
    expect(line!.textContent).toBe(
      `Você: já viu ${BILLBOARD.against}Letterboxd do Bruno`,
    )
    expect(
      screen.getByText(BILLBOARD.againstLegend(), { exact: false }),
    ).toBeTruthy()
  })

  it('the case is stamped VISTO ANTES for who the engine knows saw it, the option unpressed', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={seen} action="/x" />)
    expect(
      card(1).getByText(BILLBOARD.card.seenBeforeStampWho(['Você'])),
    ).toBeTruthy()
    expect(
      card(1).queryByText(BILLBOARD.card.seenStampWho(['Você'])),
    ).toBeNull()
    expect(pressed(await seenAs(user, 1, 'Você'))).toBe(false)
  })

  it('a Já vi marked on the Cartaz turns the stamp into JÁ VI, with who the engine knows too', async () => {
    const user = userEvent.setup()
    render(<Billboard billboard={seen} action="/x" />)
    await user.click(await seenAs(user, 1, 'Iara'))
    // A Já vi counts with its Nota (#1542).
    await user.click(rating('Iara', 1, '8'))
    // The stamp (the row's "Já vi ▾" counts who is marked, #1409); both
    // saw it, so no initials.
    expect(card(1).getAllByText(BILLBOARD.card.seenStamp)).toHaveLength(1)
    expect(card(1).queryByText(BILLBOARD.card.seenBeforeStamp)).toBeNull()
  })
})

describe('the Cartaz, a section of several films (#272)', () => {
  const [hours, salt] = MODEL.films
  const together: typeof MODEL = {
    ...MODEL,
    films: [
      { ...hours!, withoutFact: ['iara'] },
      { ...salt!, bet: false, withoutFact: ['iara'], lines: hours!.lines },
    ],
    sections: [
      {
        kind: 'entity',
        title: 'Porque você gosta de Helena Prado',
        again: false,
        films: [hours!.id, salt!.id],
      },
    ],
  }

  it('who has no Fato on any of them is said once with the shared lines, never lost', () => {
    render(<Billboard billboard={together} />)
    const shared = within(
      screen.getByRole('list', { name: BILLBOARD.shared }),
    ).getAllByRole('listitem')
    expect(shared.at(-1)!.textContent).toBe(BILLBOARD.sharedWithoutFact('Iara'))
    expect(screen.queryByText(BILLBOARD.card.withoutFact('Iara'))).toBeNull()
  })
})

describe('the marks, Todos at any number of Presentes (#272)', () => {
  it.each([0, 2])(
    'comes first in the Já vi sheet, before the names, still marking everyone (%i more)',
    async (more) => {
      const user = userEvent.setup()
      const extra = ['Teo', 'Rosa'].slice(0, more).map((name, i) => ({
        slug: name.toLowerCase(),
        name,
        label: name,
        initial: name[0]!,
        color: i + 3,
        owner: false,
      }))
      render(
        <Billboard
          billboard={{ ...MODEL, attendees: [...MODEL.attendees, ...extra] }}
          action="/x"
        />,
      )
      await user.click(card(1).getByRole('button', { name: 'Já vi' }))
      const row = card(1).getByRole('group', {
        name: BILLBOARD.marks.seenGroup(1),
      })
      const buttons = within(row).getAllByRole('button')
      expect(buttons[0]!.textContent).toBe(BILLBOARD.marks.all)
      await user.click(buttons[0]!)
      expect(buttons.every((b) => pressed(b))).toBe(true)
    },
  )
})
