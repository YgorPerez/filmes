import { useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { alert, body, heading } from './cinema'
import { EntryCard } from './friends-screens'
import {
  listDetails,
  listsWords,
  type FilmListView,
  type ListPageView,
} from './personal'

type Opened =
  | { kind: 'none' }
  | { kind: 'busy'; id: string }
  | { kind: 'open'; page: ListPageView }
  | { kind: 'failed'; id: string; missing: boolean }

function ListRow({
  list,
  busy,
  open,
}: {
  list: FilmListView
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
 * it is numerada, each with its poster and the note its owner wrote. */
function OpenList({
  page: { list, covers },
  close,
}: {
  page: ListPageView
  close: () => void
}) {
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
        <EntryCard
          key={item.film}
          title={`${list.ranked ? `${index + 1}. ` : ''}${item.title}${item.year ? ` (${item.year})` : ''}`}
          details=""
          text={item.note}
          spoiler={false}
          poster={{
            film: item.film,
            title: item.title,
            poster: covers[item.film] ?? null,
          }}
        />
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
 * another Perfil (#2155), each opening in place. Who may see what is the engine's (`canSee`). */
export function PersonalListsSection({
  read,
  lists,
  owner = null,
}: {
  /** Opens one Lista: `list(owner, id)` of her Conta, or the TV's. */
  read: (list: FilmListView) => Promise<ListPageView>
  lists: readonly FilmListView[]
  /** The name of whose Listas these are; null for her own. */
  owner?: string | null
}) {
  const words = listsWords(owner)
  const [opened, setOpened] = useState<Opened>({ kind: 'none' })
  async function open(list: FilmListView) {
    setOpened({ kind: 'busy', id: list.id })
    try {
      setOpened({ kind: 'open', page: await read(list) })
    } catch (error) {
      setOpened({ kind: 'failed', id: list.id, missing: isMissing(error) })
    }
  }
  if (opened.kind === 'open')
    return (
      <OpenList page={opened.page} close={() => setOpened({ kind: 'none' })} />
    )
  return (
    <>
      <Text accessibilityRole="header" className={heading}>
        {words.heading}
      </Text>
      {lists.length === 0 && <Text className={body}>{words.empty}</Text>}
      {opened.kind === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          {opened.missing ? FAILED.missing : FAILED.offline}
        </Text>
      )}
      {lists.map((list) => (
        <ListRow
          key={list.id}
          list={list}
          busy={opened.kind === 'busy'}
          open={() => void open(list)}
        />
      ))}
    </>
  )
}
