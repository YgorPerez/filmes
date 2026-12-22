// The Casa's OpenSubtitles.com account (#1956): a Dono links it, and the
// subtitles the Casa downloads from OpenSubtitles.com count against its
// quota; without it, they come from the other sources (#2653). The password is write-only: the
// fold around this only says which account and since when (#2836).
import type { ReactNode } from 'react'
import { householdActionSubmit } from '#/content/lists'
import { householdActionPath } from '#/content/session-request'
import type { HouseholdPage } from '#/platform/households'
import { OPEN_SUBTITLES, SERVICE_SITES } from '@filmes/finder/administration'
import { TextField } from './ds/field'
import { SecretField } from './household-field'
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
  return (
    <>
      <TextField
        label={copy.username}
        name="usuario"
        required
        maxLength={256}
        autoComplete="off"
      />
      <SecretField
        label={copy.password}
        busy={busy}
        name="senha"
        maxLength={256}
        placeholder={copy.passwordHint}
      />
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
    <>
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        {copy.lead}
      </p>
      <ServiceSiteLink site={SERVICE_SITES.openSubtitles} />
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
    </>
  )
}
