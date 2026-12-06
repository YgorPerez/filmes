import { statsPath } from '#/content/paths'
import { buttonVariants } from './kit/button-variants'
import { STATS } from './stats.copy'

// The year tabs of the Estatísticas (#621): "Tudo", then each year she has
// an Assistida in, the latest first. Each tab is a link (`?ano=2025`), so
// switching works without JavaScript.

export function StatsYearTabs({
  slug,
  years,
  current,
}: {
  slug: string
  /** Her years with an Assistida, the oldest first, as the engine gives. */
  years: ReadonlyArray<number>
  /** The year shown; null is all time. */
  current: number | null
}) {
  if (years.length === 0) return null
  const tabs = [null, ...years.toReversed()]
  return (
    <nav aria-label={STATS.tabs.label} className="flex flex-wrap gap-sm">
      {tabs.map((year) => (
        <a
          key={year ?? 'all'}
          href={statsPath(slug, year)}
          aria-current={year === current ? 'page' : undefined}
          className={buttonVariants({
            variant: 'option',
            className:
              'aria-[current=page]:border-2 aria-[current=page]:border-ink aria-[current=page]:bg-surface-2',
          })}
        >
          {year ?? STATS.tabs.all}
        </a>
      ))}
    </nav>
  )
}
