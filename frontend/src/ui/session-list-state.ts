import type { ListState } from '#/content/list-filter-params'
import { listStateOfFilters } from '#/content/list-filter-params'
import type { SessionRequestForm } from '#/content/session-request'

type Asked = Partial<
  Pick<
    SessionRequestForm,
    'filters' | 'onlyMoods' | 'noMoods' | 'onlyTags' | 'withPeople'
  >
>

/** The sheet's state of a request: its list filters, and the Restrições
 * the sheet stands for (Só de and Nada de a Clima, Só de a tag, Com
 * fulano). */
export function sessionListState(asked: Asked): ListState {
  const state: Record<string, Record<string, 'include' | 'exclude'>> = {
    ...listStateOfFilters(asked.filters),
  }
  const put = (
    group: string,
    values: readonly string[] | undefined,
    side: 'include' | 'exclude',
  ) => {
    for (const value of values ?? []) {
      state[group] = { ...state[group], [value]: side }
    }
  }
  put('moods', asked.onlyMoods, 'include')
  put('tags', asked.onlyTags, 'include')
  put('people', asked.withPeople, 'include')
  // Excluded last: a value both ways is excluded, as the parser reads it.
  put('moods', asked.noMoods, 'exclude')
  return state
}
