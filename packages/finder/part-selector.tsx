import { useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { confirmEpisodes, partKey, type EpisodeMark } from './episode-marks'
import type { ViewNode } from './native-refs'
import { ListRow, SectionTitle } from './page-parts'
import { ask } from './question'
import {
  PART_MARK,
  PART_WORDS,
  partPlace,
  partSeen,
  type Part,
} from './show-parts'
import { StarScale, Stars } from './star-scale'
import { shortDate } from './dates'
import { ratingNow, starsLabel } from './stars'
import { landFocus } from './tv-focus'
import { Dialog, DialogContent } from './ui/dialog'
import { PageFrameContext } from './use-landing'

type Props = {
  parts: readonly Part[]
  seasons: number
  television: boolean
  name: string
  watched: ReadonlySet<string>
  markOf: (episodes: readonly string[]) => EpisodeMark | undefined
  change: (key: string, episodes: readonly string[]) => void
  retry: () => void
  go: (part: Part) => void
  rate: (part: Part, rating: number | null) => Promise<boolean>
}

export function PartSelector(props: Props) {
  const { parts, television, seasons, watched } = props
  const trigger = useRef<ViewNode>(null)
  const [open, show] = useState(false)
  const [selected, select] = useState<string>()
  const close = () => {
    show(false)
    select(undefined)
    landFocus(television, trigger.current)
  }
  if (!parts.length) return null
  return (
    <>
      <Choice ref={trigger} expanded={open} onPress={() => show(true)}>
        <Text className={label}>{PART_WORDS.title}</Text>
      </Choice>
      <Dialog open={open} onOpenChange={(next) => next || close()}>
        <DialogContent side={television ? 'center' : 'bottom'}>
          <PageFrameContext value={null}>
            <ScrollView
              className="grow-0"
              contentContainerClassName="gap-2 p-4"
            >
              <SectionTitle>{PART_WORDS.title}</SectionTitle>
              {parts.map((part, at) => {
                const key = partKey(part.episodes)
                const expanded = selected === key
                const place = partPlace(part, seasons)
                const seen = partSeen(part, watched)
                return (
                  <View key={key}>
                    <ListRow
                      title={part.label}
                      detail={place}
                      preferred={at === 0}
                      accessibilityLabel={[
                        part.label,
                        place,
                        seen,
                        part.rating && starsLabel(part.rating.value),
                      ]
                        .filter(Boolean)
                        .join(', ')}
                      expanded={expanded}
                      onPress={() => select(expanded ? undefined : key)}
                      under={
                        <View className="flex-row flex-wrap items-center gap-2">
                          <Text className="text-body-m text-fg-2">{seen}</Text>
                          {part.rating && <Stars rating={part.rating.value} />}
                        </View>
                      }
                    />
                    {expanded && (
                      <PartActions
                        {...props}
                        part={part}
                        go={() => {
                          show(false)
                          select(undefined)
                          props.go(part)
                        }}
                      />
                    )}
                  </View>
                )
              })}
              {!television && (
                <Choice quiet onPress={close}>
                  <Text className={label}>Fechar</Text>
                </Choice>
              )}
            </ScrollView>
          </PageFrameContext>
        </DialogContent>
      </Dialog>
    </>
  )
}

function PartActions({
  part,
  go,
  markOf,
  change,
  retry,
  name,
  watched,
  rate,
}: Props & { part: Part }) {
  const { episodes, rating } = part
  const state = markOf(episodes)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  async function choose(value: number | null) {
    if (saving) return
    setSaving(true)
    setFailed(false)
    setFailed(!(await rate(part, value)))
    setSaving(false)
  }
  function press() {
    if (state === 'retry' || state === 'refresh') return retry()
    const apply = () => change(partKey(episodes), episodes)
    const count = episodes.filter((e) => !watched.has(e)).length
    if (state === 'mark' && count > 1)
      ask({
        title: PART_MARK.mark,
        text: confirmEpisodes(name, count),
        answers: [{ text: 'Confirmar', onPress: apply }],
      })
    else apply()
  }
  return (
    <View className="gap-2 pb-3">
      <Choice
        accessibilityLabel={PART_WORDS.goLabel(part.label)}
        onPress={() => go(part)}
      >
        <Text className={label}>{PART_WORDS.go}</Text>
      </Choice>
      {state && (
        <Choice
          accessibilityLabel={
            state === 'mark'
              ? PART_WORDS.markLabel(part.label)
              : PART_MARK[state]
          }
          onPress={press}
          disabled={state === 'saving'}
        >
          <Text className={label}>{PART_MARK[state]}</Text>
        </Choice>
      )}
      <StarScale
        centred
        title={
          rating
            ? ratingNow(rating.value, shortDate(rating.date))
            : PART_WORDS.yourRating
        }
        rating={rating?.value}
        choose={(value) => void choose(value)}
      />
      {rating && (
        <Choice quiet disabled={saving} onPress={() => void choose(null)}>
          <Text className={label}>{PART_WORDS.unrate}</Text>
        </Choice>
      )}
      {(failed || saving) && (
        <Text accessibilityLiveRegion="polite" className={label}>
          {failed
            ? 'Não foi possível salvar a nota. Tente novamente.'
            : PART_MARK.saving}
        </Text>
      )}
    </View>
  )
}
