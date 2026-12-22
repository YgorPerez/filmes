import { useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, primaryLabel } from './access'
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
