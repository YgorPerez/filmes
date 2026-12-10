import type { GroupStatsPage } from '#/platform/group-stats'
import { membersOf } from './group-members'
import { GroupStatsSections } from './group-stats'
import { HOUSEHOLD_STATS } from './household-stats.copy'
import { FoldSection } from './kit/fold-section'
import { Alert } from './kit/status'

// A Casa's Estatísticas (#626, map #586), on its page after the Sessões:
// the group stats of its members over the Sessions that started from it,
// the same slips as the group's page (#623). Each member keeps the colour
// of her row in Membros, by her order in the Casa. It folds (#938) and
// starts open (#1044): the line under the title says how many Sessions it
// counts. With no Session yet it is not there (#1461): Sessões da Casa
// already says none came out of the Casa, and the same line twice was a
// whole empty section.

/** The Casa's Estatísticas; `stats` null when they did not open. */
export function HouseholdStatsSection({
  stats,
}: {
  stats: GroupStatsPage | null
}) {
  if (stats !== null && stats.stats.sessions === 0) return null
  return (
    <FoldSection
      id="estatisticas"
      title={HOUSEHOLD_STATS.title}
      summary={
        stats === null ? undefined : HOUSEHOLD_STATS.count(stats.stats.sessions)
      }
      boxed={false}
    >
      <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
        {HOUSEHOLD_STATS.lead}
      </p>
      {stats === null ? (
        <Alert>{HOUSEHOLD_STATS.unavailable}</Alert>
      ) : (
        <GroupStatsSections
          stats={stats.stats}
          covers={stats.covers}
          members={membersOf(stats.people)}
          names={stats.names}
        />
      )}
    </FoldSection>
  )
}
