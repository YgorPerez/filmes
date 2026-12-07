import { useId } from 'react'
import type { AccountDeletion } from '@filmes/engine'
import type { AccountDeletionError } from '#/content/account-deletion-form'
import { myTastePath } from '#/content/my-taste-tabs'
import { ACCOUNT_DELETION as COPY } from './account-deletion.copy'
import { longDate } from './dates'
import { buttonVariants } from './kit/button-variants'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { PageHead } from './kit/page-head'
import { Slip } from './kit/slip'
import { Alert } from './kit/status'

// "Excluir minha conta" (#606, research #590): what goes at once, what
// stays for a while (the backups, with the date), what is not ours (Trakt),
// and her handle typed to confirm. A plain POST: the answer logs her out.

const panel = 'flex flex-col gap-sm'
const list = 'flex list-disc flex-col gap-xs pl-xl'

/** The confirmation page; `deletion` null when this server cannot delete
 * a Conta (the git store). */
export function AccountDeletionScreen({
  deletion,
  action,
  error,
}: {
  deletion: AccountDeletion | null
  action: string
  error?: AccountDeletionError
}) {
  const errorId = useId()
  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-2xl px-2xl py-3xl">
      <PageHead title={COPY.title} />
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
          <form method="post" action={action} className="flex flex-col gap-lg">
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
                className={buttonVariants({ variant: 'commit' })}
              >
                {COPY.submit}
              </button>
              <a
                href={myTastePath('conta')}
                className={buttonVariants({ variant: 'option' })}
              >
                {COPY.cancel}
              </a>
            </div>
          </form>
        </>
      )}
    </main>
  )
}

/** Meu gosto's way to the page: the last slip of its Conta, set apart
 * from the rest by a wider space (#926). */
export function DeleteAccountLink({ href }: { href: string }) {
  return (
    <div className="mt-2xl">
      <Slip id="excluir-conta" title={COPY.zone} lead={COPY.linkLead}>
        <a
          href={href}
          className={`${buttonVariants({ variant: 'option' })} self-start`}
        >
          {COPY.link}
        </a>
      </Slip>
    </div>
  )
}
