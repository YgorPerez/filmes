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
}: {
  receiver: ReturnType<typeof downloadReceiver>
  household: string
  person: string
  name: string
  open?: () => void
  films?: Download[]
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
            if (current) setItems(result)
          },
          () => {
            if (current) setItems([])
          },
        )
    }
    read()
    const timer = setInterval(read, 15000)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [household, person, films, receiver])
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
