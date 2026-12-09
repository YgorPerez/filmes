// The film page's words that change with what they count.
import { expect, it } from 'vite-plus/test'
import { FILM_PAGE } from './film-page.copy'

it('writes a show’s span, running or ended', () => {
  expect(FILM_PAGE.years(2015, 2022)).toBe('2015–2022')
  expect(FILM_PAGE.years(2015, null)).toBe('2015–')
})

it('lists her tags, one or many', () => {
  expect(FILM_PAGE.tags(['chuva'])).toBe('Você marcou com a tag chuva')
  expect(FILM_PAGE.tags(['cinema', 'chuva'])).toBe(
    'Você marcou com as tags cinema e chuva',
  )
  expect(FILM_PAGE.tags(['a', 'b', 'c'])).toBe(
    'Você marcou com as tags a, b e c',
  )
})

it('counts the raters and the folded lines', () => {
  expect(FILM_PAGE.predicted('8,3', 1)).toContain('de 1 pessoa de gosto')
  expect(FILM_PAGE.predicted('8,3', 4)).toContain('de 4 pessoas de gosto')
  expect(FILM_PAGE.moreLines(1)).toBe('Mais 1 motivo')
  expect(FILM_PAGE.moreLines(3)).toBe('Mais 3 motivos')
})
