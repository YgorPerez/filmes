import type { GroupStatsPage } from '#/platform/group-stats'
import { membersOf } from './group-members'
import { GroupStatsSections } from './group-stats'
import { HOUSEHOLD_STATS } from './household-stats.copy'
import { Alert } from './kit/status'

// A Casa's Estatísticas (#626, map #586), on its page after the Sessões:
// the group stats of its members over the Sessions that started from it,
// the same slips as the group's page (#623). Each member keeps the colour
// of her row in Membros, by her order in the Casa.

/** The Casa's Estatísticas; `stats` null when they did not open. */
export function HouseholdStatsSection({
  stats,
}: {
  stats: GroupStatsPage | null
}) {
  return (
    <section aria-labelledby="estatisticas" className="flex flex-col gap-lg">
      <div className="flex flex-col gap-xs">
        <h2 id="estatisticas" className="font-display text-title">
          {HOUSEHOLD_STATS.title}
        </h2>
        <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
          {HOUSEHOLD_STATS.lead}
        </p>
      </div>
      {stats === null ? (
        <Alert>{HOUSEHOLD_STATS.unavailable}</Alert>
      ) : stats.stats.sessions === 0 ? (
        <p className="text-meta text-ink-2">{HOUSEHOLD_STATS.none}</p>
      ) : (
        <GroupStatsSections
          stats={stats.stats}
          covers={stats.covers}
          members={membersOf(stats.people)}
        />
      )}
    </section>
  )
}
