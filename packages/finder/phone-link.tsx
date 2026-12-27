// A public destination on the phone. The TV never lends its Casa grant to the browser.
import { useCallback, useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { FinderDevice } from './device'
import { Image } from './image'
import { Failed, useRead } from './social-parts'
import { Dialog, DialogContent } from './ui/dialog'
import { Skeleton } from './ui/skeleton'
import { PageFrameContext } from './use-landing'

export function PhoneLink({
  path,
  title,
  detail,
  children,
  action,
}: {
  path: string
  title: string
  detail: string
  children: ReactNode
  action: string
}) {
  const [open, show] = useState(false)
  return (
    <>
      <Choice card accessibilityLabel={action} onPress={() => show(true)}>
        {children}
      </Choice>
      {open && (
        <Dialog open onOpenChange={show}>
          <DialogContent className="bg-raised">
            <PageFrameContext value={null}>
              <View className="items-center gap-3 p-4">
                <Text
                  numberOfLines={2}
                  className="text-center text-title-m text-fg"
                >
                  {title}
                </Text>
                <PhoneCode key={path} path={path} />
                <Text className="text-center text-body-m text-fg-2">
                  {detail}
                </Text>
                <Choice preferred onPress={() => show(false)}>
                  <Text className={label}>Voltar</Text>
                </Choice>
              </View>
            </PageFrameContext>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

function PhoneCode({ path }: { path: string }) {
  const read = useCallback(async () => {
    const response = await FinderDevice.call(
      'site-qr',
      JSON.stringify({ path }),
    )
    return JSON.parse(response) as { qr: string }
  }, [path])
  const { value, again } = useRead(read)
  if (value === 'busy')
    return (
      <Skeleton
        className="size-48"
        accessible
        accessibilityLabel="Preparando QR"
        accessibilityState={{ busy: true }}
      />
    )
  if (typeof value === 'string')
    return (
      <>
        <Failed>Não foi possível preparar o QR.</Failed>
        <Choice onPress={again}>
          <Text className={label}>Tentar de novo</Text>
        </Choice>
      </>
    )
  return (
    <Image
      accessible
      source={{ uri: value.qr }}
      accessibilityLabel="QR para abrir no celular"
      className="size-48"
    />
  )
}
