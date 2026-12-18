import { useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body, heading, surface, alert } from './cinema'
import { theme } from './theme'
import {
  listDetails,
  listsWords,
  type PersonalClient,
  type PersonalList,
  type PersonalListSummary,
  type PersonalLists,
} from './personal'

const card = {
  gap: 4,
  padding: 12,
  borderRadius: theme.radius.md,
  backgroundColor: surface,
} as const

type Opened =
  | { kind: 'none' }
  | { kind: 'busy'; id: string }
  | { kind: 'open'; list: PersonalList }
  | { kind: 'failed'; id: string; missing: boolean }

function ListRow({
  list,
  busy,
  open,
}: {
  list: PersonalListSummary
  busy: boolean
  open: () => void
}) {
  return (
    <Choice card onPress={busy ? () => undefined : open}>
      <View style={{ gap: 2 }}>
        <Text className={label}>{list.title}</Text>
        <Text className={body}>{listDetails(list)}</Text>
      </View>
    </Choice>
  )
}

/** One Lista opened: its description and films in its order, numbered when
 * it is numerada, each with the note its owner wrote. */
function OpenList({ list, close }: { list: PersonalList; close: () => void }) {
  return (
    <>
      <Choice quiet onPress={close}>
        <Text className={label}>Todas as Listas</Text>
      </Choice>
      <Text accessibilityRole="header" className={heading}>
        {list.title}
      </Text>
      <Text className={body}>{listDetails(list)}</Text>
      {list.description && <Text className={body}>{list.description}</Text>}
      {list.items.length === 0 && (
        <Text className={body}>Esta Lista ainda não tem filmes.</Text>
      )}
      {list.items.map((item, index) => (
        <View key={item.film} style={card}>
          <Text className={label}>
            {list.ranked ? `${index + 1}. ` : ''}
            {item.title}
            {item.year ? ` (${item.year})` : ''}
          </Text>
          {item.note && <Text className={body}>{item.note}</Text>}
        </View>
      ))}
    </>
  )
}

const FAILED = {
  missing: 'Esta Lista não existe mais ou deixou de ser pública.',
  offline: 'Não foi possível abrir a Lista. Tente de novo.',
}

const isMissing = (error: unknown) =>
  error instanceof Object && 'code' in error && error.code === 'missing'

/** Her Listas on a phone (#2110), as "Suas Listas" on the site lists them, or with `owner` the ones she sees of
 * that Perfil (from Amigos), each opening in place. Who may see what is the engine's (`canSee`). */
export function PersonalListsSection({
  account,
  lists,
  owner = null,
}: {
  account: PersonalClient
  lists: PersonalLists
  /** The name of whose Listas these are; null for her own. */
  owner?: string | null
}) {
  const words = listsWords(owner)
  const [opened, setOpened] = useState<Opened>({ kind: 'none' })
  async function open(id: string) {
    setOpened({ kind: 'busy', id })
    try {
      setOpened({ kind: 'open', list: await account.list(id) })
    } catch (error) {
      setOpened({ kind: 'failed', id, missing: isMissing(error) })
    }
  }
  if (opened.kind === 'open')
    return (
      <OpenList list={opened.list} close={() => setOpened({ kind: 'none' })} />
    )
  return (
    <>
      <Text accessibilityRole="header" className={heading}>
        {words.heading}
      </Text>
      {lists.lists.length === 0 && <Text className={body}>{words.empty}</Text>}
      {opened.kind === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          {opened.missing ? FAILED.missing : FAILED.offline}
        </Text>
      )}
      {lists.lists.map((list) => (
        <ListRow
          key={list.id}
          list={list}
          busy={opened.kind === 'busy'}
          open={() => void open(list.id)}
        />
      ))}
    </>
  )
}
