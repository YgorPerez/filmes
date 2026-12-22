import { editResult, storageFailed } from './edit-feedback'
import { listVersion, newList } from './edits'
import { CreateList, ListEditor } from './list-editor'
import { useCallback, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, dangerLabel, label } from './access'
import { body } from './cinema'
import { cn } from './cn'
import { ask } from './question'
import { BackLink, ListRow, PageTitle, ReadingRow } from './page-parts'
import { listDetails, listSaveBody, listsWords } from './personal'
import {
  Busy,
  Cover,
  Failed,
  ReactLine,
  card,
  titled,
  useAct,
  useRead,
  type SocialNav,
} from './social-parts'
import type { ListJsonView, ListView } from './social-views'

// The Listas on the phone (#2110, #2155), as "Suas Listas" and the Lista page of the site: hers, which she makes,
// orders, opens to others and deletes here; another's, which she copies and hearts. Who may see what is the engine's.

/** The Listas of a Perfil as rows, on the phone and the TV; each opens the Lista. `owner` names whose they are, null
 * for hers. */
export function ListRows({
  open,
  lists,
  owner = null,
  preferred = false,
}: {
  open: (list: ListJsonView) => void
  lists: readonly ListJsonView[]
  owner?: string | null
  /** The TV's focus lands on the first one when the page opens. */
  preferred?: boolean
}) {
  if (lists.length === 0)
    return <Text className={body}>{listsWords(owner).empty}</Text>
  return (
    <>
      {lists.map((list, index) => (
        <ListRow
          key={list.id}
          title={list.title}
          detail={listDetails(list)}
          preferred={preferred && index === 0}
          onPress={() => open(list)}
        />
      ))}
    </>
  )
}

export function NewList({ nav, actor }: { nav: SocialNav; actor: string }) {
  return (
    <CreateList
      actor={actor}
      create={async (title) => {
        const made = await nav.account.edits(nav.me).save(newList(title))
        if (editResult(made) && made.listId)
          nav.go({ kind: 'list', id: made.listId, owner: nav.me })
      }}
    />
  )
}

function OwnerList({
  view,
  nav,
  reload,
  back,
}: {
  view: ListView
  nav: SocialNav
  reload: () => void
  back: () => void
}) {
  const { list } = view
  const remove = () =>
    ask({
      title: `Excluir "${list.title}"?`,
      text: 'A Lista sai para sempre.',
      answers: [
        {
          text: 'Excluir',
          danger: true,
          onPress: () =>
            void nav.account
              .edits(nav.me)
              .save({
                operation: 'delete',
                list: listSaveBody(list),
                version: listVersion(list),
              })
              .then((done) => {
                if (editResult(done)) back()
              }, storageFailed),
        },
      ],
    })

  return (
    <>
      <ListEditor
        origin={nav.account.origin}
        view={view}
        search={nav.account.listFilms}
        save={async (body) => {
          const result = await nav.account
            .edits(nav.me)
            .save({ version: listVersion(list), list: body })
          if (!editResult(result)) throw new Error('Unconfirmed edit')
          reload()
        }}
      />
      <Choice danger onPress={remove}>
        <Text className={dangerLabel}>Excluir esta Lista</Text>
      </Choice>
    </>
  )
}
/** Another's Lista: "Copiar para mim", which opens her copy. */
function CopyChoice({ view, nav }: { view: ListView; nav: SocialNav }) {
  const act = useAct(nav.account)
  async function copy() {
    const made = await act.run('lista-copiar', { id: view.list.id })
    if (made?.id) nav.go({ kind: 'list', id: made.id, owner: nav.me })
  }
  return (
    <>
      <Choice onPress={() => void copy()}>
        <Text className={label}>Copiar para mim</Text>
      </Choice>
      {act.failed && <Failed>{act.failed}</Failed>}
    </>
  )
}

/** One Lista opened, on the phone and the TV: its owner finds the way to
 * edit it, anyone else the films. What a client offers over it (the editor,
 * the copy, the heart) comes in `actions`. */
export function ListPage({
  me,
  read,
  actions,
  back,
  from,
}: {
  /** Who edits her own Lista here; without it the page only reads. */
  me?: string
  read: () => Promise<ListView>
  actions?: (view: ListView, owner: boolean, reload: () => void) => ReactNode
  back: () => void
  /** The page Voltar goes to. */
  from: string
}) {
  const { value, reload } = useRead(read)
  const view = typeof value === 'object' ? value : undefined
  const owner = view?.viewer === 'owner' && view.list.owner === me
  return (
    <>
      <BackLink label={from} onPress={back} />
      {value === 'busy' && <Busy />}
      {value === 'missing' && (
        <Failed>Esta Lista não existe mais ou deixou de ser pública.</Failed>
      )}
      {value === 'failed' && (
        <Failed>Não foi possível abrir a Lista. Tente de novo.</Failed>
      )}
      {view && (
        <>
          <PageTitle>{view.list.title}</PageTitle>
          <Text className={body}>
            {(owner ? '' : `${view.name} · `) + listDetails(view.list)}
          </Text>
          {!owner && view.list.description && (
            <Text className={body}>{view.list.description}</Text>
          )}
          {actions?.(view, owner, reload)}
          {!owner && <ListFilms view={view} />}
        </>
      )}
    </>
  )
}

/** The films of a Lista she only reads; the TV's remote stops on each. */
function ListFilms({ view: { list, covers } }: { view: ListView }) {
  if (list.items.length === 0)
    return <Text className={body}>Esta Lista ainda não tem filmes.</Text>
  return list.items.map((item, index) => (
    <ReadingRow
      key={item.film}
      accessible={false}
      className={cn(card, 'p-[9px]')}
    >
      <Cover film={item.film} title={item.title} poster={covers[item.film]} />
      <View className="flex-1 gap-1">
        <Text className={label}>
          {list.ranked ? `${index + 1}. ` : ''}
          {titled(item)}
        </Text>
        {item.note && <Text className={body}>{item.note}</Text>}
      </View>
    </ReadingRow>
  ))
}

/** One Lista opened at its owner's Perfil, on the phone. */
export function ListScreen({
  nav,
  id,
  owner: person,
  back,
  from,
}: {
  nav: SocialNav
  id: string
  owner: string
  back: () => void
  /** The page Voltar goes to. */
  from: string
}) {
  const read = useCallback(
    () => nav.account.list(id, person),
    [nav.account, id, person],
  )
  return (
    <ListPage
      me={nav.me}
      read={read}
      back={back}
      from={from}
      actions={(view, owner, reload) => (
        <>
          {owner ? (
            <OwnerList view={view} nav={nav} back={back} reload={reload} />
          ) : (
            <CopyChoice view={view} nav={nav} />
          )}
          {view.list.visibility === 'public' && (
            <ReactLine
              nav={nav}
              target={`list:${view.list.id}`}
              title={view.list.title}
              hearts={0}
              comments={0}
            />
          )}
        </>
      )}
    />
  )
}
