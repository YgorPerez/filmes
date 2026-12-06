import type { StaleSession } from '@filmes/engine'
import { feedbackPath, sessionPath } from '#/content/session-paths'
import { buttonVariants } from './kit/button-variants'
import { PostForm } from './kit/post-form'
import { STALE_SESSIONS } from './stale-sessions.copy'

// Como foi? (#546): the open Sessões of the Dono from before today, each a
// card-stock box asking how it went. "Contar como foi" opens the Feedback;
// "Não vimos nada" deletes the Sessão keeping taste (#370) and comes back
// to `back`. The home and Nova Sessão show it first.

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
    <article className="flex flex-col items-start gap-md rounded-field bg-card-stock p-lg text-card-stock-ink">
      <h2 className="font-hand text-hand-large leading-tight">
        {copy.title(s.tonight?.title ?? null, s.date, today)}
      </h2>
      <p className="text-evidence text-pretty">{copy.text}</p>
      <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
        <a
          href={feedbackPath(s.id)}
          className={buttonVariants({ variant: 'option' })}
        >
          {copy.feedback}
        </a>
        <PostForm action={`${sessionPath(s.id)}/excluir`}>
          {(busy) => (
            <>
              <input type="hidden" name="modo" value="keep_taste" />
              <input type="hidden" name="voltar" value={back} />
              <button
                type="submit"
                disabled={busy}
                className={buttonVariants({ variant: 'link' })}
              >
                {busy ? copy.deleting : copy.nothing}
              </button>
            </>
          )}
        </PostForm>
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
