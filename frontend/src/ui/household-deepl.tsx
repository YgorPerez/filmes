import { useEffect, useRef } from 'react'
import {
  DEEPL_STATUS,
  HOUSEHOLDS,
  SERVICE_SITES,
} from '@filmes/finder/administration'
import { householdActionPath } from '#/content/session-request'
import { householdActionSubmit } from '#/content/lists'
import type { HouseholdDeeplStatus } from '@filmes/engine'
import { FIELD } from './ds/button-class'
import { ValidatedForm } from './post-form'
import { Submit } from './person-parts'
import { shortDate } from './dates'
import { ServiceSiteLink } from './service-site-link'
import { ServiceStatusBadge } from './household-service-status'

// The Casa's DeepL key (#1944): a write-only field, like the debrid key. With
// it, a film with no subtitle in the profile's language gets a translated
// one; the page says since when the key is saved and, once DeepL answers,
// how much of the month it used (#2133).

function KeyField({ busy }: { busy: boolean }) {
  const copy = HOUSEHOLDS.page
  // The key is write-only: once a post ends, the field forgets it.
  const key = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!busy && key.current) key.current.value = ''
  }, [busy])
  return (
    <>
      <label className="flex flex-col gap-xs text-meta text-ink-2">
        <span>{copy.deeplKey}</span>
        <input
          ref={key}
          className={FIELD}
          type="password"
          name="chave"
          required
          maxLength={200}
          autoComplete="new-password"
          placeholder={copy.debridKeyHint}
        />
      </label>
      <Submit disabled={busy}>
        {busy ? copy.debridSaving : copy.deeplSave}
      </Submit>
    </>
  )
}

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
    <section
      aria-labelledby="deepl"
      className="flex flex-col gap-lg rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id="deepl" className="font-display text-title">
        {copy.deepl}
      </h2>
      <div className="flex flex-col gap-md">
        <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
          {copy.deeplLead}
        </p>
        <ServiceSiteLink site={SERVICE_SITES.deepl.signUp} />
        <ServiceSiteLink site={SERVICE_SITES.deepl.key} />
        {deepl !== null && (
          <p className="text-meta text-ink-2">
            {copy.deeplConfigured(shortDate(deepl.configuredOn))}
          </p>
        )}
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
          {(busy) => <KeyField busy={busy} />}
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
      </div>
    </section>
  )
}
