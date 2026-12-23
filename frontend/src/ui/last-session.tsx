import { useHydrated, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import type {
  HomeAttendee,
  HomeSession,
  HomeSessions,
} from '@filmes/finder/home-sessions'
import { LAST_SESSION } from '@filmes/finder/home-sessions'
import {
  feedbackPath,
  PENDING_FEEDBACK_PATH,
  sessionPath,
} from '#/content/paths'
import { repeatSession } from '#/content/sessions'
import { AppLink, BusyLabel, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { Stars } from './ds/stars'
import { RowCover } from './row-cover'

/** Who was there and, once told, what she gave: "Você ★ 3". */
function Attendee({ person }: { person: HomeAttendee }) {
  const level = LAST_SESSION.level(person)
  return (
    <li className="flex items-baseline gap-1">
      {person.name}
      {person.rating !== undefined && <Stars rating={person.rating} />}
      {person.rating === undefined && level && (
        <span className="text-fg-2">{level}</span>
      )}
    </li>
  )
}

/** Refazer, in one tap: asks, then goes to the Sessão it opened. By hand,
 * for the shared forms come with the Friends screen's code. */
function Repeat({ id, label }: { id: string; label: string }) {
  const router = useRouter()
  const hydrated = useHydrated()
  const [asking, setAsking] = useState<'busy' | 'failed'>()
  const repeat = async () => {
    setAsking('busy')
    const { to } = await repeatSession({ data: id })
    if (!to) return setAsking('failed')
    // The pages kept from before do not have the new Sessão.
    router.clearCache()
    void router.options.context.queryClient.invalidateQueries({
      refetchType: 'none',
    })
    await router.navigate({ href: to })
  }
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        disabled={!hydrated || asking === 'busy'}
        onClick={() => void repeat().catch(() => setAsking('failed'))}
        aria-label={label}
      >
        <BusyLabel
          busy={asking === 'busy'}
          label={LAST_SESSION.again}
          pending={LAST_SESSION.asking}
        />
      </Button>
      {asking === 'failed' && (
        <p role="alert" className="text-body-m text-fg">
          {LAST_SESSION.failed}
        </p>
      )}
    </div>
  )
}

/** Ver, Refazer and, while it is missing, Contar como foi. */
function Actions({ last, today }: { last: HomeSession; today: string | null }) {
  const secondary = buttonClass({ variant: 'secondary' })
  const label = (action: string) => LAST_SESSION.label(action, last, today)
  return (
    <div className="flex flex-wrap items-start gap-2">
      <AppLink
        href={sessionPath(last.id)}
        aria-label={label(LAST_SESSION.see)}
        className={secondary}
      >
        {LAST_SESSION.see}
      </AppLink>
      {!last.single && (
        <Repeat id={last.id} label={label(LAST_SESSION.again)} />
      )}
      {last.state === 'to-tell' && (
        <AppLink href={feedbackPath(last.id)} className={secondary}>
          {LAST_SESSION.tell}
        </AppLink>
      )}
    </div>
  )
}

/** The last Sessão, the one card at the end of Início (#2944): what they saw,
 * who was there with their stars, then Ver, Refazer and, while it is missing,
 * Contar como foi. The others still to tell are a line under it. */
export function LastSession({ sessions }: { sessions: HomeSessions }) {
  const { last, today } = sessions
  if (!last) return null
  const waiting = LAST_SESSION.waiting(sessions)
  return (
    <section
      aria-labelledby="ultima-sessao"
      className="flex flex-col gap-group"
    >
      <h2 id="ultima-sessao" className="text-title-m">
        {LAST_SESSION.title}
      </h2>
      <div className="rounded-md border border-line bg-raised">
        <div className="flex flex-col gap-4 p-4 min-[900px]:flex-row min-[900px]:items-center">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            {last.film && <RowCover src={last.film.poster} large />}
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="text-title-s text-pretty">
                {LAST_SESSION.headline(last)}
              </h3>
              <p className="text-caption text-fg-2">
                {LAST_SESSION.when(last, today)}
              </p>
              <ul
                aria-label={LAST_SESSION.people}
                className="flex flex-wrap gap-x-4 gap-y-1 text-body-m"
              >
                {last.people.map((person) => (
                  <Attendee key={person.person} person={person} />
                ))}
              </ul>
            </div>
          </div>
          <Actions last={last} today={today} />
        </div>
        {waiting && (
          <AppLink
            href={PENDING_FEEDBACK_PATH}
            className="flex min-h-11 items-center justify-between gap-3 border-t border-line px-4 text-control-s text-fg no-underline hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
          >
            {waiting}
            <Icon
              name="chevronRight"
              size={20}
              className="shrink-0 text-fg-2"
            />
          </AppLink>
        )}
      </div>
    </section>
  )
}
