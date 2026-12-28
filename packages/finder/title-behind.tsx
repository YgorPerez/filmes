// Behind the faces of the TV's "Quem vai assistir?" (#3971): the picture of
// the first Para você of the profile in focus, under the dark the words need,
// and its name in the corner. The faces are drawn without it and wait for
// nothing: with no answer, or no title, the page stays plain.
import { useEffect, useState } from 'react'
import { Animated, StyleSheet, View } from 'react-native'
import type { TitleBehind } from './client'
import { FACES_SHADE } from './faces-shade'
import { reportFailure } from './failure-report'
import { Image } from './image'
import { Text } from './ui/text'
import { useStill } from './use-still'

/** How long the remote rests on a face before its title is asked for: none
 * for the ones she only passes over. */
const REST_MS = 200
const FADE_MS = 250

function Behind({
  title,
  shown,
  margin,
}: {
  title: TitleBehind
  shown: boolean
  margin: number
}) {
  const [opacity] = useState(() => new Animated.Value(0))
  const [loaded, setLoaded] = useState(false)
  const still = useStill()
  const visible = shown && loaded
  useEffect(() => {
    const fade = Animated.timing(opacity, {
      toValue: visible ? 1 : 0,
      duration: still ? 0 : FADE_MS,
      useNativeDriver: true,
      isInteraction: false,
    })
    fade.start()
    return () => fade.stop()
  }, [visible, still, opacity])
  return (
    <Animated.View
      testID={visible ? 'title-behind' : undefined}
      aria-hidden={!visible || undefined}
      style={[StyleSheet.absoluteFill, { opacity }]}
    >
      <Image
        accessible={false}
        source={{ uri: title.backdrop }}
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false)
          reportFailure({ operation: 'page', code: 'image_load_failed' })
        }}
        className="absolute inset-0"
      />
      <View
        className="absolute inset-0 bg-canvas"
        style={{ opacity: FACES_SHADE }}
      />
      {/* Beside the list, which is never this wide. */}
      <Text
        numberOfLines={2}
        className="absolute bottom-7 w-36 text-right text-caption text-fg-2"
        style={{ right: margin }}
      >
        {title.title}
      </Text>
    </Animated.View>
  )
}

export function BehindFaces({
  person,
  read,
  margin,
}: {
  /** The profile in focus; none while a PIN is typed. */
  person?: string
  read: (person: string) => Promise<TitleBehind | null>
  /** The page's, at its sides. */
  margin: number
}) {
  // Who the remote rests on, and who before her, whose picture fades away.
  const [[now, before], rest] = useState<(string | undefined)[]>([])
  const [titles, setTitles] = useState<Record<string, TitleBehind | null>>({})
  useEffect(() => {
    const timer = setTimeout(
      () => rest((at) => (at[0] === person ? at : [person, at[0]])),
      REST_MS,
    )
    return () => clearTimeout(timer)
  }, [person])
  const asks =
    now !== undefined && now === person && !Object.hasOwn(titles, now)
      ? now
      : undefined
  useEffect(() => {
    if (asks === undefined) return
    read(asks).then(
      (title) => setTitles((all) => ({ ...all, [asks]: title })),
      // The page is whole without it, and the next time on her face asks again.
      (error: unknown) => reportFailure({ operation: 'page', error }),
    )
  }, [asks, read])
  if (person === undefined) return null
  return (
    <View
      className="absolute inset-0 overflow-hidden"
      style={{ pointerEvents: 'none' }}
    >
      {[before, now].map((one) => {
        const title = one !== undefined && titles[one]
        return (
          title && (
            <Behind
              key={one}
              title={title}
              shown={one === now && one === person}
              margin={margin}
            />
          )
        )
      })}
    </View>
  )
}
