import { useState } from 'react'
import { View } from 'react-native'
import { useAskForm, useAskPages } from './ask-form'
import { AskFrame } from './ask-frame'
import { forWhom } from './ask-lines'
import {
  KindLines,
  MoodLine,
  PlainLine,
  refusalAt,
  TasteLines,
  TimeLine,
} from './ask-lines-view'
import { AskPage, pageTitle, type PageView } from './ask-pages'
import { ASK_FILM } from './ask-words'
import { FILTER_SCREEN_WORDS } from './filter-facets'
import { PartNotOpened } from './not-opened'
import { ListRow } from './page-parts'
import { optionRowLabel } from './player-options'
import {
  askGroups,
  guideFields,
  saidOf,
  withoutTaste,
  type AskDraft,
  type RequestGuide,
} from './request-guide'
import { askHint, type SessionAccess } from './session-access'
import { Busy, useRead } from './social-parts'
import { TriSeat } from './tri-seat'

// O que assistir? on the phone and the TV (#2956, #3192, D28 of #3166), as on
// the site: seven lines, a question each, and the rows that say what they
// hold and open their own page. Recomendar is always on the screen, with who
// it is for. A refusal opens the page of its field, and Voltar returns to the
// request as she left it.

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
  start?: AskDraft
  back: () => void
  backLabel: string
  open: (id: string) => void
  /** Relatar um problema, after the rows on the phone. */
  report?: () => void
}

const EMPTY: AskDraft = { filters: {}, found: [] }

function useAsk({
  access,
  profiles,
  viewers,
  open,
  start = EMPTY,
}: AskScreenProps) {
  const [attendees, setAttendees] = useState(() =>
    viewers.filter((id) => profiles.some((p) => p.person === id)),
  )
  const [draft, setDraft] = useState(start)
  const [words, setWords] = useState('')
  const [asking, setAsking] = useState(false)
  // Limpar starts the lines over, a time typed too.
  const [round, setRound] = useState(0)
  const pages = useAskPages()
  const change = (next: AskDraft) => {
    setDraft(next)
    pages.clear()
  }
  const form = useAskForm({ access, attendees, draft, change })
  return {
    ...form,
    pages,
    words,
    write: (text: string) => {
      setWords(text)
      pages.clear()
    },
    asking,
    round,
    clear:
      Object.keys(draft.filters).length > 0 || words !== ''
        ? () => {
            change(EMPTY)
            pages.restart()
            setWords('')
            setRound(round + 1)
          }
        : undefined,
    toggle: (person: string) => {
      const here = attendees.includes(person)
      // Hers cannot be the taste that rules once she is out.
      change(
        here
          ? { ...draft, filters: withoutTaste(draft.filters, person) }
          : draft,
      )
      setAttendees(
        here ? attendees.filter((p) => p !== person) : [...attendees, person],
      )
    },
    ask: () => {
      if (asking) return
      setAsking(true)
      pages.clear()
      access
        .ask(attendees, words, guideFields(draft))
        .then(open, (error: unknown) => {
          pages.fail(error)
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
  const { pages, attendees } = state
  const guide = typeof menu.value === 'string' ? undefined : menu.value
  const people = profiles.filter((p) => attendees.includes(p.person))
  const view: PageView | undefined = guide && {
    ...state,
    tv,
    access,
    chosen,
    guide,
    groups: askGroups(guide),
    people: people.map((p) => ({ value: p.person, label: p.name })),
  }
  const page = view && pages.page
  const hint = askHint(attendees, access.personal)
  return (
    <AskFrame
      tv={tv}
      title={ASK_FILM.title}
      back={{ label: backLabel, go: back }}
      page={page && { key: page, title: pageTitle(page) }}
      closePage={pages.close}
      undo={
        state.clear && { label: FILTER_SCREEN_WORDS.clear, press: state.clear }
      }
      says={hint ?? nightOf(state, guide, people, access.personal && chosen)}
      failed={
        pages.refused && !pages.refused.code
          ? 'Não deu para recomendar. Tente de novo.'
          : undefined
      }
      submit={state.asking ? ASK_FILM.submitting : ASK_FILM.submit}
      refused={!!pages.refused?.code}
      disabled={!!hint || state.asking}
      send={state.ask}
    >
      {page ? (
        <AskPage key={page} page={page} view={view} />
      ) : (
        <Lines
          key={state.round}
          {...props}
          state={state}
          view={view}
          menu={menu}
        />
      )}
    </AskFrame>
  )
}

/** Who it is for and what it asks, as the request line says them. `self`,
 * the one who asks from her own Conta. */
function nightOf(
  { draft, words, attendees }: Ask,
  guide: RequestGuide | undefined,
  [one]: readonly Person[],
  self: string | false,
) {
  const who = forWhom(attendees.length, one?.person === self || one?.name)
  const request = guide ? saidOf(guide, draft, words).request : []
  return [...(who ? [who] : []), ...request].join(' · ')
}

function Lines({
  state,
  view,
  menu,
  profiles,
  report,
  tv,
}: AskScreenProps & {
  state: Ask
  view: PageView | undefined
  menu: { value: unknown; again: () => void }
}) {
  const { attendees, draft, pages, set, toggle } = state
  return (
    <>
      <View className="gap-2">
        <PlainLine title={ASK_FILM.lines.quem}>
          {profiles.map(({ person, name }, index) => (
            <TriSeat
              key={person}
              label={name}
              state={attendees.includes(person) ? 'include' : 'none'}
              // The TV opens on the first question.
              preferred={tv && index === 0 && !pages.last}
              onPress={() => toggle(person)}
            />
          ))}
        </PlainLine>
        {refusalAt(pages.refused, 'quem')}
      </View>
      <KindLines filters={draft.filters} set={set} />
      {view && <MoodLine view={view} />}
      <TimeLine
        tv={tv}
        filters={draft.filters}
        set={set}
        refused={pages.refused}
      />
      {view ? (
        <TasteLines view={view} />
      ) : menu.value === 'busy' ? (
        <Busy />
      ) : (
        <PartNotOpened again={menu.again}>As opções não abriram.</PartNotOpened>
      )}
      {!tv && report && (
        <ListRow title={optionRowLabel('report')} onPress={report} />
      )}
    </>
  )
}
