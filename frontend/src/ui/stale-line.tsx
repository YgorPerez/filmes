import { AppLink } from '#/ui/app-link'
import type { StaleSession } from '@filmes/engine'
import { PENDING_FEEDBACK_PATH, feedbackPath } from '#/content/session-paths'
import { STALE_SESSIONS } from './stale-sessions.copy'

// Como foi? on step 1 of Pedir filme (#1655): one thin line, not the
// cards, which Hoje shows (`stale-sessions.tsx`) and which pushed Quem
// down. One Sessão asks how it went and leads to its Feedback; more lead
// to the Sessões left to tell.

const LINK =
  'font-semibold text-brand-ink underline underline-offset-2 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

/** The line; nothing without a stale Sessão. */
export function StaleLine({
  sessions,
  today,
}: {
  sessions: readonly StaleSession[]
  today: string | null
}) {
  const [first] = sessions
  if (first === undefined) return null
  const { title, line } = STALE_SESSIONS
  const one = sessions.length === 1
  return (
    <p className="text-meta text-pretty text-fg-2">
      {one
        ? title(first.tonight?.title ?? null, first.date, today)
        : line.count(sessions.length)}{' '}
      <AppLink
        href={one ? feedbackPath(first.id) : PENDING_FEEDBACK_PATH}
        className={LINK}
      >
        {one ? line.tell : line.all}
      </AppLink>
    </p>
  )
}
