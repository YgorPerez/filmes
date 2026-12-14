import { householdShowsPath } from '#/content/household-form'
import type { ShowDone } from '#/content/show-progress'
import type { HouseholdShowsView } from '#/platform/household-shows'
import { ShowListSection } from './show-progress'
import type { ShowFormTarget } from './show-form-target'
import { SHOW_PROGRESS } from './show-progress.copy'

// The Progresso da Casa on a Casa's page (#526): Continuar assistindo with
// the Casa's shows, each with its next episode, "Vimos", the marking sheet
// and, after a marking, its undo; and the shows the Casa finished. The
// forms are a Pessoa's list's, posted to the Casa's address: a marking
// there marks each member too. Nothing when the Casa has no show.

/** Where the Casa's forms post. */
const householdTarget = (household: string): ShowFormTarget => ({
  household,
  action: householdShowsPath(household),
  fields: {},
  seen: SHOW_PROGRESS.seenTogether,
})

export function HouseholdShows({
  shows,
  done,
}: {
  shows: HouseholdShowsView
  /** What the last form did (`?serie=&resultado=`). */
  done?: ShowDone
}) {
  if (shows.watching.length === 0 && shows.finished.length === 0 && !done)
    return null
  return (
    <div className="flex flex-col gap-sm rounded-card border border-rule bg-surface p-xl">
      <ShowListSection
        shows={shows}
        target={householdTarget(shows.household)}
        finished
        {...(done && { done })}
      />
      <p className="text-meta text-ink-2">{SHOW_PROGRESS.together}</p>
    </div>
  )
}
