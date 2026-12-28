import { titleLine } from './title-card'
import { useState } from 'react'
import { titleWord } from '@filmes/engine/title-word'
import { Text, View } from 'react-native'
import { FILTER_LAYOUT_WORDS } from './filter-layout'
import { ListRow, RowGroup } from './page-parts'
import { SearchField } from './search-field'
import { tileLabel } from './seed-tiles'
import { searchNotice, useTypedSearch } from './typed-search'
import { Skeleton } from './ui/skeleton'

// The app's search of a title to pick (#3370), on the phone and the TV:
// Parecido com, a Lista and the Casa's. It asks as she types and shows the
// rows on their way.

type FoundTitle = {
  id: string
  title: string
  mainTitle?: string
  secondTitle?: string
  year?: number | string | null
  kind?: 'film' | 'show'
  anime?: true
  poster?: string | null
}

const TAKEN = 'Esse título já está aqui.'

export function TitleFinder<T extends FoundTitle>({
  label,
  placeholder = label,
  television,
  starts = false,
  search,
  taken,
  pick,
}: {
  label: string
  placeholder?: string
  television: boolean
  /** The TV's focus lands on the field, as the page opens and after a pick. */
  starts?: boolean
  search: (text: string) => Promise<readonly T[]>
  /** The titles already picked, which a search leaves out. */
  taken: readonly string[]
  pick: (title: T, label: string) => void
}) {
  const [typed, type] = useState('')
  const text = typed.trim()
  const { answer, searching } = useTypedSearch(text, search)
  const found = answer?.said === 'found' ? answer.found : []
  const titles = found.filter(({ id }) => !taken.includes(id))
  const notice =
    found.length > 0 && titles.length === 0
      ? TAKEN
      : searchNotice(answer, text, found.length === 0)
  return (
    <>
      <SearchField
        television={television}
        preferred={television && starts && typed === ''}
        field={{
          label,
          placeholder,
          value: typed,
          change: type,
          search: (now) => type(now ?? typed),
        }}
      />
      {text !== '' && (
        // As tall as the rows on their way, so an answer of one title, or
        // none, pulls up nothing of what is under it.
        <View className="min-h-[191px]">
          {searching && <SearchingRows />}
          {notice && (
            <Text accessibilityRole="alert" className="text-body-m text-fg-2">
              {notice}
            </Text>
          )}
          <Rows
            titles={titles}
            pick={(title, name) => {
              pick(title, name)
              type('')
            }}
          />
        </View>
      )}
    </>
  )
}

/** What the search found, each a tap from being picked. */
function Rows<T extends FoundTitle>({
  titles,
  pick,
}: {
  titles: readonly T[]
  pick: (title: T, label: string) => void
}) {
  if (titles.length === 0) return null
  return (
    <RowGroup>
      {titles.map((title) => {
        const { anime, kind } = title
        const name = tileLabel({
          title: titleLine({ ...title, title: title.mainTitle ?? title.title }),
          year: Number(title.year) || null,
        })
        return (
          <ListRow
            key={title.id}
            title={name}
            // As every search says it (#3189).
            detail={anime || kind === 'show' ? titleWord(title) : null}
            mark="+"
            onPress={() => pick(title, name)}
          />
        )
      })}
    </RowGroup>
  )
}

/** The rows of a search on its way, as tall as the ones it brings. */
function SearchingRows() {
  return (
    <View
      accessible
      accessibilityLabel={FILTER_LAYOUT_WORDS.searching}
      accessibilityLiveRegion="polite"
    >
      <RowGroup>
        {['w-3/5', 'w-2/5', 'w-1/2'].map((width) => (
          <View key={width} className="h-14 justify-center px-3.5">
            <Skeleton className={'h-4 rounded-xs ' + width} />
          </View>
        ))}
      </RowGroup>
    </View>
  )
}
