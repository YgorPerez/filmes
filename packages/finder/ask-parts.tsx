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
import type { Option } from './discovery'
import { Seat } from './explore-chips'
import { nextTriState, type TriState } from './filter-cycle'
import { ListRow, SectionTitle } from './page-parts'
import {
  askGroups,
  moreCount,
  type Picks,
  type RequestGuide,
} from './request-guide'
import { RequestSheet, type GuideRead } from './request-sheet'
import type { SessionAccess } from './session-access'
import { Busy, Failed, Field } from './social-parts'

// What Pedir filme (`ask-screen.tsx`, #2956) and Editar o pedido
// (`edit-request.tsx`, #2980) ask the same way: the Clima, the time, Mais
// ajustes, and a refusal on its field.

/** Why it did not go: the code of a refusal, or nothing known. */
export type Refused = { code?: string }

/** What the questions read and change. */
export type AskState = {
  picks: Picks
  change: (next: Picks) => void
  refused?: Refused
}

/** The questions of the screen itself; any other place is in Mais
 * ajustes. */
const ON_SCREEN: ReadonlySet<AskPlace> = new Set(['quem', 'frase', 'tempo'])

const saysOf = (code: string) =>
  (ASK_REFUSALS as Readonly<Record<string, string>>)[code] ??
  'Confira este campo.'

/** What a refusal says of `place`; nothing when it is about another. */
export function refusalAt(refused: Refused | undefined, place: AskPlace) {
  const code = refused?.code
  return code && askRefusal(code)?.place === place ? (
    <Failed>{saysOf(code)}</Failed>
  ) : null
}

/** Why the last send did not go, and Mais ajustes, which opens on a field
 * of its own that was refused. */
export function useRefusal() {
  const [refused, refuse] = useState<Refused>()
  const [adjusting, adjust] = useState(false)
  return {
    refused,
    adjusting,
    adjust,
    clear: () => refuse(undefined),
    fail: (error: unknown) => {
      const code = error instanceof Error ? error.message : ''
      const at = askRefusal(code)
      refuse(at ? { code } : {})
      if (at && !ON_SCREEN.has(at.place)) adjust(true)
    },
  }
}

export function Question({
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

/** The row of Mais ajustes, with how many are set, and its sheet. */
export function MoreRow({
  state,
  menu,
  people = [],
  ...sheet
}: {
  state: AskState & Pick<ReturnType<typeof useRefusal>, 'adjusting' | 'adjust'>
  menu: GuideRead
  /** Whose taste may rule: the Presentes. */
  people?: Option[]
  access: SessionAccess
  chosen: string
  editing?: boolean
}) {
  const { picks, change, refused, adjusting, adjust } = state
  const at = refused?.code ? askRefusal(refused.code) : null
  const set =
    typeof menu.value === 'string'
      ? null
      : moreSet(moreCount(askGroups(menu.value, people, sheet.editing), picks))
  return (
    <>
      <View className="rounded-md border border-line bg-raised p-[3px]">
        <ListRow
          title={ASK_FILM.more}
          aside={set ?? undefined}
          onPress={() => adjust(true)}
        />
      </View>
      {adjusting && (
        <RequestSheet
          {...sheet}
          people={people}
          picks={picks}
          change={change}
          close={() => adjust(false)}
          menu={menu}
          refused={
            at && !ON_SCREEN.has(at.place) && refused?.code
              ? { field: at.field, says: saysOf(refused.code) }
              : undefined
          }
        />
      )}
    </>
  )
}

export function Mood({
  state,
  menu,
  tv,
}: {
  state: AskState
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
  state: AskState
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

export function Time({ state }: { state: AskState }) {
  const { picks, change, refused } = state
  const now = picks.duracao?.[0]?.value
  // A time no chip says comes typed.
  const [typed, type] = useState(() =>
    now && !TIME_CHIPS.some(({ minutes }) => minutes === now)
      ? (timeOf(Number(now)) ?? now)
      : undefined,
  )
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
