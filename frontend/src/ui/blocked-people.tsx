import type { BlockedPerson } from '@filmes/engine'
import type { ReactNode } from 'react'
import { MODERATION_ACTION } from '#/content/moderation-form'
import { shortDate } from './dates'
import { buttonVariants } from './kit/button-variants'
import { PostForm } from './kit/post-form'
import { Slip } from './kit/slip'
import { Alert } from './person-parts'
import { MODERATION } from './moderation.copy'

/** Bloqueados, in Meu gosto (#604): whom she blocks, each with
 * Desbloquear; null `people` when the engine could not say. `children`,
 * on top, say what the last Bloquear or Desbloquear did. */
export function BlockedPeople({
  people,
  children,
}: {
  people: readonly BlockedPerson[] | null
  children?: ReactNode
}) {
  const { blocked } = MODERATION
  return (
    <Slip id="bloqueados" title={blocked.title} lead={blocked.lead}>
      {children}
      {people === null ? (
        <Alert>{blocked.unavailable}</Alert>
      ) : people.length === 0 ? (
        <p className="text-ink-2">{blocked.none}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-rule">
          {people.map((person) => (
            <li
              key={person.handle}
              className="flex flex-wrap items-center justify-between gap-sm py-sm"
            >
              <span>
                <span className="font-semibold">{person.name}</span>{' '}
                <span className="text-meta text-ink-2">
                  {blocked.since(shortDate(person.since))}
                </span>
              </span>
              <PostForm action={MODERATION_ACTION}>
                {(busy) => (
                  <>
                    <input type="hidden" name="acao" value="desbloquear" />
                    <input type="hidden" name="perfil" value={person.handle} />
                    <input type="hidden" name="voltar" value="/meu-gosto" />
                    <button
                      type="submit"
                      className={buttonVariants({ variant: 'option' })}
                      aria-label={
                        busy ? undefined : blocked.unblockOf(person.name)
                      }
                      disabled={busy}
                    >
                      {busy ? blocked.sending : blocked.unblock}
                    </button>
                  </>
                )}
              </PostForm>
            </li>
          ))}
        </ul>
      )}
    </Slip>
  )
}
