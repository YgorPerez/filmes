import { useCallback, useEffect, useRef, useState } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import type { finderClient, Profile } from './client'
import type { Film } from './screens'
import { RatingScale } from './title-sections'

/** Keep the shelf mounted under the dialog, including the remote's focus. */
export function GridRating({
  profile,
  film,
  client,
  close,
}: {
  profile: Profile
  film: Film
  client: ReturnType<typeof finderClient>
  close: (rating?: number) => void
}) {
  const [status, change] = useState<'loading' | 'failed' | 'ready' | 'saving'>(
    'loading',
  )
  const [rating, setRating] = useState<number>()
  const [failed, setFailed] = useState<number>()
  const saving = useRef(false)
  const read = useCallback(() => {
    void client.title(profile.person, film.id).then(
      (page) => {
        if (!page.you) return change('failed')
        setRating(page.you.rating)
        change('ready')
      },
      () => change('failed'),
    )
  }, [client, profile.person, film.id])
  useEffect(read, [read])

  async function save(value: number) {
    if (saving.current) return
    saving.current = true
    change('saving')
    try {
      const { page } = await client.rateTitle(profile.person, film.id, value)
      if (page.you?.rating === value) return close(value)
    } catch {
      // A lost reply leaves the write unconfirmed. Retry the same Nota.
    }
    saving.current = false
    setFailed(value)
    change('ready')
  }
  function cancel() {
    if (!saving.current) close()
  }
  return (
    <Modal transparent onRequestClose={cancel}>
      <View className="flex-1 items-center justify-center bg-scrim p-4">
        <View className="w-full max-w-[620px] rounded-md bg-canvas p-4">
          <ScrollView>
            <View className="gap-3">
              <Text className="text-title-m text-fg">
                {film.title} {film.year && `(${film.year})`}
              </Text>
              <Text className={label}>
                Avaliando como {profile.name}
                {rating != null && ` · ${rating}/10`}
              </Text>
              {status === 'loading' && (
                <View
                  accessibilityLabel="Consultando nota"
                  accessibilityState={{ busy: true }}
                  className="gap-3"
                >
                  <View className="h-5 w-32 rounded-md bg-raised" />
                  <View className="flex-row flex-wrap gap-2">
                    {Array.from({ length: 10 }, (_, i) => (
                      <View
                        key={i}
                        className="h-12 w-12 rounded-md bg-raised"
                      />
                    ))}
                  </View>
                  <View className="h-5 w-full rounded-md bg-raised" />
                </View>
              )}
              {status === 'saving' && (
                <Text className={label}>Salvando nota…</Text>
              )}
              {status === 'failed' && (
                <>
                  <Text className={label}>
                    Não foi possível consultar a nota.
                  </Text>
                  <Choice
                    preferred
                    onPress={() => {
                      change('loading')
                      read()
                    }}
                  >
                    <Text className={label}>Tentar novamente</Text>
                  </Choice>
                </>
              )}
              {status === 'ready' && (
                <>
                  {failed !== undefined && (
                    <>
                      <Text className={label}>
                        Não foi possível confirmar a nota.
                      </Text>
                      <Choice preferred onPress={() => void save(failed)}>
                        <Text className={label}>
                          Tentar salvar {failed}/10 novamente
                        </Text>
                      </Choice>
                    </>
                  )}
                  <RatingScale
                    rating={rating}
                    focus={failed === undefined}
                    choose={(value) => void save(value)}
                  />
                </>
              )}
              {status !== 'saving' && (
                <Choice quiet onPress={cancel}>
                  <Text className={label}>Cancelar</Text>
                </Choice>
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}
