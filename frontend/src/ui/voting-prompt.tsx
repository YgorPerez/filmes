import { sharedVoting } from '@filmes/finder/session-view'
import { buttonVariants } from './session-actions'

export default function VotingPrompt({
  question,
  close,
  act,
}: {
  question?: string
  close: () => void
  act: () => void
}) {
  const actions = question
    ? ([[sharedVoting.continueVoting], [sharedVoting.passAnyway, act]] as const)
    : ([
        [sharedVoting.refresh, act],
        ['Ver o Cartaz', close],
      ] as const)
  return (
    <dialog
      ref={show}
      aria-label={question ?? 'Falha na votação'}
      onCancel={(event) =>
        question ? event.stopPropagation() : event.preventDefault()
      }
      onClose={question ? close : undefined}
      onKeyDown={(event) => event.stopPropagation()}
      data-theme="dark"
      className="fixed inset-0 m-auto w-[min(90vw,24rem)] rounded-md border border-line bg-raised p-lg text-center text-fg backdrop:bg-black/50"
    >
      {question ? (
        <h2 className="mb-md text-title-s">{question}</h2>
      ) : (
        <p role="alert" className="mb-md text-body">
          {sharedVoting.failure}
        </p>
      )}
      <div className="flex flex-col gap-sm">
        {actions.map(([label, action], index) => (
          <button
            key={label}
            type="button"
            className={buttonVariants({
              variant: index ? 'link' : 'option',
              className: 'justify-center',
            })}
            onClick={(event) => {
              if (question) event.currentTarget.closest('dialog')?.close()
              action?.()
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </dialog>
  )
}

function show(dialog: HTMLDialogElement | null) {
  if (dialog && !dialog.open) dialog.showModal()
}
