import { expect, it, describe, test } from 'vite-plus/test'
import { entryFor, type CameFrom } from './came-from'
import { shortDate, weekdayDate, dayAndMonth, listed } from './dates'
import { excerpt } from '@filmes/finder/excerpt'
import { initialsOf } from './social-queries'
import { ownSourceText, sessionSourceText, sourceText } from './account-labels'
import { decadesLine } from '@filmes/finder/ask-lines'
import { tabOf } from './came-from'

// Where she came from (#1039): what a move from one history entry to the next records, and what a move back finds.

const at = (href: string, key: string, index: number) => ({
  href,
  pathname: href.split('?')[0]!,
  state: { __TSR_key: key, __TSR_index: index },
})

const HERE = { title: 'Galeria · Finder', tab: 'explore' as const }

it('a push records the page she left, by its name and its tab', () => {
  expect(
    entryFor(
      at('/galeria?x=1', 'a', 1),
      at('/filme/tt1', 'b', 2),
      new Map(),
      HERE,
    ),
  ).toEqual({
    href: '/galeria?x=1',
    title: 'Galeria',
    tab: 'explore',
    direct: true,
  })
})

it.each([
  ['/filme/tt1#continuar', '/filme/tt1'],
  ['/serie/tt1#tt2', '/serie/tt1'],
  ['/serie/tt1#elenco', '/serie/tt1#elenco'],
])('the way back to %s starts no film', (from, back) => {
  const entry = entryFor(at(from, 'a', 1), at('/nome/Q1', 'b', 2), new Map(), {
    ...HERE,
    title: 'Um filme · Finder',
  })
  expect(entry?.href).toBe(back)
})

it('a move to an entry it knows finds what it recorded', () => {
  const known: CameFrom = {
    href: '/',
    title: 'Hoje',
    tab: 'today',
    direct: true,
  }
  expect(
    entryFor(
      at('/nome/Q1', 'c', 3),
      at('/filme/tt1', 'b', 2),
      new Map([['b', known]]),
      HERE,
    ),
  ).toBe(known)
})

it('back to an entry it never saw is no way in', () => {
  expect(
    entryFor(at('/filme/tt1', 'b', 2), at('/galeria', 'a', 1), new Map(), HERE),
  ).toBeNull()
})

it('the same page with another query keeps the way in, back in one step only when replaced', () => {
  const known = new Map<string, CameFrom>([
    ['b', { href: '/', title: 'Hoje', tab: 'today', direct: true }],
  ])
  expect(
    entryFor(at('/galeria', 'b', 2), at('/galeria?y=1', 'c', 2), known, HERE),
  ).toMatchObject({ href: '/', direct: true })
  expect(
    entryFor(at('/galeria', 'b', 2), at('/galeria?y=1', 'd', 3), known, HERE),
  ).toMatchObject({ href: '/', direct: false })
})

it('the first page has none', () => {
  expect(entryFor(undefined, at('/', 'a', 0), new Map(), HERE)).toBeNull()
})

{
  describe('shortDate', () => {
    it('writes the day, the month and the year in PT-BR', () => {
      expect(shortDate('2025-06-01')).toBe('1 jun 2025')
      expect(shortDate('2026-11-20T22:10:00Z')).toBe('20 nov 2026')
    })

    it('leaves the current year out', () => {
      expect(shortDate('2026-11-20', 2026)).toBe('20 nov')
      expect(shortDate('2025-12-31', 2026)).toBe('31 dez 2025')
    })

    it('gives back what is not a date', () => {
      expect(shortDate('ontem')).toBe('ontem')
      expect(shortDate('2026-13-01')).toBe('2026-13-01')
    })
  })

  describe('weekdayDate', () => {
    it('names the weekday', () => {
      expect(weekdayDate('2026-11-20')).toBe('sex, 20 nov')
      expect(weekdayDate('2026-11-22')).toBe('dom, 22 nov')
      expect(weekdayDate('x')).toBe('x')
    })
  })

  it('says a day close to today without its year (#1175)', () => {
    expect(dayAndMonth('2026-12-08')).toBe('8 dez')
    expect(dayAndMonth('ontem')).toBe('ontem')
  })
}

{
  // A Resenha's start on the Feed. The stories play the cards, the empty
  // hint and "Carregar mais" (`feed.stories.tsx`).

  describe('excerpt', () => {
    it('keeps a short text and cuts a long one at a word', () => {
      expect(excerpt('curto')).toBe('curto')
      expect(excerpt('um dois três quatro', 10)).toBe('um dois…')
      expect(excerpt('abcdefghijklmno', 10)).toBe('abcdefghij…')
    })
  })
}

{
  // A service's initials (#938): the first letter of its first two words.

  it('takes the first letter of the first two words', () => {
    expect(initialsOf('Disney+')).toBe('D')
    expect(initialsOf('Claro TV+')).toBe('CT')
    expect(initialsOf('MUBI')).toBe('M')
    expect(initialsOf('Telecine Amazon Channel')).toBe('TA')
  })
}

{
  // A Fonte by the Sessão's day, not its id (#1044, #1088).

  describe('a Sessão as a Fonte', () => {
    it('is its day on the Cartaz, the relay kept', () => {
      expect(sessionSourceText('cartaz 2026-11-25-lilise-2')).toBe(
        'Sessão de 25 nov',
      )
      expect(
        sessionSourceText('Feedback da Sessão 2026-11-22, repassado por você'),
      ).toBe('Sessão de 22 nov, repassado por você')
      expect(sessionSourceText('Letterboxd do Bruno')).toBe(
        'Letterboxd do Bruno',
      )
    })

    it('is its day on her own pages, without the relay', () => {
      expect(
        sourceText('Feedback da Sessão 2026-11-22-ana, repassado pelo Dono'),
      ).toBe('Sessão de 22 nov')
    })
  })

  describe("the app's own Fonte (#1806)", () => {
    it('says the app by its name, Finder', () => {
      expect(sourceText('filmes')).toBe('Finder')
      expect(sourceText('filmes, por vera')).toBe('Finder, por vera')
      expect(sourceText('filmes de bolso')).toBe('filmes de bolso')
    })
  })

  describe('her own import as a Fonte (#1422)', () => {
    it('is hers, not her name', () => {
      expect(ownSourceText('Letterboxd de Ana Souza')).toBe('seu Letterboxd')
      expect(ownSourceText('RSS do Letterboxd de Ana')).toBe(
        'RSS do seu Letterboxd',
      )
      expect(ownSourceText('Netflix de Ana')).toBe('sua Netflix')
      expect(ownSourceText('filmes, por vera')).toBe('Finder, por vera')
      expect(ownSourceText('cartaz 2026-11-25-lilise-2')).toBe(
        'Sessão de 25 nov',
      )
      expect(ownSourceText(null)).toBeNull()
    })
  })
}

// The decades as O que assistir?'s summary says them (#1506).

it('says the decades as the summary does', () => {
  expect(decadesLine([])).toBeNull()
  expect(decadesLine([1990])).toBe('anos 90')
  expect(decadesLine([1990, 1980])).toBe('anos 80 e 90')
  expect(decadesLine([1970, 2000, 1980])).toBe('anos 70, 80 e 2000')
})

describe('the tab of an address', () => {
  it.each([
    ['/', 'today'],
    ['/sessoes', 'sessions'],
    ['/sessoes/2026-11-20-1/contar', 'sessions'],
    ['/prateleiras/pra-rir', 'today'],
    ['/explorar', 'explore'],
    ['/galeria/avaliar', 'explore'],
    ['/lancamentos', 'explore'],
    ['/chegou', 'explore'],
    ['/buscar', 'explore'],
    ['/filme/tt9000101', 'explore'],
    ['/serie/tt9000301', 'explore'],
    ['/nome/Q9000001', 'explore'],
    ['/amigos', 'friends'],
    ['/pessoas', 'friends'],
    ['/pessoas/iara', 'friends'],
    ['/u/iara/lista/abc', 'friends'],
    ['/voce', 'you'],
    ['/meu-gosto/notas', 'you'],
    ['/para-ver', 'you'],
    ['/diario', 'you'],
    ['/historico', 'you'],
    ['/listas/abc', 'you'],
    ['/casas/nova', 'you'],
    ['/operacoes', 'you'],
    ['/pessoas/bruno/estatisticas', 'you'],
    ['/u/bruno', 'you'],
  ] as const)('%s is under %s', (path, tab) => {
    expect(tabOf(path, 'bruno')).toBe(tab)
  })

  it('marks none on the 404 or an address under no tab', () => {
    expect(tabOf('', 'bruno')).toBeUndefined()
    expect(tabOf('/sessoesx', 'bruno')).toBeUndefined()
  })

  it('does not take another Pessoa whose slug starts like hers for hers', () => {
    expect(tabOf('/pessoas/brunoa', 'bruno')).toBe('friends')
  })
})

test('a list in words: "a, b e c", or "ou" for the choices', () => {
  expect(listed([])).toBe('')
  expect(listed(['Trakt de Teo'])).toBe('Trakt de Teo')
  expect(listed(['Trakt', 'Letterboxd'])).toBe('Trakt e Letterboxd')
  expect(listed(['Ana', 'Bia', 'Caio'])).toBe('Ana, Bia e Caio')
  expect(listed(['leve', 'tenso', 'sombrio'], 'ou')).toBe(
    'leve, tenso ou sombrio',
  )
})
