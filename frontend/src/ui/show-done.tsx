import type { ReactNode } from 'react'
import type { ShowDone } from '#/content/person-action'
import { householdShowsSubmit } from '#/content/lists'
import { showActionSubmit } from '#/content/show-action'
import { Alert, Notice } from './ds/notice'
import { ValidatedForm } from './post-form'
import { sessionLook } from './session-actions'
import { ShadcnButton } from './shadcn/button'
import type { ShowFormTarget } from './show-form'
import { SHOW_PROGRESS } from './show-progress'

/** The form that takes back what the last marking did: in the notice, and
 * in the sheet of the episode she marked up to (#2977). */
export function UndoMarked({
  done,
  target,
  children,
}: {
  done: Extract<ShowDone, { kind: 'marked' }>
  target: ShowFormTarget
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm
      submit={target.household ? householdShowsSubmit : showActionSubmit}
      values={{
        ...target.fields,
        serie: done.show,
        acao: 'desfazer',
        episodio: done.episodes,
        ...(done.receipt && { operacao: done.receipt }),
      }}
      action={target.action}
    >
      {children}
    </ValidatedForm>
  )
}

/** What the last form did, with the undo of a marking. The title page
 * (#529) says it too. */
export function ShowDoneStatus({
  done,
  title,
  target,
}: {
  done: ShowDone
  title: string
  target: ShowFormTarget
}) {
  if (done.kind === 'refused')
    return <Alert>{SHOW_PROGRESS.refused(title)}</Alert>
  return (
    // A success, so the ds Notice `ok` with its check, not a grey box (#1366).
    <Notice tone="ok" as="div">
      <div className="flex flex-wrap items-center gap-x-2">
        <span>
          {done.kind === 'marked'
            ? SHOW_PROGRESS.marked(title, done.episodes.length)
            : SHOW_PROGRESS[done.kind](title)}
        </span>
        {done.kind === 'marked' && done.episodes.length > 0 && (
          <UndoMarked done={done} target={target}>
            {(busy) => (
              <ShadcnButton
                type="submit"
                disabled={busy}
                aria-label={SHOW_PROGRESS.undoLabel(title)}
                {...sessionLook('link', '-ml-2')}
              >
                {SHOW_PROGRESS.undo}
              </ShadcnButton>
            )}
          </UndoMarked>
        )}
      </div>
    </Notice>
  )
}
