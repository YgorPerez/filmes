import { useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import {
  episodeLabel,
  seriesLabel,
  seasonLabel,
  type HistorySeries,
} from './social-views'

export function EpisodeHistory({
  series,
  remove,
  openTitle,
}: {
  series: readonly HistorySeries[]
  remove: (episode: string) => Promise<void>
  openTitle?: (id: string) => void
}) {
  const [show, setShow] = useState<string>()
  const [season, setSeason] = useState<number | null>()
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle')
  async function correct(episode: string) {
    if (status === 'busy') return
    setStatus('busy')
    try {
      await remove(episode)
      setStatus('idle')
    } catch {
      setStatus('failed')
    }
  }
  if (!series.length) return null
  return (
    <>
      <Text className={body}>Séries · Só você vê os episódios</Text>
      {status === 'failed' && (
        <Text className={body}>
          Não foi possível desmarcar. Confira a fonte ou tente de novo.
        </Text>
      )}
      {series.map((item) => (
        <View key={item.show} className="gap-2">
          <Choice
            selected={show === item.show}
            onPress={() => {
              setShow(show === item.show ? undefined : item.show)
              setSeason(undefined)
            }}
          >
            <Text className={label}>{seriesLabel(item)}</Text>
          </Choice>
          {show === item.show && openTitle && (
            <Choice onPress={() => openTitle(item.show)}>
              <Text className={label}>Abrir a página da série</Text>
            </Choice>
          )}
          {show === item.show &&
            item.seasons.map((group) => (
              <View key={group.season} className="gap-2 pl-3">
                <Choice
                  selected={season === group.season}
                  onPress={() =>
                    setSeason(
                      season === group.season ? undefined : group.season,
                    )
                  }
                >
                  <Text className={label}>{seasonLabel(group)}</Text>
                </Choice>
                {season === group.season &&
                  group.episodes.map((mark) => (
                    <View
                      key={mark.episode}
                      className="gap-2 rounded-md bg-sunken p-3"
                    >
                      <Text className={body}>{episodeLabel(mark)}</Text>
                      {mark.editable && (
                        <Choice onPress={() => void correct(mark.episode)}>
                          <Text className={label}>
                            Desmarcar {mark.code ?? mark.title}
                          </Text>
                        </Choice>
                      )}
                    </View>
                  ))}
              </View>
            ))}
        </View>
      ))}
    </>
  )
}
