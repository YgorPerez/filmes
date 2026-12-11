// The decades as Pedir filme's summary says them (#1506).
import { expect, it } from 'vite-plus/test'
import { decadesLine } from './decade-choice'

it('says the decades as the summary does', () => {
  expect(decadesLine([])).toBeNull()
  expect(decadesLine([1990])).toBe('anos 90')
  expect(decadesLine([1990, 1980])).toBe('anos 80 e 90')
  expect(decadesLine([1970, 2000, 1980])).toBe('anos 70, 80 e 2000')
})
