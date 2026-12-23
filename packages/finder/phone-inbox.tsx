import { useState, useEffect } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { heading, body } from './cinema'
import type { downloadReceiver, Incoming, Download } from './client'
export function PhoneInbox({
  receiver,
  household,
  person,
  name,
  open,
  films,
  unanswered,
}: {
  receiver: ReturnType<typeof downloadReceiver>
  household: string
  person: string
  name: string
  open?: () => void
  films?: Download[]
  /** Whether the server could not be reached, each time it is asked. */
  unanswered?: (offline: boolean) => void
}) {
  const [items, setItems] = useState<Incoming[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = true
    function read() {
      void receiver
        .read(household, person, films, () => current)
        .then(
          (result) => {
            if (!current) return
            setItems(result)
            unanswered?.(false)
          },
          (error: unknown) => {
            if (!current) return
            setItems([])
            unanswered?.(
              error instanceof Object &&
                'code' in error &&
                error.code === 'offline',
            )
          },
        )
    }
    read()
    const timer = setInterval(read, 15000)
    return () => {
      current = false
      clearInterval(timer)
      unanswered?.(false)
    }
  }, [household, person, films, receiver, unanswered])
  async function accept(item: Incoming, cancel = false) {
    try {
      await receiver.accept(household, { person, name }, item, cancel)
      setItems((previous) =>
        previous.filter((entry) => entry.operation !== item.operation),
      )
      if (!cancel) open?.()
    } catch {
      setFailed(true)
    }
  }
  if (!open || !items.length) return null
  return (
    <View>
      <Text className={heading}>Pedidos para {name}</Text>
      {failed && (
        <Text className={body}>Confira a conexão e tente de novo.</Text>
      )}
      {items.map((item) => (
        <View key={item.operation}>
          <Choice onPress={() => void accept(item)}>
            <Text className={label}>Baixar {item.title}</Text>
          </Choice>
          <Choice quiet onPress={() => void accept(item, true)}>
            <Text className={label}>Cancelar pedido</Text>
          </Choice>
        </View>
      ))}
    </View>
  )
}
