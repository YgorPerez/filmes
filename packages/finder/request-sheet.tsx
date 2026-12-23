import { useState } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { ASK_FILM } from './ask-words'
import { body } from './cinema'
import type { Option } from './discovery'
import {
  BackLink,
  ListRow,
  PageTitle,
  RowGroup,
  SectionTitle,
} from './page-parts'
import {
  askGroups,
  groupLine,
  type Picks,
  type RequestGroup,
  type RequestGuide,
} from './request-guide'
import type { SessionAccess } from './session-access'
import { Busy, Failed, Field, useRead } from './social-parts'
import { Checkbox } from './ui/checkbox'
import { BarRoom } from './viewport-root'

// Mais ajustes on the phone and the TV (#2956): what Pedir filme does not
// ask on its screen, in the site's groups, a row per field with what it
// holds; a row opens the field's values, and Back returns to the rows.

/** The guide as `useRead` gives it. */
export type GuideRead = {
  value: RequestGuide | 'busy' | 'failed' | 'missing'
  reload: () => void
}

type SheetProps = {
  /** Editar o pedido: the fields an open Sessão can change. */
  editing?: boolean
  access: SessionAccess
  chosen: string
  people: Option[]
  picks: Picks
  change: (next: Picks) => void
  close: () => void
  menu: GuideRead
  /** The field a refusal is about, open, and why (`askRefusal`). */
  refused?: { field: string; says: string }
}

/** Mais ajustes with a guide of its own, for a page that has none. */
export function Guide(props: Omit<SheetProps, 'menu'>) {
  const menu = useRead(props.access.guide)
  return <RequestSheet {...props} menu={menu} />
}

export function RequestSheet(props: SheetProps) {
  const { people, picks, close, menu, refused, editing } = props
  const [selected, select] = useState(refused?.field)
  const [left, leave] = useState<string>()
  const groups =
    typeof menu.value === 'string'
      ? undefined
      : askGroups(menu.value, people, editing)
  const field = groups
    ?.flatMap((group) => group.fields)
    .find(({ key }) => key === selected)
  const back = () => {
    if (!field) return close()
    leave(field.key)
    select(undefined)
  }
  return (
    <Modal onRequestClose={back}>
      <BarRoom className="bg-canvas">
        <ScrollView
          key={field?.key ?? 'menu'}
          className="bg-canvas"
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-4 p-6"
        >
          <BackLink
            preferred={!!field || !left}
            label={field ? ASK_FILM.more : 'Voltar ao pedido'}
            onPress={back}
          />
          <PageTitle>{field?.title ?? ASK_FILM.more}</PageTitle>
          {field && refused?.field === field.key && (
            <Failed>{refused.says}</Failed>
          )}
          {field ? (
            <GuideChoices {...props} group={field} />
          ) : groups ? (
            groups.map((group) => (
              <View key={group.key} className="mt-2 gap-group">
                <SectionTitle>{group.title}</SectionTitle>
                <RowGroup>
                  {group.fields.map((item) =>
                    yesOnly(item) ? (
                      <YesRow
                        key={item.key}
                        field={item}
                        picks={picks}
                        change={props.change}
                      />
                    ) : (
                      <ListRow
                        key={item.key}
                        title={item.title}
                        detail={groupLine(item, picks)}
                        // Back from a field lands on its row.
                        preferred={item.key === left}
                        onPress={() => select(item.key)}
                      />
                    ),
                  )}
                </RowGroup>
              </View>
            ))
          ) : menu.value === 'busy' ? (
            <Busy />
          ) : (
            <Choice onPress={menu.reload}>
              <Text className={label}>
                Não deu para ler as opções. Tentar de novo
              </Text>
            </Choice>
          )}
        </ScrollView>
      </BarRoom>
    </Modal>
  )
}

/** A field that is only on or off: its row is the switch. */
const yesOnly = ({ options, multiple, input }: RequestGroup) =>
  !multiple && !input && options.length === 1 && options[0]?.value === 'sim'

function YesRow({
  field: { key, title, options },
  picks,
  change,
}: Pick<SheetProps, 'picks' | 'change'> & { field: RequestGroup }) {
  const on = !!picks[key]?.length
  const said = options[0]!.label
  const says = said === 'Sim' ? title : said
  return (
    <Checkbox
      focusable
      className="m-[-3px] min-h-[62px] px-3.5"
      accessibilityLabel={says}
      checked={on}
      onCheckedChange={() =>
        change({
          ...picks,
          [key]: on ? [] : [{ ...options[0]!, summary: says }],
        })
      }
    >
      <Text className={label + ' shrink'}>{says}</Text>
    </Checkbox>
  )
}

function GuideChoices({
  access,
  chosen,
  picks,
  change,
  group: g,
}: SheetProps & { group: RequestGroup }) {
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
      <View className="flex-row flex-wrap gap-2.5">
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
            <Choice
              key={item.value}
              selected={on}
              excluded={off}
              onPress={flip}
            >
              <Text className={label}>
                {on ? '✓ ' : off ? 'Sem ' : ''}
                {item.label}
              </Text>
            </Choice>
          )
        })}
      </View>
    </>
  )
}
