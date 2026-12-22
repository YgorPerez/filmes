import {
  DEEPL_STATUS,
  HOUSEHOLDS,
  SERVICE_SITES,
} from '@filmes/finder/administration'
import { householdActionPath } from '#/content/session-request'
import { householdActionSubmit } from '#/content/lists'
import type { HouseholdDeeplStatus } from '@filmes/engine'
import { SecretField } from './household-field'
import { ValidatedForm } from './post-form'
import { Submit } from './person-parts'
import { ServiceSiteLink } from './service-site-link'
import { ServiceStatusBadge } from './household-service-status'

// The Casa's DeepL key (#1944): a write-only field, like the debrid key. With
// it, a film with no subtitle in the profile's language gets a translated
// one. The fold around it says since when the key is saved (#2836), and once
// DeepL answers, this says how much of the month it used (#2133).

export function HouseholdDeeplSection({
  household,
  deepl,
}: {
  household: string
  deepl: HouseholdDeeplStatus | null
}) {
  const copy = HOUSEHOLDS.page
  const form = (action: 'deepl' | 'deepl-remover', label: string) => ({
    submit: householdActionSubmit,
    values: { acao: action },
    action: householdActionPath(household),
    label,
  })
  return (
    <>
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        {copy.deeplLead}
      </p>
      <div className="flex flex-col">
        <ServiceSiteLink site={SERVICE_SITES.deepl.signUp} />
        <ServiceSiteLink site={SERVICE_SITES.deepl.key} />
      </div>
      {deepl !== null && (
        <ServiceStatusBadge
          household={household}
          service="deepl"
          copy={DEEPL_STATUS}
        />
      )}
      <ValidatedForm
        {...form('deepl', copy.deeplSave)}
        className="flex flex-col gap-md"
      >
        {(busy) => (
          <>
            <SecretField
              label={copy.deeplKey}
              busy={busy}
              name="chave"
              maxLength={200}
              placeholder={copy.debridKeyHint}
            />
            <Submit disabled={busy}>
              {busy ? copy.debridSaving : copy.deeplSave}
            </Submit>
          </>
        )}
      </ValidatedForm>
      {deepl !== null && (
        <ValidatedForm {...form('deepl-remover', copy.deeplRemove)}>
          {(busy) => (
            <Submit disabled={busy}>
              {busy ? copy.debridRemoving : copy.deeplRemove}
            </Submit>
          )}
        </ValidatedForm>
      )}
    </>
  )
}
