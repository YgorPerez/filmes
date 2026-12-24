import { Skeleton } from './ui/skeleton'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import type { finderClient, Profile } from './client'
import type { Film } from './screens'
import type { SeenMark } from './title-card'
import type { TitleActionDone, TitleYou } from './title-page'
import { StarScale } from './star-scale'
import { starsAmount } from './stars'
import { Button } from './ui/button'
import { BarRoom } from './viewport-root'

/** Seen, with no Nota and no date (#2841), as the site's Dar notas. */
const NO_RATING = 'Vi sem nota'
/** Its undoing (#2853), the site's Não vi, and the way back from it. */
const NOT_SEEN = 'Não vi'
const UNDO = 'Desfazer'

/** What she asks of the title: a Nota, Vi sem nota, Não vi or its Desfazer. */
type Wish = SeenMark | 'unsee' | 'undo'

const wordsOf = (wish: Wish) => {
  if (wish === 'seen') return `salvar ${NO_RATING}`
  if (wish === 'unsee') return `marcar ${NOT_SEEN}`
  if (wish === 'undo') return UNDO.toLowerCase()
  return `salvar ${starsAmount(wish)}`
}

type RatingClient = Pick<
  ReturnType<typeof finderClient>,
  'title' | 'rateTitle' | 'seenTitle' | 'unseeTitle'
>

type Close = (mark?: SeenMark | null) => void

function askFor(
  client: RatingClient,
  person: string,
  film: string,
  wish: Wish,
): Promise<TitleActionDone> {
  if (wish === 'seen') return client.seenTitle(person, film)
  if (wish === 'unsee') return client.unseeTitle(person, film)
  if (wish === 'undo') return client.unseeTitle(person, film, true)
  return client.rateTitle(person, film, wish)
}

/** Her Nota as the server has it, and one wish at a time. A Nota and Vi sem
 * nota close the scale; Não vi keeps it open, for its Desfazer. */
function useRating(
  client: RatingClient,
  person: string,
  film: string,
  close: Close,
) {
  const [status, change] = useState<'loading' | 'failed' | 'ready' | 'saving'>(
    'loading',
  )
  const [you, setYou] = useState<TitleYou>()
  const [failed, setFailed] = useState<Wish>()
  const [answer, setAnswer] =
    useState<Pick<TitleActionDone, 'notice' | 'undoMs'>>()
  const saving = useRef(false)
  const read = useCallback(() => {
    void client.title(person, film).then(
      (page) => {
        if (!page.you) return change('failed')
        setYou(page.you)
        change('ready')
      },
      () => change('failed'),
    )
  }, [client, person, film])
  useEffect(read, [read])
  // The Desfazer goes away when the server's hold does.
  useEffect(() => {
    if (!answer?.undoMs) return
    const timer = setTimeout(
      () => setAnswer({ notice: answer.notice }),
      answer.undoMs,
    )
    return () => clearTimeout(timer)
  }, [answer])

  async function ask(wish: Wish) {
    if (saving.current) return
    saving.current = true
    change('saving')
    let missed: Wish | undefined = wish
    try {
      const done = await askFor(client, person, film, wish)
      const now = done.page.you
      if (wish === 'unsee' || wish === 'undo') {
        missed = undefined
        setYou(now)
        setAnswer(done)
      } else if (wish === 'seen' ? now?.watched : now?.rating === wish)
        return close(wish)
    } catch {
      // A lost reply leaves the write unconfirmed. Retry the same one.
    }
    saving.current = false
    setFailed(missed)
    change('ready')
  }
  function cancel() {
    if (saving.current) return
    // Only Não vi and its Desfazer change the card without closing.
    if (!answer) return close()
    close(you?.rating ?? (you?.watched ? 'seen' : null))
  }
  function retry() {
    change('loading')
    read()
  }
  return { status, you, failed, answer, ask, cancel, retry }
}

const Loading = () => (
  <View
    accessibilityLabel="Consultando nota"
    accessibilityState={{ busy: true }}
    className="gap-3"
  >
    <Skeleton className="h-5 w-32 bg-raised" />
    <Skeleton className="h-12 w-full max-w-72 bg-raised" />
    <Skeleton className="h-5 w-full bg-raised" />
  </View>
)

/** What the last wish came to: why to ask again, or what Não vi did, with
 * its Desfazer while it lasts. */
function Outcome({
  failed,
  answer,
  ask,
}: Pick<ReturnType<typeof useRating>, 'failed' | 'answer' | 'ask'>) {
  if (failed !== undefined)
    return (
      <>
        <Text className={label}>Não foi possível confirmar.</Text>
        <Choice preferred onPress={() => void ask(failed)}>
          <Text className={label}>Tentar {wordsOf(failed)} novamente</Text>
        </Choice>
      </>
    )
  if (!answer) return null
  return (
    <>
      <Text accessibilityLiveRegion="polite" className={label}>
        {answer.notice}
      </Text>
      {!!answer.undoMs && (
        <Choice preferred onPress={() => void ask('undo')}>
          <Text className={label}>{UNDO}</Text>
        </Choice>
      )}
    </>
  )
}

/** Vi sem nota and, once she said it, Não vi; a Já visto an import or a
 * Sessão gave says where it came from instead. */
function SeenChoices({
  you,
  ask,
  close,
}: {
  you?: TitleYou
  ask: (wish: Wish) => Promise<void>
  close: Close
}) {
  if (you?.rating != null) return null
  const seen = !!you?.watched
  return (
    <>
      <Choice
        selected={seen}
        onPress={() => (seen ? close('seen') : void ask('seen'))}
      >
        <Text className={label}>{(seen ? '✓ ' : '') + NO_RATING}</Text>
      </Choice>
      {seen &&
        (you?.seenElsewhere ? (
          <Text className="text-body-m text-fg-2">{you.seenElsewhere}</Text>
        ) : (
          <Choice onPress={() => void ask('unsee')}>
            <Text className={label}>{NOT_SEEN}</Text>
          </Choice>
        ))}
    </>
  )
}

/** Keep the shelf mounted under the dialog, including the remote's focus. */
export function GridRating({
  profile,
  film,
  client,
  close,
}: {
  profile: Profile
  film: Film
  client: RatingClient
  /** With her new mark, `null` once she has not seen it, or nothing. */
  close: Close
}) {
  const { status, you, failed, answer, ask, cancel, retry } = useRating(
    client,
    profile.person,
    film.id,
    close,
  )
  const rating = you?.rating
  return (
    <Modal transparent onRequestClose={cancel}>
      <BarRoom className="bg-scrim">
        <View className="flex-1 items-center justify-center p-4">
          <View className="w-full max-w-[620px] rounded-md bg-canvas p-4">
            <ScrollView
              className="m-[-3px]"
              contentContainerClassName="p-[3px]"
            >
              <View className="gap-3">
                <Text className="text-title-m text-fg">
                  {film.title} {film.year && `(${film.year})`}
                </Text>
                <Text className={label}>Avaliando como {profile.name}</Text>
                {status === 'loading' && <Loading />}
                {status === 'saving' && (
                  <Text className={label}>Salvando…</Text>
                )}
                {status === 'failed' && (
                  <>
                    <Text className={label}>
                      Não foi possível consultar a nota.
                    </Text>
                    <Choice preferred onPress={retry}>
                      <Text className={label}>Tentar novamente</Text>
                    </Choice>
                  </>
                )}
                {status === 'ready' && (
                  <>
                    <Outcome failed={failed} answer={answer} ask={ask} />
                    <StarScale
                      centred
                      title={null}
                      rating={rating}
                      focus={failed === undefined && !answer?.undoMs}
                      choose={(value) => void ask(value)}
                    />
                    <SeenChoices you={you} ask={ask} close={close} />
                  </>
                )}
                {status !== 'saving' && (
                  <Button
                    variant="quiet"
                    focusable
                    className="mx-[-3px] items-center"
                    onPress={cancel}
                  >
                    <Text className={label}>
                      {answer ? 'Fechar' : 'Cancelar'}
                    </Text>
                  </Button>
                )}
              </View>
            </ScrollView>
          </View>
        </View>
      </BarRoom>
    </Modal>
  )
}
