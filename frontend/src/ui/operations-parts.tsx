import { operationsActionSubmit } from '#/content/operations-mutations'
import type { ReactNode } from 'react'
import { ValidatedForm } from './post-form'
import { OPERATIONS } from './evaluation-report'
import { Alert, Disclosure, Section, Submit } from './person-parts'

// The form every Operações action posts: `/operacoes/acao`, with the
// action in `acao`. The Operações screens take the alert, the fold, the
// section and the submit button of the Dono screens from here, with the rest of their
// parts, which keeps person-parts under fallow's coupling threshold (its
// fan-in at most the project's p95), as person-parts does for ds/status.

export { Alert, Disclosure, Section, Submit }

export function ActionPost({
  action,
  className,
  submitClassName,
  primary = false,
  label,
  children,
}: {
  action: 'avaliar' | 'repetir' | 'enviar'
  className?: string
  submitClassName?: string
  /** The page's orange button (the push's retry while pushes fail). */
  primary?: boolean
  /** The button's words, when not the action's own. */
  label?: string
  children?: ReactNode
}) {
  const { evaluation, replay, push } = OPERATIONS
  const [run, pending] = {
    avaliar: [evaluation.run, evaluation.running],
    repetir: [replay.run, replay.sending],
    enviar: [push.retry, push.sending],
  }[action]
  return (
    <ValidatedForm
      submit={operationsActionSubmit}
      values={{ acao: action }}
      action="/operacoes/acao"
      className={className}
    >
      {(sending) => (
        <>
          {children}
          <Submit
            variant={primary ? 'primary' : 'option'}
            className={submitClassName}
            disabled={sending}
          >
            {sending ? pending : (label ?? run)}
          </Submit>
        </>
      )}
    </ValidatedForm>
  )
}

/** The technical half of a message, under the plain sentence: the code or
 * the setting an admin looks up, smaller and in ink-2. */
export function Detail({ children }: { children: ReactNode }) {
  return (
    <small className="mt-xs block text-meta wrap-anywhere text-ink-2">
      {children}
    </small>
  )
}
