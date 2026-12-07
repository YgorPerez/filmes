import {
  useCallback,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import {
  SESSION_PARAMS,
  listFieldsOf,
  listQueryOf,
  type ListOptions,
  type ListState,
} from '#/content/list-filter-params'
import { readSessionFilterCount } from '#/content/sessions'
import { buttonClass } from './ds/button-class'
import { FilterFields } from './ds/filter-fields'
import { activeCount } from './ds/filter-state'
import { Icon } from './ds/icons'
import { useHydrated } from './kit/fetch-form'
import { LIST_FILTERS } from './list-filters.copy'
import { listGroups } from './list-filter-groups'
import { ListFilterControls, useLearned } from './list-filters'

// The list filters of Nova Sessão and Editar o pedido on the filter sheet
// (#989, map #985): gênero, Clima, década, onde assistir, país, idioma
// original, prêmio, lista curada, tag and quem fez, each value included or
// excluded. They live inside the request's POST form: with the script,
// the band and the sheet keep the state and hidden fields post it; before
// the script, or with none, a native disclosure holds each value's two
// checkboxes. The fields are `SESSION_PARAMS`' (`so-climas`, `sem-climas`,
// `com`, `genero`...), which the form's parser reads. No heading of its
// own (#1040): the "Filtros" button says it. The sheet's Clima group is
// "Só de" and "Nada de", apart from the page's Clima chips, which only
// pull the order: it says so, and names the page's picks (#1040). Its
// button says "Usar filtros": nothing is shown until the form is sent.

const asIs = (state: ListState) => state
const replaced = (_: ListState, next: ListState) => next

const FILMS = { one: 'filme', many: 'filmes' }
const SHOWS = { one: 'série', many: 'séries', none: 'Nenhuma série' }

/** The sheet's state as the form posts it. */
const Hidden = ({ state }: { state: ListState }) =>
  listFieldsOf(state, SESSION_PARAMS).map(([name, value]) => (
    <input key={`${name}=${value}`} type="hidden" name={name} value={value} />
  ))

/** With no options to draw the sheet, what the request asked rides along
 * as it was, so a draft keeps it. */
export const KeptFilters = ({ state }: { state: ListState }) => (
  <Hidden state={state} />
)

const paramNames = Object.values(SESSION_PARAMS).flatMap((p) => [
  p.include,
  p.exclude,
])

const nameOf = (group: string, side: 'include' | 'exclude') =>
  SESSION_PARAMS[group as keyof typeof SESSION_PARAMS][side]

/** The count of a draft, as the server answers it. */
const countOn = (kind: 'film' | 'show') => (state: ListState) =>
  readSessionFilterCount({
    data: {
      query: listQueryOf(state, SESSION_PARAMS),
      ...(kind === 'show' && { tipo: 'serie' }),
    },
  })

export type SessionFiltersProps = {
  lists: ListOptions
  /** What the request asks already (a draft, the Session edited). */
  initial: ListState
  kind: 'film' | 'show'
  /** How many Candidatos a draft leaves; the server's when absent. */
  count?: (state: ListState) => Promise<number | null>
  /** The filters changed: the form's data with them (the night on the
   * bar). */
  onChange?: (data: FormData) => void
}

/** The lists' groups, the Climas said as the Session's, with the chips
 * the page already has (`picked`). */
const sessionGroups = (
  groups: ReturnType<typeof listGroups>,
  picked: readonly string[],
) =>
  groups.map((group) =>
    group.id === 'moods'
      ? {
          ...group,
          title: LIST_FILTERS.sessionMoods,
          hint: LIST_FILTERS.sessionMoodsHint(picked),
        }
      : group,
  )

/** The form's data with `next` in place of the filters it holds. */
function formDataWith(form: HTMLFormElement, next: ListState) {
  const data = new FormData(form)
  for (const name of paramNames) data.delete(name)
  for (const [name, value] of listFieldsOf(next, SESSION_PARAMS)) {
    data.append(name, value)
  }
  return data
}

/** Before the JavaScript: the filters folded under their summary, open
 * when one is on. */
function StaticFilters({
  initial,
  groups,
}: {
  initial: ListState
  groups: ComponentProps<typeof FilterFields>['groups']
}) {
  return (
    <details className="font-ui text-fg" open={activeCount(initial) > 0}>
      <summary
        className={buttonClass({
          variant: 'secondary',
          className: 'list-none rounded-t-seat-top rounded-b-seat-bottom',
        })}
      >
        <Icon name="filter" size={18} />
        {LIST_FILTERS.summary(activeCount(initial))}
      </summary>
      <div className="mt-3 rounded-md border border-line bg-raised p-4">
        <FilterFields groups={groups} filters={initial} nameOf={nameOf} />
      </div>
    </details>
  )
}

export function SessionFilters({
  lists,
  initial,
  kind,
  count,
  onChange,
}: SessionFiltersProps): ReactNode {
  const live = useHydrated()
  const [applied, setApplied] = useState(initial)
  const [picked, setPicked] = useState<readonly string[]>([])
  const { learned, learn } = useLearned(applied)
  const groups = (state: ListState) =>
    sessionGroups(listGroups(lists, state, learned), picked)
  const counted = useCallback(
    (state: ListState) => (count ?? countOn(kind))(state),
    [count, kind],
  )
  const fields = useRef<HTMLDivElement>(null)
  // The form's data as it will post, before the hidden fields redraw.
  const apply = (next: ListState) => {
    setApplied(next)
    const form = fields.current?.closest('form')
    if (!form || !onChange) return
    onChange(formDataWith(form, next))
  }
  // The page's Clima chips as they are when the sheet opens.
  const readPicked = () => {
    const form = fields.current?.closest('form')
    setPicked(form ? new FormData(form).getAll('climas').map(String) : [])
  }
  return (
    <section id="filtros" aria-label={LIST_FILTERS.summary(0)}>
      {live ? (
        <div ref={fields}>
          <Hidden state={applied} />
          <ListFilterControls
            applied={applied}
            groups={groups}
            listOf={asIs}
            withList={replaced}
            count={counted}
            onApply={apply}
            onFound={learn}
            noun={kind === 'show' ? SHOWS : FILMS}
            use
            onOpen={readPicked}
          />
        </div>
      ) : (
        <StaticFilters initial={initial} groups={groups(initial)} />
      )}
    </section>
  )
}
