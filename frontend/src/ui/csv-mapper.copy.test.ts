// The words of "Outro CSV" that change with what they count.
import { expect, it } from 'vite-plus/test'
import { CSV_MAPPER } from './csv-mapper.copy'

it('titles the preview by how much of the file it shows', () => {
  expect(CSV_MAPPER.previewTitle(1, 1)).toBe('Prévia: a linha')
  expect(CSV_MAPPER.previewTitle(7, 7)).toBe('Prévia: as 7 linhas')
  expect(CSV_MAPPER.previewTitle(20, 300)).toBe(
    'Prévia: as primeiras 20 de 300 linhas',
  )
})

it('counts what was found, what waits and what stays out', () => {
  expect(CSV_MAPPER.counts(1, 0, 0)).toBe('1 achado no Catálogo.')
  expect(CSV_MAPPER.counts(5, 1, 1)).toBe(
    '5 achados no Catálogo; 1 vai para a fila, para você confirmar qual é; 1 fica de fora: o Catálogo do filmes não tem.',
  )
  expect(CSV_MAPPER.counts(5, 2, 3)).toBe(
    '5 achados no Catálogo; 2 vão para a fila, para você confirmar qual é; 3 ficam de fora: o Catálogo do filmes não tem.',
  )
})

it('writes a day as dia/mês/ano', () => {
  expect(CSV_MAPPER.date('2026-11-20')).toBe('20/11/2026')
})
