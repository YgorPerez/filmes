import { AppLink } from '#/ui/app-link'
import { useId } from 'react'
import { householdYearInReviewPath } from '#/content/paths'
import { buttonClass } from './ds/button-class'
import { sessionPath } from '#/content/session-paths'
import type {
  HouseholdHistoryView,
  HouseholdReaction,
} from '#/platform/households'
import { weekdayDate } from './dates'
import { ReviewYears } from './group-stats'
import { HISTORY } from './household-history.copy'
import { Meta } from './person-parts'
import { Alert } from './kit/status'

// A Casa's Sessões (#492), on its page after the Serviços: the Satisfação
// of each member over the Casa's own Sessions, which is what a Session of
// the Casa weighs, and the Sessions that started from it, the latest
// first, each a link to its page with the film and what each one said.

/** What she said of the film, in words; null with no reaction. */
const reactionText = (r: HouseholdReaction): string | null =>
  r.rating !== null
    ? HISTORY.rating(r.name, r.rating)
    : r.report === null
      ? null
      : HISTORY.report[r.report](r.name)

/** What each member has of the Satisfação over the Casa's Sessões. */
function SatisfactionList({
  satisfaction,
}: {
  satisfaction: HouseholdHistoryView['satisfaction']
}) {
  return satisfaction.length === 0 ? (
    <p className="text-meta text-ink-2">{HISTORY.noSatisfaction}</p>
  ) : (
    <ul aria-label={HISTORY.satisfactionLabel} className="flex flex-col gap-xs">
      {satisfaction.map((m) => (
        <li key={m.person} className="text-body">
          {HISTORY.satisfaction(m.name, m.value, m.sessions)}
        </li>
      ))}
    </ul>
  )
}

type HouseholdHistorySectionProps = {
  /** The Casa's slug, for the links to its Retrospectivas (#625). */
  household: string
  history: HouseholdHistoryView | null
}

/** The Casa's Sessões; `history` null when they did not open. */
export function HouseholdHistorySection({
  household,
  history,
}: HouseholdHistorySectionProps) {
  const heading = useId()
  return (
    <section
      aria-labelledby={heading}
      className="flex flex-col gap-lg rounded-card border border-rule bg-surface p-xl"
    >
      <div className="flex flex-col gap-xs">
        <h2 id={heading} className="font-display text-title">
          {HISTORY.title}
        </h2>
        <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
          {HISTORY.lead}
        </p>
        {history && (
          <ReviewYears
            years={history.reviewYears}
            pathOf={(year) => householdYearInReviewPath(household, year)}
          />
        )}
      </div>
      {history === null ? (
        <Alert>{HISTORY.unavailable}</Alert>
      ) : history.sessions.length === 0 ? (
        <div className="flex flex-col items-start gap-md">
          <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
            {HISTORY.none}
          </p>
          <AppLink
            href={`/sessoes/nova?${new URLSearchParams({ casa: household }).toString()}`}
            className={buttonClass({ variant: 'secondary' })}
          >
            {HISTORY.start}
          </AppLink>
        </div>
      ) : (
        <>
          <SatisfactionList satisfaction={history.satisfaction} />
          <ul aria-label={HISTORY.title} className="flex flex-col">
            {history.sessions.map((s) => (
              <li key={s.id} className="border-rule not-first:border-t">
                <AppLink
                  href={sessionPath(s.id)}
                  className="flex min-h-touch flex-col justify-center gap-0.5 py-sm text-ink no-underline hover:underline"
                >
                  <span className="font-semibold">
                    {s.open ? HISTORY.open : (s.film ?? HISTORY.nothingChosen)}
                  </span>
                  <Meta
                    parts={[
                      weekdayDate(s.date),
                      ...s.reactions.map(reactionText),
                    ]}
                  />
                </AppLink>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
