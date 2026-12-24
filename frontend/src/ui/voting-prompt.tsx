import ModalDialog from './ds/modal-dialog'
import { SessionButton } from './session-button'
import { sharedVoting } from '@filmes/finder/session-view'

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
    <ModalDialog
      open
      label={question ?? 'Falha na votação'}
      // Esc, Back and a press outside keep on voting, as the question's
      // first button does. A failure needs an answer to go on, so it waits
      // for one of its two ways out (#2907).
      onClose={() => {
        if (question) close()
      }}
      look="question"
    >
      {question ? (
        <h2 className="mb-2.5 text-title-s">{question}</h2>
      ) : (
        <p role="alert" className="mb-2.5 text-body-m">
          {sharedVoting.failure}
        </p>
      )}
      <div className="flex flex-col gap-2">
        {actions.map(([label, action], index) => (
          <SessionButton
            key={label}
            type="button"
            variant={index ? 'link' : 'option'}
            className="justify-center"
            onClick={() => {
              if (question) close()
              action?.()
            }}
          >
            {label}
          </SessionButton>
        ))}
      </div>
    </ModalDialog>
  )
}
