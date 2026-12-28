// The TVs a title may go to (#4937), over the app's pages: the list, Google's
// code, a question or a wait.
import { View } from 'react-native'
import { Choice, label } from './access'
import type { SendTitleStep } from './send-title'
import { TV_GUIDE } from './tv-guide'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from './ui/alert-dialog'
import { Text } from './ui/text'
import { GoogleCode } from './whole-tv-view'

type Picks = {
  pick: (tv: { id?: string; service?: string }) => void
  guide: () => void
  code: (code: string) => void
  answer: (index: number) => void
}

function titleOf(step: SendTitleStep) {
  if (step.step === 'list') return 'Assistir na TV'
  if (step.step === 'ask' || step.step === 'code') return step.title
  return step.words
}

function List({
  step: { choices, note },
  pick,
  guide,
}: Pick<Picks, 'pick' | 'guide'> & {
  step: Extract<SendTitleStep, { step: 'list' }>
}) {
  return (
    <>
      {choices.map((choice) => (
        <Choice
          key={choice.label}
          onPress={() => {
            if (choice.route === 'finder') pick({ id: choice.id })
            else if (choice.route === 'closed')
              pick({ service: choice.service })
            else guide()
          }}
        >
          <Text className={label}>
            {choice.route === 'guide' ? TV_GUIDE.open : choice.label}
          </Text>
        </Choice>
      ))}
      {note && (
        <Text accessibilityLiveRegion="polite" className="text-fg-2">
          {note}
        </Text>
      )}
    </>
  )
}

export function SendTitleView({
  step,
  close,
  ...picks
}: Picks & { step: SendTitleStep; close: () => void }) {
  return (
    <AlertDialog open onOpenChange={(open) => open || close()}>
      <AlertDialogContent side="bottom" className="gap-3 p-5">
        <AlertDialogTitle accessibilityLiveRegion="polite">
          {titleOf(step)}
        </AlertDialogTitle>
        {step.step === 'list' && <List step={step} {...picks} />}
        {step.step === 'code' && (
          <View className="gap-2">
            <GoogleCode
              words={step.text}
              wrong={step.wrong}
              busy={false}
              send={picks.code}
            />
          </View>
        )}
        {step.step === 'ask' && (
          <>
            {step.text && (
              <AlertDialogDescription>{step.text}</AlertDialogDescription>
            )}
            {step.answers.map((text, index) => (
              <Choice key={text} onPress={() => picks.answer(index)}>
                <Text className={label}>{text}</Text>
              </Choice>
            ))}
          </>
        )}
        <Choice quiet preferred onPress={close}>
          <Text className={label + ' text-center'}>
            {step.step === 'refused' ? 'Fechar' : 'Cancelar'}
          </Text>
        </Choice>
      </AlertDialogContent>
    </AlertDialog>
  )
}
