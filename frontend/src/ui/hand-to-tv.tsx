// What stands over the film or its page while a TV takes a title (#3768):
// a question, a wait, or why it does not play there.
import { lazy, Suspense } from 'react'
import { Button } from './ds/button'
import type { Shown } from './handing'

const ModalDialog = lazy(() => import('./ds/modal-dialog'))

const ROLES = { wait: 'status', ask: undefined, refused: 'alert' } as const

/** Over the picture, the film stopped under it, or over a title's page. */
export function HandDialog({
  shown,
  answer,
  cancel,
}: {
  shown: Shown
  answer: (id: number) => void
  cancel: () => void
}) {
  const title = shown.step === 'ask' ? shown.title : shown.words
  return (
    <Suspense>
      <ModalDialog open onClose={cancel} look="question" label={title}>
        <div className="grid gap-3">
          <p
            className="font-ui text-title-m text-balance"
            role={ROLES[shown.step]}
          >
            {title}
          </p>
          {shown.step === 'ask' && shown.text && (
            <p className="text-body-m text-fg-2">{shown.text}</p>
          )}
          {shown.step === 'ask' &&
            shown.answers.map(({ id, text }) => (
              <Button key={id} onClick={() => answer(id)}>
                {text}
              </Button>
            ))}
          <Button variant="secondary" onClick={cancel}>
            {shown.step === 'refused' ? 'Fechar' : 'Cancelar'}
          </Button>
        </div>
      </ModalDialog>
    </Suspense>
  )
}
