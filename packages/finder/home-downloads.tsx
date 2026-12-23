// Início's way to Downloads on the phone (#2955): only while a title
// downloads, or while there is no connection and what is here still plays.
import { useEffect, useState } from 'react'
import { DeviceEventEmitter, View } from 'react-native'
import { downloading, type Download, type DownloadEvent } from './client'
import { ListRow } from './page-parts'

export function HomeDownloads({
  person,
  offline,
  library,
  open,
}: {
  person: string
  offline: boolean
  library: (person: string) => Promise<Download[]>
  open: () => void
}) {
  const [active, setActive] = useState<readonly string[]>([])
  useEffect(() => {
    let current = true
    const hear = (event: DownloadEvent) =>
      setActive((before) => downloading(before, event))
    const listener = DeviceEventEmitter.addListener(
      'FinderDownload',
      (data: string) => hear(JSON.parse(data) as DownloadEvent),
    )
    // What was on its way before she got here; the rest comes as events.
    void library(person).then(
      (films) => {
        if (current) hear({ person, films })
      },
      () => undefined,
    )
    return () => {
      current = false
      listener.remove()
    }
  }, [person, library])
  if (!offline && !active.length) return null
  return (
    <View className="self-stretch pt-gutter">
      <ListRow
        title="Downloads"
        aside={offline ? 'Sem conexão' : 'Baixando'}
        onPress={open}
      />
    </View>
  )
}
