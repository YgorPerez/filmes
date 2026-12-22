import { useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { framed, phone, tv } from './story-rooms'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from './ui/alert-dialog'

// A question the screen waits on (#2748), as the downloads' Salvar e
// baixar asks it: React Native Reusables' AlertDialog, a sheet on the
// phone and a panel in the middle of the TV. Back, Cancelar and
// a press on the room behind cancel.

export default { title: 'Screens/AlertDialog', decorators: [framed] }

function Question({ onTv }: { onTv: boolean }) {
  const [open, setOpen] = useState(true)
  const close = () => setOpen(false)
  return (
    <View className="p-4">
      {open && (
        <AlertDialog open onOpenChange={(now) => now || close()}>
          <AlertDialogContent
            side={onTv ? 'center' : 'bottom'}
            className="gap-3 p-5"
          >
            <AlertDialogTitle>Baixar o filme</AlertDialogTitle>
            <AlertDialogDescription>
              Estas escolhas valem para os próximos downloads neste aparelho.
            </AlertDialogDescription>
            <Choice primary preferred onPress={close}>
              <Text className="text-title-s text-on-brand">
                Salvar e baixar
              </Text>
            </Choice>
            <Choice quiet onPress={close}>
              <Text className={label}>Cancelar</Text>
            </Choice>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </View>
  )
}

export const Phone = { ...phone, render: () => <Question onTv={false} /> }

export const TV = { ...tv, render: () => <Question onTv /> }
