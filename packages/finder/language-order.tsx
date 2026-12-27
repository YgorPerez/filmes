// The languages of her audio or of her subtitles in order (#3937), as the
// site's `language-list.tsx`: each goes up or out, by touch or by the remote.
import { useEffect, useRef, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { Choice, label } from './access'
import type { ViewNode } from './native-refs'
import { moveItem } from './personal'
import { optionLabel } from './settings'
import { ChoiceField } from './settings-screens'

type Options = readonly (readonly [string, string])[]
type Did = 'up' | 'remove'

export function LanguageOrder({
  title,
  add,
  options,
  list,
  change,
}: {
  title: string
  add: string
  options: Options
  list: readonly string[]
  change: (list: string[]) => void
}) {
  /** Where the remote stands once a button it was on is gone: at the top
   * there is no "Subir". */
  const [standing, setStanding] = useState<{ language?: string; on: Did }>()
  const stood = useRef<ViewNode>(null)
  // Asked on every move: `preferred` asks only when a button starts to be the
  // one, and it may have been since a move before.
  useEffect(() => {
    if (Platform.isTV && standing) stood.current?.requestTVFocus()
  }, [standing])
  const missing = options.filter(([code]) => !list.includes(code))
  function up(index: number) {
    setStanding({ language: list[index], on: index === 1 ? 'remove' : 'up' })
    change(moveItem(list, index, -1))
  }
  function remove(index: number) {
    const left = list.filter((_, at) => at !== index)
    setStanding({
      language: left[Math.min(index, left.length - 1)],
      on: 'remove',
    })
    change(left)
  }
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className={label}>
        {title}
      </Text>
      {list.map((language, index) => {
        const name = optionLabel(options, language)
        const button = (words: string, on: Did, press: () => void) => {
          const stands = standing?.language === language && standing.on === on
          return (
            <Choice
              ref={stands ? stood : undefined}
              quiet
              accessibilityLabel={`${words} ${name}`}
              preferred={stands}
              onPress={press}
            >
              <Text className={label}>{words}</Text>
            </Choice>
          )
        }
        return (
          // By place, not by language: the rows stay and their words change.
          // Android drops the focus of a row that moves (#3946).
          <View
            key={index}
            className="flex-row items-center gap-2 rounded-md border border-line bg-raised px-4 py-1"
          >
            <Text className={label + ' flex-1'}>{`${index + 1}. ${name}`}</Text>
            {index > 0 && button('Subir', 'up', () => up(index))}
            {list.length > 1 &&
              button('Remover', 'remove', () => remove(index))}
          </View>
        )
      })}
      {missing.length > 0 && (
        <ChoiceField
          title={add}
          options={[['', 'Escolha um idioma'], ...missing]}
          value=""
          choose={(code) => {
            setStanding(undefined)
            change([...list, code])
          }}
        />
      )}
    </View>
  )
}
