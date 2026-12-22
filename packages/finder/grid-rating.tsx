import { Skeleton } from './ui/skeleton'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import type { finderClient, Profile } from './client'
import type { Film } from './screens'
import type { SeenMark } from './title-card'
import { RatingScale } from './title-sections'

/** Seen, with no Nota and no date (#2841), as the site's Dar notas. */
const NO_RATING = 'Vi sem nota'

const wordsOf = (mark: SeenMark) => (mark === 'seen' ? NO_RATING : mark + '/10')

/** Keep the shelf mounted under the dialog, including the remote's focus. */
export function GridRating({
  profile,
  film,
  client,
  close,
}: {
  profile: Profile
  film: Film
  client: Pick<
    ReturnType<typeof finderClient>,
    'title' | 'rateTitle' | 'seenTitle'
  >
  close: (mark?: SeenMark) => void
}) {
  const [status, change] = useState<'loading' | 'failed' | 'ready' | 'saving'>(
    'loading',
  )
  const [rating, setRating] = useState<number>()
  const [seen, setSeen] = useState(false)
  const [failed, setFailed] = useState<SeenMark>()
  const saving = useRef(false)
  const read = useCallback(() => {
    void client.title(profile.person, film.id).then(
      (page) => {
        if (!page.you) return change('failed')
        setRating(page.you.rating)
        setSeen(!!page.you.watched)
        change('ready')
      },
      () => change('failed'),
    )
  }, [client, profile.person, film.id])
  useEffect(read, [read])

  async function save(value: SeenMark) {
    if (saving.current) return
    saving.current = true
    change('saving')
    try {
      const { person } = profile
      const { page } =
        value === 'seen'
          ? await client.seenTitle(person, film.id)
          : await client.rateTitle(person, film.id, value)
      const { you } = page
      if (value === 'seen' ? you?.watched : you?.rating === value)
        return close(value)
    } catch {
      // A lost reply leaves the write unconfirmed. Retry the same one.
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
                  <Skeleton className="h-5 w-32 bg-raised" />
                  <View className="flex-row flex-wrap gap-2">
                    {Array.from({ length: 10 }, (_, i) => (
                      <Skeleton key={i} className="h-12 w-12 bg-raised" />
                    ))}
                  </View>
                  <Skeleton className="h-5 w-full bg-raised" />
                </View>
              )}
              {status === 'saving' && <Text className={label}>Salvando…</Text>}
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
                      <Text className={label}>Não foi possível confirmar.</Text>
                      <Choice preferred onPress={() => void save(failed)}>
                        <Text className={label}>
                          Tentar salvar {wordsOf(failed)} novamente
                        </Text>
                      </Choice>
                    </>
                  )}
                  <RatingScale
                    rating={rating}
                    focus={failed === undefined}
                    choose={(value) => void save(value)}
                  />
                  {rating == null && (
                    <Choice
                      selected={seen}
                      onPress={() => (seen ? close('seen') : void save('seen'))}
                    >
                      <Text className={seen ? link : label}>{NO_RATING}</Text>
                    </Choice>
                  )}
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
