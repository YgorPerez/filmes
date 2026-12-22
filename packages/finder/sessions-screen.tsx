import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import { useCallback, useEffect, useState } from 'react'
import type { Option } from './discovery'
import {
  requestGroups,
  guideFields,
  type Picks,
  type RequestGroup,
} from './request-guide'
import { Modal, ScrollView, Text, View } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { body } from './cinema'
import { askHint, sessionDay, type SessionAccess } from './session-access'
import { joinNames, sessionLine } from './session-view'
import type { SessionListed } from './personal'
import { Busy, Failed, Field, useRead } from './social-parts'

// The Sessões on the phone and the TV (#2172, map #2146): Pedir filme, the
// open ones, any of which opens, and the way in with a Código, as the web's Sessões and its
// Recomendar já or Ajustar pedido with the same draft.

/** A profile she may pick as a Presente. */
type Pick = { person: string; name: string }

export type SessionsScreenProps = {
  enter: () => void
  tv: boolean
  access: SessionAccess
  /** The Casa's profiles, for Pedir filme. */
  profiles: Pick[]
  viewers: string[]
  chosen: string
  back: () => void
  open: (id: string) => void
}

export function SessionsScreen(props: SessionsScreenProps) {
  const { tv, access, back, open } = props
  const list = useRead(useCallback(() => access.sessions(), [access]))
  return (
    <ScrollView contentContainerClassName={tv ? 'p-7 gap-4' : 'p-[18px] gap-4'}>
      <BackLink label="Voltar às Prateleiras" onPress={back} />
      <PageTitle>Sessões</PageTitle>
      <AskFilm {...props} />
      {list.value === 'busy' ? (
        <Busy />
      ) : list.value === 'failed' || list.value === 'missing' ? (
        <Failed>Não deu para ler as Sessões. Confira a conexão.</Failed>
      ) : list.value.length === 0 ? (
        <Text className={body}>Nenhuma Sessão aberta.</Text>
      ) : (
        <Listed sessions={list.value} access={access} open={open} />
      )}
      <Choice onPress={props.enter}>
        <Text className={label}>Entrar com código de Sessão</Text>
      </Choice>
    </ScrollView>
  )
}

/** Who is in each open Sessão and its film, as each one is read. The list
 * itself says who only for today's, and the film only by its id. */
function useLines(sessions: SessionListed[], read: SessionAccess['read']) {
  const [lines, setLines] = useState<Record<string, string>>({})
  useEffect(() => {
    let current = true
    for (const { id, told } of sessions)
      if (!told)
        read(id).then(
          (view) => {
            if (current && view)
              setLines((before) => ({ ...before, [id]: sessionLine(view) }))
          },
          // The row still opens it by its day.
          () => undefined,
        )
    return () => {
      current = false
    }
  }, [sessions, read])
  return lines
}

function Listed({
  sessions,
  access,
  open,
}: {
  sessions: SessionListed[]
  access: SessionAccess
  open: (id: string) => void
}) {
  const lines = useLines(sessions, access.read)
  const line = ({ id, told, active }: SessionListed) =>
    told ? 'Contada' : lines[id] || joinNames(active ?? [])
  return (
    <View className="gap-2.5">
      <SectionTitle>Abertas e recentes</SectionTitle>
      {sessions.map((session) => {
        const day = sessionDay(session)
        const detail = line(session)
        return (
          <ListRow
            key={session.id}
            title={day}
            // The line keeps its place while it is read.
            detail={detail || '\u00a0'}
            accessibilityLabel={detail ? `${day}, ${detail}` : day}
            onPress={() => open(session.id)}
          />
        )
      })}
    </View>
  )
}

function AskFilm({
  viewers,
  access,
  profiles,
  chosen,
  open,
}: SessionsScreenProps) {
  const [attendees, setAttendees] = useState(() =>
    viewers.filter((id) => profiles.some((p) => p.person === id)),
  )
  const [editing, edit] = useState(false)
  const [picks, setPicks] = useState<Picks>({})
  const people = profiles
    .filter((p) => attendees.includes(p.person))
    .map((p) => ({ value: p.person, label: p.name }))
  const [words, setWords] = useState('')
  const [asking, setAsking] = useState(false)
  const [failed, fail] = useState(false)
  const summary = [
    words,
    ...Object.entries(picks).flatMap(([key, items]) =>
      items.map((item) => item.summary ?? key + ' · ' + item.label),
    ),
  ].filter(Boolean)
  const hint = askHint(attendees, access.personal)
  const toggle = (person: string) => {
    if (picks.regra?.[0]?.value === 'de:' + person)
      setPicks({ ...picks, regra: [] })
    setAttendees(
      attendees.includes(person)
        ? attendees.filter((p) => p !== person)
        : [...attendees, person],
    )
  }
  const ask = () => {
    if (asking || hint) return
    setAsking(true)
    fail(false)
    access.ask(attendees, words, guideFields(picks)).then(open, () => {
      fail(true)
      setAsking(false)
    })
  }
  return (
    <View className="gap-2.5">
      <SectionTitle>Pedir filme</SectionTitle>
      <Text className={label}>Quem vai ver?</Text>
      <View className="flex-row flex-wrap gap-2">
        {profiles.map((profile, index) => {
          const selected = attendees.includes(profile.person)
          return (
            <Choice
              key={profile.person}
              selected={selected}
              // The TV opens on the page's top, not on a Sessão below it.
              preferred={index === 0}
              onPress={() => toggle(profile.person)}
            >
              <Text className={label}>
                {selected ? '✓ ' : ''}
                {profile.name}
              </Text>
            </Choice>
          )
        })}
      </View>

      <Field
        title="O que vocês querem ver? (opcional)"
        value={words}
        change={setWords}
        limit={400}
      />
      {summary.length > 0 && (
        <Text className={body}>
          {[...people.map((p) => p.label), ...summary].join(' · ')}
        </Text>
      )}
      <Choice onPress={() => edit(true)}>
        <Text className={label}>Ajustar pedido</Text>
      </Choice>
      {editing && (
        <Guide
          access={access}
          chosen={chosen}
          people={people}
          picks={picks}
          change={setPicks}
          close={() => edit(false)}
        />
      )}
      {hint && <Text className={body}>{hint}</Text>}
      <Choice primary onPress={ask}>
        <Text className={primaryLabel}>
          {asking ? 'Recomendando…' : 'Recomendar já'}
        </Text>
      </Choice>
      {failed && <Failed>Não deu para pedir o filme. Tente de novo.</Failed>}
    </View>
  )
}

type GuideProps = {
  editing?: boolean
  access: SessionAccess
  chosen: string
  people: Option[]
  picks: Picks
  change: (next: Picks) => void
  close: () => void
}
export function Guide(props: GuideProps) {
  const { access, people, picks, close } = props
  const menu = useRead(access.guide)
  const [selected, select] = useState<RequestGroup | null>(null)
  const back = () => (selected ? select(null) : close())
  return (
    <Modal onRequestClose={back}>
      <ScrollView
        key={selected?.key ?? 'menu'}
        className="bg-canvas"
        contentContainerClassName="p-6 gap-3"
      >
        <BackLink preferred label="Voltar ao pedido" onPress={back} />
        <PageTitle>{selected?.title ?? 'Ajustar pedido'}</PageTitle>
        {selected ? (
          <GuideChoices {...props} group={selected} />
        ) : menu.value === 'busy' ? (
          <Busy />
        ) : typeof menu.value === 'string' ? (
          <Choice onPress={menu.reload}>
            <Text className={label}>
              Não deu para ler as opções. Tentar de novo
            </Text>
          </Choice>
        ) : (
          requestGroups(menu.value, people)
            .filter((g) => !props.editing || !['regra', 'tipo'].includes(g.key))
            .map((g) => {
              const values = [
                ...(picks[g.key] ?? []),
                ...(picks[g.exclude ?? ''] ?? []).map((item) => ({
                  ...item,
                  label: 'Sem ' + item.label,
                })),
              ]
              return (
                <Choice
                  key={g.key}
                  selected={values.length > 0}
                  onPress={() => select(g)}
                >
                  <Text className={label}>
                    {[g.title, ...values.map((v) => v.label)].join(' · ')}
                  </Text>
                </Choice>
              )
            })
        )}
        <BackLink onPress={back} />
      </ScrollView>
    </Modal>
  )
}

function GuideChoices({
  access,
  chosen,
  picks,
  change,
  group: g,
}: GuideProps & { group: RequestGroup }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Option[]>([])
  const [failed, fail] = useState(false)
  const selected = picks[g.key] ?? []
  const excluded = picks[g.exclude ?? ''] ?? []
  const search = async () => {
    fail(false)
    try {
      const found =
        g.lookup === 'parecido'
          ? (await access.search(chosen, query)).map((film) => ({
              value: film.id,
              label: film.title,
            }))
          : await access.lookup(chosen, g.lookup!, query)
      setResults(found)
      fail(!found.length)
    } catch {
      fail(true)
    }
  }
  const items = new Map(
    [...g.options, ...selected, ...excluded, ...results].map((item) => [
      item.value,
      item,
    ]),
  )
  return (
    <>
      {g.exclude && (
        <Text className={body}>
          Selecione uma vez para incluir, duas para excluir e três para limpar.
        </Text>
      )}
      {g.input && (
        <Field
          title={g.title}
          limit={200}
          value={selected[0]?.value ?? ''}
          change={(value) =>
            change({
              ...picks,
              [g.key]: value
                ? [{ value, label: value, summary: g.title + ' · ' + value }]
                : [],
            })
          }
        />
      )}
      {g.lookup && (
        <>
          <Field title="Buscar" value={query} change={setQuery} limit={80} />
          <Choice onPress={() => void search()}>
            <Text className={label}>Buscar</Text>
          </Choice>
          {failed && <Failed>Sem resultados. Tente de novo.</Failed>}
        </>
      )}
      {Array.from(items.values()).map((item) => {
        const matches = (o: Option) => o.value === item.value
        const on = selected.some(matches)
        const off = excluded.some(matches)
        const flip = () => {
          const next = {
            ...picks,
            [g.key]:
              on || off
                ? selected.filter((o) => !matches(o))
                : [
                    ...(g.multiple ? selected : []),
                    { ...item, summary: g.title + ' · ' + item.label },
                  ],
          }
          if (g.exclude)
            next[g.exclude] = on
              ? [...excluded, { ...item, summary: 'Sem ' + item.label }]
              : excluded.filter((o) => !matches(o))
          change(next)
        }
        return (
          <Choice key={item.value} selected={on} excluded={off} onPress={flip}>
            <Text className={label}>
              {on ? '✓ ' : off ? 'Sem ' : ''}
              {item.label}
            </Text>
          </Choice>
        )
      })}
    </>
  )
}
