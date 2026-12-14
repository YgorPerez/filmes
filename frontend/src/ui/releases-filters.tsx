import { AppLink } from '#/ui/app-link'
import {
  listOf,
  RELEASE_MINIMUMS,
  releasesHref,
  type ReleasesSearch,
} from '#/content/releases-address'
import type { ReleasesPage } from '#/platform/releases'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { QuickMenu, type Choice } from './gallery-quick-filters'
import { RELEASES } from './releases.copy'
import { TriToggle } from './tri-toggle'

// The Lançamentos' filter row (#1543): Gênero (TMDB's genres of the
// window's releases), Onde assistir (Cinema, or one of the services of the
// Galeria's row), Nota prevista mínima, Na minha lista, Já vi as the
// toggle triplo, and Ordenar (Data, Nota prevista). The same chips and
// menus as Explorar's Catálogo; every choice is a link to the page with it,
// so the row works before the JavaScript, and with it (`go`) a tap stays on
// the page.

type Go = (next: ReleasesSearch) => void

/** The query with one value set, or dropped when it is `undefined`. */
function withValue<K extends keyof ReleasesSearch>(
  search: ReleasesSearch,
  key: K,
  value: ReleasesSearch[K] | undefined,
): ReleasesSearch {
  const { [key]: _gone, ...rest } = search
  return value === undefined ? rest : { ...rest, [key]: value }
}

/** The query with `value` turned on or off in a comma list field. */
function toggled(
  search: ReleasesSearch,
  key: 'genero' | 'onde',
  value: string,
): ReleasesSearch {
  const now = listOf(search[key])
  const next = now.includes(value)
    ? now.filter((v) => v !== value)
    : [...now, value]
  return withValue(search, key, next.length === 0 ? undefined : next.join(','))
}

const listChoices = (
  search: ReleasesSearch,
  key: 'genero' | 'onde',
  values: ReadonlyArray<{ value: string; label: string }>,
): Choice<ReleasesSearch>[] => {
  const on = new Set(listOf(search[key]))
  return values.map(({ value, label }) => ({
    key: value,
    label,
    on: on.has(value),
    next: toggled(search, key, value),
  }))
}

/** Na minha lista: a chip that is a link, on or off. */
function ListChip({ search, go }: { search: ReleasesSearch; go?: Go }) {
  const on = search.lista === 'sim'
  const next = withValue(search, 'lista', on ? undefined : 'sim')
  return (
    <AppLink
      href={releasesHref(next)}
      aria-current={on ? 'true' : undefined}
      onClick={
        go &&
        ((event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey) return
          event.preventDefault()
          go(next)
        })
      }
      className={cx(
        'inline-flex min-h-11 items-center gap-1 rounded-sm border-(length:--border-width-stroke) px-3 font-ui text-control-s no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
        on
          ? 'border-brand-ink bg-brand-tint text-brand-ink'
          : 'border-line-strong bg-raised text-fg hover:border-fg',
      )}
    >
      {on && <Icon name="check" size={16} />}
      {RELEASES.filters.list}
    </AppLink>
  )
}

export function ReleasesFilters({
  page,
  search,
  go,
}: {
  page: Pick<ReleasesPage, 'genres' | 'services'>
  search: ReleasesSearch
  go?: Go
}) {
  const where = [
    { value: 'cinema', label: RELEASES.filters.cinema },
    ...page.services.map((s) => ({ value: String(s.id), label: s.name })),
  ]
  const servicesOf = new Map(page.services.map((s) => [String(s.id), s]))
  const seen = (
    [
      [undefined, RELEASES.filters.seenAny],
      ['sim', RELEASES.filters.seenYes],
      ['nao', RELEASES.filters.seenNo],
    ] as const
  ).map(([value, label]) => ({
    key: value ?? 'tanto-faz',
    label,
    current: search.visto === value,
    next: withValue(search, 'visto', value),
  }))
  const order = search.ordem === 'nota' ? 'nota' : 'data'
  return (
    <div className="relative flex flex-wrap items-start gap-2 py-2">
      <QuickMenu
        name={RELEASES.filters.genre}
        single={false}
        choices={listChoices(
          search,
          'genero',
          page.genres.map((genre) => ({ value: genre, label: genre })),
        )}
        go={go}
        hrefOf={releasesHref}
      />
      <QuickMenu
        name={RELEASES.filters.where}
        single={false}
        choices={listChoices(search, 'onde', where).map((choice) => {
          const service = servicesOf.get(choice.key)
          return service === undefined
            ? choice
            : { ...choice, logo: { name: service.name, logo: service.logo } }
        })}
        go={go}
        hrefOf={releasesHref}
        foot={RELEASES.filters.justWatch}
      />
      <QuickMenu
        name={RELEASES.filters.predicted}
        single
        choices={[
          {
            key: 'todas',
            label: RELEASES.filters.any,
            on: search.prevista === undefined,
            next: withValue(search, 'prevista', undefined),
          },
          ...RELEASE_MINIMUMS.map((n) => ({
            key: String(n),
            label: RELEASES.filters.atLeast(n),
            chip: RELEASES.filters.predictedChip(n),
            on: search.prevista === n,
            next: withValue(search, 'prevista', n),
          })),
        ]}
        go={go}
        hrefOf={releasesHref}
      />
      <ListChip search={search} go={go} />
      <TriToggle
        label={RELEASES.filters.seenYes}
        options={seen.map(({ next, ...option }) => ({
          ...option,
          href: releasesHref(next),
        }))}
        go={
          go &&
          ((key) => {
            const choice = seen.find((s) => s.key === key)
            if (choice) go(choice.next)
          })
        }
      />
      <QuickMenu
        name={RELEASES.sort.label}
        single
        words={RELEASES.sort.by(RELEASES.sort[order])}
        choices={(['data', 'nota'] as const).map((value) => ({
          key: value,
          label: RELEASES.sort[value],
          on: value === order,
          next: withValue(
            search,
            'ordem',
            value === 'nota' ? ('nota' as const) : undefined,
          ),
        }))}
        go={go}
        hrefOf={releasesHref}
      />
    </div>
  )
}
