import { Profiler, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { MoreTitles } from './held-grid'
import { PosterGrid } from './titles-grid'
import {
  BackLink,
  ListRow,
  PageTitle,
  ReadingRow,
  SectionTitle,
} from './page-parts'
import { Field } from './social-parts'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { Text as Words } from './ui/text'

// The parts every page shares (#2804): the way back, the page's title, a
// section's, a list's row, the field (on the TV, a choice that opens the
// keyboard) and the choices in each state, every edge on one line.

export default {
  title: 'Screens/Page parts',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Parts({ television }: { television: boolean }) {
  const [text, setText] = useState('')
  return (
    <ScreenFrame television={television} tab="you">
      <BackLink label="Você" onPress={press} />
      <PageTitle>Listas</PageTitle>
      <Field
        title="Título da Lista"
        value={text}
        change={setText}
        limit={100}
        television={television}
      />
      <Choice primary onPress={press}>
        <Text className={primaryLabel}>Criar Lista</Text>
      </Choice>
      <Choice primary disabled onPress={press}>
        <Words>0 títulos</Words>
      </Choice>
      <View className="flex-row flex-wrap gap-2">
        <Choice selected onPress={press}>
          <Text className={label}>Filmes</Text>
        </Choice>
        <Choice onPress={press}>
          <Text className={label}>Séries</Text>
        </Choice>
      </View>
      <ReadingRow television={television} className="mx-[-8px] px-[5px]">
        <Text className={label}>Listas são públicas no seu Perfil.</Text>
      </ReadingRow>
      <SectionTitle>Suas Listas</SectionTitle>
      <ListRow title="Para rever" detail="12 filmes" onPress={press} />
      <ListRow title="Sessão da tarde" detail="8 filmes" onPress={press} />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Parts television={false} /> }

export const TV = { ...tv, render: () => <Parts television /> }

/** Words the remote stops on show the ring, as a button does (#2884). */
export const TVReading = {
  ...TV,
  play: ({ canvas }: { canvas: { getByText: (t: string) => HTMLElement } }) => {
    const row = canvas
      .getByText('Listas são públicas no seu Perfil.')
      .closest<HTMLElement>('[tabindex="0"]')
    if (!row) throw new Error('The words are no stop of the remote')
    row.focus()
  },
}

const drawings: string[] = []

/** The lines under the fold come right after the page, in order, and what
 * stands under the last line comes with it (#4875). `FinderHost.kt` finds both
 * by their names, the button out of the grid (#4878). */
export const GridInPieces = {
  ...phone,
  render: () => {
    drawings.length = 0
    return (
      <ScreenFrame television={false} tab="explore">
        <Profiler
          id="grid"
          onRender={() => {
            drawings.push(document.querySelector('#grid')?.textContent ?? '')
          }}
        >
          <View id="grid">
            <PosterGrid
              posters={{ columns: 3, cardWidth: 110 }}
              cards={Array.from({ length: 60 }, (_, at) => (
                <Text key={at} className={label} style={{ height: 165 }}>
                  {`${at};`}
                </Text>
              ))}
              after={<MoreTitles onPress={press} />}
            />
          </View>
        </Profiler>
      </ScreenFrame>
    )
  },
  play: async () => {
    const all = Array.from({ length: 60 }, (_, at) => `${at};`).join('')
    const shown = () => document.querySelector('#grid')?.textContent
    const late = Date.now() + 5000
    while (shown() !== all + 'Mais resultados') {
      if (Date.now() > late) throw new Error(`Not all came: ${shown()}`)
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    const first = drawings.find(Boolean) ?? ''
    if (!first.startsWith('0;1;2;') || first.length >= all.length)
      throw new Error(`Not in pieces: ${first}`)
    if (first.includes('Mais'))
      throw new Error('The button came before the lines')
    const grid = document.querySelector('[data-testid="grid"]')
    const more = document.querySelector('[data-testid="grid/more"]')
    if (grid?.textContent !== all || !more || grid.contains(more))
      throw new Error('The TV cannot tell the button from the grid')
  },
}
