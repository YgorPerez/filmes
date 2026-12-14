import { deleteAccount } from '#/content/account-deletion'
import { MutationForm, PostAnswers } from '#/ui/post-form'
import { AppLink } from '#/ui/app-link'
import { useId } from 'react'
import type { AccountDeletion } from '@filmes/engine'
import {
  ACCOUNT_DELETION_PAGE,
  type AccountDeletionError,
} from '#/content/account-deletion-address'
import { myTastePath } from '#/content/my-taste-tabs'
import { ACCOUNT_DELETION as COPY } from './account-deletion.copy'
import { longDate } from './dates'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { Screen } from './ds/screen'
import { YOU_BACK } from './tab-landings.copy'
import { Panel } from './ds/panel'
import { Alert } from './ds/status'

// "Excluir minha conta" (#606, research #590): what goes at once, what
// stays for a while (the backups, with the date), what is not ours (Trakt),
// and her handle typed to confirm. Success logs her out.

const panel = 'flex flex-col gap-sm'
const list = 'flex list-disc flex-col gap-xs pl-xl'

// Each wrong confirmation starts over, even when the URL already says
// erro=handle. Wait for navigation to finish before restoring the viewport.
function afterConfirmation(to: string, form: HTMLFormElement) {
  if (to !== `${ACCOUNT_DELETION_PAGE}?erro=handle`) return false
  return () => {
    form.reset()
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
}

/** The confirmation page; `deletion` null when this server cannot delete
 * a Conta (the git store). */
export function AccountDeletionScreen({
  deletion,
  error,
}: {
  deletion: AccountDeletion | null
  error?: AccountDeletionError
}) {
  const errorId = useId()
  return (
    <Screen title={COPY.title} back={YOU_BACK}>
      {deletion === null ? (
        <Alert>{COPY.unavailable}</Alert>
      ) : (
        <>
          <section className={panel}>
            <p className="font-semibold">{COPY.goesNow}</p>
            <ul className={list}>
              {COPY.goes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {deletion.people.length > 0 && (
              <p>{COPY.keptPeople(deletion.people.join(', '))}</p>
            )}
            <p>{COPY.others}</p>
          </section>
          <section className={panel}>
            <p className="font-semibold">{COPY.staysTitle}</p>
            <ul className={list}>
              <li>
                <strong>{COPY.backupsLabel}</strong>
                {COPY.backups(longDate(deletion.backupsUntil))}
              </li>
              <li>
                <strong>{COPY.externalLabel}</strong>
                {COPY.external}
              </li>
            </ul>
          </section>
          <section className={panel}>
            <p className="font-semibold">{COPY.notOursTitle}</p>
            <ul className={list}>
              <li>{COPY.trakt}</li>
            </ul>
            <p>{COPY.again}</p>
          </section>
          <PostAnswers onAnswer={afterConfirmation}>
            <MutationForm
              submit={(_, form) => {
                const confirm = form.get('confirmar')
                return deleteAccount({
                  data: { confirm: typeof confirm === 'string' ? confirm : '' },
                })
              }}
              className="flex flex-col gap-lg"
            >
              <FieldLabel
                label={COPY.confirm(deletion.handle)}
                error={
                  error === undefined
                    ? undefined
                    : { id: errorId, text: COPY.errors[error] }
                }
              >
                <input
                  name="confirmar"
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className={FIELD}
                  aria-invalid={error === 'handle'}
                  aria-describedby={error === undefined ? undefined : errorId}
                />
              </FieldLabel>
              <div className="flex flex-wrap gap-sm">
                <button
                  type="submit"
                  className={buttonClass({ variant: 'danger' })}
                >
                  <Icon name="trash" size={20} />
                  {COPY.submit}
                </button>
                <AppLink
                  href={myTastePath('conta')}
                  className={buttonClass({ variant: 'secondary' })}
                >
                  {COPY.cancel}
                </AppLink>
              </div>
            </MutationForm>
          </PostAnswers>
        </>
      )}
    </Screen>
  )
}

/** Meu gosto's way to the page: the last slip of its Conta, set apart
 * from the rest by a wider space (#926). */
export function DeleteAccountLink({ href }: { href: string }) {
  return (
    <div className="mt-2xl">
      <Panel id="excluir-conta" title={COPY.zone} lead={COPY.linkLead}>
        <AppLink
          href={href}
          className={buttonClass({
            variant: 'danger',
            className: 'self-start',
          })}
        >
          <Icon name="trash" size={20} />
          {COPY.link}
        </AppLink>
      </Panel>
    </div>
  )
}
