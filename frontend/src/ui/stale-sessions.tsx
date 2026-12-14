import { sessionDeletionSubmit } from '#/content/session-mutations'
import { AppLink } from '#/ui/app-link'
import type { StaleSession } from '@filmes/engine'
import { feedbackPath, sessionPath } from '#/content/session-paths'
import { buttonVariants } from './session-actions'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { ValidatedForm } from './post-form'
import { STALE_SESSIONS } from './stale-sessions.copy'
import { BusyLabel } from './ds/busy-label'

// Como foi? (#546): the open Sessões of the Dono from before today, each a
// box asking how it went. "Contar como foi" opens the Feedback;
// "Não vimos nada" deletes the Sessão keeping taste (#370) and comes back
// to `back`. The home shows it first; Pedir filme has a thin line of it
// (`stale-line.tsx`, #1655).

/** One stale Sessão's card. */
function StaleCard({
  session: s,
  today,
  back,
}: {
  session: StaleSession
  today: string | null
  back: string
}) {
  const copy = STALE_SESSIONS
  return (
    <article className="flex flex-col items-start gap-2 rounded-md border border-line bg-raised p-4 text-fg">
      <h2 className="text-title-m text-balance">
        {copy.title(s.tonight?.title ?? null, s.date, today)}
      </h2>
      <p className="text-body-m text-pretty text-fg-2">{copy.text}</p>
      <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
        <AppLink
          href={feedbackPath(s.id)}
          className={buttonVariants({ variant: 'option' })}
        >
          {copy.feedback}
        </AppLink>
        <ValidatedForm
          submit={sessionDeletionSubmit}
          values={{ modo: 'keep_taste', voltar: back }}
          action={`${sessionPath(s.id)}/excluir`}
        >
          {(busy) => (
            <>
              {/* It deletes the Sessão: the danger outline and the bin, and
                  the words say so (#1366). */}
              <button
                type="submit"
                disabled={busy}
                className={buttonClass({ variant: 'danger' })}
              >
                <Icon name="trash" size={20} className="shrink-0" />
                <BusyLabel
                  busy={busy}
                  label={copy.nothing}
                  pending={copy.deleting}
                />
              </button>
            </>
          )}
        </ValidatedForm>
      </div>
    </article>
  )
}

/** Every stale Sessão, the latest first; nothing without one. */
export function StaleSessions({
  sessions,
  today,
  back,
}: {
  sessions: readonly StaleSession[]
  today: string | null
  back: string
}) {
  if (sessions.length === 0) return null
  return (
    <section aria-label={STALE_SESSIONS.label} className="flex flex-col gap-md">
      {sessions.map((s) => (
        <StaleCard key={s.id} session={s} today={today} back={back} />
      ))}
    </section>
  )
}
