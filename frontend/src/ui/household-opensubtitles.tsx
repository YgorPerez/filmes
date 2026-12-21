// The Casa's OpenSubtitles.com account (#1956): a Dono links it, and the
// subtitles the Casa downloads from OpenSubtitles.com count against its
// quota; without it, they come from the other sources (#2653). The password is write-only: the
// page only says which account and since when.
import { useEffect, useRef, type ReactNode } from 'react'
import { householdActionSubmit } from '#/content/lists'
import { householdActionPath } from '#/content/session-request'
import type { HouseholdPage } from '#/platform/households'
import { OPEN_SUBTITLES, SERVICE_SITES } from '@filmes/finder/administration'
import { FIELD } from './ds/button-class'
import { shortDate } from './dates'
import { ServiceStatusBadge } from './household-service-status'
import { Submit } from './person-parts'
import { ValidatedForm } from './post-form'
import { ServiceSiteLink } from './service-site-link'

function Form({
  household,
  action,
  label,
  children,
}: {
  household: string
  action: 'opensubtitles' | 'opensubtitles-remover'
  label: string
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm
      submit={householdActionSubmit}
      values={{ acao: action }}
      action={householdActionPath(household)}
      label={label}
      className="flex flex-col gap-md"
    >
      {(busy) => <>{children(busy)}</>}
    </ValidatedForm>
  )
}

function LoginFields({ busy }: { busy: boolean }) {
  const copy = OPEN_SUBTITLES
  // The password is write-only: once a post ends, the field forgets it.
  const password = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!busy && password.current) password.current.value = ''
  }, [busy])
  return (
    <>
      <label className="flex flex-col gap-xs text-meta text-ink-2">
        <span>{copy.username}</span>
        <input
          className={FIELD}
          name="usuario"
          required
          maxLength={256}
          autoComplete="off"
        />
      </label>
      <label className="flex flex-col gap-xs text-meta text-ink-2">
        <span>{copy.password}</span>
        <input
          ref={password}
          className={FIELD}
          type="password"
          name="senha"
          required
          maxLength={256}
          autoComplete="new-password"
          placeholder={copy.passwordHint}
        />
      </label>
      <Submit disabled={busy}>{busy ? copy.linking : copy.link}</Submit>
    </>
  )
}

export function HouseholdOpenSubtitlesSection({
  household,
  account,
}: {
  household: string
  account: HouseholdPage['openSubtitles']
}) {
  const copy = OPEN_SUBTITLES
  return (
    <section
      aria-labelledby="opensubtitles"
      className="flex flex-col gap-lg rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id="opensubtitles" className="font-display text-title">
        {copy.title}
      </h2>
      <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
        {copy.lead}
      </p>
      <ServiceSiteLink site={SERVICE_SITES.openSubtitles} />
      {account !== null && (
        <p className="text-meta text-ink-2">
          {copy.linked(account.username, shortDate(account.configuredOn))}
        </p>
      )}
      {account !== null && (
        <ServiceStatusBadge
          household={household}
          service="opensubtitles"
          copy={copy}
        />
      )}
      <Form household={household} action="opensubtitles" label={copy.link}>
        {(busy) => <LoginFields busy={busy} />}
      </Form>
      {account !== null && (
        <Form
          household={household}
          action="opensubtitles-remover"
          label={copy.unlink}
        >
          {(busy) => (
            <Submit disabled={busy}>
              {busy ? copy.unlinking : copy.unlink}
            </Submit>
          )}
        </Form>
      )}
    </section>
  )
}
