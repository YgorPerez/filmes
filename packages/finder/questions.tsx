// The app's questions on the screen (#2871): React Native Reusables'
// AlertDialog, a sheet on the phone and a panel in the middle of the TV.
// The app's root draws `Questions` once, inside its `Palette`; screens call
// `ask` (question.ts).
import { useEffect, useSyncExternalStore } from 'react'
import { Platform, Text } from 'react-native'
import { Choice, dangerLabel, label, primaryLabel } from './access'
import {
  closeQuestion,
  onQuestion,
  openQuestion,
  questionOrigin,
  type Question,
} from './question'
import { landFocus } from './tv-focus'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from './ui/alert-dialog'

/** One question. The TV's remote starts on the safe way out. */
export function QuestionDialog({
  question,
  television,
  close,
}: {
  question: Question
  television: boolean
  close: () => void
}) {
  return (
    <AlertDialog open onOpenChange={(open) => open || close()}>
      <AlertDialogContent
        side={television ? 'center' : 'bottom'}
        className="gap-3 p-5"
      >
        <AlertDialogTitle>{question.title}</AlertDialogTitle>
        {question.text && (
          <AlertDialogDescription>{question.text}</AlertDialogDescription>
        )}
        {question.answers.map(({ text, danger = false, onPress }, index) => {
          const primary = index === 0 && !danger && !question.even
          return (
            <Choice
              key={text}
              primary={primary}
              danger={danger}
              onPress={() => {
                // Closed first: an answer may ask the next question.
                close()
                onPress()
              }}
            >
              <Text
                className={
                  danger ? dangerLabel : primary ? primaryLabel : label
                }
              >
                {text}
              </Text>
            </Choice>
          )
        })}
        <Choice quiet preferred onPress={close}>
          <Text className={label + ' text-center'}>
            {question.cancel ?? 'Cancelar'}
          </Text>
        </Choice>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The question a screen asked, over whatever is on. */
export function Questions() {
  const question = useSyncExternalStore(onQuestion, openQuestion, openQuestion)
  // Android takes a focus request only once the question's window is gone.
  useEffect(() => {
    if (!question) landFocus(Platform.isTV, questionOrigin())
  }, [question])
  if (!question) return null
  return (
    <QuestionDialog
      key={question.title}
      question={question}
      television={Platform.isTV}
      close={closeQuestion}
    />
  )
}
