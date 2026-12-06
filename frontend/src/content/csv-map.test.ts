import { describe, expect, it } from 'vite-plus/test'
import {
  csvColumnsOf,
  csvMappingOf,
  csvPreviewRequest,
  csvTextOf,
  guessColumn,
} from './csv-map'
import { refusedForm } from './import-action'

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

describe('csvColumnsOf', () => {
  it.each([
    ['Title,Year,Rating\nA,2001,8', ['Title', 'Year', 'Rating']],
    [
      'Título;Ano;"Nota; 1 a 10"\r\nA;2001;8',
      ['Título', 'Ano', 'Nota; 1 a 10'],
    ],
    ['id\twhen\n', ['id', 'when']],
    ['"Say ""hi""",,x', ['Say "hi"', 'x']],
    ['', []],
  ])('reads the header of %o', (text, columns) => {
    expect(csvColumnsOf(text)).toEqual(columns)
  })
})

describe('csvTextOf', () => {
  it('reads UTF-8 without its BOM, and a spreadsheet’s Windows text', () => {
    expect(csvTextOf(new TextEncoder().encode('﻿Título'))).toBe('Título')
    expect(csvTextOf(new Uint8Array([0x54, 0xed, 0x74]))).toBe('Tít')
  })
})

describe('guessColumn', () => {
  const columns = ['Const', 'Título', 'Ano', 'Your Rating', 'Created']
  it.each([
    ['imdb', 'Const'],
    ['title', 'Título'],
    ['year', 'Ano'],
    ['rating', 'Your Rating'],
    ['date', 'Created'],
  ] as const)('picks the %s column first', (of, column) => {
    expect(guessColumn(columns, of)).toBe(column)
  })

  it('picks none when no name fits', () => {
    expect(guessColumn(['x'], 'title')).toBe('')
  })
})

describe('csvMappingOf', () => {
  it('reads the kind, the columns and the scale', () => {
    expect(
      csvMappingOf(
        form({
          tipo: 'lista',
          'col-imdb': 'Const',
          'col-data': ' Created ',
        }),
      ),
    ).toEqual({ kind: 'watchlist', imdb: 'Const', date: 'Created' })
    expect(
      csvMappingOf(form({ tipo: 'vistos', 'col-nota': 'n', escala: '100' })),
    ).toMatchObject({ kind: 'seen', rating: 'n', scale: 100 })
  })

  it.each<Record<string, string>>([
    {},
    { tipo: 'x' },
    { tipo: 'notas', escala: '7' },
  ])('refuses %o', (fields) => {
    expect(csvMappingOf(form(fields))).toBeNull()
  })
})

describe('csvPreviewRequest', () => {
  const good = {
    person: 'teo',
    original: 'x.csv',
    text: 'a\n',
    mapping: { kind: 'ratings', title: 'a', rating: '', scale: 10 },
  }

  it('keeps a request, empty columns as none', () => {
    expect(csvPreviewRequest(good)).toEqual({
      ...good,
      mapping: { kind: 'ratings', title: 'a', scale: 10 },
    })
  })

  it.each([
    null,
    { ...good, person: '' },
    { ...good, text: 3 },
    { ...good, mapping: { kind: 'other' } },
    { ...good, mapping: { kind: 'seen', scale: 7 } },
  ])('throws on %o', (value) => {
    expect(() => csvPreviewRequest(value)).toThrow(
      'CSV preview request required',
    )
  })
})

describe('refusedForm, the CSV', () => {
  it('keeps a refused CSV post under its form', () => {
    expect(refusedForm('pedido', 'csv')).toBe('csv')
    expect(refusedForm('arquivo', 'csv')).toBe('csv')
    expect(refusedForm('falha', 'csv')).toBeNull()
  })
})
