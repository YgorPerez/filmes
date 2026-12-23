import { useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import {
  ASK_FILM,
  ASK_REFUSALS,
  askRefusal,
  minutesOf,
  moreSet,
  TIME_CHIPS,
  timeOf,
  type AskPlace,
} from './ask-words'
import { body } from './cinema'
import { Seat } from './explore-chips'
import { nextTriState, type TriState } from './filter-cycle'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import {
  askGroups,
  guideFields,
  moreCount,
  type Picks,
  type RequestGuide,
} from './request-guide'
import { RequestSheet, type GuideRead } from './request-sheet'
import { askHint, type SessionAccess } from './session-access'
import { Busy, Failed, Field, useRead } from './social-parts'
import { Text as Words } from './ui/text'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'

// Pedir filme on the phone and the TV (#2956, map #2937 D28), one screen as
// on the site: who, Filme or Série, the Clima, the time and Recomendar. Mais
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
  back: () => void
  backLabel: string
  open: (id: string) => void
}

/** Why it did not go: the code of a refusal, or nothing known. */
type Refused = { code?: string }

function useAsk({ access, profiles, viewers, open }: AskScreenProps) {
  const [attendees, setAttendees] = useState(() =>
    viewers.filter((id) => profiles.some((p) => p.person === id)),
  )
  const [picks, setPicks] = useState<Picks>({})
  const [words, setWords] = useState('')
  const [adjusting, adjust] = useState(false)
  const [asking, setAsking] = useState(false)
  const [refused, refuse] = useState<Refused>()
  const change = (next: Picks) => {
    setPicks(next)
    refuse(undefined)
  }
  return {
    attendees,
    picks,
    change,
    words,
    setWords,
    adjusting,
    adjust,
    asking,
    refused,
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
      refuse(undefined)
      access
        .ask(attendees, words, guideFields(picks))
        .then(open, (error: unknown) => {
          const code = error instanceof Error ? error.message : ''
          const at = askRefusal(code)
          refuse(at ? { code } : {})
          setAsking(false)
          if (at && !ON_SCREEN.has(at.place)) adjust(true)
        })
    },
  }
}

type Ask = ReturnType<typeof useAsk>

/** The questions of the screen itself; any other place is in Mais
 * ajustes. */
const ON_SCREEN: ReadonlySet<AskPlace> = new Set(['quem', 'frase', 'tempo'])

const saysOf = (code: string) =>
  (ASK_REFUSALS as Readonly<Record<string, string>>)[code] ??
  'Confira este campo.'

/** What a refusal says of `place`; nothing when it is about another. */
function refusalAt(refused: Refused | undefined, place: AskPlace) {
  const code = refused?.code
  return code && askRefusal(code)?.place === place ? (
    <Failed>{saysOf(code)}</Failed>
  ) : null
}

function Question({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <View className="gap-group">
      <View className="gap-1">
        <SectionTitle>{title}</SectionTitle>
        {hint && <Text className="text-body-m text-fg-2">{hint}</Text>}
      </View>
      {children}
    </View>
  )
}

export function AskScreen(props: AskScreenProps) {
  const { access, back, backLabel, chosen, profiles, tv } = props
  const state = useAsk(props)
  const menu = useRead(access.guide)
  const people = profiles
    .filter((p) => state.attendees.includes(p.person))
    .map((p) => ({ value: p.person, label: p.name }))
  const at = state.refused?.code ? askRefusal(state.refused.code) : null
  const set =
    typeof menu.value === 'string'
      ? null
      : moreSet(moreCount(askGroups(menu.value, people), state.picks))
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
        <View className="rounded-md border border-line bg-raised p-[3px]">
          <ListRow
            title={ASK_FILM.more}
            aside={set ?? undefined}
            onPress={() => state.adjust(true)}
          />
        </View>
      </View>
      {state.adjusting && (
        <RequestSheet
          access={access}
          chosen={chosen}
          people={people}
          picks={state.picks}
          change={state.change}
          close={() => state.adjust(false)}
          menu={menu}
          refused={
            at && !ON_SCREEN.has(at.place) && state.refused?.code
              ? { field: at.field, says: saysOf(state.refused.code) }
              : undefined
          }
        />
      )}
      <Submit state={state} />
    </View>
  )
}

function Who({ profiles, state }: { profiles: Person[]; state: Ask }) {
  return (
    <Question title={ASK_FILM.who}>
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

const KINDS = [
  { value: 'filme', label: 'Filme' },
  { value: 'serie', label: 'Série' },
]

function Kind({ state: { picks, change } }: { state: Ask }) {
  return (
    <ToggleGroup
      type="single"
      size="chip"
      value={picks.tipo?.[0]?.value ?? 'filme'}
      onValueChange={(value) => {
        // The chosen one pressed again stays.
        const kind = KINDS.find((k) => k.value === value)
        if (kind) change({ ...picks, tipo: [kind] })
      }}
    >
      {KINDS.map((kind) => (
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

function Mood({
  state,
  menu,
  tv,
}: {
  state: Ask
  menu: GuideRead
  tv: boolean
}) {
  return (
    <Question
      title={ASK_FILM.mood}
      hint={tv ? ASK_FILM.moodRemoteHint : ASK_FILM.moodHint}
    >
      {menu.value === 'busy' ? (
        <Busy />
      ) : typeof menu.value === 'string' ? (
        <Choice onPress={menu.reload}>
          <Text className={label}>
            Não deu para ler os climas. Tentar de novo
          </Text>
        </Choice>
      ) : (
        <Moods state={state} guide={menu.value} />
      )}
    </Question>
  )
}

/** A Clima's place on the cycle: it pulls, or it is out. */
const MOOD_FIELDS = { include: 'climas', exclude: 'sem-climas' } as const

function Moods({
  state: { picks, change },
  guide,
}: {
  state: Ask
  guide: RequestGuide
}) {
  const has = (field: string, mood: string) =>
    !!picks[field]?.some((item) => item.value === mood)
  const press = (mood: string, now: TriState) => {
    const rest = (field: string) =>
      (picks[field] ?? []).filter((item) => item.value !== mood)
    const next = {
      ...picks,
      climas: rest('climas'),
      'sem-climas': rest('sem-climas'),
    }
    let to = nextTriState(now)
    // A Clima nothing can refuse only goes on and off.
    if (to === 'exclude' && !guide.lists.moods.includes(mood)) to = 'none'
    if (to !== 'none') next[MOOD_FIELDS[to]].push({ value: mood, label: mood })
    change(next)
  }
  return (
    <View className="flex-row flex-wrap gap-2.5">
      {guide.moods.map((mood) => {
        const now = has('climas', mood)
          ? 'include'
          : has('sem-climas', mood)
            ? 'exclude'
            : 'none'
        return (
          <Seat
            key={mood}
            label={
              mood +
              { none: '', include: ', puxando', exclude: ', nada de' }[now]
            }
            selected={now === 'include'}
            excluded={now === 'exclude'}
            onPress={() => press(mood, now)}
          >
            {now === 'include' ? '✓ ' : ''}
            {mood}
          </Seat>
        )
      })}
    </View>
  )
}

function Time({ state }: { state: Ask }) {
  const { picks, change, refused } = state
  const [typed, type] = useState<string>()
  const now = picks.duracao?.[0]?.value
  const pick = (minutes: string | undefined) =>
    change({
      ...picks,
      duracao: minutes
        ? [{ value: minutes, label: timeOf(Number(minutes)) ?? minutes }]
        : [],
    })
  return (
    <Question title={ASK_FILM.time}>
      <View className="flex-row flex-wrap gap-2.5">
        {TIME_CHIPS.map(({ minutes, label: says }) => {
          const on = typed === undefined && now === minutes
          return (
            <Choice
              key={minutes}
              compact
              selected={on}
              accessibilityLabel={says}
              onPress={() => {
                type(undefined)
                pick(on ? undefined : minutes)
              }}
            >
              <Text className={label}>
                {on ? '✓ ' : ''}
                {says}
              </Text>
            </Choice>
          )
        })}
        <Choice
          compact
          selected={typed !== undefined}
          expanded={typed !== undefined}
          onPress={() => {
            type(typed === undefined ? '' : undefined)
            pick(undefined)
          }}
        >
          <Text className={label}>{ASK_FILM.otherTime}</Text>
        </Choice>
      </View>
      {typed !== undefined && (
        <>
          <Field
            title={ASK_FILM.otherTimeField}
            value={typed}
            change={(text) => {
              type(text)
              pick(minutesOf(text)?.toString())
            }}
            limit={20}
          />
          <Text className={body}>
            {now ? `Até ${timeOf(Number(now)) ?? now}` : ASK_FILM.otherTimeHint}
          </Text>
        </>
      )}
      {refusalAt(refused, 'tempo')}
    </Question>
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
