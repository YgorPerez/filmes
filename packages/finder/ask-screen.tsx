import { useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import {
  Mood,
  MoreRow,
  Question,
  refusalAt,
  Time,
  useRefusal,
} from './ask-parts'
import { ANIME_KINDS, ASK_FILM, ASK_KINDS } from './ask-words'
import { body } from './cinema'
import { BackLink, PageTitle } from './page-parts'
import { guideFields, type Picks } from './request-guide'
import { askHint, type SessionAccess } from './session-access'
import { Failed, Field, useRead } from './social-parts'
import { Text as Words } from './ui/text'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'

// O que assistir? on the phone and the TV (#2956, map #2937 D28), one screen as
// on the site: who, Filme, Série or Anime, the Clima, the time and Recomendar. Mais
// ajustes (`request-sheet.tsx`) has the rest and says how many are set. A
// refusal is said on its question, or opens Mais ajustes on its field.

/** A profile she may pick as a Presente. */
type Person = { person: string; name: string }

export type AskScreenProps = {
  tv: boolean
  access: SessionAccess
  /** The Casa's profiles. */
  profiles: Person[]
  /** Who is on the shelves: the Presentes it starts with. */
  viewers: string[]
  chosen: string
  /** What it asks from the start: the Parecido of a title's page (#2978). */
  picks?: Picks
  back: () => void
  backLabel: string
  open: (id: string) => void
}

function useAsk({
  access,
  profiles,
  viewers,
  open,
  picks: start = {},
}: AskScreenProps) {
  const [attendees, setAttendees] = useState(() =>
    viewers.filter((id) => profiles.some((p) => p.person === id)),
  )
  const [picks, setPicks] = useState(start)
  const [words, setWords] = useState('')
  const [asking, setAsking] = useState(false)
  const { fail, clear, ...refusal } = useRefusal()
  const change = (next: Picks) => {
    setPicks(next)
    clear()
  }
  return {
    attendees,
    picks,
    change,
    words,
    setWords,
    asking,
    ...refusal,
    hint: askHint(attendees, access.personal),
    toggle: (person: string) => {
      const here = attendees.includes(person)
      // Hers cannot be the taste that rules once she is out.
      change(
        here && picks.regra?.[0]?.value === 'de:' + person
          ? { ...picks, regra: [] }
          : picks,
      )
      setAttendees(
        here ? attendees.filter((p) => p !== person) : [...attendees, person],
      )
    },
    ask: () => {
      if (asking) return
      setAsking(true)
      clear()
      access
        .ask(attendees, words, guideFields(picks))
        .then(open, (error: unknown) => {
          fail(error)
          setAsking(false)
        })
    },
  }
}

type Ask = ReturnType<typeof useAsk>

export function AskScreen(props: AskScreenProps) {
  const { access, back, backLabel, chosen, profiles, tv } = props
  const state = useAsk(props)
  const menu = useRead(access.guide)
  const people = profiles
    .filter((p) => state.attendees.includes(p.person))
    .map((p) => ({ value: p.person, label: p.name }))
  return (
    // Closer than a section, so the phone shows Recomendar with no scroll.
    <View className="gap-6">
      <View className="gap-1">
        <BackLink preferred={false} label={backLabel} onPress={back} />
        <PageTitle>{ASK_FILM.title}</PageTitle>
      </View>
      <Who profiles={profiles} state={state} />
      <Kind state={state} />
      <Mood state={state} menu={menu} tv={tv} />
      <Time state={state} />
      <View className="gap-group">
        <Field
          title={`${ASK_FILM.words} (opcional)`}
          value={state.words}
          change={state.setWords}
          limit={400}
        />
        {refusalAt(state.refused, 'frase')}
        <MoreRow
          state={state}
          menu={menu}
          people={people}
          access={access}
          chosen={chosen}
        />
      </View>
      <Submit state={state} />
    </View>
  )
}

function Who({ profiles, state }: { profiles: Person[]; state: Ask }) {
  return (
    <Question title={ASK_FILM.lines.quem}>
      <View className="flex-row flex-wrap gap-2.5">
        {profiles.map(({ person, name }, index) => {
          const selected = state.attendees.includes(person)
          return (
            <Choice
              key={person}
              compact
              selected={selected}
              accessibilityLabel={name}
              // The TV opens on the first question.
              preferred={index === 0}
              onPress={() => state.toggle(person)}
            >
              <Text className={label}>
                {selected ? '✓ ' : ''}
                {name}
              </Text>
            </Choice>
          )
        })}
      </View>
      {refusalAt(state.refused, 'quem')}
    </Question>
  )
}

/** Filme, Série or Anime; Anime asks once more, Série or Filme (#3190). */
function Kind({ state: { picks, change } }: { state: Ask }) {
  const chosen = picks.tipo?.[0]?.value ?? 'filme'
  return (
    <View className="gap-2.5">
      <Kinds
        name={ASK_FILM.lines.tipo}
        kinds={ASK_KINDS}
        chosen={chosen}
        choose={(kind) => change({ ...picks, tipo: [kind] })}
      />
      {chosen === 'anime' && (
        <Kinds
          name={ASK_FILM.animeKind}
          kinds={ANIME_KINDS}
          chosen={picks.anime?.[0]?.value ?? 'serie'}
          choose={(kind) => change({ ...picks, anime: [kind] })}
        />
      )}
    </View>
  )
}

type KindOption = (typeof ASK_KINDS)[number]

function Kinds({
  name,
  kinds,
  chosen,
  choose,
}: {
  name: string
  kinds: readonly KindOption[]
  chosen: string
  choose: (kind: KindOption) => void
}) {
  return (
    <ToggleGroup
      type="single"
      size="chip"
      accessibilityLabel={name}
      value={chosen}
      onValueChange={(value) => {
        // The chosen one pressed again stays.
        const kind = kinds.find((k) => k.value === value)
        if (kind) choose(kind)
      }}
    >
      {kinds.map((kind) => (
        <ToggleGroupItem
          key={kind.value}
          value={kind.value}
          accessibilityLabel={kind.label}
        >
          <Words>{kind.label}</Words>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

function Submit({ state }: { state: Ask }) {
  const { hint, asking, refused, ask } = state
  return (
    <View className="gap-group">
      {hint && <Text className={body}>{hint}</Text>}
      {refused && !refused.code && (
        <Failed>Não deu para pedir o filme. Tente de novo.</Failed>
      )}
      <Choice primary disabled={!!hint || asking} onPress={ask}>
        <Words>{asking ? ASK_FILM.submitting : ASK_FILM.submit}</Words>
      </Choice>
    </View>
  )
}
