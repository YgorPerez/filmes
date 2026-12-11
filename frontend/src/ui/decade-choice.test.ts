// The Década chips of Pedir filme (#1506): any number of decades, as the
// list filters' included decades, with Ajustar's exclusions kept.
import { expect, it } from 'vite-plus/test'
import {
  chosenDecades,
  decadesLine,
  toggleDecade,
  withDecades,
} from './decade-choice'

it('turns a decade on, then off, any number of them', () => {
  const one = toggleDecade([], 1990)
  expect(one).toEqual([1990])
  const two = toggleDecade(one, 1980)
  expect(two).toEqual([1980, 1990])
  expect(toggleDecade(two, 1990)).toEqual([1980])
  // The last one off: none, so the group's Tanto faz is on again.
  expect(toggleDecade([1980], 1980)).toEqual([])
})

it('reads the decades included, not the ones excluded', () => {
  expect(
    chosenDecades({
      decades: { '1990': 'include', '1970': 'exclude', '1980': 'include' },
    }),
  ).toEqual([1980, 1990])
  expect(chosenDecades({})).toEqual([])
})

it('sets the decades included and keeps the exclusions and other groups', () => {
  const state = {
    genres: { Drama: 'include' as const },
    decades: { '1970': 'exclude' as const, '2000': 'include' as const },
  }
  expect(withDecades(state, [1980, 1990])).toEqual({
    genres: { Drama: 'include' },
    decades: { '1970': 'exclude', '1980': 'include', '1990': 'include' },
  })
  // Choosing an excluded decade includes it.
  expect(withDecades(state, [1970]).decades).toEqual({ '1970': 'include' })
  // None left: the group goes.
  expect(withDecades({ decades: { '1990': 'include' } }, [])).toEqual({})
})

it('says the decades as the summary does', () => {
  expect(decadesLine([])).toBeNull()
  expect(decadesLine([1990])).toBe('anos 90')
  expect(decadesLine([1990, 1980])).toBe('anos 80 e 90')
  expect(decadesLine([1970, 2000, 1980])).toBe('anos 70, 80 e 2000')
})
