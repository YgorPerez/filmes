// The Galeria's words that change with what they count.
import { expect, it } from 'vite-plus/test'
import { GALLERY } from './gallery.copy'

it('counts films and shows, one or many', () => {
  expect(GALLERY.count(1)).toBe('1 filme')
  expect(GALLERY.count(1200)).toBe('1.200 filmes')
  expect(GALLERY.showCount(1)).toBe('1 série')
  expect(GALLERY.showCount(3)).toBe('3 séries')
})

it('names a decade, a minimum and an age rating', () => {
  expect(GALLERY.decadeOf(2010)).toBe('Anos 2010')
  expect(GALLERY.decadeOf(1990)).toBe('Anos 90')
  expect(GALLERY.votesOf(25_000)).toBe('25 mil ou mais')
  expect(GALLERY.votesOf(500)).toBe('500 ou mais')
  expect(GALLERY.ageRatingOf('L')).toBe('Livre')
  expect(GALLERY.ageRatingOf(12)).toBe('12 anos')
})

it('says the offers that count on a chip (#1177)', () => {
  expect(GALLERY.chips.oferta(['aluguel'])).toBe('Conta: aluguel')
  expect(GALLERY.chips.oferta(['assinatura', 'gratis', 'compra'])).toBe(
    'Conta: assinatura, grátis e compra',
  )
  expect(GALLERY.chips.votos(1000)).toBe('1 mil+ votos')
  expect(GALLERY.chips.classificacao('L')).toBe('Livre')
  expect(GALLERY.chips.classificacao(14)).toBe('Até 14 anos')
})

it('says the poster, the Já vi and the Sessão of an Indicação', () => {
  expect(GALLERY.poster('Cais', null)).toBe('Cais')
  expect(GALLERY.poster('Cais', 2019)).toBe('Cais (2019)')
  expect(GALLERY.stamp('seen')).toBe('Já vi')
  expect(GALLERY.stamp(8)).toBe('Já vi · 8')
  expect(GALLERY.seenButton('Cais', null)).toBe('Já vi Cais')
  expect(GALLERY.seenButton('Cais', 'seen')).toBe('Já vi Cais: sem nota')
  expect(GALLERY.seenButton('Cais', 7)).toBe('Já vi Cais: nota 7')
  expect(GALLERY.nominateTo('20 nov', [])).toBe('Sessão de 20 nov')
  expect(GALLERY.nominateTo('20 nov', ['Iara', 'Teo'])).toBe(
    'Sessão de 20 nov com Iara e Teo',
  )
})
