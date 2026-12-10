import type { ListState } from '#/content/list-filter-params'
import {
  LIST_GROUPS,
  SESSION_PARAMS,
  listFieldsOf,
  listStateOfFilters,
} from '#/content/list-filter-params'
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

/** The names the sheet's fields post under. */
const LIST_NAMES: ReadonlySet<string> = new Set(
  LIST_GROUPS.flatMap((group) => [
    SESSION_PARAMS[group].include,
    SESSION_PARAMS[group].exclude,
  ]),
)

/** A form's `data` with the sheet's fields of `asked` in place of its own:
 * the edit form as it came before the Cartaz filled a list filter in
 * (#1221). */
export function withListsOf(data: FormData, asked: Asked): FormData {
  const out = new FormData()
  for (const [name, value] of data)
    if (!LIST_NAMES.has(name)) out.append(name, value)
  for (const [name, value] of listFieldsOf(
    sessionListState(asked),
    SESSION_PARAMS,
  ))
    out.append(name, value)
  return out
}
